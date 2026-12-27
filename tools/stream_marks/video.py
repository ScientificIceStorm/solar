"""Frames from YouTube streams (finished or live) and OCR of their overlay."""

from __future__ import annotations

import bisect
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Callable, Iterator

import av
import numpy as np
import yt_dlp

import digits
import results

YTDLP_BASE = {
    "quiet": True,
    "no_warnings": True,
    "skip_download": True,
    # YouTube's player script needs a JavaScript runtime to give full formats.
    "js_runtimes": {"node": {}},
}
# 480p is enough for the overlay's text and a tenth of 1080p's download. HLS
# first: YouTube cuts long single-file (https) downloads off with 403s.
FORMATS = [
    "bv*[height<=480][vcodec^=avc1][protocol^=m3u8]",
    "bv*[height<=480][vcodec^=avc1][protocol=https]",
    "bv*[height<=480]",
]
FORMAT = "/".join(FORMATS)
OCR_WIDTH = 854


# --- YouTube's bot check ------------------------------------------------------
# Too many requests and YouTube answers "Sign in to confirm you're not a bot"
# for a while. Every process here then pauses new lookups; downloads and live
# streams already open carry on. Asking again soon is what keeps the check up,
# so the pause doubles from an hour to two days for as long as it goes on. The
# website does not wait for this: it places matches by the official clock.

PAUSE_FILE = Path(__file__).parent / "out" / "youtube-pause.json"


class YouTubePaused(RuntimeError):
    pass


def youtube_paused() -> float:
    """Seconds left of a pause on YouTube lookups (0 when none)."""
    try:
        until = json.loads(PAUSE_FILE.read_text(encoding="utf-8"))["until"]
    except (OSError, ValueError, KeyError):
        return 0.0
    return max(0.0, until - time.time())


LONGEST_PAUSE = 48 * 60  # minutes


def pause_after(level: int, quiet: float | None) -> tuple[int, int]:
    """(minutes to pause, level it counts as). [quiet]: seconds since the last
    pause ended; three days without a check starts again from an hour."""
    if quiet is None or quiet > 3 * 24 * 3600:
        level = 0
    level = min(level, 6)
    return min(LONGEST_PAUSE, 60 * 2 ** level), level


def last_pause_age() -> float | None:
    try:
        return time.time() - json.loads(PAUSE_FILE.read_text(encoding="utf-8"))["until"]
    except (OSError, ValueError, KeyError):
        return None


def note_youtube_error(error: Exception) -> bool:
    """Starts (or lengthens) a pause if [error] is YouTube's bot check."""
    text = str(error).lower()
    if "not a bot" not in text and "confirm you" not in text and "429" not in text:
        return False
    if youtube_paused():
        return True
    try:
        level = json.loads(PAUSE_FILE.read_text(encoding="utf-8")).get("level", 0)
    except (OSError, ValueError):
        level = 0
    minutes, level = pause_after(level, last_pause_age())
    PAUSE_FILE.parent.mkdir(parents=True, exist_ok=True)
    PAUSE_FILE.write_text(json.dumps({"until": time.time() + minutes * 60, "level": level + 1}), encoding="utf-8")
    return True


def video_info(video_id: str) -> dict:
    if youtube_paused():
        raise YouTubePaused("YouTube lookups are paused (bot check)")
    try:
        with yt_dlp.YoutubeDL({**YTDLP_BASE, "format": FORMAT}) as ydl:
            return ydl.extract_info(f"https://www.youtube.com/watch?v={video_id}", download=False)
    except Exception as error:
        note_youtube_error(error)
        raise


# --- OCR -------------------------------------------------------------------


