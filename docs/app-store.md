# Putting SolarScout on the App Store

What the code already covers, and what has to be done by hand.

## Already in the app

- Privacy manifests for the app and the widget (`PrivacyInfo.xcprivacy`).
- Profile → Delete my data / Delete account, plus links to the privacy policy,
  terms and a contact page.
- Works without an account. No ads, tracking, analytics SDKs, or permission
  prompts other than notifications.
- `ITSAppUsesNonExemptEncryption` is false (HTTPS only), so no export questions.
- Icons have no transparency. Fonts are bundled, nothing is fetched to draw text.
- A line saying SolarScout isn't affiliated with VEX Robotics or the REC
  Foundation.

## Before you submit

1. Build on the Mac with a current Xcode: `flutter build ipa`. The Swift and
   Xcode project changes were written on Windows and have not been compiled.
2. Try on a real iPhone: a reminder, a result alert, the Live Activity, the
   timer with the ringer switched off, and the timer keeping the screen on.
3. Raise the build number in `pubspec.yaml` for every upload.
4. Deploy `site/privacy.html` and `site/terms.html` so the links match the app.
5. If email accounts are turned on, run `deploy/supabase-delete-account.sql` in
   the Supabase SQL editor. Without it, Delete account fails, and Apple rejects
   apps that offer accounts but can't delete them (guideline 5.1.1(v)).
6. Move the RobotEvents key off the phone. It ships inside the app today, where
   anyone can pull it out.

## App Store Connect answers

**Privacy policy URL**: https://skyloft.tech/privacy

**App Privacy**

| | Accounts off | Accounts on |
| --- | --- | --- |
| Data collected | None | Name, Email address, User ID |
| Linked to the user | n/a | Yes |
| Used for tracking | No | No |
| Purpose | n/a | App functionality |

The privacy manifest lists the "accounts on" answers. Skills scores, followed
teams and settings stay on the phone, so they are not "collected".

**Age rating**: no to everything. Livestream links open YouTube in the browser.

**Category**: Sports, with Education or Utilities second.

**Screenshots**: 6.9 inch iPhone and 13 inch iPad. The iPad set is required
because the app runs on iPad.

**Review notes**

> SolarScout shows public VEX V5 Robotics Competition schedules and results. No
> account is needed: tap Get started and enter team 98601B. Notifications are
> scheduled on the phone, 10 and 5 minutes before each of the team's matches,
> so they only appear when the team has a match coming up. The match timer
> plays sounds with the ringer off because it is used to run practice matches.
> SolarScout isn't affiliated with VEX Robotics or the REC Foundation.

## How notifications work

All of it is decided in `lib/src/app/solar_match_alerts.dart`.

- Reminders for every match left at the event are handed to iOS ahead of time,
  so they go off with the app closed. If the event runs late they move the next
  time the app refreshes.
- A result is announced once, and only if it is newer than the last one
  announced and the match started in the past 30 minutes.
- There is no push server. Results and schedule changes are picked up when the
  app is open, or comes back to the front. Doing it with the app closed needs
  Apple push notifications sent from a server.
