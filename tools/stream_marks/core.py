"""Turns what OCR read off a VEX livestream into verified match timestamps.

A stream frame with the Tournament Manager overlay shows the match on screen
("QUAL 12", "R16 2-1", "SF 1-1"), each alliance's team numbers and the match
timer ("0:15" autonomous, "1:45" driver control, counting down). This module
is pure logic, with no video or network code, so it can be tested exactly:

1. ``read_sample`` turns one frame's OCR text into a ``Sample``.
2. ``find_runs`` groups consecutive samples showing the same match.
3. ``mark_matches`` picks, for every scheduled match, the run where it was
   actually played and computes the moment autonomous began, checking the
   match name, a running countdown and the team numbers. Only a match that
   passes every check is marked ``verified``; the others get an estimate from
   their verified neighbours (``verified: False``) or nothing at all.
"""

from __future__ import annotations

import bisect
import re
import statistics
from dataclasses import dataclass, field

AUTON_SECONDS = 15
DRIVER_SECONDS = 105
# How far before autonomous starts a "watch this match" link begins.
LEAD_SECONDS = 5
# Samples of the same match may be this far apart and still be one run (the
# overlay can drop out for a replay, a camera switch or a missed OCR read).
RUN_GAP_SECONDS = 45

# RobotEvents round numbers to the overlay's names for them.
ROUND_KINDS = {1: "P", 2: "Q", 3: "QF", 4: "SF", 5: "F", 6: "R16", 7: "R32"}
SINGLE_NUMBER_KINDS = {"P", "Q"}


@dataclass(frozen=True)
class MatchKey:
    kind: str  # P, Q, R32, R16, QF, SF or F
    instance: int  # the bracket position; 1 for practice and qualifiers
    number: int

    def __str__(self) -> str:
        if self.kind in SINGLE_NUMBER_KINDS:
            return f"{self.kind}{self.number}"
        return f"{self.kind} {self.instance}-{self.number}"


@dataclass
class Sample:
    t: float  # seconds into the video
    key: MatchKey | None = None
    timer: int | None = None  # seconds left on the match clock
    phase: str | None = None  # "auto" or "driver" when the overlay says so
    tokens: frozenset[str] = frozenset()  # team-number-like words
    words: frozenset[str] = frozenset()  # every short word with a digit, as read


@dataclass
class ScheduledMatch:
    id: int
    key: MatchKey
    teams: tuple[str, ...]  # every team number in the match, upper case
    started: float | None = None  # RobotEvents start, seconds since epoch
    field: str | None = None
    score: tuple[int, int] | None = None  # the official final score, red then blue


@dataclass
class Run:
    key: MatchKey
    samples: list[Sample] = field(default_factory=list)

    @property
    def start(self) -> float:
        return self.samples[0].t

    @property
    def end(self) -> float:
        return self.samples[-1].t


@dataclass
class Mark:
    match_id: int
    t: int  # seconds into the video to start watching
    verified: bool
    how: str  # "auto", "driver" or "estimate"
    teams_seen: int = 0
    replays: int = 0
    # The stream picked the match up after it began (the video started later,
    # or the stream was down), so it shows only the rest.
    partial: bool = False

    def to_json(self) -> dict:
        row = {"t": self.t, "verified": self.verified, "how": self.how}
        if self.partial:
            row["partial"] = True
        if self.teams_seen:
            row["teams"] = self.teams_seen
        if self.replays:
            row["replays"] = self.replays
        return row


# --- Reading one frame -------------------------------------------------------

