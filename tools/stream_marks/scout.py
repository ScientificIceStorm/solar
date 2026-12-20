"""Finds event livestreams whose titles never name the event.

Most event streams are titled "Robotics Livestream 12/19" or the channel's
name, so searching for an event's name misses them. The scout searches
YouTube broadly for VEX streams that are live now or from the last few days,
reads a handful of frames from each, and matches the team numbers on screen
against the teams registered at this week's events. A stream showing four or
more of one event's teams is queued for that event; indexing it then checks
every match against the overlay, so a wrong guess costs time, never a wrong
mark.
"""

from __future__ import annotations

import json
import re
import subprocess
import tempfile
import threading
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import core

# Broad searches, each with a YouTube filter: live now, uploaded today, or
# this week. (The filter codes are YouTube's own "sp" values.)
LIVE, TODAY, WEEK = "EgJAAQ%253D%253D", "EgIIAg%253D%253D", "EgIIAw%253D%253D"
SEARCHES = [
    ("vex robotics", LIVE), ("vex override", LIVE), ("robotics competition", LIVE),
    ("vex v5 tournament", TODAY), ("vex override", TODAY), ("vex signature event", TODAY),
    ("vex robotics competition", WEEK), ("vex override tournament", WEEK), ("vex qualifier", WEEK),
]
MIN_MINUTES = 25  # shorter videos are clips, not event streams
_SURE = re.compile(r"\b(v5rc|vrc|vexu|vex\s*v5|vex\s*robotics|signature\s+event|robotics\s+(competition|tournament|challenge|qualifier))\b", re.I)
_VEX = re.compile(r"\b(vex|v5|override)\b", re.I)
_CONTEST = re.compile(
    r"\b(tournament|competition|qualifier|qualifiers|signature|championships?|states|regionals?|league|scrimmage|"
    r"finals|elims|eliminations|quals?|battle|invitational|classic|open|showdown|clash|day\s*\d|match(es)?)\b", re.I)
_NOT = re.compile(
    r"tier\s*list|reveal|tutorial|explained|#shorts|how\s+to|\bcad\b|odometry|\bpid\b|lego|ninjago|pac-?man|"
    r"minecraft|roblox|fortnite|valorant|\bmix\b|techno|lofi|gameplay|marvel|cartoon|\bep\.?\s*\d|episode|"
    r"unboxing|build\s+log|review", re.I)


def looks_like_event(title: str) -> bool:
    """Whether a video title reads like a VEX competition stream: a VEX word
    with a competition word, or a phrase only competitions use. Games,
    music and other videos that merely say "vex" are left alone."""
    if not title or _NOT.search(title):
        return False
    return bool(_SURE.search(title) or (_VEX.search(title) and _CONTEST.search(title)))

MIN_TEAMS = 4  # distinct teams of one event before a stream counts as its
VOD_FRAMES = 6  # frames read from a finished video
LIVE_SEGMENTS = 5  # newest segments read from a live stream


def search_streams(flat) -> dict[str, dict]:
    """Video id -> {title, live} for VEX-looking streams in the broad searches.

    [flat] is ``auto._flat`` (url, limit) -> flat entries.
    """
    found: dict[str, dict] = {}

    def one(query_filter):
        query, sp = query_filter
        url = f"https://www.youtube.com/results?search_query={urllib.parse.quote_plus(query)}&sp={sp}"
        return sp, flat(url, 40)

    with ThreadPoolExecutor(3) as pool:
        for sp, entries in pool.map(one, SEARCHES):
            for entry in entries:
                title = entry.get("title") or ""
                if not looks_like_event(title):
                    continue
                minutes = (entry.get("duration") or 0) / 60
                if sp != LIVE and entry.get("live_status") != "is_live" and minutes and minutes < MIN_MINUTES:
                    continue
                row = found.setdefault(entry["id"], {"title": title, "live": False})
                row["live"] = row["live"] or sp == LIVE or entry.get("live_status") == "is_live"
    return found


ROSTERS = Path(__file__).parent / "out" / "rosters"


def _ended(event: dict) -> float | None:
    from datetime import datetime

    text = event.get("end") or event.get("start")
    try:
        return datetime.fromisoformat(text.replace("Z", "+00:00")).timestamp()
    except (AttributeError, ValueError):
        return None


