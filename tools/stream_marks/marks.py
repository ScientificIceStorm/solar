"""Finds where every match of a VEX event starts in its YouTube livestreams.

Runs on a PC (YouTube does not serve video to cloud servers). It reads the
Tournament Manager overlay with OCR and saves, per match, the second of the
stream where autonomous begins. Only timestamps are saved and published.

    python tools/stream_marks/marks.py vod RE-V5RC-26-4212
    python tools/stream_marks/marks.py vod RE-V5RC-26-4212 --video aPlgfR1hr7M
    python tools/stream_marks/marks.py live RE-V5RC-26-4597 --video <id>
    python tools/stream_marks/marks.py results RE-V5RC-26-4212
    python tools/stream_marks/marks.py publish RE-V5RC-26-4212

Results go to tools/stream_marks/out/<sku>.json. ``publish`` (and ``--publish``
on the other commands) sends them to skyloft.tech, which needs the
STREAM_MARKS_TOKEN environment variable.
"""

from __future__ import annotations

import argparse
import contextlib
import json
import os
import random
import re
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

import core  # noqa: E402
import results  # noqa: E402

HERE = Path(__file__).parent
ROOT = HERE.parent.parent
OUT = HERE / "out"
CACHE = Path(os.environ.get("STREAM_MARKS_CACHE", HERE / "cache"))
SITE = os.environ.get("STREAM_MARKS_SITE", "https://skyloft.tech")
SAMPLE_SECONDS = 4.0
UA = "SolarScout stream marks/1.0"


def log(*parts) -> None:
    print(*parts, file=sys.stderr, flush=True)


# --- Event data --------------------------------------------------------------


def _robotevents(path: str, params: dict | None = None) -> dict:
    config = json.loads((ROOT / "assets/config/solar.local.json").read_text(encoding="utf-8"))
    key = os.environ.get("ROBOEVENTS_API_KEY") or config["robotEventsApiKey"]
    url = "https://events.vex.com/api/v2" + path
    if params:
        url += "?" + urllib.parse.urlencode(params, doseq=True)
    request = urllib.request.Request(
        url, headers={"Authorization": "Bearer " + key, "Accept": "application/json", "User-Agent": UA}
    )
    # Many jobs share one key: on 429 wait (as asked, else longer each time).
    for attempt in range(10):
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            if error.code not in (429, 502, 503) or attempt == 9:
                raise
            try:
                wait = float(error.headers.get("Retry-After") or 0)
            except ValueError:
                wait = 0
            time.sleep(min(120, max(wait, 5 * (attempt + 1))) + random.uniform(0, 3))
    raise RuntimeError("unreachable")


def load_event(sku: str) -> tuple[dict, list[core.ScheduledMatch]]:
    found = _robotevents("/events", {"sku[]": sku})["data"]
    if not found:
        raise SystemExit(f"No event {sku} on RobotEvents.")
    event = found[0]
    schedule: list[core.ScheduledMatch] = []
    divisions = {}
    for division in event.get("divisions", []):
        rows, page = [], 1
        while True:
            body = _robotevents(
                f"/events/{event['id']}/divisions/{division['id']}/matches",
                {"per_page": 250, "page": page},
            )
            rows += body["data"]
            if body["meta"]["current_page"] >= body["meta"]["last_page"]:
                break
            page += 1
        matches = core.schedule_from_robotevents(rows)
        for match in matches:
            divisions[match.id] = division["id"]
        schedule += matches
    return {"id": event["id"], "sku": sku, "name": event["name"], "divisions": divisions}, schedule


def webcast_videos(sku: str) -> list[str]:
    """YouTube video ids the event lists as its webcasts."""
    import auto

    videos, _ = auto.classify_links(auto.posted_links({"sku": sku}))
    return videos


# --- Results file ------------------------------------------------------------


def out_path(sku: str) -> Path:
    return OUT / f"{sku}.json"


def load_result(sku: str) -> dict:
    path = out_path(sku)
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    return {"sku": sku, "videos": {}, "matches": {}}


def save_result(result: dict) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    result["generated"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    path = out_path(result["sku"])
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(result, indent=1, sort_keys=True), encoding="utf-8")
    tmp.replace(path)


