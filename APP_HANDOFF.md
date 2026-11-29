# SolarScout app redesign: handoff

Notes for whoever (or whichever Claude) picks this up next, for example on a
Mac where the iOS side can finally be built. Everything here is on the branch
`app-minimal-ui` of `ScientificIceStorm/solar`.

## What this branch is

The Flutter app (`lib/`) was rebuilt screen by screen to match the "minimal"
design: white or near-black pages, Manrope, one soft card colour, plain
lists, red and blue only for alliances, smooth motion everywhere. The old
pages, side menu, photo services and onboarding art were deleted.

The design itself lives in two places:

- `design/screens/`: every artboard rendered to PNG at 2x (light, dark,
  widgets and Live Activities, and the earlier first draft). This is the
  reference for "what should it look like".
- `design/canvas-source/`: the canvas files (`*.dc.html` + `canvas.json`).
  They come from the Claude design canvas "SolarScout app redesign
  concept". `render-support.js` is a small stand-in runtime that renders them
  outside the canvas (serve the folder, rename it to `support.js`, open a
  `.dc.html` in a browser).

## How the app is put together now

- `lib/src/ui/theme/solar_ink.dart`: colour tokens for light and dark
  (`SolarInk.of(context)`), title styles, round buttons, chips, the sliding
  segmented control, small stats.
- `lib/src/ui/widgets/solar_kit.dart`: shared pieces: press-to-shrink
  (`SolarPressable`), cards, pill buttons, fields, search pill, rows,
  collapsible sections, matches grouped by event, event cards, event
  status (upcoming / ongoing / finished), the compact top bar that slides
  in when a page scrolls (`SolarCollapsingHeader`), `solarRefresh` (pull to
  refresh that always lets go after 8 s).
- `lib/src/ui/shell/solar_shell.dart`: the four tabs (Home, Events,
  Rankings, Tools) in one shell. Tabs cross-fade, the bar's pill slides, and
  Android Back walks back through visited tabs. Hidden tabs pause their
  content but never their fade (pausing the fade once left the old tab
  painted on top).
- Pages in `lib/src/ui/pages/`: home, calendar (Events tab), rankings,
  tools (skills timer, score calculator on the real Override field, field
  notes), search, notifications, profile (also replaces settings), team,
  event (matches / standings / skills / awards / teams, plus advanced
  stats), match, onboarding (welcome + 3 steps), sign in, sign up,
  verification, reset password, splash. The old event division, schedule,
  skills, awards and event-team routes are thin redirects to the new pages.
- Numbers come from skyloft.tech so the app matches the website:
  - `lib/src/ui/services/skyloft_ratings.dart`: OPR, DPR, CCWM, Solar rank
    and score from `/api/openskill` (the app used to show plain score
    averages labelled OPR).
  - `lib/src/ui/services/skyloft_forecasts.dart`: match win chances from
    `/api/event?sku=` (built from earlier matches only). When the site has
    none, an estimate from the teams' Solar scores (slope 0.024 per point,
    fitted to 194 site forecasts; unrated teams count as the median 60.8,
    so all-unrated is 50/50). Every match shows a number.

## Building on a Mac

1. Xcode (App Store), Flutter (flutter.dev), then `sudo gem install cocoapods`.
2. `git clone https://github.com/ScientificIceStorm/solar.git`, then
   `git checkout app-minimal-ui`.
3. Copy `assets/config/solar.local.json` across by hand (AirDrop or USB). It
   holds the RobotEvents key and is git-ignored on purpose. Never commit it.
4. `flutter pub get`, then `cd ios && pod install`.
5. Open `ios/Runner.xcworkspace`, set the signing team for both `Runner`
   and `SolarCompanionWidgetExtension`, run.

Checks that should pass: `flutter analyze` (one existing info in a test),
`flutter test` (37 pass, 2 preview tests skip unless given `PREVIEW_DIR`).

## Not done or not verified

- **iOS widgets and Live Activity have never been compiled.**
  `ios/SolarCompanionWidgetExtension/SolarCompanionWidgetBundle.swift` was
  rewritten on Windows to match `design/screens/03-widgets-and-live-activities/`.
  Data loading, deep links and widget kinds are unchanged. Build it in Xcode
  first and fix whatever the compiler says; compare against the PNGs.
- The data sent to the widgets (`lib/src/app/solar_ios_companion_service.dart`)
  still takes its win chance from the old on-device predictor
  (`SolarMatchPredictionService` via `predictMatch`). Switch it to
  `SkyloftForecasts.forMatchOrEstimate` so widgets show the same numbers
  as the app, then the old predictor can go.
- Android and iOS were only run on an Android emulator (Pixel, API 36). Look
  at it on a real iPhone, especially the compact top bar under the notch and
  the bottom bar above the home indicator.

## How the owner likes to work

- Minimal and calm; nothing that "looks AI". Match the canvas.
- Smooth transitions on everything (tabs, buttons, sections opening).
- Numbers must match skyloft.tech. Predictions should always show a number.
- Keep the RobotEvents key (`solar.local.json`) out of git and out of logs.
- Commit messages end with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
