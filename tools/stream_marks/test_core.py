"""Tests for core.py. Run: python -m pytest tools/stream_marks -q"""

from core import (
    LEAD_SECONDS,
    MatchKey,
    Sample,
    ScheduledMatch,
    find_runs,
    mark_matches,
    parse_label,
    parse_timer,
    read_sample,
)

Q = lambda n: MatchKey("Q", 1, n)  # noqa: E731


def test_labels_as_the_overlay_and_ocr_write_them():
    assert parse_label("QUAL 2") == Q(2)
    assert parse_label("QUAL3") == Q(3)
    assert parse_label("0UAL 12") == Q(12)
    assert parse_label("Qualifier #7") == Q(7)
    assert parse_label("PRACTICE 4") == MatchKey("P", 1, 4)
    assert parse_label("R16 1-1") == MatchKey("R16", 1, 1)
    assert parse_label("QF 2-1") == MatchKey("QF", 2, 1)
    assert parse_label("5F 1-2") == MatchKey("SF", 1, 2)
    assert parse_label("SF #1-1") == MatchKey("SF", 1, 1)
    assert parse_label("FINAL 1-1") == MatchKey("F", 1, 1)
    assert parse_label("FINAL 2") == MatchKey("F", 1, 2)
    assert parse_label("R168-1") == MatchKey("R16", 8, 1)
    assert parse_label("ROUNDOF166-1") == MatchKey("R16", 6, 1)
    assert parse_label("ROUND OF 32 12-1") == MatchKey("R32", 12, 1)
    # Not match names.
    for text in ["34381C", "RED ALLIANCE", "0:30", "QUAL", "QF 2", "RANK 12", "Q 1-2"]:
        assert parse_label(text) is None, text


def test_timers():
    assert parse_timer("0:30") == 30
    assert parse_timer("1:45") == 105
    assert parse_timer("1.12") == 72
    assert parse_timer("2:30") is None
    assert parse_timer("9:17 AM") is None


def test_a_real_frame():
    # OCR of a Centennial roBOOtics frame (Qual 6, driver control, 0:30 left).
    texts = ["QUAL 6", "EXV5", "OBOTICS", "RED ALLIANCE", "28002A", "16", "7619W",
             "35", "60", "BLUE ALLIANCE", "11475B", "21", "11475E", "22", "BONUS",
             "12", "0:30", "DRIVER CONTROL"]
    s = read_sample(751, texts)
    assert s.key == Q(6)
    assert s.timer == 30
    assert s.phase == "driver"
    assert s.tokens == {"28002A", "7619W", "11475B", "11475E"}


def test_a_schedule_table_names_no_match():
    s = read_sample(0, ["Q1", "49637D", "Q2", "34381C", "Q3", "9:22 AM"])
    assert s.key is None


TEAMS = ("28002A", "7619W", "11475B", "11475E")


def played(key, auto_at, teams=TEAMS, every=4, label=True):
    """Samples of one match whose autonomous starts at [auto_at]."""
    out = []
    t = auto_at - 40
    while t < auto_at + 15 + 8 + 105 + 30:
        if t < auto_at:
            timer, phase = 15, None  # waiting to start
        elif t < auto_at + 15:
            timer, phase = 15 - int(t - auto_at), "auto"
        elif t < auto_at + 23:
            timer, phase = 0, None  # pause between periods
        elif t < auto_at + 23 + 105:
            timer, phase = 105 - int(t - auto_at - 23), "driver"
        else:
            timer, phase = 0, None
        out.append(Sample(t, key if label else None, timer, phase, frozenset(teams)))
        t += every
    return out


def test_a_played_match_is_verified_at_its_autonomous_start():
    schedule = [ScheduledMatch(1, Q(6), TEAMS)]
    marks = mark_matches(played(Q(6), 1000), schedule)
    assert marks[1].verified
    assert marks[1].how == "auto"
    assert marks[1].t == 1000 - LEAD_SECONDS