@contextlib.contextmanager
def locked(sku: str):
    """One process at a time changes an event's results (several streams of
    one event are followed by separate processes)."""
    OUT.mkdir(parents=True, exist_ok=True)
    lock = OUT / f"{sku}.lock"
    deadline = time.time() + 300
    while True:
        try:
            fd = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            break
        except FileExistsError:
            try:
                if time.time() - lock.stat().st_mtime > 120:
                    lock.unlink()  # left by a process that was killed
                    continue
            except FileNotFoundError:
                continue
            if time.time() > deadline:
                raise TimeoutError(f"{lock} is held")
            time.sleep(0.2)
    try:
        yield
    finally:
        os.close(fd)
        lock.unlink(missing_ok=True)


BUSY = 3  # exit code: another process is already working on this video


def claim_video(video_id: str):
    """A lock on one video for the life of this process, or exit if another
    process holds it (a watcher restarted while its jobs ran on)."""
    import auto

    CACHE.mkdir(parents=True, exist_ok=True)
    handle = auto.file_lock(CACHE / f"{video_id}.busy")
    if handle is None:
        log(f"{video_id} is already being worked on.")
        raise SystemExit(BUSY)
    _claims.append(handle)


_claims: list = []


def frame_line(t: float, texts: list[str], cells: list | None, sq: int | None = None) -> str:
    row = {"t": round(t, 3), "texts": texts}
    if sq is not None:
        row["sq"] = sq
    if cells is not None:
        row["cells"] = cells
    return json.dumps(row) + "\n"


def record(sku: str, event: dict, video_id: str, meta: dict, marks: dict | None, shown: dict | None = None) -> dict:
    """Saves one video's details, marks and score breakdowns into the event's results."""
    with locked(sku):
        result = load_result(sku)
        result["videos"][video_id] = {**result["videos"].get(video_id, {}), **meta}
        if marks is not None:
            merge_marks(result, event, video_id, marks)
        if shown is not None:
            merge_breakdowns(result, video_id, shown)
        save_result(result)
        return result


def merge_marks(result: dict, event: dict, video_id: str, marks: dict[int, core.Mark]) -> None:
    """Adds one video's marks; a verified mark beats an estimate, and between
    two verified marks the one that read more team numbers wins."""
    rows = result["matches"]
    # This video's earlier marks are replaced, not merged.
    for match_id in [k for k, v in rows.items() if v["video"] == video_id]:
        del rows[match_id]
    for match_id, mark in marks.items():
        row = {**mark.to_json(), "video": video_id, "division": event["divisions"].get(match_id)}
        old = rows.get(str(match_id))
        if old:
            better = (row["verified"], row.get("teams", 0)) > (old["verified"], old.get("teams", 0))
            if not better:
                continue
        rows[str(match_id)] = row
    result["eventId"] = event["id"]
    result["name"] = event["name"]


def merge_breakdowns(result: dict, video_id: str, shown: dict[int, dict]) -> None:
    """Adds the breakdowns one video showed; the one with more numbers wins."""
    rows = result.setdefault("breakdowns", {})
    for match_id in [k for k, v in rows.items() if v["video"] == video_id]:
        del rows[match_id]
    for match_id, found in shown.items():
        old = rows.get(str(match_id))
        if old and unknown(old) <= unknown(found):
            continue
        rows[str(match_id)] = {**found, "video": video_id}


def unknown(found: dict) -> int:
    return [*found["red"], *found["blue"]].count(None)


def report(result: dict, schedule: list[core.ScheduledMatch]) -> None:
    rows = result["matches"]
    verified = sum(1 for r in rows.values() if r["verified"])
    estimated = len(rows) - verified
    played = sum(1 for m in schedule if m.started is not None)
    log(f"{verified} verified, {estimated} estimated, of {played} played matches ({len(schedule)} scheduled).")


# --- Finished streams ------------------------------------------------------


def ocr_cache(video_id: str) -> Path:
    return CACHE / f"{video_id}.ocr.jsonl"


def read_ocr_cache(video_id: str) -> list[tuple[float, list[str], list | None]]:
    """(seconds, texts, results-screen numbers) of every frame read."""
    path = ocr_cache(video_id)
    if not path.exists():
        return []
    rows = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        try:
            row = json.loads(line)
        except json.JSONDecodeError:
            continue  # a line cut short by a stop
        rows[row["t"]] = (row["t"], row["texts"], row.get("cells"))  # a follower that restarted may have read a segment twice
    return [rows[t] for t in sorted(rows)]