class Rosters:
    """Teams registered at each event this week, by look-alike spelling."""

    def __init__(self, robotevents) -> None:
        self._robotevents = robotevents  # marks._robotevents
        self._teams: dict[str, tuple[float, set[str]]] = {}

    def teams(self, event: dict) -> set[str]:
        sku = event["sku"]
        cached = self._teams.get(sku)
        if cached and time.time() - cached[0] < 6 * 3600:
            return cached[1]
        # A past event's teams don't change: kept on disk, fetched once.
        disk = ROSTERS / f"{sku}.json"
        ended = (_ended(event) or time.time()) < time.time() - 2 * 86400
        if ended and disk.exists():
            teams = set(json.loads(disk.read_text(encoding="utf-8")))
            self._teams[sku] = (time.time(), teams)
            return teams
        teams: set[str] = set()
        page = 1
        try:
            while True:
                body = self._robotevents(f"/events/{event['id']}/teams", {"per_page": 250, "page": page})
                teams |= {str(t.get("number") or "").upper() for t in body.get("data", []) if t.get("number")}
                if body["meta"]["current_page"] >= body["meta"]["last_page"]:
                    break
                page += 1
        except Exception:  # noqa: BLE001
            if cached:
                return cached[1]
        self._teams[sku] = (time.time(), teams)
        if ended and teams:
            ROSTERS.mkdir(parents=True, exist_ok=True)
            disk.write_text(json.dumps(sorted(teams)), encoding="utf-8")
        return teams

    def match(self, words: list[str], events: list[dict]) -> dict[str, int]:
        """SKU -> distinct registered teams read in [words], for every event
        with at least ``MIN_TEAMS``."""
        read = {w.translate(core._AS_DIGIT) for w in words}
        out = {}
        for event in events:
            seen = {t for t in self.teams(event) if t.translate(core._AS_DIGIT) in read}
            if len(seen) >= MIN_TEAMS:
                out[event["sku"]] = len(seen)
        return out


def _words(texts: list[str]) -> list[str]:
    out = []
    for text in texts:
        squashed = text.upper().replace(" ", "")
        if 2 <= len(squashed) <= 8 and squashed.isalnum() and any(c.isdigit() for c in squashed):
            out.append(squashed)
    return out


def _vod_frames(info: dict, count: int) -> list:
    """[count] frames spread over a finished video, read straight from YouTube."""
    import imageio_ffmpeg
    import numpy as np
    from PIL import Image

    duration = float(info.get("duration") or 0)
    formats = [f for f in info.get("formats", []) if f.get("vcodec") not in (None, "none") and f.get("url")]
    fitting = sorted((f for f in formats if 240 <= (f.get("height") or 0) <= 480),
                     key=lambda f: (f.get("protocol") != "https", -(f.get("height") or 0)))
    if not fitting or duration < 60:
        return []
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    frames = []
    with tempfile.TemporaryDirectory() as folder:
        for i in range(count):
            at = duration * (0.08 + 0.84 * i / max(count - 1, 1))
            out = Path(folder) / f"{i}.jpg"
            for fmt in fitting[:2]:
                result = subprocess.run(
                    [ffmpeg, "-nostdin", "-y", "-loglevel", "error", "-ss", f"{at:.0f}", "-i", fmt["url"],
                     "-frames:v", "1", str(out)],
                    # The watcher runs without a console: ffmpeg must not
                    # wait on one for keyboard input.
                    stdin=subprocess.DEVNULL, capture_output=True, timeout=60,
                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                )
                if result.returncode == 0 and out.exists():
                    frames.append(np.array(Image.open(out).convert("RGB")))
                    break
    return frames


def _live_frames(info: dict, count: int) -> list:
    import video

    try:
        playlist = video.LivePlaylist(info)
        segments = playlist.segments()[-count:]
    except Exception:  # noqa: BLE001
        return []
    frames = []
    for _, url in segments:
        try:
            got = playlist.frame(url)
        except Exception:  # noqa: BLE001
            continue
        if got:
            frames.append(got[1])
    return frames


