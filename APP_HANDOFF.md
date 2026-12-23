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

## iOS widgets and Live Activity (done on the Mac)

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

## Event streams, info and search (branch app/event-info-streams)

- Event page has an **Info** tab: the stream (plays in the app when it's a
  YouTube video, otherwise opens the channel), the organizer's agenda as time
  rows, and the other organizer sections as collapsible blocks. Data comes from
  `skyloft.tech/api/event?sku=…&information=1` (`skyloft_event_info.dart`).
- Match page shows **Watch this match** when skyloft.tech has found the moment
  in the event's YouTube stream (`…&division=…&streams=1`), or **Watch the live
  stream** during the event. Video plays in a sheet (`solar_video.dart`,
  `webview_flutter`), loaded as a skyloft.tech page so YouTube allows the embed.
- Matches without their own moment in a stream show **Watch the event
  stream** (the event's YouTube video plays in the same sheet).
- Tools tab has a **Manual** section: Read manual opens the V5 Override game
  manual in the app. It goes through VEX's manuals hub
  (manuals.vex.com), following its current V5 Override link, so a new
  version (2.2 on Dec 10) shows up without an app update.
- Every event tab has a **Find a team** filter; Teams can be sorted **By Solar
  score**.
- Team pages work out OPR/DPR/CCWM from their event matches when skyloft.tech
  has no season rating for them (teams with no skills runs) — `solar_opr.dart`.
- Match alerts: iOS schedules "Q50 in 10 min" / "in 5 min" for every match the
  team has left at the event (up to 28), with the field, time and partners, so
  they arrive even if the app isn't opened in between. Times shift with the
  event's running delay.
- Events tab: This week and Signature wait for the whole season's list (with a
  retry) instead of showing only your events; tournaments starting this week
  come before long-running leagues; Signature also uses RobotEvents' `level`.

## Match day (same branch)

- **Adjust for delays** (onboarding step 3, Profile): upcoming match times,
  the match page ("≈ 1:16 PM · running 12 min late"), alerts, widgets and the
  Live Activity move back by how late the division is running — the median of
  the five most recent (started − scheduled) gaps (`solar_running_late.dart`).
- **Next match countdown**: "in 24 min" or "3 matches away" (unplayed
  division matches scheduled before yours). Onboarding step 3 and Profile.
- **Offline mode**: saves every part of your unfinished events (matches,
  standings, skills, awards, teams, organizer info, stream moments) into the
  disk cache, which the app already falls back to when a load fails; re-saves
  every 3 minutes while on, so results catch up once the phone is online.
- Home: swipe the next-match card between your team and favorites with a
  match coming up; **Up next** lists the matches after it; **Watch live**
  appears on match days when the event has a stream.
- Event page: a Watch button under the date, and a minimal **Bracket** tab
  (`solar_bracket.dart`).
- Team pages show the team's name even when opened from a match row.
- Streams also come from the organizer's own text (the Webcast section),
  one per video, labelled by day ("DAY 2 · Monday, November 23"); a match
  without its own replay moment plays the stream for the day it's on.
- Live Activity: carries the match after yours and goes stale at your
  match's time, so the Lock Screen and Dynamic Island move on to the next
  match without the app running. A sync also skips a match whose time is
  more than 10 minutes past when a later one is scheduled. Demo:
  `-SolarCompanionDemo passed`.

## Mac setup notes

- Xcode is `/Applications/Xcode-27.2.0.app` (selected with `xcode-select`).
- Flutter stable lives in `~/Developer/flutter` (not on the PATH by default).
  It moved the app_links, shared_preferences and url_launcher plugins from
  CocoaPods to Swift Package Manager and raised the iOS minimum to 15.0.
- Homebrew here belongs to another user, so CocoaPods 1.15.2 is installed
  with `gem install --user-install` on the system Ruby 2.6, with older
  dependencies pinned (ffi 1.16.3, activesupport 6.1.7.10, zeitwerk 2.6.18,
  concurrent-ruby 1.3.4). Run it as `~/.gem/ruby/2.6.0/bin/pod` with
  `LANG=en_US.UTF-8`.

## Not done or not verified

- Widgets use the system font; the canvas uses Manrope. Bundling Manrope in
  the extension (font file + `UIAppFonts`) would match it exactly.
- On iOS 18+ the countdown reads "in 8 minutes" where the canvas says
  "8 min", and the Dynamic Island shows a ticking `7:55` where it says `8m`.
- Not yet seen with a real signed-in account or on a real iPhone (signing team
  for `Runner` and `SolarCompanionWidgetExtension` still to set). Look at the
  compact top bar under the notch and the bottom bar above the home indicator.
- Android was only run on an emulator (Pixel, API 36).

## How the owner likes to work

- Minimal and calm; nothing that "looks AI". Match the canvas.
- Smooth transitions on everything (tabs, buttons, sections opening).
- Numbers must match skyloft.tech. Predictions should always show a number.
- Keep the RobotEvents key (`solar.local.json`) out of git and out of logs.
- Commit messages end with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