def cached_segments(video_id: str) -> set[int]:
    """Live segments already read (by an earlier follower of this stream)."""
    path = ocr_cache(video_id)
    if not path.exists():
        return set()
    out = set()
    for line in path.read_text(encoding="utf-8").splitlines():
        try:
            out.add(int(json.loads(line)["sq"]))
        except (json.JSONDecodeError, KeyError, TypeError, ValueError):
            continue
    return out


LIVE_FETCH = 8  # live segments fetched at once while catching up
GPU_SLOTS = 8  # finished videos read at once; more download while they wait
GPU_ROOM_MB = 1000  # free GPU memory a reader needs (two OCR sessions take ~0.8 GB)


def _gpu_free_mb() -> int | None:
    try:
        out = subprocess.run(
            ["nvidia-smi", "--query-gpu=memory.free", "--format=csv,noheader,nounits"],
            capture_output=True, text=True, timeout=20,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        ).stdout
        return int(out.split()[0])
    except Exception:  # noqa: BLE001
        return None


def gpu_slot():
    """Waits for a turn on the GPU: one of ``GPU_SLOTS`` locks, taken only
    while the card has room (a game can hold most of it). The first slot is
    always taken when free, so one video is read whatever else runs."""
    from auto import file_lock

    folder = OUT / "gpu"
    folder.mkdir(parents=True, exist_ok=True)
    said = False
    while True:
        for i in range(GPU_SLOTS):
            if i:
                room = _gpu_free_mb()
                if room is not None and room < GPU_ROOM_MB:
                    break
            lock = file_lock(folder / f"slot-{i}.lock")
            if lock is not None:
                return lock
        if not said:
            log("Waiting for GPU room…")
            said = True
        time.sleep(15)


def index_video(video_id: str, event: dict, schedule, keep_video: bool) -> dict | None:
    """Reads a finished video and saves its marks. Returns the event's results."""
    import video

    info = video.video_info(video_id)
    live = info.get("live_status")
    if live in ("is_live", "is_upcoming"):
        log(f"{video_id} is {live.replace('_', ' ')}: use the live command.")
        return None
    start = info.get("release_timestamp") or info.get("timestamp")
    duration = float(info.get("duration") or 0)
    log(f"{video_id}: {info.get('title')!r}, {duration / 3600:.1f} h")
    meta = {"title": info.get("title"), "broadcastStart": start, "duration": duration, "live": False}

    rows = read_ocr_cache(video_id)
    done_until = rows[-1][0] if rows else -1.0
    if done_until < duration - 2 * SAMPLE_SECONDS:
        path = video.download(video_id, CACHE / "video")
        slot = gpu_slot()  # held until this process exits
        reader = video.Reader()
        CACHE.mkdir(parents=True, exist_ok=True)
        began = time.time()
        with ocr_cache(video_id).open("a", encoding="utf-8") as handle:

            def save(t: float, texts: list[str], cells: list | None) -> None:
                handle.write(frame_line(t, texts, cells))
                handle.flush()
                if int(t) % 300 < SAMPLE_SECONDS:
                    rate = (t - max(done_until, 0)) / max(time.time() - began, 1e-6)
                    log(f"  {t / 3600:.2f} h of {duration / 3600:.2f} h ({rate:.0f}x)")

            video.ocr_video(path, SAMPLE_SECONDS, reader, start=done_until + 0.5, on_frame=save)
        rows = read_ocr_cache(video_id)
        if not keep_video:
            path.unlink(missing_ok=True)

    samples = [core.read_sample(t, texts) for t, texts, _ in rows]
    marks = core.mark_matches(samples, schedule, broadcast_start=start, duration=duration)
    return record(event["sku"], event, video_id, meta, marks, results.read_stream(rows, schedule))


def cmd_vod(args) -> None:
    event, schedule = load_event(args.sku)
    videos = args.video or webcast_videos(args.sku)
    if not videos:
        raise SystemExit(f"{args.sku} lists no YouTube webcast. Pass --video <id>.")
    for video_id in videos:
        claim_video(video_id)
    for video_id in videos:
        index_video(video_id, event, schedule, args.keep_video)
    result = load_result(args.sku)
    report(result, schedule)
    if args.publish:
        publish(result)