_CONFUSABLE = str.maketrans({"0": "O", "1": "I", "5": "S", "8": "B"})
_LABEL_WORDS = [
    (re.compile(r"^(?:PRACTICE|PRAC|PRACT)$"), "P"),
    (re.compile(r"^(?:QUAL|OUAL|QUALS|QUALIFIER|QUALIFICATION|QUALIFYING|Q)$"), "Q"),
    (re.compile(r"^(?:R32|ROUNDOF32|RO32)$"), "R32"),
    (re.compile(r"^(?:R16|ROUNDOF16|RO16)$"), "R16"),
    (re.compile(r"^(?:QF|QUARTERFINALS?|QUARTERS?)$"), "QF"),
    (re.compile(r"^(?:SF|SEMIFINALS?|SEMIS?)$"), "SF"),
    (re.compile(r"^(?:F|FINALS?)$"), "F"),
]
_LABEL = re.compile(
    r"^([A-Z0-9][A-Z ]*?|R ?32|R ?16)\s*#?\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,2}))?$"
)
# "R16 8-1" read without spaces ("R168-1"), or spelled out ("ROUND OF 16 8-1").
_ROUND_OF = re.compile(r"^R(?:OUND)?\s*(?:OF)?\s*(16|32)\s*#?\s*(\d{1,2})\s*[-–—]\s*(\d{1,2})$")
_TIMER = re.compile(r"^(\d):([0-5]\d)$")
_TEAM = re.compile(r"^\d{1,5}[A-Z]{0,2}$")


def parse_label(text: str) -> MatchKey | None:
    """The match named by one piece of overlay text, if it names one."""
    text = re.sub(r"\s+", " ", text.upper().strip())
    found = _ROUND_OF.match(text.replace("I6", "16").replace("l6", "16"))
    if found:
        return MatchKey("R" + found[1], int(found[2]), int(found[3]))
    found = _LABEL.match(text)
    if not found:
        return None
    word = found[1].replace(" ", "")
    # OCR sometimes reads letters in the word as digits (0UAL, 5F).
    word = word.translate(_CONFUSABLE)
    kind = next((k for pattern, k in _LABEL_WORDS if pattern.match(word)), None)
    if word in ("RI6", "R16"):
        kind = "R16"
    if word in ("R32",):
        kind = "R32"
    if kind is None:
        return None
    first, second = int(found[2]), found[3]
    if kind in SINGLE_NUMBER_KINDS:
        if second is not None:
            return None
        return MatchKey(kind, 1, first)
    if second is None:
        # "FINAL 2" on some overlays is the second final of bracket 1.
        if kind == "F":
            return MatchKey("F", 1, first)
        return None
    return MatchKey(kind, first, int(second))


def parse_timer(text: str) -> int | None:
    found = _TIMER.match(text.strip().replace(" ", "").replace(".", ":"))
    if not found:
        return None
    seconds = int(found[1]) * 60 + int(found[2])
    return seconds if seconds <= DRIVER_SECONDS else None


def read_sample(t: float, texts: list[str]) -> Sample:
    """One frame's OCR text (one string per detected box) as a ``Sample``."""
    keys: list[MatchKey] = []
    timers: list[int] = []
    phase = None
    tokens: set[str] = set()
    words: set[str] = set()
    for raw in texts:
        text = raw.strip()
        upper = re.sub(r"\s+", " ", text.upper())
        key = parse_label(upper)
        if key is not None:
            keys.append(key)
            continue
        timer = parse_timer(upper)
        if timer is not None:
            timers.append(timer)
            continue
        squashed = upper.replace(" ", "")
        if 3 <= len(squashed) <= 8 and squashed.isalnum() and any(c.isdigit() for c in squashed):
            words.add(squashed)
        if "DRIVER" in squashed:
            phase = "driver"
        elif "AUTON" in squashed:
            phase = "auto"
        if _TEAM.match(squashed) and any(c.isalpha() for c in squashed):
            tokens.add(squashed)
    # Two different match names on one frame (a schedule table, say) name
    # nothing for certain.
    key = keys[0] if keys and all(k == keys[0] for k in keys) else None
    timer = timers[0] if len(set(timers)) == 1 else None
    return Sample(
        t=t, key=key, timer=timer, phase=phase, tokens=frozenset(tokens), words=frozenset(words)
    )


def team_seen(team: str, tokens: frozenset[str]) -> bool:
    """Whether OCR read [team] (allowing one extra trailing character)."""
    for token in tokens:
        if token == team:
            return True
        if len(token) == len(team) + 1 and token.startswith(team):
            return True
    return False


