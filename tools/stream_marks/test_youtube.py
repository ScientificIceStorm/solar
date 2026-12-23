"""Tests for how the tool asks YouTube for things. No network.
Run: python -m pytest tools/stream_marks -q"""

import json
import sys
import time
import types

import pytest

import auto

# The parts that need big downloads (a video decoder, yt-dlp) are stood in for.
for name in ("av", "numpy", "yt_dlp"):
    try:
        __import__(name)
    except ImportError:
        sys.modules[name] = types.SimpleNamespace(ndarray=object)

import video  # noqa: E402

BOT = Exception("ERROR: [youtube] abc: Sign in to confirm you’re not a bot. Use --cookies")
AGE = Exception("ERROR: [youtube] abc: Sign in to confirm your age. This video may be inappropriate")


@pytest.fixture(autouse=True)
def folder(tmp_path, monkeypatch):
    monkeypatch.setattr(video, "PAUSE_FILE", tmp_path / "pause.json")
    monkeypatch.setattr(video, "TURN_FILE", tmp_path / "turn.json")
    monkeypatch.setattr(auto, "OUT", tmp_path)
    monkeypatch.setattr(auto, "STATE", tmp_path / "state.json")
    auto._pages.clear()
    return tmp_path


class FakeYouTube:
    """Stands in for yt_dlp.YoutubeDL and counts what it is asked."""

    asked: list = []
    answer = staticmethod(lambda url: {})

    def __init__(self, options):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def extract_info(self, url, download=False):
        type(self).asked.append(url)
        found = type(self).answer(url)
        if isinstance(found, Exception):
            raise found
        return found

    def download(self, urls):
        self.extract_info(urls[0])


@pytest.fixture
def youtube(monkeypatch):
    FakeYouTube.asked = []
    module = sys.modules["yt_dlp"]
    monkeypatch.setattr(module, "YoutubeDL", FakeYouTube, raising=False)
    monkeypatch.setattr(video, "LOOKUP_GAP", 0.0)
    monkeypatch.setattr(video.time, "sleep", lambda _: None)
    return FakeYouTube


def test_only_a_refusal_pauses_everything():
    assert video.refused(BOT)
    assert video.refused("HTTP Error 429: Too Many Requests")
    assert not video.refused(AGE)
    assert not video.refused("[youtube] a429bcdefgh: Private video")
    assert not video.note_youtube_error(AGE)
    assert not video.youtube_paused()
    assert video.note_youtube_error(BOT)
    assert video.youtube_paused() == pytest.approx(30 * 60, abs=5)


def test_pauses_grow_while_it_goes_on_and_start_small_after_a_quiet_spell():
    now = time.time()
    for level, ended, minutes in ((1, 60, 60), (3, 60, 240), (9, 60, 360), (5, 4 * 3600, 30)):
        video.PAUSE_FILE.write_text(json.dumps({"until": now - ended, "level": level}))
        video.note_youtube_error(BOT)
        assert video.youtube_paused() == pytest.approx(minutes * 60, abs=5)


def test_lookups_take_turns(monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(video.time, "time", lambda: clock[0])
    monkeypatch.setattr(video.time, "sleep", lambda s: clock.__setitem__(0, clock[0] + s))
    turns = []
    for _ in range(4):
        video.youtube_turn()
        turns.append(clock[0])
    gaps = [b - a for a, b in zip(turns, turns[1:])]
    assert all(gap >= video.LOOKUP_GAP for gap in gaps), gaps


def test_nothing_is_asked_during_a_pause(youtube):
    video.note_youtube_error(BOT)
    with pytest.raises(video.YouTubePaused):
        video.video_info("abcdefghijk")
    with pytest.raises(video.YouTubePaused):
        auto._flat("https://www.youtube.com/@team/streams", 12)
    assert youtube.asked == []


def test_a_refused_download_is_not_tried_again(youtube, tmp_path):
    youtube.answer = staticmethod(lambda url: BOT)
    with pytest.raises(Exception, match="not a bot"):
        video.download("abcdefghijk", tmp_path / "video")
    assert len(youtube.asked) == 1
    assert video.youtube_paused()


def _watcher():
    return auto.Watcher()


def test_a_finished_video_is_looked_up_once_ever(youtube):
    youtube.answer = staticmethod(lambda url: {"live_status": "was_live", "duration": 20000, "title": "Day 1"})
    watcher = _watcher()
    assert watcher.info("abcdefghijk", 0)["title"] == "Day 1"
    assert watcher.info("abcdefghijk", 0)["title"] == "Day 1"
    auto.save_state(watcher.state)
    assert _watcher().info("abcdefghijk", 0)["title"] == "Day 1"  # after a restart too
    assert len(youtube.asked) == 1


def test_a_live_stream_is_looked_up_again(youtube):
    youtube.answer = staticmethod(lambda url: {"live_status": "is_live", "title": "Now"})
    watcher = _watcher()
    watcher.info("abcdefghijk", 0)
    watcher.info("abcdefghijk", 0)
    assert len(youtube.asked) == 2


def test_an_age_restricted_video_is_set_aside_not_a_pause(youtube):
    youtube.answer = staticmethod(lambda url: AGE)
    watcher = _watcher()
    assert watcher.info("abcdefghijk", 0)["unavailable"]
    watcher.info("abcdefghijk", 0)
    assert len(youtube.asked) == 1
    assert not video.youtube_paused()


def test_an_event_missed_during_a_pause_is_still_due(youtube, monkeypatch):
    monkeypatch.setattr(auto, "posted_links", lambda event: [])
    youtube.answer = staticmethod(lambda url: BOT)
    today = time.strftime("%Y-%m-%dT00:00:00Z", time.gmtime())
    watcher = _watcher()
    watcher.events = [{"sku": "RE-1", "name": "Beach Brawl", "start": today, "end": today}]
    watcher.search()
    assert "searched" not in watcher.state["events"]["RE-1"]
    video.PAUSE_FILE.unlink()
    youtube.answer = staticmethod(lambda url: {"entries": []})
    watcher.search()
    assert watcher.state["events"]["RE-1"]["searched"]


def test_a_shared_channel_is_read_once_and_clips_are_never_looked_up(youtube, monkeypatch):
    monkeypatch.setattr(auto, "posted_links", lambda event: ["https://www.youtube.com/@field"])
    youtube.answer = staticmethod(lambda url: {"entries": [
        {"id": "a" * 11, "duration": 60, "title": "clip"},
        {"id": "b" * 11, "duration": 20000, "title": "Day 1"},
        {"id": "c" * 11, "live_status": "is_live", "title": "Now"},
    ] if "@field" in url else []})
    for sku in ("RE-1", "RE-2"):
        found = auto.discover({"sku": sku, "name": "Override"}, active=False)
        assert set(found) == {"b" * 11, "c" * 11}
    assert len([url for url in youtube.asked if "@field" in url]) == 1