def cmd_results(args) -> None:
    """Completes the breakdowns of streams already read: looks at just the
    results screens whose small numbers OCR skipped, one frame each."""
    import video

    event, schedule = load_event(args.sku)
    reader = None
    for video_id in args.video or list(load_result(args.sku)["videos"]):
        rows = read_ocr_cache(video_id)
        shown = results.read_stream(rows, schedule)
        todo = sorted(found["shown"] for found in shown.values() if unknown(found))
        log(f"{video_id}: {len(shown)} results screens, {len(todo)} to look at again")
        if todo:
            stream = video.SeekableVideo(video.video_info(video_id))
            reader = reader or video.Reader()
            with ocr_cache(video_id).open("a", encoding="utf-8") as handle:
                for t in todo:
                    got = stream.frame(t + 3)
                    if got:
                        # Its own row, a hair after any frame read before.
                        handle.write(frame_line(got[0] + 0.001, *reader.read(got[1])))
                        handle.flush()
            shown = results.read_stream(read_ocr_cache(video_id), schedule)
        left = sum(1 for found in shown.values() if unknown(found))
        result = record(args.sku, event, video_id, {}, None, shown)
        log(f"  {len(shown) - left} complete, {left} still missing a number")
        if args.publish:
            publish(result)


# --- Live streams ------------------------------------------------------------


