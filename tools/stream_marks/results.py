"""Reads the results screen Tournament Manager shows after each match.

The screen lists, for both alliances, the alliance-colored pins placed, the
yellow pins owned, the robots in the midfield and the autonomous bonus. The
stream's OCR (one frame every few seconds) already holds that screen's text,
but small single digits are often missed. Three facts put them back:

- the official score is 5 a pin, 10 a yellow pin, 8 a robot in the midfield,
  and a bonus of 12 to one alliance or 6 to each;
- every number that was read belongs to the row it was read next to;
- the scoreboard shows BONUS on the alliance that won autonomous.

``solve`` lists every breakdown that fits all of it. A number is kept only
when every one of those breakdowns agrees on it, so nothing here is a guess.
Pure logic, like core.py: no video or network code.
"""

from __future__ import annotations

import collections
import re
from dataclasses import dataclass, field

import core

PIN, YELLOW, ROBOT = 5, 10, 8
BONUSES = ((12, 0), (0, 12), (6, 6), (0, 0))
# More than either alliance can have on the field.
MOST_PINS, MOST_YELLOW = 40, 40
ROWS = ("PINSPLACED", "PINSOWNED", "MIDFIELD", "MOUSBONUS", "WINPOINT")
NUMBER = re.compile(r"^\d{1,3}$")


def squash(text: str) -> str:
    return re.sub(r"[^A-Z0-9:-]", "", text.upper())


@dataclass
class Screen:
    """One frame of a results screen: its match and the numbers on it, each
    with the rows it can belong to (-1 is above the first row)."""

    t: float
    key: core.MatchKey
    numbers: list[tuple[int, int, int]] = field(default_factory=list)  # value, row, row
    tokens: frozenset[str] = frozenset()
    # Every number, read by digits.py: red pins, yellow, robots, bonus, then blue.
    cells: list[int | None] | None = None


def read_screen(t: float, texts: list[str], cells: list[int | None] | None = None) -> Screen | None:
    words = [squash(text) for text in texts]
    rows = [next((i for i, word in enumerate(words) if name in word), None) for name in ROWS]
    if sum(row is not None for row in rows) < 3:
        return None
    keys = {key for key in map(core.parse_label, texts) if key}
    if len(keys) != 1:
        return None
    seen = [(at, row) for row, at in enumerate(rows) if at is not None]
    if seen != sorted(seen):
        return None
    first, last = seen[0][0], seen[-1][0]
    name = max(i for i, text in enumerate(texts) if core.parse_label(text))
    numbers = []
    for i in range(name + 1, min(last + 4, len(words))):
        if i > last and ("ALLIANCE" in words[i] or not NUMBER.match(words[i])):
            break
        if not NUMBER.match(words[i]):
            continue
        above = max((row for at, row in seen if at < i), default=-1)
        below = min((row for at, row in seen if at > i), default=len(ROWS) - 1)
        numbers.append((int(words[i]), above, below))
    return Screen(t, keys.pop(), numbers, frozenset(
        token for word in texts for token in re.findall(r"\b\d{1,5}[A-Z]\b", word.upper())), cells)


def total(side: tuple) -> int:
    return PIN * side[0] + YELLOW * side[1] + ROBOT * side[2] + side[3]


