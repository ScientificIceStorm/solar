# Stream marks

Finds the second each match starts in an event's YouTube livestream, so the
app's **Watch this match** button opens the stream right before autonomous.

It reads the Tournament Manager overlay with OCR: the match name (`QUAL 12`,
`SF 1-1`), the match clock and both alliances' team numbers. A match is
marked **verified** only when the overlay showed its name, the clock running
and at least two of its teams (three when two divisions share match names).
The jump point comes from the clock itself (start of autonomous, minus 5 s),
not from RobotEvents times. Matches the overlay never showed get an
**estimate** from the stream delay of the verified matches around them, and
the app says it is approximate. A match that was replayed points at the last
time it was played. A verified mark whose stream delay disagrees by more than
ten minutes with most of its neighbours is thrown out as a misread.

It runs on your PC, because YouTube does not serve video to cloud servers.
Only timestamps are published (to skyloft.tech, which the app reads); no
video is stored or shared. Downloads are kept in `cache/` only with
`--keep-video`.

## Setup (once)

```
pip install yt-dlp av rapidocr-onnxruntime "onnxruntime-gpu[cuda,cudnn]" imageio-ffmpeg numpy pillow
```

Node.js must be installed (yt-dlp needs it for YouTube). Without an NVIDIA
GPU, install `onnxruntime` instead of `onnxruntime-gpu`: it works, about five
times slower. The RobotEvents key comes from `assets/config/solar.local.json`
(or `ROBOEVENTS_API_KEY`).

## Use

Finished streams (the webcasts the event lists, or `--video` ids):

```
python tools/stream_marks/marks.py vod RE-V5RC-26-4212 --publish
python tools/stream_marks/marks.py vod RE-V5RC-26-4212 --video 2zEb_1fk8wU --publish
```

A stream that is live (or scheduled; it waits): marks appear about a minute
after each match ends. When the stream ends it indexes the finished video,
which rechecks every mark.

```
python tools/stream_marks/marks.py live RE-V5RC-26-4597 --video <id> --publish
```

One `live` per stream: an event streaming two fields runs it twice.

Publishing needs `STREAM_MARKS_TOKEN` set to the same secret as the
Cloudflare Pages variable of that name. `publish <sku>` resends saved
results. Results are saved in `out/<sku>.json`.

Speed: a 7-hour stream takes about 15 minutes to download at 480p and about
6 minutes to read on an RTX 4080 (one frame every 4–5 s).

## Tests

```
python -m pytest tools/stream_marks -q
```
