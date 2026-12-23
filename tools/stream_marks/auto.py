"""Runs the stream indexer by itself during VEX events.

Every minute it looks at the season's events that are on now (or ended in
the last three days), finds their YouTube streams and

* follows each live stream (``marks.py live``), which also indexes the
  finished video when the stream ends, and
* indexes finished streams (``marks.py vod``), one at a time,

publishing to skyloft.tech as it goes. Streams are found from the links the
event posts, the channels those links point to, and a YouTube search for the
event's name. A video from search that turns out to be another event's gets
no marks: a match is only marked when the stream shows its teams.

Started by ``marks.py start`` (Windows runs that at sign-in once
``marks.py install`` has set it up). Its log is out/auto.log.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).parent
OUT = HERE / "out"
LOGS = OUT / "logs"
STATE = OUT / "auto-state.json"
CACHE_DIR = Path(os.environ.get("STREAM_MARKS_CACHE", HERE / "cache"))
SITE = os.environ.get("STREAM_MARKS_SITE", "https://skyloft.tech")
UA = "SolarScout stream marks/1.0"

HOUR = 3600.0
DAY = 24 * HOUR
MAX_LIVE = 10  # streams followed at once
MAX_VOD = 3  # finished streams indexed at once
SEARCH_THREADS = 2  # events searched at once (every lookup waits its turn anyway: video.youtube_turn)
SEARCH_BATCH = 4  # events searched per round, so today's are looked at again in between
SCOUT_EVERY = 30 * 60  # broad stream search while events run (every 3 hours otherwise)
SCOUT_PROBES = 10  # streams read per scout round
SEASON_EVERY = 2 * HOUR
SEASON_PROBES = 8  # past streams read per season round (while fewer than MAX_VOD jobs run)
CHANNEL_FRESH = 15 * 60  # several events share a channel: its page is read once
STATUS_EVERY = 60  # seconds between status reports when nothing changes
ACTIVE_SEARCH_EVERY = 20 * 60
RECENT_SEARCH_EVERY = 12 * HOUR
LEAGUE_SEARCH_EVERY = 6 * HOUR
LEAGUE_DAYS = 4  # longer events are leagues: a meet every week or so
BACKFILL_DAYS = 3
MIN_DURATION = 40 * 60  # shorter videos are not a day of matches
BACKFILL_BATCH = 3  # past events searched per round while there is room
BACKFILL_RETRY = 7 * DAY  # a past event's streams are searched again after a week


# --- Pure helpers (tested in test_auto.py) -----------------------------------


def parse_time(text: str | None) -> float | None:
    if not text:
        return None
    try:
        return datetime.fromisoformat(text.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def event_window(event: dict) -> tuple[float, float] | None:
    """When an event can be streaming: its first day's start (in any time
    zone) to the end of its last day (in any time zone)."""
    start, end = parse_time(event.get("start")), parse_time(event.get("end"))
    if start is None:
        return None
    end = end if end is not None and end >= start else start
    return start - 14 * HOUR, end + 38 * HOUR


def phase(event: dict, now: float) -> str | None:
    """"active" while it can be live, "recent" for a few days after, "league"
    during a league's months of meets, else None."""
    window = event_window(event)
    if window is None:
        return None
    begin, end = window
    if end - begin > (LEAGUE_DAYS + 2) * DAY:
        return "league" if begin <= now <= end + BACKFILL_DAYS * DAY else None
    if begin <= now <= end:
        return "active"
    if end < now <= end + BACKFILL_DAYS * DAY:
        return "recent"
    return None


_STOP = set(
    """vex v5 v5rc vrc robotics robotic competition override push back the of at and in a an for
    event tournament blended ms hs middle high school schools build day in person inperson with
    standard judging remote engineering notebooks notebook interviews interview signature
    qualifier qualifying presented by only teams team division divisions 2025 2026 2027 vexu
    league ranking scrimmage""".split()
)


def words(text: str) -> list[str]:
    """The distinctive words of an event or video title, in order."""
    text = text.lower().replace("™", " ").replace("®", " ")
    out = []
    for word in re.findall(r"[a-z0-9]+", text):
        if word not in _STOP and len(word) > 1 and word not in out:
            out.append(word)
    return out


def event_words(name: str) -> list[str]:
    # "Name: Override @ Venue (Region)": the part before @ names the event.
    return words(name.split("@")[0])[:7]