# --- Grouping and matching ---------------------------------------------------


def find_runs(samples: list[Sample]) -> list[Run]:
    """Consecutive samples naming the same match, in time order."""
    runs: list[Run] = []
    current: Run | None = None
    for sample in sorted(samples, key=lambda s: s.t):
        if sample.key is None:
            if current and sample.t - current.end <= RUN_GAP_SECONDS:
                # Unlabelled frames inside a run still carry its timer.
                if sample.timer is not None or sample.tokens:
                    current.samples.append(sample)
            continue
        if current and current.key == sample.key and sample.t - current.end <= RUN_GAP_SECONDS:
            current.samples.append(sample)
            continue
        current = Run(sample.key, [sample])
        runs.append(current)
    # Trailing unlabelled samples add nothing.
    for run in runs:
        while run.samples and run.samples[-1].key is None:
            run.samples.pop()
    return runs


def _clock_reads(run: Run) -> list[tuple[str, float]]:
    """Each running-clock read as (phase, the moment that phase began)."""
    reads = []
    samples = [s for s in run.samples if s.timer is not None]
    for i, s in enumerate(samples):
        phase = s.phase
        if phase is None:
            if s.timer > AUTON_SECONDS:
                phase = "driver"
            else:
                # A short clock is autonomous if driver control follows it,
                # the end of driver control if driver control came first, and
                # unknown otherwise (then it is not used).
                def driving(x: Sample) -> bool:
                    return x.phase == "driver" or (x.timer or 0) > AUTON_SECONDS
                if any(driving(x) for x in samples[i + 1 :] if x.t - s.t < 90):
                    phase = "auto"
                elif any(driving(x) for x in samples[:i] if s.t - x.t < 150):
                    phase = "driver"
                else:
                    continue
        full = AUTON_SECONDS if phase == "auto" else DRIVER_SECONDS
        if s.timer in (0, full):
            continue  # a stopped clock: before the start or after the end
        reads.append((phase, s.t - (full - s.timer)))
    return reads


def _consistent(starts: list[float], tolerance: float = 3.0) -> float | None:
    """The phase start most reads agree on (two or more within [tolerance])."""
    best: list[float] = []
    for anchor in starts:
        group = [x for x in starts if abs(x - anchor) <= tolerance]
        if len(group) > len(best):
            best = group
    return statistics.median(best) if len(best) >= 2 else None


@dataclass
class _Candidate:
    run: Run
    auto_start: float | None
    driver_start: float | None
    teams_seen: int
    replays: int = 0


def _candidate(run: Run, match: ScheduledMatch) -> _Candidate:
    reads = _clock_reads(run)
    auto = _consistent([t for phase, t in reads if phase == "auto"])
    driver = _consistent([t for phase, t in reads if phase == "driver"])
    # Only frames naming the match: a rankings or schedule screen between
    # matches lists every team and would vouch for anything.
    tokens = frozenset().union(*(s.tokens for s in run.samples if s.key is not None))
    seen = sum(team_seen(team, tokens) for team in match.teams)
    return _Candidate(run, auto, driver, seen)