def cmd_live(args) -> None:
    import video

    event, schedule = load_event(args.sku)
    videos = args.video or webcast_videos(args.sku)
    if not videos:
        raise SystemExit(f"{args.sku} lists no YouTube webcast. Pass --video <id>.")
    while True:
        statuses = {}
        for video_id in videos:
            try:
                statuses[video_id] = video.video_info(video_id)
            except Exception as error:  # noqa: BLE001
                log(f"{video_id}: {error}")
        live = [i for i in statuses.values() if i.get("live_status") == "is_live"]
        if live:
            info = live[0]
            break
        if not any(i.get("live_status") == "is_upcoming" for i in statuses.values()):
            raise SystemExit("None of these streams is live or scheduled.")
        log("Waiting for the stream to start…")
        time.sleep(120)
    video_id = info["id"]
    claim_video(video_id)
    start = info.get("release_timestamp") or info.get("timestamp")
    log(f"Following {video_id}: {info.get('title')!r}")
    playlist = video.LivePlaylist(info)
    reader = video.Reader()
    meta = {"title": info.get("title"), "broadcastStart": start, "live": True}
    record(args.sku, event, video_id, meta, None)
    last_schedule = time.time()
    CACHE.mkdir(parents=True, exist_ok=True)
    cache = ocr_cache(video_id + ".live")
    seen: set[int] = cached_segments(video_id + ".live")
    last_sample = -1e9
    if seen:
        log(f"  {len(seen)} segments already read; carrying on from there")
        last_sample = max(seen) * 5.0
    last_marks: dict = {}
    last_shown: dict = {}
    last_refresh = time.time()
    last_publish = 0.0
    pending = None  # results not yet published
    last_update = 0.0
    misses = 0

    def update() -> None:
        """Marks matches from everything read so far; publishes within ~20 s."""
        nonlocal last_marks, last_shown, pending, last_publish, last_update
        last_update = time.time()
        rows = read_ocr_cache(video_id + ".live")
        samples = [core.read_sample(t, texts) for t, texts, _ in rows]
        marks = core.mark_matches(samples, schedule, broadcast_start=start)
        shown = results.read_stream(rows, schedule)
        new = {k: v for k, v in marks.items() if last_marks.get(k) != v}
        if new or shown != last_shown:
            last_shown = shown
            by_id = {m.id: m for m in schedule}
            for match_id, mark in sorted(new.items(), key=lambda kv: kv[1].t):
                tag = "verified" if mark.verified else "estimate"
                log(f"  {by_id[match_id].key} at {mark.t // 3600}:{mark.t // 60 % 60:02}:{mark.t % 60:02} ({tag})")
            meta["indexedUntil"] = round(rows[-1][0]) if rows else 0
            pending = record(args.sku, event, video_id, meta, marks, shown)
            last_marks = dict(marks)
        # Any marks that arrive while waiting go with the next publish.
        if args.publish and pending is not None and time.time() - last_publish > 20:
            try:
                publish(pending)
                last_publish = time.time()
                pending = None
            except Exception as error:  # noqa: BLE001
                log(f"  publish failed: {error}")

    def grab(url: str):
        try:
            return playlist.frame(url)
        except Exception as error:  # noqa: BLE001
            log(f"  segment: {error}")
            return None

    from concurrent.futures import ThreadPoolExecutor

    fetch_pool = ThreadPoolExecutor(LIVE_FETCH)
    with cache.open("a", encoding="utf-8") as handle:
        while True:
            try:
                if time.time() - last_refresh > 3 * 3600:
                    playlist.refresh()  # the playlist URL expires after about 6 h
                    last_refresh = time.time()
                segments = playlist.segments()
                misses = 0
            except Exception as error:  # noqa: BLE001
                misses += 1
                log(f"  playlist unavailable ({error}); {misses} in a row")
                if misses >= 3:
                    try:
                        info = video.video_info(video_id)
                    except Exception:  # noqa: BLE001
                        info = {}
                    if info.get("live_status") not in ("is_live", None):
                        log("The stream has ended.")
                        break
                    try:
                        playlist.refresh()
                        last_refresh = time.time()
                    except Exception:  # noqa: BLE001
                        pass
                time.sleep(15)
                continue
            if time.time() - last_schedule > 600:
                # Playoff matches are added to the schedule during the event.
                try:
                    event, schedule = load_event(args.sku)
                except Exception as error:  # noqa: BLE001
                    log(f"  schedule refresh failed: {error}")
                last_schedule = time.time()
            todo = []
            for sq, url in segments:
                if sq in seen:
                    continue
                seen.add(sq)
                at = sq * playlist.duration
                if at - last_sample < SAMPLE_SECONDS - 0.5:
                    continue
                todo.append((sq, url))
                last_sample = at
            # Catching up (joining mid-event, or after a restart): fetch
            # segments in parallel, read them in order, and mark as we go.
            for chunk in range(0, len(todo), LIVE_FETCH):
                part = todo[chunk:chunk + LIVE_FETCH]
                for (sq, _), grabbed in zip(part, fetch_pool.map(grab, [url for _, url in part])):
                    if grabbed is None:
                        continue
                    offset, rgb = grabbed
                    t = sq * playlist.duration + offset
                    handle.write(frame_line(t, *reader.read(rgb), sq=sq))
                    handle.flush()
                if time.time() - last_update > 30 and chunk + LIVE_FETCH < len(todo):
                    update()
            update()
            time.sleep(max(2.0, playlist.duration))

    # The finished video is the record: index all of it, which also checks
    # every mark made live. YouTube takes a while to process a long stream.
    for _ in range(36):
        try:
            info = video.video_info(video_id)
        except Exception:  # noqa: BLE001
            info = {}
        if info.get("live_status") == "was_live" and info.get("duration"):
            try:
                event, schedule = load_event(args.sku)
            except Exception:  # noqa: BLE001
                pass
            result = index_video(video_id, event, schedule, keep_video=False) or load_result(args.sku)
            report(result, schedule)
            if args.publish:
                publish(result)
            return
        log("Waiting for YouTube to finish processing the stream…")
        time.sleep(600)
    log(f"YouTube has not finished the video yet. Later, run: marks.py vod {args.sku} --video {video_id}")


# --- Publishing --------------------------------------------------------------