def title_matches(title: str, key: list[str]) -> bool:
    """Whether a video title names the event (most of its distinctive words)."""
    if not key:
        return False
    found = len(set(words(title)) & set(key))
    return found >= max(1, -(-len(key) * 6 // 10))  # at least 60%, rounded up


_VIDEO = re.compile(
    r"(?:youtube(?:-nocookie)?\.com/(?:watch\?(?:.*&)?v=|live/|embed/|shorts/|v/)|youtu\.be/)([A-Za-z0-9_-]{11})"
)
_CHANNEL = re.compile(
    r"^https?://(?:www\.|m\.)?youtube\.com/((?:@[\w.\-%]+)|(?:channel/UC[\w-]{22})|(?:c/[\w.\-%]+)|(?:user/[\w.\-%]+)|(?:[\w\-]{3,}))(?:/(?:streams|live|videos|featured|about))?/?(?:[?#].*)?$"
)
_NOT_CHANNELS = {"watch", "results", "playlist", "embed", "shorts", "live", "feed", "redirect", "hashtag"}


def classify_links(urls: list[str]) -> tuple[list[str], list[str]]:
    """YouTube video ids and channel addresses among [urls]."""
    videos: list[str] = []
    channels: list[str] = []
    for url in urls:
        url = url.strip().rstrip(".,)")
        found = _VIDEO.search(url)
        if found:
            if found[1] not in videos:
                videos.append(found[1])
            continue
        channel = _CHANNEL.match(url)
        if channel and channel[1].split("/")[0].lower() not in _NOT_CHANNELS:
            address = "https://www.youtube.com/" + channel[1]
            if address not in channels:
                channels.append(address)
    return videos, channels


def search_window(event: dict, now: float) -> tuple[float, float] | None:
    """When the streams worth indexing were made: the event's days, or for a
    league the last few days (one meet)."""
    kind = phase(event, now)
    if kind == "league":
        return now - BACKFILL_DAYS * DAY, now
    return event_window(event) if kind else None


def day_distance(event: dict, when: float) -> float:
    """Seconds from [when] to the event's days (0 during them). A stream
    two events both claim belongs to the nearer one."""
    start = parse_time(event.get("start"))
    if start is None:
        return float("inf")
    end = parse_time(event.get("end")) or start
    end = max(end, start) + DAY
    return 0.0 if start <= when <= end else min(abs(when - start), abs(when - end))


def backfill_order(events: list[dict], now: float, searched: dict[str, float]) -> list[dict]:
    """Past events of the season still to search for streams: Signature
    events first, then events that posted a stream link, then newest first.
    Leagues are left out (their meets are searched while they run)."""
    out = []
    for event in events:
        window = event_window(event)
        if not event.get("sku") or window is None or window[1] >= now or phase(event, now) is not None:
            continue
        if window[1] - window[0] > (LEAGUE_DAYS + 2) * DAY:
            continue
        if now - searched.get(event["sku"], 0) < BACKFILL_RETRY:
            continue
        out.append(event)
    return sorted(out, key=lambda e: (
        "signature" not in (e.get("name") or "").lower(),
        not e.get("livestreamLink"),
        -(parse_time(e.get("start")) or 0),
    ))


def settled(info: dict) -> bool:
    """Whether a video's details can't change any more (a finished stream,
    an ordinary upload, or one that can't be watched), so they are kept and
    YouTube is never asked again."""
    if info.get("unavailable"):
        return True
    return info.get("live_status") in ("was_live", "not_live") and bool(info.get("duration"))


def too_short(entry: dict) -> bool:
    """Whether a listing already shows a video is too short for a day of
    matches, with no need to look it up."""
    if entry.get("live_status") in ("is_live", "is_upcoming", "post_live"):
        return False
    return 0 < (entry.get("duration") or 0) < MIN_DURATION


def unwatchable(error: object) -> bool:
    """Private, removed, members-only and age-restricted videos stay so."""
    text = str(error).lower()
    return "try again later" not in text and any(
        word in text for word in ("unavailable", "private", "members", "removed", "confirm your age"))


def worth_indexing(info: dict, window: tuple[float, float]) -> bool:
    """A finished stream from the event's days that is long enough to hold matches."""
    if info.get("live_status") in ("is_live", "is_upcoming"):
        return False
    when = info.get("release_timestamp") or info.get("timestamp")
    if when is None or not window[0] - DAY <= when <= window[1] + DAY:
        return False
    return (info.get("duration") or 0) >= MIN_DURATION


# --- Logging and state ---------------------------------------------------------


def log(*parts) -> None:
    line = f"{datetime.now().strftime('%Y-%m-%d %H:%M:%S')} " + " ".join(str(p) for p in parts)
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / "auto.log"
    if path.exists() and path.stat().st_size > 5_000_000:
        path.replace(OUT / "auto.old.log")
    with path.open("a", encoding="utf-8") as handle:
        handle.write(line + "\n")
    try:
        print(line, flush=True)
    except Exception:  # noqa: BLE001  (no console)
        pass


def load_state() -> dict:
    try:
        state = json.loads(STATE.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        state = {}
    state.setdefault("videos", {})
    state.setdefault("events", {})
    return state


def save_state(state: dict) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    tmp = STATE.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, indent=1, sort_keys=True), encoding="utf-8")
    tmp.replace(STATE)


# --- Finding events and streams ------------------------------------------------


def _get_json(url: str, timeout: float = 30):
    request = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.load(response)


def season_events() -> list[dict]:
    seasons = _get_json(f"{SITE}/api/seasons")["seasons"]
    season = max(s["id"] for s in seasons)
    return _get_json(f"{SITE}/api/events?seasonId={season}")


def posted_links(event: dict) -> list[str]:
    """Stream links the event posted, from every place that lists them."""
    import marks

    urls: list[str] = []
    if event.get("livestreamLink"):
        urls.append(event["livestreamLink"])
    try:
        found = marks._robotevents("/events", {"sku[]": event["sku"]})["data"]
        if found and found[0].get("livestream_link"):
            urls.append(found[0]["livestream_link"])
    except Exception:  # noqa: BLE001
        pass
    for url in (
        f"{SITE}/api/event?sku={urllib.parse.quote(event['sku'])}&information=1",
        f"https://www.vrchq.app/event/{urllib.parse.quote(event['sku'])}",
    ):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "curl/8.0"})
            with urllib.request.urlopen(request, timeout=30) as response:
                text = response.read().decode("utf-8", "replace")
        except Exception:  # noqa: BLE001
            continue
        if text.lstrip().startswith("{"):
            try:
                urls += json.loads(text).get("webcasts") or []
            except json.JSONDecodeError:
                pass
        else:
            urls += re.findall(r"https?://(?:www\.|m\.)?(?:youtube\.com|youtu\.be)/[^\"'<>\s]+", text)
    return urls