def mark_matches(
    samples: list[Sample],
    schedule: list[ScheduledMatch],
    broadcast_start: float | None = None,
    duration: float | None = None,
) -> dict[int, Mark]:
    """Verified (and estimated) timestamps for the matches in one video."""
    runs = find_runs(samples)
    times = sorted(s.t for s in samples)
    by_key: dict[MatchKey, list[Run]] = {}
    for run in runs:
        by_key.setdefault(run.key, []).append(run)
    # Whether this overlay shows team numbers at all: if it does, a match
    # must show its own.
    overlay_has_teams = any(s.tokens for s in samples if s.key is not None)
    # A name used by two scheduled matches (two divisions on one stream)
    # can only be told apart by the teams.
    name_count: dict[MatchKey, int] = {}
    for match in schedule:
        name_count[match.key] = name_count.get(match.key, 0) + 1

    found: list[tuple[ScheduledMatch, _Candidate]] = []
    for match in schedule:
        played = []
        for run in by_key.get(match.key, []):
            c = _candidate(run, match)
            if c.auto_start is None and c.driver_start is None:
                continue  # shown but never played here
            need = 3 if name_count[match.key] > 1 else 2
            if overlay_has_teams and c.teams_seen < need:
                continue
            played.append(c)
        if played:
            # A replayed match counts its last run, as Tournament Manager does.
            played[-1].replays = len(played) - 1
            found.append((match, played[-1]))

    # Driver control starts a short, event-specific pause after autonomous.
    pauses = [
        c.driver_start - (c.auto_start + AUTON_SECONDS)
        for _, c in found
        if c.auto_start is not None and c.driver_start is not None
    ]
    pause = statistics.median(pauses) if pauses else 8.0
    pause = min(max(pause, 0.0), 60.0)

    marks: dict[int, Mark] = {}
    for match, c in found:
        if c.auto_start is not None:
            start, how = c.auto_start, "auto"
        else:
            start, how = c.driver_start - pause - AUTON_SECONDS, "driver"
        t = max(0, round(start - LEAD_SECONDS))
        # The stream picked this match up after it began (it started before
        # the video, or the stream was down) when a frame taken after it
        # began showed something else: start where the picture does.
        first = c.run.start
        i = bisect.bisect_left(times, first) - 1
        partial = start < 0 or (i >= 0 and times[i] > start + 1)
        if partial:
            t = max(t, round(first) - 1)
        if duration is not None and t > duration:
            continue
        marks[match.id] = Mark(match.id, t, True, how, c.teams_seen, c.replays, partial=partial)

    if broadcast_start is not None:
        _mark_by_start_time(samples, schedule, marks, broadcast_start, duration)
    _check_against_clock(marks, schedule, broadcast_start)
    if broadcast_start is not None:
        _estimate_missing(marks, schedule, broadcast_start, duration, played_by_clock(samples, full=False))
    return marks


def _offsets(marks, schedule, broadcast_start):
    rows = []
    for match in schedule:
        mark = marks.get(match.id)
        if mark and mark.verified and match.started is not None:
            at = match.started - broadcast_start
            rows.append((at, mark.t + LEAD_SECONDS - at, match.field))
    return sorted(rows, key=lambda row: row[0])


# --- Overlays that never name the match ----------------------------------------
#
# Some overlays show the clock but never the match's name (a screen on the far
# wall, a custom league overlay). Tournament Manager records the second each
# match started, and the stream runs a steady delay behind it, so a match the
# clock shows starting lines up with exactly one recorded start.

START_TOLERANCE = 6.0  # seconds a clock start may differ from its neighbours' delay
START_NEIGHBOURS = 7200.0  # seconds either side whose delays count as neighbours
START_VOTES = 3  # other matches nearby that must share the delay

# Letters OCR reads as digits, and the digit each becomes.
_AS_DIGIT = str.maketrans({"O": "0", "D": "0", "Q": "0", "I": "1", "L": "1",
                           "Z": "2", "S": "5", "B": "8", "G": "6"})


def _phase_starts(starts: list[float], tolerance: float = 3.0) -> list[float]:
    """Each phase start two or more clock reads agree on."""
    out, group = [], []
    for t in sorted(starts):
        if group and t - group[0] > tolerance:
            if len(group) >= 2:
                out.append(statistics.median(group))
            group = []
        group.append(t)
    if len(group) >= 2:
        out.append(statistics.median(group))
    return out


def played_by_clock(samples: list[Sample], full: bool = True) -> list[float]:
    """When each match the clock shows began (autonomous start).

    With [full], only matches with both an autonomous and a driver-control
    start count: a skills run or a clock caught partway is not a match to
    line up. Without it, driver control alone counts too (8 s pause assumed).
    """
    timed = sorted((s for s in samples if s.timer is not None), key=lambda s: s.t)
    if not timed:
        return []
    reads = _clock_reads(Run(None, timed))  # type: ignore[arg-type]
    autos = _phase_starts([t for phase, t in reads if phase == "auto"])
    drivers = _phase_starts([t for phase, t in reads if phase == "driver"])
    if full:
        return [a for a in autos if any(0 <= d - a - AUTON_SECONDS <= 60 for d in drivers)]
    alone = [d - 8 - AUTON_SECONDS for d in drivers
             if not any(0 <= d - a - AUTON_SECONDS <= 60 for a in autos)]
    return sorted(autos + alone)