def solve(red: int, blue: int, screens: list[Screen] = (), bonus: tuple[int, int] | None = None) -> list[tuple]:
    """Every (red, blue) breakdown that gives the official score and explains
    the numbers read. Each side is (pins, yellow, robots, bonus)."""

    def sides(score: int, extra: int) -> list[tuple]:
        out = []
        for robots in range(3):
            rest = score - extra - ROBOT * robots
            if rest < 0 or rest % PIN:
                continue
            for yellow in range(min(MOST_YELLOW, rest // YELLOW) + 1):
                pins = (rest - YELLOW * yellow) // PIN
                if pins <= MOST_PINS:
                    out.append((pins, yellow, robots, extra))
        return out

    # The digit reader saw every number and they add up: nothing to work out.
    for screen in screens:
        if screen.cells and None not in screen.cells:
            r, b = tuple(screen.cells[:4]), tuple(screen.cells[4:])
            if total(r) == red and total(b) == blue and (r[3], b[3]) in BONUSES:
                return [(r, b)]

    # What was read, as "row a or b shows v": the same read in several frames
    # counts once, and one that turns up in a single frame of many is a slip.
    reads = collections.Counter()
    for screen in screens:
        left = [red, blue]
        for value, above, below in screen.numbers:
            if value in left and value > 12:
                left.remove(value)
                continue
            reads[(value, above, below)] += 1
    need = 2 if len(screens) >= 5 else 1
    facts = [read for read, count in reads.items() if count >= need]

    fits = []
    for extra in BONUSES:
        if bonus and extra != bonus:
            continue
        for r in sides(red, extra[0]):
            for b in sides(blue, extra[1]):
                if r[1] + b[1] > MOST_YELLOW:
                    continue
                if all(explains(r, b, value, above, below, red, blue) for value, above, below in facts):
                    fits.append((r, b))
    return fits


def explains(r, b, value, above, below, red, blue) -> bool:
    if value in (red, blue):
        return True  # the big score, which sits between the same rows
    if below >= 3 and value < 10:
        return True  # a lone digit down here is a clipped 12 as often as a real read
    for row in range(max(above, 0), min(below, 3) + 1):
        if value in (r[row], b[row]):
            return True
    return False


def agreed(fits: list[tuple]) -> dict | None:
    """What every fitting breakdown says. None for a number they differ on."""
    if not fits:
        return None
    out = []
    for side in (0, 1):
        out.append([values.pop() if len(values) == 1 else None
                    for values in ({fit[side][i] for fit in fits} for i in range(4))])
    return {"red": out[0], "blue": out[1]}


def board_bonus(texts: list[str]) -> str:
    """Which alliance the scoreboard shows BONUS on: "R", "B", "RB" or ""."""
    words = [squash(text) for text in texts]
    blue = next((i for i, word in enumerate(words) if word.startswith("BLUEALL")), None)
    red = next((i for i, word in enumerate(words) if word.startswith("REDALL")), None)
    if red is None or blue is None or red > blue or any("PINSPLACED" in word for word in words):
        return ""
    spots = [i for i, word in enumerate(words) if word == "BONUS"]
    return ("R" if any(red < i < blue for i in spots) else "") + ("B" if any(i > blue for i in spots) else "")


# --- A whole stream ----------------------------------------------------------


def plain(key: core.MatchKey) -> tuple:
    return key.kind, 1 if key.kind in core.SINGLE_NUMBER_KINDS else key.instance, key.number


def read_stream(rows: list[tuple], schedule: list[core.ScheduledMatch]) -> dict[int, dict]:
    """The breakdown of every scored match whose results screen the stream
    showed. [rows]: (t, texts) or (t, texts, cells) for each frame."""
    shows: list[tuple[tuple, list[Screen], collections.Counter]] = []
    boards: dict[tuple, collections.Counter] = {}
    last: dict[tuple, float] = {}
    for t, texts, *more in rows:
        screen = read_screen(t, texts, more[0] if more else None)
        if screen:
            key = plain(screen.key)
            if shows and shows[-1][0] == key and t - shows[-1][1][-1].t < 120:
                shows[-1][1].append(screen)
            else:
                shows.append((key, [screen], boards.pop(key, collections.Counter())))
            continue
        keys = {key for key in map(core.parse_label, texts) if key}
        if len(keys) != 1 or not any("REDALL" in squash(text) for text in texts):
            continue
        key = plain(keys.pop())
        if t - last.get(key, t) > 300:
            boards.pop(key, None)  # a replay starts over
        boards.setdefault(key, collections.Counter())[board_bonus(texts)] += 1
        last[key] = t

    by_key: dict[tuple, list[core.ScheduledMatch]] = {}
    for match in schedule:
        if match.score:
            by_key.setdefault(plain(match.key), []).append(match)
    ends = _ends(rows)
    out: dict[int, dict] = {}
    for key, screens, board in shows:
        teams = frozenset().union(*(screen.tokens for screen in screens))
        ranked = sorted(((sum(team in teams for team in match.teams), match) for match in by_key.get(key, [])),
                        key=lambda row: -row[0])
        if not ranked or ranked[0][0] < 2 or (len(ranked) > 1 and ranked[1][0] == ranked[0][0]):
            continue
        match = ranked[0][1]
        fits = _fits(match.score, screens, board)
        found = agreed(fits)
        if not found:
            continue
        found["shown"] = round(screens[0].t)
        before = [end for end in ends.get(key, []) if 0 <= screens[0].t - end < 1200]
        if before:
            found["end"] = round(before[-1])
        out[match.id] = found
    return out


def _fits(score: tuple[int, int], screens: list[Screen], board: collections.Counter) -> list[tuple]:
    # The screen must show the official score: a replayed or corrected match can differ.
    seen = collections.Counter(value for screen in screens for value in {row[0] for row in screen.numbers})
    if not any(seen[value] for value in score if value > 12):
        return []
    if any(value > MOST_PINS and value not in score and count * 2 >= len(screens) for value, count in seen.items()):
        return []
    board = collections.Counter({side: count for side, count in board.items() if side})
    if sum(board.values()) >= 3:
        side, count = board.most_common(1)[0]
        if count > 0.8 * sum(board.values()):
            fits = solve(*score, screens, {"R": (12, 0), "B": (0, 12), "RB": (6, 6)}[side])
            if fits:
                return fits
    return solve(*score, screens)


def _ends(rows: list[tuple]) -> dict[tuple, list[float]]:
    """When the match clock reached 0:00, by match name."""
    out: dict[tuple, list[float]] = {}
    for run in core.find_runs([core.read_sample(t, texts) for t, texts, *_ in rows]):
        driver = core._consistent([t for phase, t in core._clock_reads(run) if phase == "driver"])
        if driver is not None:
            out.setdefault(plain(run.key), []).append(driver + core.DRIVER_SECONDS)
    return out
