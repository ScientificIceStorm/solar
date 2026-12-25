# The SolarScout app

Notes for working on the Flutter app in `lib/`. Setup is in the
[README](../README.md#getting-started).

## Design

The app follows a "minimal" design: white or near-black pages, Manrope, one
soft card colour, plain lists, red and blue only for alliances, and smooth
transitions. Predictions always show a number, and numbers must match
skyloft.tech.

- `design/screens/`: artboards rendered at 2x (light, dark, widgets and Live
  Activities). These are design references, not screenshots of the app.
- `design/canvas-source/`: the canvas files (`*.dc.html` and `canvas.json`).
  `render-support.js` is a small stand-in runtime: serve the folder, rename it
  to `support.js` and open a `.dc.html` file in a browser.

To see the real screens, run
`flutter test test/ui_preview_test.dart --dart-define=PREVIEW_DIR=<folder>`
with an existing folder.

## Code layout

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

## iOS widgets and Live Activity

- Built and checked in the iOS 27.2 simulator (Xcode 27.2) against
  `design/screens/03-widgets-and-live-activities/`, light and dark:
  - Next match widget: small (whole widget in the alliance tint), medium
    (match card + `#9 of 36`, record, WP/AP/SP) and the new large "today at
    the event" (next two matches, then results at the event).
  - Live Activity: lock screen before the match (countdown, alliances, win
    chance bar, "You're red") and for 20 minutes after it (red-blue score,
    Won/Lost, new standing, next match); Dynamic Island compact, minimal and
    expanded.
- The data sent to iOS (`solar_ios_companion_service.dart`) now carries red's
  win chance from `SkyloftForecasts.forMatchOrEstimate` (same number as the
  app), the division standing (rank, team count, record, WP/AP/SP) and the
  next few matches. The old on-device predictor service is gone.
- New payload and Live Activity fields are optional, so data saved by an older
  build still decodes. `ios/Runner/SolarMatchActivityAttributes.swift` and the
  extension's copy must stay identical.
- To see the widgets without signing in, run a Debug build with
  `-SolarCompanionDemo upcoming` (or `recent`) as a launch argument, e.g.
  `xcrun simctl launch booted com.atlantis.solar -SolarCompanionDemo upcoming`.
  It fills the widgets and starts the Live Activity with the canvas's sample
  data and ignores the app's own sync while it runs. Debug builds only
  (`ios/Runner/SolarCompanionDemo.swift`, behind `#if DEBUG`).

## Not done or not verified

- Widgets use the system font; the canvas uses Manrope. Bundling Manrope in
  the extension (font file + `UIAppFonts`) would match it exactly.
- On iOS 18+ the countdown reads "in 8 minutes" where the canvas says
  "8 min", and the Dynamic Island shows a ticking `7:55` where it says `8m`.
- Not yet seen with a real signed-in account or on a real iPhone (signing team
  for `Runner` and `SolarCompanionWidgetExtension` still to set). Look at the
  compact top bar under the notch and the bottom bar above the home indicator.
- Android was only run on an emulator (Pixel, API 36).
