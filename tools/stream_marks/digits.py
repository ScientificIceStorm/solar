"""Reads the small numbers on a results screen, which OCR often skips.

They always sit in the same two columns beside the row names and are always
drawn in the same font, so each digit is compared with the ten shapes in
digits.json (averaged from screens read by eye).
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image

SHAPES = Path(__file__).parent / "digits.json"
SIZE = (12, 18)  # width, height of a digit's shape
ROWS = ("PINSPLACED", "PINSOWNED", "MIDFIELD", "MOUSBONUS", "WINPOINT")
# Where the columns are, in row heights either side of the row names' middle.
COLUMN = 7.22


def grid(boxes: list[tuple[str, float, float]]) -> tuple[float, float, float] | None:
    """(middle x, first row's y, row height) from the row names' boxes, given
    as (squashed text, middle x, middle y)."""
    seen = [(row, x, y) for row, name in enumerate(ROWS) for text, x, y in boxes if name in text]
    if len({row for row, _, _ in seen}) < 3 or len({row for row, _, _ in seen}) != len(seen):
        return None
    slope, first = np.polyfit([row for row, _, _ in seen], [y for _, _, y in seen], 1)
    if slope <= 6:
        return None
    return float(np.median([x for _, x, _ in seen])), float(first), float(slope)


def glyphs(grey: np.ndarray, x: float, y: float, pitch: float) -> list[tuple[float, np.ndarray]]:
    """The digits around one spot, left to right, each cut out and resized."""
    half_w, half_h = pitch * 0.85, pitch * 0.42
    box = (x - half_w, y - half_h, x + half_w, y + half_h)
    scale = 40 / pitch
    cell = Image.fromarray(grey).crop(tuple(round(v) for v in box))
    cell = np.asarray(cell.resize((max(1, round(cell.width * scale)), max(1, round(cell.height * scale))), Image.BICUBIC), float)
    low, high = np.percentile(cell, 20), cell.max()
    if high - low < 70:
        return []
    cell = np.clip((cell - low) / (high - low), 0, 1)
    ink = cell.max(0) > 0.42
    out, start = [], None
    for i, on in enumerate([*ink, False]):
        if on and start is None:
            start = i
        elif not on and start is not None:
            part = cell[:, start:i]
            rows = np.flatnonzero(part.max(1) > 0.42)
            if len(rows) and rows[-1] - rows[0] >= 14 and i - start >= 4:
                part = part[rows[0]:rows[-1] + 1]
                # A narrow digit (1) keeps its width inside the shape.
                width = max(part.shape[1], round(part.shape[0] * 0.6))
                full = np.zeros((part.shape[0], width))
                at = (width - part.shape[1]) // 2
                full[:, at:at + part.shape[1]] = part
                shape = np.asarray(Image.fromarray((full * 255).astype(np.uint8)).resize(SIZE, Image.BILINEAR), float) / 255
                out.append((start, shape))
            start = None
    return out


_shapes: dict[str, np.ndarray] | None = None


def shapes() -> dict[str, np.ndarray]:
    global _shapes
    if _shapes is None:
        saved = json.loads(SHAPES.read_text())
        _shapes = {digit: np.array(rows, float).reshape(SIZE[1], SIZE[0]) / 99 for digit, rows in saved.items()}
    return _shapes


def number(cut: list[tuple[float, np.ndarray]]) -> int | None:
    text = ""
    for _, shape in cut:
        ranked = sorted((float(((shape - known) ** 2).mean()), digit) for digit, known in shapes().items())
        if ranked[0][0] > 0.06 or ranked[1][0] < ranked[0][0] * 1.15:
            return None
        text += ranked[0][1]
    return int(text) if 1 <= len(text) <= 2 else None


def cells(rgb: np.ndarray, boxes: list[tuple[str, float, float]]) -> list[int | None] | None:
    """[red pins, yellow, robots, bonus, blue pins, yellow, robots, bonus],
    or None when this is not a results screen."""
    place = grid(boxes)
    if place is None:
        return None
    x, y, pitch = place
    grey = rgb.astype(float).mean(2).astype(np.uint8)
    return [number(glyphs(grey, x + side * COLUMN * pitch, y + row * pitch, pitch)) for side in (-1, 1) for row in range(4)]