_pages: dict[tuple[str, int], tuple[float, list[dict]]] = {}


def _flat(url: str, limit: int) -> list[dict]:
    """The videos a channel page or search lists. Raises YouTubePaused when
    YouTube is turning this PC away, so nothing counts as searched."""
    import yt_dlp

    import video

    cached = _pages.get((url, limit))
    if cached and time.time() - cached[0] < CHANNEL_FRESH:
        return cached[1]
    video.youtube_turn()
    options = {**video.YTDLP_BASE, "extract_flat": True, "playlistend": limit}
    try:
        with yt_dlp.YoutubeDL(options) as ydl:
            info = ydl.extract_info(url, download=False)
    except Exception as error:  # noqa: BLE001
        if video.note_youtube_error(error):
            raise video.YouTubePaused("YouTube lookups are paused (bot check)") from error
        return []
    rows = [e for e in (info or {}).get("entries") or [] if e and len(e.get("id") or "") == 11]
    _pages[(url, limit)] = (time.time(), rows)
    return rows


def discover(event: dict, active: bool) -> dict[str, str]:
    """Candidate video ids for an event and where each was found."""
    found: dict[str, str] = {}
    videos, channels = classify_links(posted_links(event))
    for video_id in videos:
        found.setdefault(video_id, "posted")
    for channel in channels[:3]:
        # Lists the stream that is on now first, so /live isn't needed too.
        for entry in _flat(channel + "/streams", 12):
            if not too_short(entry):
                found.setdefault(entry["id"], "channel")
    key = event_words(event["name"])
    if key:
        query = urllib.parse.quote_plus(" ".join(key) + " vex")
        searches = [f"ytsearch10:{' '.join(key)} vex"]
        if active:
            # YouTube's "Live" filter.
            searches.append(f"https://www.youtube.com/results?search_query={query}&sp=EgJAAQ%253D%253D")
        for search in searches:
            for entry in _flat(search, 10):
                if title_matches(entry.get("title") or "", key) and not too_short(entry):
                    found.setdefault(entry["id"], "search")
    return found


# --- Workers -------------------------------------------------------------------


def progress(sku: str, video_id: str) -> str:
    """How far an indexing job is, from its log: "42%", or "downloading"."""
    try:
        with open(LOGS / f"{sku}-{video_id}.log", "rb") as handle:
            handle.seek(0, 2)
            handle.seek(max(0, handle.tell() - 4096))
            tail = handle.read().decode("utf-8", "replace")
    except OSError:
        return ""
    found = re.findall(r"(\d+\.\d+) h of (\d+\.\d+) h", tail)
    if found and tail.rfind(" h of ") > tail.rfind("Waiting for GPU"):
        done, total = map(float, found[-1])
        return f"reading, {min(99, round(100 * done / max(total, 0.01)))}%"
    if "Waiting for GPU" in tail:
        return "downloaded, waiting for the GPU"
    return "downloading"


def video_busy(video_id: str) -> bool:
    """Whether a job (of this watcher or an earlier one) holds the video."""
    from marks import CACHE

    path = CACHE / f"{video_id}.busy"
    if not path.exists():
        return False
    lock = file_lock(path)
    if lock is None:
        return True
    lock.close()
    return False


