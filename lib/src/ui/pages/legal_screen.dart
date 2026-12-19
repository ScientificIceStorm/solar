import 'package:flutter/material.dart';

import '../theme/solar_ink.dart';
import '../widgets/solar_kit.dart';
import '../widgets/solar_video.dart';

/// The app's privacy policy and terms of service, readable without a
/// connection.
enum SolarLegalPage { privacy, terms }

const String _contactEmail = 'vexsolarscout@gmail.com';
const String _effective = 'November 29, 2026';

class LegalScreen extends StatelessWidget {
  const LegalScreen({required this.page, super.key});

  final SolarLegalPage page;

  static Future<void> open(BuildContext context, SolarLegalPage page) {
    return Navigator.of(
      context,
    ).push(MaterialPageRoute<void>(builder: (_) => LegalScreen(page: page)));
  }

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final privacy = page == SolarLegalPage.privacy;
    final title = privacy ? 'Privacy policy' : 'Terms of service';
    final sections = privacy ? _privacy : _terms;
    return SolarPage(
      collapsedTitle: title,
      child: ListView(
        physics: const BouncingScrollPhysics(
          parent: AlwaysScrollableScrollPhysics(),
        ),
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 48),
        children: <Widget>[
          Align(
            alignment: Alignment.centerLeft,
            child: SolarRoundButton(
              icon: Icons.arrow_back_rounded,
              tooltip: 'Back',
              onTap: () => Navigator.of(context).maybePop(),
            ),
          ),
          const SizedBox(height: 22),
          Text(title, style: solarTitleStyle(ink)),
          const SizedBox(height: 6),
          Text(
            'SolarScout · Effective $_effective',
            style: TextStyle(color: ink.muted, fontSize: 13),
          ),
          const SizedBox(height: 14),
          Text(
            privacy ? _privacyIntro : _termsIntro,
            style: TextStyle(color: ink.sub, fontSize: 15, height: 1.5),
          ),
          for (final (heading, paragraphs) in sections) ...<Widget>[
            const SizedBox(height: 26),
            Text(
              heading,
              style: TextStyle(
                color: ink.ink,
                fontSize: 17,
                fontWeight: FontWeight.w600,
              ),
            ),
            for (final paragraph in paragraphs) ...<Widget>[
              const SizedBox(height: 8),
              Text(
                paragraph,
                style: TextStyle(color: ink.sub, fontSize: 15, height: 1.5),
              ),
            ],
          ],
          const SizedBox(height: 30),
          SolarPillButton(
            label: 'Email $_contactEmail',
            primary: false,
            height: 48,
            onTap: () => openSolarLink('mailto:$_contactEmail'),
          ),
        ],
      ),
    );
  }
}

const String _privacyIntro =
    'SolarScout is a free, independent app for VEX V5 Robotics Competition '
    'schedules, results and rankings, made by the people behind Solar '
    '(skyloft.tech). This page explains what the app keeps, what it sends '
    'and to whom, and the choices you have. SolarScout is not affiliated '
    'with VEX Robotics, the REC Foundation or RobotEvents.';

const List<(String, List<String>)> _privacy = <(String, List<String>)>[
  (
    'In short',
    <String>[
      'SolarScout does not collect your personal data. There are no '
          'accounts on our servers, no ads, no analytics, no tracking and no '
          'location. Everything you enter stays on your phone.',
    ],
  ),
  (
    'What stays on your phone',
    <String>[
      'Your team number, the name you give (optional), the teams you follow, '
          'your settings, scouting notes, pick lists, field notes and saved '
          'event data. They are stored only on this device and never '
          'uploaded. Signing out clears them; deleting the app removes '
          'everything.',
    ],
  ),
  (
    'Public competition data',
    <String>[
      'Events, teams, matches, rankings, skills scores and awards are public '
          'records from RobotEvents. To show them, the app asks RobotEvents '
          '(events.vex.com) and Solar (skyloft.tech) for the teams and events '
          'you look at. Like any website, those servers see your IP address '
          'and the request, and nothing else about you.',
    ],
  ),
  (
    'Alerts, Live Activities, widgets and Siri',
    <String>[
      'These are made on your phone from your team\'s schedule. There is no '
          'push server, and your schedule is not sent anywhere to make them.',
    ],
  ),
  (
    'Videos',
    <String>[
      'YouTube broadcasts play in the app in YouTube\'s privacy-enhanced mode '
          '(youtube-nocookie.com), and only when you open one. YouTube then '
          'sees your IP address and the video you watch, under Google\'s '
          'privacy policy. Twitch, Vimeo and other streams open in their own '
          'app or in Safari.',
    ],
  ),
  (
    'Other pages',
    <String>[
      'The game manual and Q&A load from VEX or RobotEvents in an in-app '
          'browser. The app\'s typeface is downloaded from Google Fonts the '
          'first time it opens.',
    ],
  ),
  (
    'Children',
    <String>[
      'Many VEX competitors are students. SolarScout asks for no personal '
          'information, so it is safe to use at any age.',
    ],
  ),
  (
    'Changes',
    <String>[
      'If this ever changes, this page will be updated and the date above '
          'will change.',
    ],
  ),
  ('Contact', <String>['Questions: $_contactEmail.']),
];

const String _termsIntro =
    'These terms cover your use of the SolarScout app. By using it you agree '
    'to them; if you don\'t, please don\'t use the app.';

const List<(String, List<String>)> _terms = <(String, List<String>)>[
  (
    'What SolarScout is',
    <String>[
      'A free, independent app for VEX V5 Robotics Competition data. It is not '
          'affiliated with, endorsed by or sponsored by VEX Robotics, the REC '
          'Foundation or RobotEvents. VEX, VEX Robotics and RobotEvents are '
          'trademarks of their owners.',
    ],
  ),
  (
    'Estimates, not official results',
    <String>[
      'Solar ratings, win chances, OPR, expected match times, the score '
          'calculator and alerts are estimates and conveniences. They can be '
          'wrong or late. Official schedules, results and rankings always come '
          'from RobotEvents and event staff; check with them before relying '
          'on the app, especially for when to be at the field.',
    ],
  ),
  (
    'Videos and other services',
    <String>[
      'Match videos are played from YouTube and other services, whose terms '
          'apply when you watch. The app links to broadcasts that events make '
          'public; it does not host or download them.',
      'The app also relies on RobotEvents data, Solar (skyloft.tech), VEX\'s '
          'manual pages and Google Fonts. Their own terms '
          'apply to those services.',
    ],
  ),
  (
    'Acceptable use',
    <String>[
      'Don\'t use the app to attack, overload or scrape the services it '
          'relies on, or to harass anyone.',
    ],
  ),
  (
    'No warranty',
    <String>[
      'SolarScout is provided "as is" and "as available", without warranties '
          'of any kind. It may change, have errors or be unavailable at times.',
    ],
  ),
  (
    'Limitation of liability',
    <String>[
      'To the extent the law allows, SolarScout and the people who make it '
          'aren\'t liable for indirect or consequential losses, or for losses '
          'from relying on its data, estimates, alerts or videos.',
    ],
  ),
  (
    'Changes',
    <String>[
      'These terms may be updated; the date above will change when they are. '
          'Using the app after a change means you accept the new terms.',
    ],
  ),
  ('Contact', <String>['Questions about these terms: $_contactEmail.']),
];