def publish(result: dict) -> None:
    token = os.environ.get("STREAM_MARKS_TOKEN")
    if not token:
        raise SystemExit("Set STREAM_MARKS_TOKEN to publish.")
    body = {
        "sku": result["sku"],
        "eventId": result.get("eventId"),
        "generated": result.get("generated"),
        "videos": {
            k: {key: v.get(key) for key in ("title", "broadcastStart", "duration", "live")}
            for k, v in result["videos"].items()
        },
        "matches": result["matches"],
        "breakdowns": result.get("breakdowns", {}),
    }
    request = urllib.request.Request(
        f"{SITE}/api/stream-marks",
        data=json.dumps(body).encode(),
        method="POST",
        headers={"Authorization": "Bearer " + token, "Content-Type": "application/json", "User-Agent": UA},
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        log(f"Published {len(body['matches'])} matches: {response.status}")


def cmd_publish(args) -> None:
    result = load_result(args.sku)
    if not result["matches"]:
        raise SystemExit(f"Nothing saved for {args.sku} yet.")
    publish(result)


# --- Running by itself --------------------------------------------------------

TASK = "SolarScout stream marks"


def cmd_auto(args) -> None:
    import auto

    auto.run()


def cmd_start(args) -> None:
    """Starts the watcher in the background, with no window."""
    import auto

    lock = auto.single_instance()
    if lock is None:
        print("The watcher is already running.")
        return
    lock.close()
    OUT.mkdir(parents=True, exist_ok=True)
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    flags |= getattr(subprocess, "BELOW_NORMAL_PRIORITY_CLASS", 0)
    subprocess.Popen(
        [auto._python(), str(HERE / "marks.py"), "auto"],
        stdout=open(OUT / "auto.console.log", "a", encoding="utf-8"),  # noqa: SIM115
        stderr=subprocess.STDOUT,
        stdin=subprocess.DEVNULL,
        cwd=str(ROOT),
        env={**os.environ, "PYTHONIOENCODING": "utf-8"},
        creationflags=flags,
        close_fds=True,
    )
    print(f"Started. Log: {OUT / 'auto.log'}")


def cmd_install(args) -> None:
    """Has Windows keep the watcher running while you are signed in.

    A sign-in task needs administrator rights, so Task Scheduler runs
    ``start`` every 15 minutes instead: it starts the watcher when it is not
    running (after sign-in, or if it stopped) and does nothing otherwise.
    """
    pythonw = Path(sys.executable).with_name("pythonw.exe")
    exe = pythonw if pythonw.exists() else Path(sys.executable)
    command = f'"{exe}" "{HERE / "marks.py"}" start'
    subprocess.run(
        ["schtasks", "/Create", "/F", "/TN", TASK, "/SC", "MINUTE", "/MO", "15", "/RL", "LIMITED", "/TR", command],
        check=True,
    )
    print(f"Windows keeps the watcher running while you are signed in ({TASK!r} in Task Scheduler).")
    cmd_start(args)


def cmd_uninstall(args) -> None:
    subprocess.run(["schtasks", "/Delete", "/F", "/TN", TASK], check=False)
    print("Windows no longer starts it. A watcher running now keeps running until you sign out.")


def cmd_status(args) -> None:
    import auto

    lock = auto.single_instance()
    print("Watcher: " + ("not running" if lock else "running"))
    if lock:
        lock.close()
    state = auto.load_state()
    rows = sorted(state["videos"].values(), key=lambda r: (r.get("status") != "live", r["sku"]))
    for row in rows[:40]:
        print(f"  {row.get('status', '?'):9} {row['sku']:18} {row['video']}  {row.get('matches', '')}")
    log_path = OUT / "auto.log"
    if log_path.exists():
        print("Last log lines:")
        for line in log_path.read_text(encoding="utf-8").splitlines()[-8:]:
            print("  " + line)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    vod = commands.add_parser("vod", help="index finished streams")
    vod.add_argument("sku")
    vod.add_argument("--video", action="append", help="YouTube video id (repeatable)")
    vod.add_argument("--keep-video", action="store_true", help="keep the downloaded video")
    vod.add_argument("--publish", action="store_true")
    vod.set_defaults(run=cmd_vod)
    live = commands.add_parser("live", help="follow a live stream")
    live.add_argument("sku")
    live.add_argument("--video", action="append")
    live.add_argument("--publish", action="store_true")
    live.set_defaults(run=cmd_live)
    more = commands.add_parser("results", help="complete the score breakdowns of streams already read")
    more.add_argument("sku")
    more.add_argument("--video", action="append")
    more.add_argument("--publish", action="store_true")
    more.set_defaults(run=cmd_results)
    pub = commands.add_parser("publish", help="publish saved results")
    pub.add_argument("sku")
    pub.set_defaults(run=cmd_publish)
    for name, run, text in (
        ("auto", cmd_auto, "find and index event streams by itself (runs until stopped)"),
        ("start", cmd_start, "start the watcher in the background"),
        ("install", cmd_install, "keep the watcher running whenever you are signed in to Windows"),
        ("uninstall", cmd_uninstall, "stop Windows starting it"),
        ("status", cmd_status, "what the watcher is doing"),
    ):
        commands.add_parser(name, help=text).set_defaults(run=run)
    args = parser.parse_args()
    args.run(args)


if __name__ == "__main__":
    main()