class Reader:
    """RapidOCR on the GPU when there is one."""

    def __init__(self) -> None:
        from rapidocr_onnxruntime import RapidOCR

        try:
            import onnxruntime

            onnxruntime.set_default_logger_severity(3)
            # Loads CUDA from the nvidia-* pip packages that
            # onnxruntime-gpu[cuda,cudnn] installs.
            if hasattr(onnxruntime, "preload_dlls"):
                onnxruntime.preload_dlls()
            cuda = "CUDAExecutionProvider" in onnxruntime.get_available_providers()
        except Exception:  # noqa: BLE001
            cuda = False
        self._ocr = RapidOCR(det_use_cuda=cuda, rec_use_cuda=cuda, cls_use_cuda=cuda, use_cls=False)

    def texts(self, rgb: np.ndarray) -> list[str]:
        return self.read(rgb)[0]

    def read(self, rgb: np.ndarray) -> tuple[list[str], list[int | None] | None]:
        """The frame's text and, on a results screen, its numbers (digits.py)."""
        h, w = rgb.shape[:2]
        if w != OCR_WIDTH:
            from PIL import Image

            rgb = np.asarray(Image.fromarray(rgb).resize((OCR_WIDTH, round(h * OCR_WIDTH / w))))
        result, _ = self._ocr(rgb)
        result = result or []
        texts = [row[1] for row in result]
        if not any("placed" in text.lower() or "owned" in text.lower() for text in texts):
            return texts, None
        boxes = [(results.squash(text), sum(p[0] for p in box) / 4, sum(p[1] for p in box) / 4)
                 for box, text, *_ in result]
        return texts, digits.cells(rgb, boxes)


# --- Finished videos -------------------------------------------------------


def download(video_id: str, folder: Path) -> Path:
    """The video at 480p, no audio, in [folder] (kept for a rerun)."""
    folder.mkdir(parents=True, exist_ok=True)
    existing = [p for p in folder.glob(f"{video_id}.*") if p.suffix in (".mp4", ".webm", ".mkv")]
    if existing:
        return existing[0]
    try:
        import imageio_ffmpeg

        ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:  # noqa: BLE001
        ffmpeg = None
    error: Exception | None = None
    for fmt in FORMATS:
        # Eight parallel fragments is fast; on Windows a fragment file is
        # sometimes gone when yt-dlp merges it, so the retry uses one.
        for workers in (8, 1):
            options = {
                **YTDLP_BASE,
                "skip_download": False,
                "format": fmt,
                "outtmpl": str(folder / f"{video_id}.%(ext)s"),
                "concurrent_fragment_downloads": workers,
                "retries": 10,
                "fragment_retries": 10,
                "noprogress": True,
                **({"ffmpeg_location": ffmpeg} if ffmpeg else {}),
            }
            try:
                with yt_dlp.YoutubeDL(options) as ydl:
                    ydl.download([f"https://www.youtube.com/watch?v={video_id}"])
                done = [p for p in folder.glob(f"{video_id}.*") if p.suffix in (".mp4", ".webm", ".mkv")]
                if done:
                    return done[0]
            except Exception as failed:  # noqa: BLE001
                error = failed
            _remove_parts(folder, video_id)
    raise RuntimeError(f"Could not download {video_id}: {error}")


def _remove_parts(folder: Path, video_id: str) -> None:
    time.sleep(2)  # let yt-dlp's threads let go of their files
    for part in folder.glob(f"{video_id}.*"):
        try:
            part.unlink()
        except OSError:
            pass


def keyframes(path: Path, every: float, start: float = 0.0) -> Iterator[tuple[float, np.ndarray]]:
    """A keyframe at least [every] seconds after the last one, with its time."""
    with av.open(str(path)) as container:
        stream = container.streams.video[0]
        stream.codec_context.skip_frame = "NONKEY"
        if start > 0:
            container.seek(int(start / stream.time_base), stream=stream, backward=True)
        last = -1e9
        for frame in container.decode(stream):
            if frame.time is None:
                continue
            t = float(frame.time)
            if t < start or t - last < every:
                continue
            last = t
            yield t, frame.to_ndarray(format="rgb24")


OCR_WORKERS = 2  # OCR is bound by Python around each GPU call: two in parallel read ~1.5x as fast