def _teams_by_time(samples: list[Sample], schedule: list[ScheduledMatch]):
    """(time, teams of this event read then), allowing letters read as digits."""
    lookalike: dict[str, set[str]] = {}
    for match in schedule:
        for team in match.teams:
            lookalike.setdefault(team.translate(_AS_DIGIT), set()).add(team)
    out = []
    for s in samples:
        seen = {t for t in s.tokens if any(t in m.teams for m in schedule)}
        for word in s.words:
            found = lookalike.get(word.translate(_AS_DIGIT))
            if found and len(found) == 1:
                seen |= found
        # A rankings or schedule screen lists many teams and vouches for none.
        if seen and len(seen) <= 4:
            out.append((s.t, seen))
    return out


def _mark_by_start_time(samples, schedule, marks, broadcast_start, duration) -> None:
    """Marks for matches whose start the clock shows when Tournament Manager
    says it started (after the stream's delay), for matches not already found."""
    taken = [m.t + LEAD_SECONDS for m in marks.values()]
    played = [a for a in played_by_clock(samples) if all(abs(a - x) > 30 for x in taken)]
    timed = [(m.started - broadcast_start, m) for m in schedule
             if m.started is not None and m.id not in marks]
    if not played or not timed:
        return
    # Every delay each played match could have: one per recorded start.
    delays = [sorted(a - at for at, _ in timed) for a in played]

    def votes(i: int, d: float) -> int:
        n = 0
        for j, a in enumerate(played):
            if j == i or abs(a - played[i]) > START_NEIGHBOURS:
                continue
            k = bisect.bisect_left(delays[j], d - START_TOLERANCE)
            if k < len(delays[j]) and delays[j][k] <= d + START_TOLERANCE:
                n += 1
        return n

    chosen: dict[int, tuple[float, ScheduledMatch, int]] = {}
    for i, a in enumerate(played):
        scored = sorted(((votes(i, a - at), a - at, m) for at, m in timed),
                        key=lambda row: -row[0])
        best_votes, best_delay, best = scored[0]
        if best_votes < START_VOTES:
            continue
        # The delay must stand out: no other delay nearly as common, and no
        # second recorded start within the tolerance of it.
        rivals = [v for v, d, _ in scored[1:] if abs(d - best_delay) > START_TOLERANCE]
        if rivals and rivals[0] * 2 > best_votes:
            continue
        if any(abs(d - best_delay) <= START_TOLERANCE for _, d, _ in scored[1:]):
            continue
        chosen[i] = (a, best, best_votes)

    # One match per clock start and one clock start per match.
    count: dict[int, int] = {}
    for _, match, _ in chosen.values():
        count[match.id] = count.get(match.id, 0) + 1
    teams = _teams_by_time(samples, schedule)
    found: dict[int, Mark] = {}
    for a, match, _ in chosen.values():
        if count[match.id] > 1:
            continue
        # Teams read while it played (or just before) must not name another match.
        near = set().union(*(seen for t, seen in teams if a - 60 <= t <= a + 130))
        own = sum(team in near for team in match.teams)
        if own <= 1 and any(
            sum(team in near for team in other.teams) >= 3
            for other in schedule if other.id != match.id
        ):
            continue
        t = max(0, round(a - LEAD_SECONDS))
        if duration is not None and t > duration:
            continue
        wider = set().union(*(seen for t2, seen in teams if a - 240 <= t2 <= a + 130))
        seen = sum(team in wider for team in match.teams)
        found[match.id] = Mark(match.id, t, True, "auto", seen)

    # Start times alone can line up by chance on a video of another event
    # with many matches. They count only on a video already shown to be this
    # event's: matches found by name, or most of these showing their own teams.
    shown = sum(mark.teams_seen >= 2 for mark in found.values())
    if any(m.verified for m in marks.values()) or (shown >= 2 and shown * 2 >= len(found)):
        marks.update(found)


