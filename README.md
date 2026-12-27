![Solar: scouting and match data for VEX V5 Robotics Competition teams](docs/images/banner.png)

<p align="center">
  <a href="https://skyloft.tech">Website</a> ·
  <a href="https://apps.apple.com/app/solarscout/id6762175806">iPhone app</a> ·
  <a href="#getting-started">Getting started</a> ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

Solar helps VEX V5 Robotics Competition (VRC) teams scout opponents and follow
events. It is a website, [skyloft.tech](https://skyloft.tech), and a Flutter
app, SolarScout, both built on RobotEvents data. ScoutVision (beta) goes a step
further and reads match video to track robots and scoring.

Solar is a student-built, non-commercial project. It is not affiliated with or
endorsed by VEX Robotics, the REC Foundation or RobotEvents.

![The World Skills leaderboard on skyloft.tech](docs/images/web-skills.jpg)

## Features

**Website**

- World Skills leaderboards with season, grade, region and team filters
- Team rankings from every match of the season and how good the opponents were, and side-by-side comparison of
  up to four teams, including OPR, DPR and CCWM estimates where available
- Team profiles and per-event scouting reports
- Event calendar, U.S. event map, and division pages with standings, schedules
  and brackets
- Match results with estimated win probabilities, and links into event video
  at the time of the match

**App**

- Your next match, standing and results, for your team and teams you follow
- Events and rankings
- Match timer and skills timer, a score calculator on the Override field, and
  field notes
- iOS widgets and a Live Activity for the next match

**ScoutVision (beta)**

- 3D replays of Override matches with robot tracks and a scrubbable timeline
- Estimates of goal stacks, pins and toggle ownership, with coverage warnings
  where the camera could not see well
- A browser-based Match studio for building a replay from your own video

| Home | Events | Score calculator | Match timer |
|:---:|:---:|:---:|:---:|
| ![Home screen](docs/images/app-home.png) | ![Events screen](docs/images/app-events.png) | ![Score calculator](docs/images/app-score.png) | ![Match timer](docs/images/app-timer.png) |

<sub>App screens are rendered by the test suite with sample data.</sub>

## Technology

| Part | Built with |
|---|---|
| App | Flutter and Dart; Swift for iOS widgets and Live Activities |
| Website | HTML, CSS and JavaScript with no framework or build step |
| Web hosting | Cloudflare Pages with a worker (`site/_worker.js`), KV and D1 |
| API | Dart, run as a compiled server |
| Accounts | Supabase (email and Google sign-in) |
| Map | Mapbox GL JS |
| Video analysis | Python (RF-DETR, YOLO11) for training; ONNX Runtime Web and TensorFlow.js in the browser |

## Architecture

```mermaid
flowchart LR
  RE[RobotEvents API]
  API["Dart API<br>bin/ + lib/"]
  Snap[("solar-score-data<br>branch")]
  Worker["Pages worker<br>site/_worker.js"]
  Web["Website<br>site/"]
  App["SolarScout app<br>lib/"]
  Vision["vision/<br>training and export"]
  Marks["tools/stream_marks"]

  RE --> API
  API --> Worker
  RE --> Snap
  Snap --> Worker
  Worker --> Web
  Worker -->|ratings, forecasts, video times| App
  RE --> App
  Vision -->|model files| Web
  Marks -->|match timestamps| Worker
```

- **`scripts/find-recf.mjs`** reads RECF Achieve events and results from the public
  pages of [recfevents.org](https://recfevents.org), slowly and only where its
  robots.txt allows. RECF teams are ranked by the same method in a season of their
  own (`bin/solar_recf.dart`) and never mixed with VEX's.
- **`scripts/find-ftc.mjs`** asks [FTCScout](https://ftcscout.org)'s public API for
  FIRST Tech Challenge events and results. Its terms allow this only while Solar
  earns no money from the data. `scripts/find-places.mjs`, run by hand now and
  then, looks up where new FTC cities are for the map.
- **`lib/`** is the app. It reads RobotEvents directly for event and team data,
  and takes ratings, win forecasts and video timestamps from skyloft.tech so
  both show the same numbers. It also holds the Dart models and clients that
  the API reuses.
- **`site/`** is the website. Its worker serves the static pages and forwards
  data requests to the Dart API, which keeps the RobotEvents key off the client.
- **`bin/`** contains the API server (`solar_rankings_site.dart`) and command
  line tools. A [scheduled workflow](.github/workflows/publish-solar-scores.yml)
  also runs the server to publish score snapshots to the `solar-score-data`
  branch.
- **`vision/`** trains detectors and exports them for ScoutVision. Inference
  runs in the visitor's browser; there is no video processing server.
- **`tools/stream_marks/`** reads event livestreams on a contributor's PC and
  publishes the time each match starts.

## Getting started

### Requirements

- Flutter (stable) with Dart 3.10.4 or newer
- A RobotEvents API token from [robotevents.com](https://www.robotevents.com/api/v2)
- Node.js 20 or newer, for the website checks
- Xcode or Android Studio to run the app on a device

### Set up

```sh
git clone https://github.com/ScientificIceStorm/solar.git
cd solar
cp assets/config/solar.local.example.json assets/config/solar.local.json
# add your RobotEvents token to that file
flutter pub get
```

The clone is large (several hundred MB) because model files and sample videos
are in the history. `git clone --filter=blob:none` downloads much less.

`assets/config/solar.local.json` must exist, even with empty values: the app
bundles it, and the build fails without it.

### Run the app

```sh
flutter run
```

### Run the website and API

```sh
dart run bin/solar_rankings_site.dart
```

Then open <http://127.0.0.1:8787>. This serves `site/` and the data routes. The
first run has to fetch the season from RobotEvents, so rankings fill in over
time.

The map, accounts and publishing routes live in the Pages worker. To run those
too, install [Wrangler](https://developers.cloudflare.com/workers/wrangler/),
copy `.dev.vars.example` to `.dev.vars`, keep the API running and start:

```sh
wrangler pages dev site
```

## Configuration

Keys are never committed. `solar.local.json` and `.dev.vars` are git-ignored.

**App and API** (environment variable, or the key in `solar.local.json`)

| Variable | JSON key | Used for |
|---|---|---|
| `ROBOEVENTS_API_KEY` | `robotEventsApiKey` | RobotEvents data (required) |
| `SUPABASE_URL` | `supabaseUrl` | Accounts (optional) |
| `SUPABASE_PUBLISHABLE_KEY` | `supabasePublishableKey` | Accounts (optional) |

**API server only**

| Variable | Used for |
|---|---|
| `SOLAR_SITE_CACHE_DIR` | Where fetched results are kept |
| `SOLAR_SITE_SEED_DIR` | Season data loaded at start-up (`deploy/seed`) |
| `SOLAR_ORIGIN_TOKEN` | Shared secret with the Pages worker |
| `SOLAR_BACKGROUND` | Set to `1` to keep refreshing in the background |
| `YOUTUBE_API_KEY` | Looking up broadcast start times |

**Pages worker:** see [`.dev.vars.example`](.dev.vars.example).

## Tests

```sh
flutter analyze --no-fatal-infos --no-fatal-warnings
flutter test
npm run stamp   # after editing any .css or .js file in site/
npm run check
npm test
python -m pytest tools/stream_marks
```

## Build and deploy

| Target | Command or guide |
|---|---|
| Android | `flutter build apk` |
| iOS | `flutter build ipa`, then [docs/app-store.md](docs/app-store.md) |
| Website | [deploy/README.md](deploy/README.md) |
| API | [deploy/oracle/README.md](deploy/oracle/README.md) |

## Documentation

- [App notes](docs/app.md)
- [Stream marks](tools/stream_marks/README.md)
- [Field art](tools/field_art/README.md)
- [Maintaining the repository](docs/maintaining.md)

## Contributing

Bug reports, ideas and pull requests are welcome. Start with
[CONTRIBUTING.md](CONTRIBUTING.md). Report security problems privately, as
described in [SECURITY.md](SECURITY.md).

## Team

Founded and led by [Albert Zhang](https://github.com/ScientificIceStorm), with
[Shreyas Rawat](https://github.com/shreyasrawat) and contributors.

## License

Solar does not have a license yet, so no permission to copy, modify or
redistribute the code is granted at this time. The maintainers are choosing one;
see [docs/maintaining.md](docs/maintaining.md#license).

Third-party software, models and fonts keep their own licenses, listed on the
[credits page](https://skyloft.tech/credits) and in
[`site/licenses/`](site/licenses/).
