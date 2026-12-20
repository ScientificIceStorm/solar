"""Finds where every match of a VEX event starts in its YouTube livestreams.

Runs on a PC (YouTube does not serve video to cloud servers). It reads the
Tournament Manager overlay with OCR and saves, per match, the second of the
stream where autonomous begins. Only timestamps are saved and published.

    python tools/stream_marks/marks.py vod RE-V5RC-26-4212
    python tools/stream_marks/marks.py vod RE-V5RC-26-4212 --video aPlgfR1hr7M
    python tools/stream_marks/marks.py live RE-V5RC-26-4597 --video <id>
    python tools/stream_marks/marks.py publish RE-V5RC-26-4212

Results go to tools/stream_marks/out/<sku>.json. ``publish`` (and ``--publish``
on the other commands) sends them to skyloft.tech, which needs the
STREAM_MARKS_TOKEN environment variable.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

import core  # noqa: E402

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
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            if error.code != 429 or attempt == 3:
                raise
            time.sleep(5 * (attempt + 1))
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


_VIDEO_ID = re.compile(
    r"(?:youtube(?:-nocookie)?\.com/(?:watch\?(?:.*&)?v=|live/|embed/|shorts/)|youtu\.be/)([A-Za-z0-9_-]{11})"
)


def webcast_videos(sku: str) -> list[str]:
    """YouTube video ids the event lists as its webcasts."""
    urls: list[str] = []
    try:
        request = urllib.request.Request(
            f"{SITE}/api/event-information?sku={urllib.parse.quote(sku)}", headers={"User-Agent": UA}
        )
        with urllib.request.urlopen(request, timeout=30) as response:
            urls += json.load(response).get("webcasts", [])
    except Exception:  # noqa: BLE001
        pass
    if not urls:
        request = urllib.request.Request(f"https://www.vrchq.app/event/{sku}", headers={"User-Agent": "curl/8.0"})
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                urls += re.findall(r"https?://[^\"'<> ]+", response.read().decode("utf-8", "replace"))
        except Exception:  # noqa: BLE001
            pass
    ids: list[str] = []
    for url in urls:
        found = _VIDEO_ID.search(url)
        if found and found[1] not in ids:
            ids.append(found[1])
    return ids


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


def report(result: dict, schedule: list[core.ScheduledMatch]) -> None:
    rows = result["matches"]
    verified = sum(1 for r in rows.values() if r["verified"])
    estimated = len(rows) - verified
    played = sum(1 for m in schedule if m.started is not None)
    log(f"{verified} verified, {estimated} estimated, of {played} played matches ({len(schedule)} scheduled).")


# --- Finished streams ------------------------------------------------------


def ocr_cache(video_id: str) -> Path:
    return CACHE / f"{video_id}.ocr.jsonl"


def read_ocr_cache(video_id: str) -> list[tuple[float, list[str]]]:
    path = ocr_cache(video_id)
    if not path.exists():
        return []
    rows = []
    for line in path.read_text(encoding="utf-8").splitlines():
        try:
            row = json.loads(line)
        except json.JSONDecodeError:
            continue  # a line cut short by a stop
        rows.append((row["t"], row["texts"]))
    return rows


def index_video(video_id: str, event: dict, schedule, result: dict, keep_video: bool) -> None:
    import video

    info = video.video_info(video_id)
    live = info.get("live_status")
    if live in ("is_live", "is_upcoming"):
        log(f"{video_id} is {live.replace('_', ' ')}: use the live command.")
        return
    start = info.get("release_timestamp") or info.get("timestamp")
    duration = float(info.get("duration") or 0)
    log(f"{video_id}: {info.get('title')!r}, {duration / 3600:.1f} h")
    result["videos"][video_id] = {
        "title": info.get("title"),
        "broadcastStart": start,
        "duration": duration,
        "live": False,
    }

    rows = read_ocr_cache(video_id)
    done_until = rows[-1][0] if rows else -1.0
    if done_until < duration - 2 * SAMPLE_SECONDS:
        path = video.download(video_id, CACHE / "video")
        reader = video.Reader()
        CACHE.mkdir(parents=True, exist_ok=True)
        began = time.time()
        with ocr_cache(video_id).open("a", encoding="utf-8") as handle:

            def save(t: float, texts: list[str]) -> None:
                handle.write(json.dumps({"t": round(t, 3), "texts": texts}) + "\n")
                handle.flush()
                if int(t) % 300 < SAMPLE_SECONDS:
                    rate = (t - max(done_until, 0)) / max(time.time() - began, 1e-6)
                    log(f"  {t / 3600:.2f} h of {duration / 3600:.2f} h ({rate:.0f}x)")

            video.ocr_video(path, SAMPLE_SECONDS, reader, start=done_until + 0.5, on_frame=save)
        rows = read_ocr_cache(video_id)
        if not keep_video:
            path.unlink(missing_ok=True)

    samples = [core.read_sample(t, texts) for t, texts in rows]
    marks = core.mark_matches(samples, schedule, broadcast_start=start, duration=duration)
    merge_marks(result, event, video_id, marks)


def cmd_vod(args) -> None:
    event, schedule = load_event(args.sku)
    videos = args.video or webcast_videos(args.sku)
    if not videos:
        raise SystemExit(f"{args.sku} lists no YouTube webcast. Pass --video <id>.")
    result = load_result(args.sku)
    for video_id in videos:
        index_video(video_id, event, schedule, result, args.keep_video)
        save_result(result)
    report(result, schedule)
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
    start = info.get("release_timestamp") or info.get("timestamp")
    log(f"Following {video_id}: {info.get('title')!r}")
    playlist = video.LivePlaylist(info)
    reader = video.Reader()
    result = load_result(args.sku)
    result["videos"][video_id] = {"title": info.get("title"), "broadcastStart": start, "live": True}
    CACHE.mkdir(parents=True, exist_ok=True)
    cache = ocr_cache(video_id + ".live")
    seen: set[int] = set()
    last_sample = -1e9
    last_marks: dict = {}
    last_refresh = time.time()
    last_publish = 0.0
    misses = 0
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
            for sq, url in segments:
                if sq in seen:
                    continue
                seen.add(sq)
                at = sq * playlist.duration
                if at - last_sample < SAMPLE_SECONDS - 0.5:
                    continue
                try:
                    grabbed = playlist.frame(url)
                except Exception as error:  # noqa: BLE001
                    log(f"  segment {sq}: {error}")
                    continue
                if grabbed is None:
                    continue
                offset, rgb = grabbed
                t = at + offset
                last_sample = t
                texts = reader.texts(rgb)
                handle.write(json.dumps({"t": round(t, 3), "sq": sq, "texts": texts}) + "\n")
                handle.flush()
            rows = read_ocr_cache(video_id + ".live")
            samples = [core.read_sample(t, texts) for t, texts in rows]
            marks = core.mark_matches(samples, schedule, broadcast_start=start)
            new = {k: v for k, v in marks.items() if last_marks.get(k) != v}
            if new:
                by_id = {m.id: m for m in schedule}
                for match_id, mark in sorted(new.items(), key=lambda kv: kv[1].t):
                    tag = "verified" if mark.verified else "estimate"
                    log(f"  {by_id[match_id].key} at {mark.t // 3600}:{mark.t // 60 % 60:02}:{mark.t % 60:02} ({tag})")
                merge_marks(result, event, video_id, marks)
                result["videos"][video_id]["indexedUntil"] = round(last_sample)
                save_result(result)
                last_marks = dict(marks)
                if args.publish and time.time() - last_publish > 60:
                    try:
                        publish(result)
                        last_publish = time.time()
                    except Exception as error:  # noqa: BLE001
                        log(f"  publish failed: {error}")
            time.sleep(max(2.0, playlist.duration))

    # The finished video is the record: index all of it, which also checks
    # every mark made live. YouTube takes a while to process a long stream.
    for _ in range(36):
        try:
            info = video.video_info(video_id)
        except Exception:  # noqa: BLE001
            info = {}
        if info.get("live_status") == "was_live" and info.get("duration"):
            index_video(video_id, event, schedule, result, keep_video=False)
            save_result(result)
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
    pub = commands.add_parser("publish", help="publish saved results")
    pub.add_argument("sku")
    pub.set_defaults(run=cmd_publish)
    args = parser.parse_args()
    args.run(args)


if __name__ == "__main__":
    main()
