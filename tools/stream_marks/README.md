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

Some overlays show the clock but never the match name (a screen on the far
wall, a league's own overlay). There a match is also **verified** when the
clock shows it starting, autonomous then driver control, at the second
Tournament Manager recorded its start plus the stream's delay, and at least
three other matches nearby share that delay to within 6 s with no other
recorded start that close. Start times alone could line up by chance on
another event's video, so they count only on a video already shown to be
this event's: matches found by name, or most of these matches showing two or
more of their own teams. Checked against 137 name-verified marks with the
names hidden: all 137 found again within 3 s, none wrong; 36 pairings of a
schedule with another event's video: no marks.

It runs on your PC, because YouTube does not serve video to cloud servers.
Only timestamps are published (to skyloft.tech, which the app reads); no
video is stored or shared. Downloads are kept in `cache/` only with
`--keep-video`.

## Setup (once)

```
pip install -U "yt-dlp[default]" av rapidocr-onnxruntime "onnxruntime-gpu[cuda,cudnn]" imageio-ffmpeg numpy pillow
```

Node.js must be installed (yt-dlp needs it for YouTube, with the solver that
`[default]` brings). Run that line again when lookups start failing: YouTube
changes often and an old yt-dlp stops working. Without an NVIDIA
GPU, install `onnxruntime` instead of `onnxruntime-gpu`: it works, about five
times slower. The RobotEvents key comes from `assets/config/solar.local.json`
(or `ROBOEVENTS_API_KEY`).

## Automatic (set up on this PC)

```
python tools/stream_marks/marks.py install
```

Task Scheduler runs `marks.py start` every 15 minutes, which starts the
watcher (`marks.py auto`) in the background if it is not already running, so
it runs whenever you are signed in. It:

- finds the season's events that are on now, ended in the last 3 days, or
  are leagues (searched every 6 hours for their latest meet);
- finds their YouTube streams: links the event posted (RobotEvents,
  skyloft.tech, vrchq.app), the channels those links point to, and a YouTube
  search for the event's name. A wrong video from search costs a download but
  gets no marks, because a match is only marked when its teams are on screen;
- follows up to 10 live streams at once, indexes up to 3 finished ones at
  once (YouTube limits each download, so parallel jobs are faster overall),
  and publishes to skyloft.tech as each finishes;
- keeps Windows from sleeping while it follows a live stream.

Every lookup takes a turn, 15 s apart across all jobs, and a finished video is
only ever looked up once. If YouTube still answers "Sign in to confirm you're
not a bot", everything leaves it alone for 30 minutes, doubling to 6 hours
while that goes on; events due in the meantime are searched afterwards.
After updating this code, end the running watcher (sign out, or end its
Python process): Task Scheduler starts the new one within 15 minutes.

`marks.py status` shows what it is doing; its log is `out/auto.log` (one log
per job in `out/logs/`). `marks.py uninstall` stops Windows starting it.
Nothing runs while the PC is off or signed out; a free cloud server cannot
do this instead, because YouTube refuses video to cloud servers.

## By hand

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