def test_driver_control_alone_still_finds_the_start():
    samples = [s for s in played(Q(6), 1000) if s.phase != "auto"]
    schedule = [ScheduledMatch(1, Q(6), TEAMS)]
    mark = mark_matches(samples, schedule)[1]
    assert mark.how == "driver"
    assert abs(mark.t - (1000 - LEAD_SECONDS)) <= 2


def test_a_match_only_shown_never_played_is_not_marked():
    samples = [Sample(t, Q(6), 15, None, frozenset(TEAMS)) for t in range(0, 200, 4)]
    assert mark_matches(samples, [ScheduledMatch(1, Q(6), TEAMS)]) == {}


def test_wrong_teams_are_not_a_match():
    other = ("1A", "2B", "3C", "4D")
    samples = played(Q(6), 1000, teams=other)
    assert mark_matches(samples, [ScheduledMatch(1, Q(6), TEAMS)]) == {}


def test_a_replay_counts_the_last_run():
    samples = played(Q(6), 1000) + played(Q(7), 1300, teams=("9X", "8Y", "7Z", "6W")) + played(Q(6), 1700)
    schedule = [ScheduledMatch(1, Q(6), TEAMS)]
    mark = mark_matches(samples, schedule)[1]
    assert mark.t == 1700 - LEAD_SECONDS
    assert mark.replays == 1


def test_unverified_matches_are_estimated_from_neighbours():
    b = 1_800_000_000.0  # broadcast start
    teams2 = ("9X", "8Y", "7Z", "6W")
    teams3 = ("1Q", "2R", "3S", "4T")
    schedule = [
        ScheduledMatch(1, Q(1), TEAMS, started=b + 600),
        ScheduledMatch(2, Q(2), teams2, started=b + 900),
        ScheduledMatch(3, Q(3), teams3, started=b + 1200),
    ]
    # The stream runs 20 s behind Tournament Manager; Q2's overlay was missed.
    samples = played(Q(1), 620) + played(Q(3), 1220, teams=teams3)
    marks = mark_matches(samples, schedule, broadcast_start=b)
    assert marks[1].verified and marks[3].verified
    assert not marks[2].verified
    assert marks[2].t == 920 - LEAD_SECONDS


def test_a_misread_far_from_its_neighbours_is_dropped():
    b = 1_800_000_000.0
    t2 = ("9X", "8Y", "7Z", "6W")
    t3 = ("1Q", "2R", "3S", "4T")
    schedule = [
        ScheduledMatch(1, Q(1), TEAMS, started=b + 600),
        ScheduledMatch(2, Q(2), t2, started=b + 900),
        ScheduledMatch(3, Q(3), t3, started=b + 1200),
    ]
    samples = played(Q(1), 620) + played(Q(2), 5000, teams=t2) + played(Q(3), 1220, teams=t3)
    marks = mark_matches(samples, schedule, broadcast_start=b)
    assert marks[2].how == "estimate"


def test_runs_survive_short_overlay_dropouts():
    samples = played(Q(6), 1000)
    for s in samples[10:13]:
        s.key = None
    runs = find_runs(samples)
    assert len(runs) == 1


def test_two_divisions_with_the_same_names_need_more_teams():
    other = ("1A", "2B", "3C", "4D")
    schedule = [ScheduledMatch(1, Q(6), TEAMS), ScheduledMatch(2, Q(6), other)]
    samples = played(Q(6), 1000, teams=TEAMS[:2] + other[:1])
    assert mark_matches(samples, schedule) == {}
    samples = played(Q(6), 1000)
    marks = mark_matches(samples, schedule)
    assert set(marks) == {1}


def test_a_rankings_screen_does_not_vouch_for_teams():
    samples = played(Q(6), 1000, teams=("1A", "2B", "3C", "4D"))
    # Unlabelled frames inside the run list every team at the event.
    for s in samples[12:16]:
        s.key = None
        s.tokens = frozenset(TEAMS + ("1A", "2B"))
    assert mark_matches(samples, [ScheduledMatch(1, Q(6), TEAMS)]) == {}


