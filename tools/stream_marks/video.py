"""Frames from YouTube streams (finished or live) and OCR of their overlay."""

from __future__ import annotations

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


# --- Asking YouTube politely ---------------------------------------------------
# Every lookup on this PC (a video's details, a channel, a search, the start
# of a download) takes a turn, LOOKUP_GAP apart whichever process asks. Too
# many requests and YouTube answers "Sign in to confirm you're not a bot".
# That is a no: every process then leaves it alone (30 min, doubling to 6 h
# while it goes on). Downloads and live streams already open carry on.

OUT = Path(__file__).parent / "out"
PAUSE_FILE = OUT / "youtube-pause.json"
TURN_FILE = OUT / "youtube-turn.json"
LOOKUP_GAP = 15.0  # seconds: 240 an hour at the very most
PAUSE_MINUTES = 30
PAUSE_MOST = 6 * 60


class YouTubePaused(RuntimeError):
    pass


def refused(error: object) -> bool:
    """Whether YouTube turned this PC away, rather than one video being
    unavailable. "Sign in to confirm your age" is about the video."""
    text = str(error).lower().replace("\u2019", "'")
    return any(sign in text for sign in (
        "not a bot", "http error 429", "too many requests", "rate-limited", "lookups are paused",
    ))


def youtube_paused() -> float:
    """Seconds left of a pause on YouTube lookups (0 when none)."""
    try:
        until = json.loads(PAUSE_FILE.read_text(encoding="utf-8"))["until"]
    except (OSError, ValueError, KeyError):
        return 0.0
    return max(0.0, until - time.time())


def note_youtube_error(error: Exception) -> bool:
    """Starts (or lengthens) a pause if [error] is YouTube turning us away."""
    if isinstance(error, YouTubePaused):
        return True
    if not refused(error):
        return False
    if youtube_paused():
        return True
    now = time.time()
    try:
        last = json.loads(PAUSE_FILE.read_text(encoding="utf-8"))
        # Three quiet hours after a pause and the next one starts small again.
        level = last.get("level", 0) if now - last["until"] < 3 * 3600 else 0
    except (OSError, ValueError, KeyError):
        level = 0
    minutes = min(PAUSE_MOST, PAUSE_MINUTES * 2 ** level)
    PAUSE_FILE.parent.mkdir(parents=True, exist_ok=True)
    PAUSE_FILE.write_text(json.dumps({"until": now + minutes * 60, "level": level + 1}), encoding="utf-8")
    return True


def youtube_turn() -> None:
    """Waits for this PC's next turn to ask YouTube something. Raises
    YouTubePaused as soon as YouTube has turned anyone here away."""
    from auto import file_lock

    TURN_FILE.parent.mkdir(parents=True, exist_ok=True)
    while True:
        if youtube_paused():
            raise YouTubePaused("YouTube lookups are paused (bot check)")
        lock = file_lock(TURN_FILE.with_suffix(".lock"))
        wait = 0.5
        if lock is not None:
            try:
                try:
                    last = json.loads(TURN_FILE.read_text(encoding="utf-8"))["at"]
                except (OSError, ValueError, KeyError):
                    last = 0.0
                now = time.time()
                wait = last + LOOKUP_GAP - now
                if wait <= 0 or wait > LOOKUP_GAP:  # (the clock was set back)
                    TURN_FILE.write_text(json.dumps({"at": now}), encoding="utf-8")
                    return
            finally:
                lock.close()
        time.sleep(min(wait, 2.0))


def video_info(video_id: str) -> dict:
    youtube_turn()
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
        h, w = rgb.shape[:2]
        if w != OCR_WIDTH:
            from PIL import Image

            rgb = np.asarray(Image.fromarray(rgb).resize((OCR_WIDTH, round(h * OCR_WIDTH / w))))
        result, _ = self._ocr(rgb)
        return [row[1] for row in result or []]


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
        # Parallel fragments are faster; on Windows a fragment file is
        # sometimes gone when yt-dlp merges it, so the retry uses one.
        for workers in (4, 1):
            youtube_turn()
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
                if note_youtube_error(failed):
                    # Turned away: asking again would only make it longer.
                    _remove_parts(folder, video_id)
                    raise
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
    on_frame: Callable[[float, list[str]], None] | None = None,
    workers: int = OCR_WORKERS,
) -> list[tuple[float, list[str]]]:
    """OCR text of a keyframe every [every] seconds from [start] on.

    Decoding runs ahead on this thread while [workers] OCR readers (each with
    its own model session) read frames in parallel; results come back in order.
    """
    import queue

    free: queue.Queue[Reader] = queue.Queue()
    free.put(reader)
    for _ in range(workers - 1):
        free.put(Reader())

    def read(rgb: np.ndarray) -> list[str]:
        own = free.get()
        try:
            return own.texts(rgb)
        finally:
            free.put(own)

    out = []
    with ThreadPoolExecutor(max_workers=workers) as pool:
        pending = []
        for t, rgb in keyframes(path, every, start):
            pending.append((t, pool.submit(read, rgb)))
            while len(pending) > 4 * workers:
                ft, fut = pending.pop(0)
                texts = fut.result()
                out.append((ft, texts))
                if on_frame:
                    on_frame(ft, texts)
        for ft, fut in pending:
            texts = fut.result()
            out.append((ft, texts))
            if on_frame:
                on_frame(ft, texts)
    return out


# --- Live streams ----------------------------------------------------------

_SQ = re.compile(r"/sq/(\d+)/")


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