class Scout:
    def __init__(self, robotevents, reader_factory) -> None:
        self.rosters = Rosters(robotevents)
        self.errors: list[str] = []  # why streams could not be read, newest last
        self._reader_factory = reader_factory
        self._reader = None
        self._lock = threading.Lock()

    def _texts(self, rgb) -> list[str]:
        with self._lock:
            if self._reader is None:
                self._reader = self._reader_factory()
            return self._reader.texts(rgb)

    def probe(self, video_id: str, events) -> tuple[dict[str, int], bool]:
        """(SKU -> teams seen, whether any frame could be read) for one video.

        [events] is a list, or a function of the video's info giving the
        events it could show (an empty list skips reading it)."""
        import video

        info = video.video_info(video_id)
        if callable(events):
            events = events(info)
            if not events:
                return {}, True
        live = info.get("live_status") == "is_live"
        frames = _live_frames(info, LIVE_SEGMENTS) if live else _vod_frames(info, VOD_FRAMES)
        words: list[str] = []
        for rgb in frames:
            words += _words(self._texts(rgb))
        return self.rosters.match(words, events), bool(frames)

    def probe_many(self, video_ids: list[str], events, on_start=None):
        """Yields (video id, SKU -> teams, readable) as probes finish."""
        def one(video_id):
            import video

            if video.youtube_paused():
                return video_id, {}, None  # not read: try again after the pause
            if on_start:
                on_start(video_id)
            try:
                found, readable = self.probe(video_id, events)
            except Exception as error:  # noqa: BLE001
                import video

                if video.note_youtube_error(error) or isinstance(error, video.YouTubePaused):
                    return video_id, {}, None
                self.errors.append(f"{video_id}: {error!r}"[:300])
                found, readable = {}, False
            return video_id, found, readable

        from concurrent.futures import as_completed

        with ThreadPoolExecutor(3) as pool:
            for job in as_completed([pool.submit(one, video_id) for video_id in video_ids]):
                yield job.result()


# Searches across the whole season (YouTube's "this year" upload filter).
YEAR = "EgIIBQ%253D%253D"
SEASON_SEARCHES = [
    "vex override", "vex v5 tournament", "vex robotics competition", "vex v5 livestream",
    "vex robotics tournament livestream", "vex qualifier livestream", "vex override qualifier",
    "vex override tournament day", "vex v5rc override", "vex signature event", "vex robotics live",
    "robotics competition livestream", "vex override finals", "vex v5 competition high school",
    "vex v5 competition middle school", "vex override state qualifier", "vex robotics regional",
    "vex robotics league", "vex v5 scrimmage", "vex override livestream day 1", "vex override livestream day 2",
]
SEASON_SEARCHES_PER_ROUND = 5  # a few searches and channels per round, in turn
SEASON_CHANNELS_PER_ROUND = 10


def season_streams(flat, channels: list[str]) -> tuple[dict[str, dict], set[str]]:
    """Streams from this season that may be event streams: broad searches
    plus the streams tab of every channel that has streamed an event.
    Returns (video id -> {title, channel}, channels seen with VEX streams)."""
    found: dict[str, dict] = {}
    seen_channels: set[str] = set()

    def search(query):
        url = f"https://www.youtube.com/results?search_query={urllib.parse.quote_plus(query)}&sp={YEAR}"
        return flat(url, 60), True

    def crawl(channel):
        return flat(channel.rstrip("/") + "/streams", 80), False

    import random

    queries = random.sample(SEASON_SEARCHES, min(SEASON_SEARCHES_PER_ROUND, len(SEASON_SEARCHES)))
    channels = random.sample(channels, min(SEASON_CHANNELS_PER_ROUND, len(channels)))
    with ThreadPoolExecutor(3) as pool:
        jobs = [pool.submit(search, q) for q in queries] + [pool.submit(crawl, c) for c in channels]
        for job in jobs:
            try:
                entries, searched = job.result()
            except Exception:  # noqa: BLE001
                continue
            for entry in entries:
                title = entry.get("title") or ""
                # Channels that have streamed an event: every long stream
                # counts (their titles are often just a date).
                if searched and not looks_like_event(title):
                    continue
                minutes = (entry.get("duration") or 0) / 60
                if minutes and minutes < MIN_MINUTES:
                    continue
                channel = entry.get("channel_url") or entry.get("uploader_url")
                found.setdefault(entry["id"], {"title": title, "channel": channel})
                if channel and looks_like_event(title):
                    seen_channels.add(channel)
    return found, seen_channels


def best_events(found: dict[str, int]) -> list[str]:
    """The events a stream shows: the one with the most teams, plus any other
    nearly as clear (two events in one hall share a stream)."""
    if not found:
        return []
    top = max(found.values())
    return [sku for sku, n in sorted(found.items(), key=lambda kv: -kv[1]) if n * 2 >= top][:3]

