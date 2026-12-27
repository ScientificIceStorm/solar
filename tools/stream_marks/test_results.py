"""Tests for results.py and digits.py. Run: python -m pytest tools/stream_marks -q"""

import json

import numpy as np

import digits
import results
from core import MatchKey, ScheduledMatch

ROWS = ["Alliance-colored Pins Placed", "Yellow Pins Owned", "Robots in Midfield", "Autonomous Bonus", "Autonomous Win Point"]
TEAMS = ("1082M", "2140D", "2145X", "42652C")


def screen_texts(name="Qualifier #119", red=156, blue=140, numbers=()):
    """A results screen as OCR returns it: a name, teams, scores and rows, with some of the numbers."""
    out = [name, *TEAMS, str(red), str(blue)]
    for row, label in enumerate(ROWS):
        out += [label, *(str(value) for at, value in numbers if at == row)]
    return out


def match(score=(156, 140), id=7):
    return ScheduledMatch(id, MatchKey("Q", 1, 119), TEAMS, None, None, score)


def test_every_breakdown_found_gives_the_official_score():
    fits = results.solve(156, 140)
    assert ((2, 13, 2, 0), (8, 8, 1, 12)) in fits
    assert all(results.total(red) == 156 and results.total(blue) == 140 for red, blue in fits)


def test_only_what_every_fit_agrees_on_is_kept():
    assert results.agreed([((1, 2, 0, 12), (0, 1, 2, 0)), ((3, 1, 0, 12), (0, 1, 2, 0))]) == {
        "red": [None, None, 0, 12], "blue": [0, 1, 2, 0]}
    assert results.agreed([]) is None


def test_a_full_reading_counts_only_when_it_adds_up():
    right = [2, 13, 2, 0, 8, 8, 1, 12]
    rows = [(100.0, screen_texts(), right)]
    assert results.read_stream(rows, [match()])[7] | {"end": 0} == {
        "red": right[:4], "blue": right[4:], "shown": 100, "end": 0}
    wrong = [3, *right[1:]]
    found = results.read_stream([(100.0, screen_texts(), wrong)], [match()])
    assert found[7]["red"][0] is None


def test_a_screen_with_another_score_or_other_teams_is_left_out():
    cells = [2, 13, 2, 0, 8, 8, 1, 12]
    assert results.read_stream([(100.0, screen_texts(red=99, blue=71), cells)], [match()]) == {}
    other = ScheduledMatch(8, MatchKey("Q", 1, 119), ("1A", "2B", "3C", "4D"), None, None, (156, 140))
    assert results.read_stream([(100.0, screen_texts(), cells)], [other]) == {}
    assert results.read_screen(5.0, ["Qualifier #119", "RED ALLIANCE", "BLUE ALLIANCE", "1:05"]) is None


def paint(image, digit, x, y, height):
    shape = digits.shapes()[digit]
    for row in range(height):
        for column in range(round(height * 0.6)):
            value = shape[row * digits.SIZE[1] // height, column * digits.SIZE[0] // round(height * 0.6)]
            image[y - height // 2 + row, x - round(height * 0.3) + column] = 40 + 200 * value


def test_digits_are_read_beside_their_rows():
    saved = json.loads(digits.SHAPES.read_text())
    assert sorted(saved) == list("0123456789")
    pitch, wanted = 40, [2, 7, 1, 0, 8, 4, 2, 6]
    image = np.full((400, 900), 40.0)
    for at, value in enumerate(wanted):
        side = -1 if at < 4 else 1
        paint(image, str(value), round(450 + side * digits.COLUMN * pitch), 80 + at % 4 * pitch, 26)
    boxes = [(name, 450, 80 + row * pitch) for row, name in enumerate(digits.ROWS)]
    read = digits.cells(np.repeat(image[:, :, None], 3, 2).astype(np.uint8), boxes)
    assert all(got in (want, None) for got, want in zip(read, wanted)), read
    assert sum(got is not None for got in read) >= 6, read
    assert digits.cells(np.zeros((10, 10, 3), np.uint8), boxes[:2]) is None