def blocked(sku: str, video_id: str) -> bool:
    """Whether a job ended on YouTube's bot check (or its pause)."""
    try:
        with open(LOGS / f"{sku}-{video_id}.log", "rb") as handle:
            handle.seek(0, 2)
            handle.seek(max(0, handle.tell() - 3000))
            tail = handle.read().decode("utf-8", "replace").lower()
    except OSError:
        return False
    import video

    return video.refused(tail)


def _python() -> str:
    exe = Path(sys.executable)
    console = exe.with_name("python.exe")
    return str(console if exe.name.lower() == "pythonw.exe" and console.exists() else exe)


def spawn(args: list[str], name: str) -> subprocess.Popen:
    LOGS.mkdir(parents=True, exist_ok=True)
    handle = open(LOGS / f"{name}.log", "a", encoding="utf-8")  # noqa: SIM115
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "BELOW_NORMAL_PRIORITY_CLASS", 0)
    return subprocess.Popen(
        [_python(), str(HERE / "marks.py"), *args, "--publish"],
        stdout=handle,
        stderr=subprocess.STDOUT,
        cwd=str(HERE.parent.parent),
        env=env,
        creationflags=flags,
    )


def marks_in(sku: str, video_id: str) -> int:
    try:
        result = json.loads((OUT / f"{sku}.json").read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return 0
    return sum(1 for row in result.get("matches", {}).values() if row.get("video") == video_id and row.get("verified"))


def keep_awake(on: bool) -> None:
    """Stops Windows sleeping while a live stream is being followed."""
    if os.name != "nt":
        return
    import ctypes

    es_continuous, es_system_required = 0x80000000, 0x00000001
    flags = es_continuous | (es_system_required if on else 0)
    ctypes.windll.kernel32.SetThreadExecutionState(flags)


# --- The loop ------------------------------------------------------------------


class Watcher:
    """State is kept per (event, video): one stream can show two events (a
    middle and a high school event in one hall), and a video that is not
    one event's can still be the other's."""

    def __init__(self) -> None:
        self.state = load_state()
        self.live: dict[str, subprocess.Popen] = {}  # state key -> process
        self.vods: dict[str, subprocess.Popen] = {}  # state key -> process
        self.events: list[dict] = []
        self.events_at = 0.0
        self.infos: dict[str, tuple[float, dict]] = {}
        self.backfill_left = 0
        self.scout = None
        self.scout_thread = None
        self.scouted = __import__("queue").Queue()  # results from the scout thread
        self.scout_added = 0
        self.scouted_at = 0.0
        self.season_at = 0.0
        self.season_mode = False
        self.channels: set[str] = set(self.state.get("channels", []))
        self.channel_of: dict[str, str] = self.state.setdefault("channelOf", {})
        self.checking: dict[str, str] = {}  # video id -> title, being read by the scout
        self.status_sent: tuple[float, str] = (0.0, "")
        self.last_search = 0.0
        self.state.setdefault("probed", {})
        self.state.setdefault("facts", {})  # video id -> details that can't change any more
        # Jobs a stopped watcher left running carry on: watch them until they
        # end (their video's lock is free); the rest are queued again.
        self.adopted: dict[str, bool] = {}  # state key -> was live
        for key, row in self.state["videos"].items():
            if row.get("status") in ("indexing", "live", "queued"):
                if video_busy(row["video"]):
                    was_live = row["status"] == "live" or (CACHE_DIR / f"{row['video']}.live.ocr.jsonl").exists()
                    self.adopted[key] = was_live
                    row["status"] = "live" if was_live else "indexing"
                else:
                    row["status"] = "queued"

    @staticmethod
    def key(sku: str, video_id: str) -> str:
        return f"{sku} {video_id}"

    def info(self, video_id: str, fresh: float) -> dict | None:
        import video

        kept = self.state["facts"].get(video_id)
        if kept:
            return kept
        cached = self.infos.get(video_id)
        if cached and time.time() - cached[0] < fresh:
            return cached[1]
        try:
            info = video.video_info(video_id)
        except video.YouTubePaused:
            return None
        except Exception as error:  # noqa: BLE001
            if video.refused(error) or not unwatchable(error):
                return None
            info = {"unavailable": True}
        slim = {k: info.get(k) for k in ("live_status", "release_timestamp", "timestamp", "duration", "title", "unavailable")}
        self.infos[video_id] = (time.time(), slim)
        if settled(slim):
            self.state["facts"][video_id] = {k: v for k, v in slim.items() if v is not None}
        if info.get("channel_url"):
            self.channel_of.setdefault(video_id, info["channel_url"])
        return slim

    def refresh_events(self) -> None:
        if time.time() - self.events_at < HOUR and self.events:
            return
        try:
            self.events = season_events()
            self.events_at = time.time()
        except Exception as error:  # noqa: BLE001
            log(f"Event list unavailable: {error}")

    def search(self) -> None:
        from concurrent.futures import ThreadPoolExecutor, as_completed

        import video

        now = time.time()
        due = []
        for event in self.events:
            kind = phase(event, now)
            if kind is None or not event.get("sku"):
                continue
            seen = self.state["events"].setdefault(event["sku"], {})
            every = {"active": ACTIVE_SEARCH_EVERY, "league": LEAGUE_SEARCH_EVERY}.get(kind, RECENT_SEARCH_EVERY)
            if now - seen.get("searched", 0) >= every:
                due.append((event, kind))
        if not due:
            return
        # Today's events first, a few at a time.
        due.sort(key=lambda item: ("active", "league", "recent").index(item[1]))
        due = due[:SEARCH_BATCH]
        with ThreadPoolExecutor(SEARCH_THREADS) as pool:
            jobs = {pool.submit(discover, event, kind != "recent"): event for event, kind in due}
            for job in as_completed(jobs):
                event = jobs[job]
                try:
                    found = job.result()
                except Exception as error:  # noqa: BLE001
                    if isinstance(error, video.YouTubePaused):
                        continue  # not searched: its turn comes after the pause
                    log(f"{event['sku']}: search failed: {error}")
                    found = {}
                self.state["events"][event["sku"]]["searched"] = now
                for video_id, source in found.items():
                    self.consider(event, video_id, source)
                self.run_workers()  # keep jobs moving while the sweep runs
        self.last_search = time.time()
        save_state(self.state)

    def consider(self, event: dict, video_id: str, source: str, window=None) -> bool:
        """Queues [video_id] for [event] if it is a stream worth reading."""
        sku = event["sku"]
        key = self.key(sku, video_id)
        row = self.state["videos"].get(key)
        if row and row.get("status") != "waiting":
            return False
        info = self.info(video_id, 15 * 60)
        if info is None or info.get("unavailable"):
            return False
        status = info.get("live_status")
        window = window or search_window(event, time.time())
        if window is None:
            return False
        if status in ("is_live", "is_upcoming") and phase(event, time.time()) not in ("active", "league"):
            return False  # a live stream is today's event's, not one that has ended
        if status in ("is_live", "is_upcoming") or worth_indexing(info, window):
            log(f"{sku}: found {video_id} ({source}, {status}): {info.get('title')!r}")
            self.state["videos"][key] = {"sku": sku, "video": video_id, "source": source, "status": "queued",
                                         "title": info.get("title") or ""}
            return True
        return False

    def backfill(self) -> None:
        """Searches past events of the season for streams while the watcher
        has room: this week's events always come first."""
        from concurrent.futures import ThreadPoolExecutor, as_completed

        import video

        if not self.idle():
            return
        now = time.time()
        searched = {sku: row.get("backfilled", 0) for sku, row in self.state["events"].items()}
        todo = backfill_order(self.events, now, searched)
        self.backfill_left = len(todo)
        if not todo:
            return
        batch = todo[:BACKFILL_BATCH]
        added = 0
        with ThreadPoolExecutor(SEARCH_THREADS) as pool:
            jobs = {pool.submit(discover, event, False): event for event in batch}
            for job in as_completed(jobs):
                event = jobs[job]
                try:
                    found = job.result()
                except Exception as error:  # noqa: BLE001
                    if isinstance(error, video.YouTubePaused):
                        continue  # not searched: its turn comes after the pause
                    log(f"{event['sku']}: backfill search failed: {error}")
                    found = {}
                self.state["events"].setdefault(event["sku"], {})["backfilled"] = time.time()
                for video_id, source in found.items():
                    added += self.consider(event, video_id, "past " + source, window=event_window(event))
                self.run_workers()
        self.backfill_left = len(todo) - len(batch)
        log(f"Backfill: searched {len(batch)} past events, queued {added}; {self.backfill_left} left to search.")
        save_state(self.state)

    def scout_round(self) -> None:
        """Starts a broad search for streams whose titles never name their
        event. It runs on its own thread: reading dozens of streams takes
        minutes, and jobs and status reports must not wait for it."""
        import threading

        self.take_scouted()
        if self.scout_thread is not None and self.scout_thread.is_alive():
            return
        now = time.time()
        events = [e for e in self.events if e.get("sku") and e.get("id") and phase(e, now)]
        active = any(phase(e, now) == "active" for e in events)
        known = {row["video"] for row in self.state["videos"].values()}
        probed = dict(self.state["probed"])
        if events and now - self.scouted_at >= (SCOUT_EVERY if active else 3 * HOUR):
            self.scouted_at = now
            target, args = self._scout, (events, known, probed)
        elif self.idle() and now - self.season_at >= SEASON_EVERY:
            self.season_at = now
            done = [row["video"] for row in self.state["videos"].values() if row.get("status") == "done"]
            target, args = self._season, (known, probed, done)
        else:
            return
        self.scout_thread = threading.Thread(target=target, args=args, daemon=True, name="scout")
        self.scout_thread.start()

    def idle(self) -> bool:
        """Whether fewer than MAX_VOD finished streams are waiting or indexing."""
        waiting = sum(1 for row in self.state["videos"].values() if row.get("status") == "queued")
        return waiting + len(self.vods) < MAX_VOD

    def _season(self, known: set[str], probed: dict, done: list[str]) -> None:
        """Finds past streams of the season: channels that have streamed an
        event, and broad searches. A stream is read only when an event was
        held the day it was streamed, and kept for the events whose teams
        it shows."""
        import marks
        import scout
        import video

        try:
            if self.scout is None:
                self.scout = scout.Scout(marks._robotevents, video.Reader)
            for video_id in [v for v in done if v not in self.channel_of][:SEASON_PROBES]:
                if not video.youtube_paused():
                    try:
                        info = video.video_info(video_id)
                        self.scouted.put(("channel", video_id, info.get("channel_url") or ""))
                    except Exception:  # noqa: BLE001
                        pass
            channels = sorted({*self.channels, *(c for c in self.channel_of.values() if c)})
            streams, _ = scout.season_streams(_flat, channels)
            fresh = [vid for vid in streams if vid not in known and vid not in probed][:SEASON_PROBES]
            season = [
                (e, w) for e in self.events
                if e.get("sku") and e.get("id") and (w := event_window(e)) and w[1] - w[0] <= (LEAGUE_DAYS + 2) * DAY
            ]

            def events_for(info: dict) -> list[dict]:
                when = info.get("release_timestamp") or info.get("timestamp")
                if (info.get("live_status") in ("is_live", "is_upcoming") or not when
                        or (info.get("duration") or 0) < MIN_DURATION):
                    return []
                return [e for e, (begin, end) in season if begin - DAY <= when <= end + DAY]

            titles = {vid: streams[vid]["title"] for vid in fresh}
            for vid, found, readable in self.scout.probe_many(
                fresh, events_for, on_start=lambda v: self.checking.update({v: titles[v]}),
            ):
                self.checking.pop(vid, None)
                self.scouted.put(("probe", vid, found, readable))
                if found and streams[vid].get("channel"):
                    self.scouted.put(("channel", vid, streams[vid]["channel"]))
            self.scouted.put(("done", len(fresh), len(streams), list(self.scout.errors[-3:])))
            self.scout.errors.clear()
        except Exception as error:  # noqa: BLE001
            self.scouted.put(("done", 0, 0, [repr(error)]))
        finally:
            self.checking.clear()

    def _scout(self, events: list[dict], known: set[str], probed: dict) -> None:
        import marks
        import scout
        import video

        try:
            if self.scout is None:
                self.scout = scout.Scout(marks._robotevents, video.Reader)
            now = time.time()
            streams = scout.search_streams(_flat)
            fresh = [
                (vid, row) for vid, row in streams.items()
                if vid not in known and not (
                    vid in probed and (not row["live"] or now - probed[vid]["at"] < 20 * 60))
            ]
            fresh.sort(key=lambda item: not item[1]["live"])  # live streams first
            fresh = fresh[:SCOUT_PROBES]
            titles = {vid: row["title"] for vid, row in fresh}
            for vid, found, readable in self.scout.probe_many(
                [vid for vid, _ in fresh], events, on_start=lambda v: self.checking.update({v: titles[v]}),
            ):
                self.checking.pop(vid, None)
                self.scouted.put(("probe", vid, found, readable))
            self.scouted.put(("done", len(fresh), len(streams), list(self.scout.errors[-3:])))
            self.scout.errors.clear()
        except Exception as error:  # noqa: BLE001
            self.scouted.put(("done", 0, 0, [repr(error)]))
        finally:
            self.checking.clear()

    def take_scouted(self) -> None:
        """Queues the streams the scout matched to events (on this thread,
        which owns the state)."""
        import queue

        import scout

        by_sku = {e["sku"]: e for e in self.events if e.get("sku")}
        changed = False
        while True:
            try:
                item = self.scouted.get_nowait()
            except queue.Empty:
                break
            changed = True
            if item[0] == "channel":
                _, vid, channel = item
                self.channel_of[vid] = channel
                if channel:
                    self.channels.add(channel)
                    self.state["channels"] = sorted(self.channels)
                continue
            if item[0] == "probe":
                _, vid, found, readable = item
                if readable is None:
                    continue  # skipped for YouTube's bot check
                self.state["probed"][vid] = {"at": time.time(), "found": found, "readable": readable}
                self.state["scouted"] = self.state.get("scouted", 0) + 1
                for sku in scout.best_events(found):
                    if sku in by_sku:
                        event = by_sku[sku]
                        window = search_window(event, time.time()) or event_window(event)
                        self.scout_added += self.consider(event, vid, f"scout {found[sku]} teams", window=window)
            else:
                _, read, results, problems = item
                log(f"Scout: read {read} streams from {results} search results, queued {self.scout_added}.")
                for problem in problems:
                    log(f"  scout could not read {problem}")
                self.scout_added = 0
        if changed:
            save_state(self.state)

    def finish(self, key: str, process: subprocess.Popen, was_live: bool) -> None:
        row = self.state["videos"][key]
        count = marks_in(row["sku"], row["video"])
        info = (self.info(row["video"], 0) or {}) if was_live else {}
        if was_live and info.get("live_status") == "is_live":
            # The follower stopped while the stream goes on: start it again.
            row["tries"] = row.get("tries", 0) + 1
            row["status"] = "failed" if row["tries"] >= 5 else "queued"
        elif process.returncode == 3:
            row["status"] = "queued"  # an earlier watcher's job still runs; ask again later
        elif not count and blocked(row["sku"], row["video"]):
            row["status"] = "queued"  # YouTube's bot check, not the video: try again later
        elif count:
            row["status"] = "done"
        elif process.returncode == 0:
            row["status"] = "rejected"  # another event's video, or no overlay to read
        else:
            row["tries"] = row.get("tries", 0) + 1
            row["status"] = "failed" if row["tries"] >= 3 else "queued"
        row["matches"] = count
        verb = "stopped following" if was_live else "indexed"
        log(f"{row['sku']}: {verb} {row['video']}: {count} matches verified ({row['status']})")

    def run_workers(self) -> None:
        import video

        now = time.time()
        for key, was_live in list(self.adopted.items()):
            if not video_busy(self.state["videos"][key]["video"]):
                del self.adopted[key]
                row = self.state["videos"][key]
                ended = type("Ended", (), {"returncode": 0 if marks_in(row["sku"], row["video"]) else 1})()
                self.finish(key, ended, was_live)
        for key, process in list(self.live.items()):
            if process.poll() is not None:
                del self.live[key]
                self.finish(key, process, was_live=True)
        for key, process in list(self.vods.items()):
            if process.poll() is not None:
                del self.vods[key]
                self.finish(key, process, was_live=False)

        busy = {self.state["videos"][k]["video"] for k in (*self.live, *self.vods, *self.adopted)}
        if video.youtube_paused():
            keep_awake(bool(self.live))
            save_state(self.state)
            self.report()
            return  # no new jobs until YouTube's bot check passes
        for key, row in sorted(self.state["videos"].items()):
            if row.get("status") != "queued" or row["video"] in busy:
                continue
            if len(self.vods) >= MAX_VOD and (len(self.live) >= MAX_LIVE or row["video"] in self.state["facts"]):
                continue  # no room for it: nothing to ask YouTube yet
            info = self.info(row["video"], 5 * 60)
            if info is None:
                if video.youtube_paused():
                    break
                continue
            if info.get("unavailable"):
                row["status"] = "rejected"
                continue
            status = info.get("live_status")
            soon = (info.get("release_timestamp") or 0) - now < HOUR
            name = f"{row['sku']}-{row['video']}"
            if status == "is_live" or (status == "is_upcoming" and soon):
                by_sku = {e.get("sku"): e for e in self.events}
                event = by_sku.get(row["sku"])
                if event is not None and phase(event, now) not in ("active", "league"):
                    row["status"] = "rejected"  # live now, so it is another (running) event's
                    continue
                when = info.get("release_timestamp") or now
                rivals = [
                    by_sku[r["sku"]] for k, r in self.state["videos"].items()
                    if k != key and r["video"] == row["video"] and r.get("status") in ("queued", "live")
                    and r["sku"] in by_sku
                ]
                if event is not None and any(day_distance(r, when) < day_distance(event, when) for r in rivals):
                    row["status"] = "rejected"  # the stream is a nearer event's
                    continue
                if len(self.live) >= MAX_LIVE:
                    continue
                log(f"{row['sku']}: following {row['video']}: {info.get('title')!r}")
                self.live[key] = spawn(["live", row["sku"], "--video=" + row["video"]], name)
                row["status"] = "live"
                busy.add(row["video"])
            elif status not in ("is_live", "is_upcoming") and len(self.vods) < MAX_VOD:
                log(f"{row['sku']}: indexing {row['video']}: {info.get('title')!r}")
                self.vods[key] = spawn(["vod", row["sku"], "--video=" + row["video"]], name)
                row["status"] = "indexing"
                busy.add(row["video"])
        keep_awake(bool(self.live))
        save_state(self.state)
        self.report()

    def report(self, force: bool = False) -> None:
        """Tells skyloft.tech what the watcher is doing (skyloft.tech/streams)."""
        token = os.environ.get("STREAM_MARKS_TOKEN")
        if not token:
            return
        titles = {row["video"]: row.get("title") for row in self.state["videos"].values() if row.get("title")}

        def title(video_id: str) -> str:
            cached = self.infos.get(video_id)
            return (cached[1].get("title") if cached else None) or titles.get(video_id) or ""
        working = []
        for key in self.vods:
            row = self.state["videos"][key]
            working.append({"state": "indexing", "sku": row["sku"], "video": row["video"],
                            "title": title(row["video"]), "detail": progress(row["sku"], row["video"])})
        for key, was_live in self.adopted.items():
            row = self.state["videos"][key]
            working.append({"state": "live" if was_live else "indexing", "sku": row["sku"], "video": row["video"],
                            "title": title(row["video"]),
                            "detail": "following live" if was_live else progress(row["sku"], row["video"])})
        for key in self.live:
            row = self.state["videos"][key]
            working.append({"state": "live", "sku": row["sku"], "video": row["video"],
                            "title": title(row["video"]), "detail": "following live"})
        for video_id, name in list(self.checking.items()):
            working.append({"state": "checking", "video": video_id, "title": name,
                            "detail": "reading team numbers"})
        for row in self.state["videos"].values():
            if row.get("status") == "queued":
                working.append({"state": "queued", "sku": row["sku"], "video": row["video"],
                                "title": title(row["video"]), "detail": ""})
        now = time.time()
        last = max([self.last_search, self.scouted_at] +
                   [e.get("searched", 0) for e in self.state["events"].values()])
        body = {
            "working": working[:60],
            "events": sum(1 for e in self.events if phase(e, now)),
            "checked": self.state.get("scouted", 0),
            "pastLeft": self.backfill_left,
            "paused": round(__import__("video").youtube_paused()),
            "pastDone": sum(1 for row in self.state["events"].values() if row.get("backfilled")),
            "lastSearch": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(last)) if last else "",
        }
        text = json.dumps(body, sort_keys=True)
        sent_at, sent = self.status_sent
        if not force and (now - sent_at < 15 or (text == sent and now - sent_at < STATUS_EVERY)):
            return
        try:
            request = urllib.request.Request(
                f"{SITE}/api/stream-marks/status", data=text.encode(), method="POST",
                headers={"Authorization": "Bearer " + token, "Content-Type": "application/json", "User-Agent": UA},
            )
            urllib.request.urlopen(request, timeout=20).close()
            self.status_sent = (now, text)
        except Exception as error:  # noqa: BLE001
            log(f"Status report failed: {error}")

    def loop(self) -> None:
        import yt_dlp.version

        log(f"Stream marks watcher started (yt-dlp {yt_dlp.version.__version__}).")
        if not os.environ.get("STREAM_MARKS_TOKEN"):
            log("STREAM_MARKS_TOKEN is not set: marks are saved but not published.")
        while True:
            try:
                import video

                self.refresh_events()
                if not video.youtube_paused():
                    self.search()
                self.run_workers()
                if not video.youtube_paused():
                    self.scout_round()
                    self.run_workers()
                    self.backfill()
            except Exception as error:  # noqa: BLE001
                log(f"Watcher error: {error!r}")
            for _ in range(4):  # check on jobs (and report) every 15 s
                time.sleep(15)
                try:
                    self.take_scouted()
                    self.run_workers()
                except Exception as error:  # noqa: BLE001
                    log(f"Watcher error: {error!r}")


def user_environment(name: str) -> str | None:
    """A variable saved for the user (setx), which a process started before
    it was saved does not have."""
    if os.name != "nt":
        return None
    import winreg

    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment") as key:
            return winreg.QueryValueEx(key, name)[0]
    except OSError:
        return None


def single_instance():
    """A lock held for the life of the watcher; None when one is running."""
    OUT.mkdir(parents=True, exist_ok=True)
    return file_lock(OUT / "auto.lock")


def file_lock(path: Path):
    """An open file locked by this process (released when it exits), or
    None when another process holds it."""
    handle = open(path, "a+")  # noqa: SIM115
    try:
        if os.name == "nt":
            import msvcrt

            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        handle.close()
        return None
    return handle


def run() -> None:
    lock = single_instance()
    if lock is None:
        print("The watcher is already running.")
        return
    if not os.environ.get("STREAM_MARKS_TOKEN"):
        token = user_environment("STREAM_MARKS_TOKEN")
        if token:
            os.environ["STREAM_MARKS_TOKEN"] = token
    Watcher().loop()