def test_a_stream_that_comes_back_mid_match_starts_where_the_picture_does():
    samples = [s for s in played(Q(6), 1000) if s.t >= 1010]
    # The stream showed a test card until the match came back.
    samples += [Sample(t) for t in range(940, 1010, 4)]
    mark = mark_matches(samples, [ScheduledMatch(1, Q(6), TEAMS)])[1]
    assert mark.partial
    assert mark.t >= 1009


def test_a_label_first_read_just_after_the_start_is_not_partial():
    samples = [s for s in played(Q(6), 1000) if s.t >= 1000]
    samples.append(Sample(996))  # the frame before showed no overlay
    mark = mark_matches(samples, [ScheduledMatch(1, Q(6), TEAMS)])[1]
    assert not mark.partial
    assert mark.t == 1000 - LEAD_SECONDS


# --- Overlays that never name the match --------------------------------------

BROADCAST = 1_800_000_000.0


def unnamed_day(teams_for, delay=10, count=6):
    """A stream whose overlay shows the clock and teams but no match names,
    and the schedule Tournament Manager recorded for it."""
    samples, schedule = [], []
    for i in range(count):
        auto_at = start_of(i)
        samples += played(None, auto_at, teams=teams_for(i), label=False)
        started = BROADCAST + auto_at - delay
        schedule.append(ScheduledMatch(i + 1, Q(i + 1), own_teams(i), started))
    return samples, schedule


def start_of(i):
    # Real starts wander. (A schedule exactly every 400 s could also be one
    # match later at a 400 s longer delay, and is rightly left unmarked.)
    return 1000 + 400 * i + (0, 37, 91, 13, 70, 140)[i]


def own_teams(i):
    return tuple(f"{100 + 4 * i + j}A" for j in range(4))


def test_an_overlay_without_names_lines_up_clock_starts_with_start_times():
    samples, schedule = unnamed_day(own_teams)
    marks = mark_matches(samples, schedule, broadcast_start=BROADCAST)
    assert sorted(marks) == [1, 2, 3, 4, 5, 6]
    for i in range(6):
        mark = marks[i + 1]
        assert mark.verified and mark.how == "auto"
        assert mark.t == start_of(i) - LEAD_SECONDS
        assert mark.teams_seen == 4


def test_start_times_alone_never_mark_another_events_video():
    # Same clocks at the same moments, but none of this event's teams.
    samples, schedule = unnamed_day(lambda i: ("999A", "998B", "997C", "996D"))
    marks = mark_matches(samples, schedule, broadcast_start=BROADCAST)
    assert not any(m.verified for m in marks.values())


def test_teams_read_with_letters_as_digits():
    from core import _teams_by_time

    schedule = [ScheduledMatch(1, Q(1), ("14711B", "73137B", "14737A", "14895C"))]
    s = read_sample(0, ["147118", "731378", "0:12", "EVEN FIELD"])
    assert _teams_by_time([s], schedule) == [(0, {"14711B", "73137B"})]


def test_no_estimates_for_matches_off_camera():
    samples, schedule = unnamed_day(own_teams)
    schedule = [ScheduledMatch(m.id, m.key, m.teams, m.started, "Even") for m in schedule]
    # An elimination match with no field listed, and one on the other field.
    schedule.append(ScheduledMatch(7, MatchKey("SF", 1, 1), own_teams(6), None))
    schedule.append(ScheduledMatch(8, Q(8), own_teams(7), BROADCAST + 1300, "Odd"))
    # An elimination match (no field listed) that started when the clock
    # showed nothing starting: played off camera.
    schedule.append(ScheduledMatch(9, MatchKey("QF", 1, 1), own_teams(8), BROADCAST + 2440))
    marks = mark_matches(samples, schedule, broadcast_start=BROADCAST)
    assert 8 not in marks
    assert 9 not in marks