def ocr_video(
    path: Path,
    every: float,
    reader: Reader,
    start: float = 0.0,
    on_frame: Callable[[float, list[str], list | None], None] | None = None,
    workers: int = OCR_WORKERS,
) -> list[tuple[float, list[str], list | None]]:
    """OCR text (and results-screen numbers) of a keyframe every [every] seconds from [start] on.

    Decoding runs ahead on this thread while [workers] OCR readers (each with
    its own model session) read frames in parallel; results come back in order.
    """
    import queue

    free: queue.Queue[Reader] = queue.Queue()
    free.put(reader)
    for _ in range(workers - 1):
        free.put(Reader())

    def read(rgb: np.ndarray) -> tuple[list[str], list | None]:
        own = free.get()
        try:
            return own.read(rgb)
        finally:
            free.put(own)

    out = []
    with ThreadPoolExecutor(max_workers=workers) as pool:
        pending = []
        for t, rgb in keyframes(path, every, start):
            pending.append((t, pool.submit(read, rgb)))
            while len(pending) > 4 * workers:
                ft, fut = pending.pop(0)
                out.append((ft, *fut.result()))
                if on_frame:
                    on_frame(*out[-1])
        for ft, fut in pending:
            out.append((ft, *fut.result()))
            if on_frame:
                on_frame(*out[-1])
    return out


# --- Live streams ----------------------------------------------------------

_SQ = re.compile(r"/sq/(\d+)/")


class SeekableVideo:
    """Single frames of a finished video without downloading the rest of it."""

    def __init__(self, info: dict) -> None:
        self.url = LivePlaylist._hls_url(info)
        with urllib.request.urlopen(self.url, timeout=30) as response:
            lines = response.read().decode("utf-8", "replace").splitlines()
        self.parts, at, length = [], 0.0, 0.0  # (start, url)
        for line in lines:
            if line.startswith("#EXTINF:"):
                length = float(line[8:].split(",")[0])
            elif line and not line.startswith("#"):
                self.parts.append((at, line))
                at += length

    def frame(self, t: float) -> tuple[float, np.ndarray] | None:
        i = max(0, bisect.bisect_right([start for start, _ in self.parts], t) - 1)
        start, url = self.parts[i]
        got = LivePlaylist.frame(None, url)  # type: ignore[arg-type]
        return (start + got[0], got[1]) if got else None


class LivePlaylist:
    """A live stream's HLS playlist, read as it grows.

    YouTube numbers a live broadcast's segments from its start (the ``sq``
    in each segment URL) and every segment lasts the target duration, so
    segment N begins N x duration seconds into the broadcast, which is where
    it sits in the finished video too.
    """

    def __init__(self, info: dict) -> None:
        self.video_id = info["id"]
        self._info = info
        self.url = self._hls_url(info)
        self.duration = 5.0

    @staticmethod
    def _hls_url(info: dict) -> str:
        formats = [
            f for f in info.get("formats", [])
            if f.get("protocol", "").startswith("m3u8") and f.get("vcodec") not in (None, "none")
        ]
        fitting = [f for f in formats if (f.get("height") or 0) <= 480] or formats
        if not fitting:
            raise RuntimeError("This live stream has no HLS video formats.")
        best = max(fitting, key=lambda f: f.get("height") or 0)
        return best["url"]

    def refresh(self) -> None:
        self._info = video_info(self.video_id)
        self.url = self._hls_url(self._info)

    def segments(self) -> list[tuple[int, str]]:
        """(sequence number, URL) of the segments listed right now."""
        with urllib.request.urlopen(self.url, timeout=20) as response:
            text = response.read().decode("utf-8", "replace")
        target = re.search(r"#EXT-X-TARGETDURATION:(\d+(?:\.\d+)?)", text)
        if target:
            self.duration = float(target[1])
        media = re.search(r"#EXT-X-MEDIA-SEQUENCE:(\d+)", text)
        sequence = int(media[1]) if media else 0
        out = []
        for line in text.splitlines():
            if line and not line.startswith("#"):
                found = _SQ.search(line)
                out.append((int(found[1]) if found else sequence, line))
                sequence += 1
        return out

    def frame(self, url: str) -> tuple[float, np.ndarray] | None:
        """The first keyframe of one segment and its offset in the segment."""
        with urllib.request.urlopen(url, timeout=20) as response:
            data = response.read()
        with tempfile.NamedTemporaryFile(suffix=".ts", delete=False) as handle:
            handle.write(data)
            name = handle.name
        try:
            with av.open(name) as container:
                stream = container.streams.video[0]
                first = None
                for frame in container.decode(stream):
                    if frame.time is None:
                        continue
                    if first is None:
                        first = float(frame.time)
                    if frame.key_frame:
                        return float(frame.time) - first, frame.to_ndarray(format="rgb24")
        finally:
            os.unlink(name)
        return None