def _check_against_clock(marks, schedule, broadcast_start) -> None:
    """Drops a verified mark that disagrees with most of its neighbours.

    Tournament Manager's start time and the stream differ by a steady delay
    (with steps where the stream dropped out). A mark whose delay is more
    than ten minutes from most of its four nearest neighbours' is a misread,
    not a delay.
    """
    if broadcast_start is None:
        return
    by_id = {m.id: m for m in schedule}
    rows = []
    for match_id, mark in marks.items():
        match = by_id[match_id]
        if match.started is None:
            continue
        rows.append((match.started, match_id, mark.t + LEAD_SECONDS - (match.started - broadcast_start)))
    rows.sort()
    bad = []
    for i, (_, match_id, delay) in enumerate(rows):
        near = [rows[j][2] for j in range(i - 2, i + 3) if j != i and 0 <= j < len(rows)]
        disagree = sum(abs(delay - d) > 600 for d in near)
        if disagree > len(near) - disagree:
            bad.append(match_id)
    for match_id in bad:
        del marks[match_id]


def _estimate_missing(marks, schedule, broadcast_start, duration, clock_starts=()) -> None:
    """Timestamps for unverified matches from the nearest verified delays.

    [clock_starts] are the match starts the clock showed. When it showed
    many, an estimate with none near it was played off camera (another
    field) and is left out.
    """
    clock_starts = sorted(clock_starts)
    known = _offsets(marks, schedule, broadcast_start)
    if not known:
        return
    for match in schedule:
        if match.id in marks or match.started is None:
            continue
        at = match.started - broadcast_start
        # A stream shows one field (or the fields it showed verified matches
        # on): a match on another field is not in this video.
        # (A verified match with no field listed, such as an elimination
        # match, says nothing about which fields the stream shows.)
        fields = {row[2] for row in known if row[2] is not None}
        if match.field is not None and fields and match.field not in fields:
            continue
        same = [row for row in known if row[2] == match.field] or known
        nearest = sorted(same, key=lambda row: abs(row[0] - at))[:3]
        # Only between verified matches or close to one: past the ends of
        # what the video shows, an estimate is a guess.
        if abs(nearest[0][0] - at) > 1800:
            continue
        delay = statistics.median(row[1] for row in nearest)
        t = round(at + delay - LEAD_SECONDS)
        if t < 0 or (duration is not None and t > duration):
            continue
        if len(clock_starts) >= 5:
            i = bisect.bisect_left(clock_starts, t + LEAD_SECONDS - 90)
            if i == len(clock_starts) or clock_starts[i] > t + LEAD_SECONDS + 90:
                continue
        marks[match.id] = Mark(match.id, t, False, "estimate")


def schedule_from_robotevents(rows: list[dict]) -> list[ScheduledMatch]:
    """RobotEvents /matches rows as ``ScheduledMatch`` (unknown rounds skipped)."""
    from datetime import datetime

    out = []
    for row in rows:
        kind = ROUND_KINDS.get(row.get("round"))
        if kind is None:
            continue
        instance = 1 if kind in SINGLE_NUMBER_KINDS else int(row.get("instance") or 1)
        teams = tuple(
            str(team["team"]["name"]).upper()
            for alliance in row.get("alliances", [])
            for team in alliance.get("teams", [])
            if team.get("team")
        )
        # Scores are 0-0 until a match is scored.
        points = {a.get("color"): a.get("score") for a in row.get("alliances", [])}
        score = (points.get("red"), points.get("blue"))
        if not all(isinstance(value, int) and value >= 0 for value in score) or not any(score):
            score = None
        started = row.get("started")
        stamp = datetime.fromisoformat(started).timestamp() if started else None
        out.append(
            ScheduledMatch(
                int(row["id"]),
                MatchKey(kind, instance, int(row["matchnum"])),
                teams,
                stamp,
                row.get("field") or None,
                score,
            )
        )
    return out
