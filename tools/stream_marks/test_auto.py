"""Tests for auto.py's decisions. Run: python -m pytest tools/stream_marks -q"""

from auto import (
    day_distance,
    backfill_order,
    DAY,
    HOUR,
    classify_links,
    event_window,
    event_words,
    parse_time,
    phase,
    search_window,
    title_matches,
    worth_indexing,
)

EVENT = {"start": "2026-12-12T05:00:00.000Z", "end": "2026-12-12T05:00:00.000Z"}
START = parse_time(EVENT["start"])


def test_an_event_is_active_through_its_day_anywhere_and_recent_after():
    assert phase(EVENT, START + 9 * HOUR) == "active"  # Saturday morning
    assert phase(EVENT, START + 30 * HOUR) == "active"  # Saturday evening in Hawaii
    assert phase(EVENT, START - 12 * HOUR) == "active"  # Saturday morning in New Zealand
    assert phase(EVENT, START + 2 * DAY) == "recent"
    assert phase(EVENT, START + 6 * DAY) is None
    assert phase(EVENT, START - 2 * DAY) is None
    two_days = {"start": EVENT["start"], "end": "2026-12-13T05:00:00.000Z"}
    assert phase(two_days, START + 40 * HOUR) == "active"
    assert phase({"start": None}, START) is None


def test_event_words_drop_the_boilerplate():
    name = "Beach Brawl VEX V5 Robotics Competition™: Override™ @ McBride High School (SoCal)"
    assert event_words(name) == ["beach", "brawl"]
    name = "STEM Innovation Academy V5RC OVERRIDE : Last Chance in 2026"
    assert event_words(name) == ["stem", "innovation", "academy", "last", "chance"]


def test_titles_must_name_the_event():
    key = event_words("STEM Innovation Academy Last Chance: Override")
    assert title_matches("STEM Innovation Academy V5RC OVERRIDE : Last Chance in 2026", key)
    assert not title_matches("Innovation Academy robotics vlog", key)
    key = event_words("Beach Brawl: Override")
    assert title_matches("Beach Brawl @ McBride 12/12/2026", key)
    assert not title_matches("Beach volleyball finals", key)
    assert not title_matches("anything", [])


def test_links_split_into_videos_and_channels():
    videos, channels = classify_links([
        "https://youtube.com/live/EtFcv0fV2qE?feature=share",
        "https://www.youtube.com/watch?v=aPlgfR1hr7M&t=30",
        "https://youtu.be/2zEb_1fk8wU",
        "https://www.youtube.com/@margarettrent2631/streams",
        "https://www.youtube.com/@ndvex",
        "https://youtube.com/brandywinebots",
        "https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv/live",
        "https://www.youtube.com/results?search_query=vex",
        "https://www.twitch.tv/someone",
    ])
    assert videos == ["EtFcv0fV2qE", "aPlgfR1hr7M", "2zEb_1fk8wU"]
    assert channels == [
        "https://www.youtube.com/@margarettrent2631",
        "https://www.youtube.com/@ndvex",
        "https://www.youtube.com/brandywinebots",
        "https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv",
    ]


def test_only_long_finished_streams_from_the_event_days_are_indexed():
    window = event_window(EVENT)
    day = START + 10 * HOUR
    assert worth_indexing({"live_status": "was_live", "release_timestamp": day, "duration": 7 * 3600}, window)
    assert not worth_indexing({"live_status": "was_live", "release_timestamp": day, "duration": 600}, window)
    assert not worth_indexing({"live_status": "is_live", "release_timestamp": day}, window)
    last_year = day - 300 * DAY
    assert not worth_indexing({"live_status": "was_live", "release_timestamp": last_year, "duration": 7 * 3600}, window)
    assert not worth_indexing({"live_status": "was_live", "duration": 7 * 3600}, window)


def test_a_league_is_searched_for_its_latest_meet_only():
    league = {"start": "2026-10-03T05:00:00.000Z", "end": "2027-02-27T05:00:00.000Z"}
    now = START
    assert phase(league, now) == "league"
    begin, end = search_window(league, now)
    assert end == now and now - begin == 3 * DAY
    assert search_window(EVENT, START) == event_window(EVENT)


def test_past_events_are_backfilled_signature_first_then_newest():
    now = parse_time("2026-12-19T12:00:00Z")

    def ev(sku, name, start, end=None, link=""):
        return {"sku": sku, "name": name, "start": start, "end": end or start, "livestreamLink": link}

    events = [
        ev("OLD", "Fall Kickoff", "2026-09-05T05:00:00Z"),
        ev("NEW", "Winter Open", "2026-12-05T05:00:00Z"),
        ev("SIG", "Speedway Signature Event", "2026-10-10T05:00:00Z", "2026-10-11T05:00:00Z"),
        ev("LINK", "Harvest Bash", "2026-10-01T05:00:00Z", link="https://youtube.com/@bots"),
        ev("NOW", "This Week", "2026-12-19T05:00:00Z"),
        ev("LEAGUE", "City League", "2026-09-01T05:00:00Z", "2026-12-01T05:00:00Z"),
        ev("SOON", "Spring Open", "2027-02-01T05:00:00Z"),
    ]
    assert [e["sku"] for e in backfill_order(events, now, {})] == ["SIG", "LINK", "NEW", "OLD"]
    # Searched a day ago: skipped for a week.
    assert [e["sku"] for e in backfill_order(events, now, {"SIG": now - DAY})] == ["LINK", "NEW", "OLD"]


def test_a_live_stream_goes_to_the_event_of_its_day():
    saturday = {"start": "2026-12-19T05:00:00.000Z", "end": "2026-12-19T05:00:00.000Z"}
    sunday = {"start": "2026-12-20T05:00:00.000Z", "end": "2026-12-20T05:00:00.000Z"}
    stream = parse_time("2026-12-20T16:46:00Z")  # Sunday morning in Los Angeles
    assert day_distance(sunday, stream) == 0
    assert day_distance(saturday, stream) > 10 * HOUR


def test_the_pause_after_a_bot_check_grows_to_two_days():
    from video import pause_after

    assert pause_after(0, None) == (60, 0)
    assert pause_after(3, HOUR) == (480, 3)
    assert pause_after(13, HOUR) == (48 * 60, 6)
    assert pause_after(5, 4 * DAY) == (60, 0)
