// Renders the main screens at phone size and saves PNGs for a visual check.
// Run: flutter test test/ui_preview_test.dart --dart-define=PREVIEW_DIR=<folder>
// Without PREVIEW_DIR the test is skipped.
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:solar_v6/src/app/app_session_controller.dart';
import 'package:solar_v6/src/app/solar_app.dart';
import 'package:solar_v6/src/models/robot_events_models.dart';
import 'package:solar_v6/src/ui/models/team_stats_snapshot.dart';
import 'package:solar_v6/src/ui/services/in_memory_account_repository.dart';
import 'package:solar_v6/src/ui/theme/solar_ink.dart';
import 'package:solar_v6/src/ui/widgets/solar_match_row.dart';
import 'package:solar_v6/src/ui/services/solar_disk_cache_store.dart';
import 'package:solar_v6/src/ui/services/team_directory_service.dart';

const String _outDir = String.fromEnvironment('PREVIEW_DIR');

Future<void> _loadFonts() async {
  final manrope = FontLoader('Manrope');
  for (final weight in <int>[400, 500, 600, 700, 800]) {
    manrope.addFont(
      Future.value(
        ByteData.view(
          File('assets/fonts/Manrope-$weight.ttf').readAsBytesSync().buffer,
        ),
      ),
    );
  }
  await manrope.load();
  final iconsPath =
      '${Platform.environment['FLUTTER_ROOT'] ?? r'C:\Users\Dabao\develop\flutter'}'
      r'\bin\cache\artifacts\material_fonts\MaterialIcons-Regular.otf';
  final icons = FontLoader('MaterialIcons')
    ..addFont(
      Future.value(ByteData.view(File(iconsPath).readAsBytesSync().buffer)),
    );
  await icons.load();
  final packages =
      '${Platform.environment['LOCALAPPDATA']}/Pub/Cache/hosted/pub.dev';
  final cupertino = Directory(packages)
      .listSync()
      .whereType<Directory>()
      .where((d) => d.path.contains('cupertino_icons-'))
      .last;
  final glyphs = FontLoader('packages/cupertino_icons/CupertinoIcons')
    ..addFont(
      Future.value(
        ByteData.view(
          File(
            '${cupertino.path}/assets/CupertinoIcons.ttf',
          ).readAsBytesSync().buffer,
        ),
      ),
    );
  await glyphs.load();
}

MatchSummary _match(
  int id,
  MatchRound round,
  int number,
  String field,
  DateTime time,
  List<String> red,
  int redScore,
  List<String> blue,
  int blueScore, {
  EventSummary? event,
}) {
  TeamReference ref(String n) =>
      TeamReference(id: n.hashCode, number: n, name: '');
  return MatchSummary(
    id: id,
    event: event == null
        ? const EventReference(
            id: 300,
            sku: 'RE-V5RC-26-1',
            name: 'Beach Brawl',
          )
        : EventReference(id: event.id, sku: event.sku, name: event.name),
    division: const DivisionSummary(id: 1, name: 'Division 1'),
    field: field,
    scheduled: time,
    started: redScore < 0 ? null : time,
    round: round,
    instance: 1,
    matchNumber: number,
    name: 'Match $number',
    alliances: <MatchAlliance>[
      MatchAlliance(
        color: 'red',
        score: redScore,
        teams: red.map(ref).toList(),
      ),
      MatchAlliance(
        color: 'blue',
        score: blueScore,
        teams: blue.map(ref).toList(),
      ),
    ],
  );
}

Future<AppSessionController> _controller({bool signedIn = true}) async {
  const location = LocationSummary(
    venue: 'McBride High School',
    address1: '',
    city: 'Long Beach',
    region: 'California',
    postcode: '',
    country: 'United States',
  );
  final team = TeamSummary(
    id: 17,
    number: '98601B',
    teamName: 'Basilisk',
    organization: 'Troy High',
    robotName: '',
    location: location,
    grade: 'High School',
    registered: true,
  );
  final now = DateTime.now();
  final friend = TeamSummary(
    id: 18,
    number: '1698Z',
    teamName: 'Zenith',
    organization: 'Irvine High',
    robotName: '',
    location: location,
    grade: 'High School',
    registered: true,
  );
  final today = EventSummary(
    id: 302,
    sku: 'RE-V5RC-26-3',
    name: 'Orange County Signature Event',
    start: DateTime(now.year, now.month, now.day),
    end: DateTime(now.year, now.month, now.day),
    seasonId: 190,
    location: location,
    divisions: const <DivisionSummary>[],
    livestreamLink: '',
  );
  final past = EventSummary(
    id: 300,
    sku: 'RE-V5RC-26-1',
    name: 'Beach Brawl',
    start: now.subtract(const Duration(days: 13)),
    end: now.subtract(const Duration(days: 13)),
    seasonId: 190,
    location: location,
    divisions: const <DivisionSummary>[],
    livestreamLink: '',
  );
  final next = EventSummary(
    id: 301,
    sku: 'RE-V5RC-26-2',
    name: 'Beach Brawl @ McBride High School',
    start: now.add(const Duration(days: 50)),
    end: now.add(const Duration(days: 50)),
    seasonId: 190,
    location: location,
    divisions: const <DivisionSummary>[],
    livestreamLink: '',
  );
  final day = past.start!;
  DateTime at(int h, int m) => DateTime(day.year, day.month, day.day, h, m);
  final controller = AppSessionController(
    cacheStore: SolarDiskCacheStore.inMemory(),
    repository: InMemoryAccountRepository(),
    teamDirectory: FakeTeamDirectoryService(
      teamsByNumber: <String, TeamSummary>{'98601B': team, '1698Z': friend},
      snapshotsByTeamId: <int, TeamStatsSnapshot>{
        18: TeamStatsSnapshot(
          team: friend,
          allEvents: <EventSummary>[today],
          matchHistory: <MatchSummary>[
            for (final (i, h) in <int>[-2, -1, 1, 2, 3].indexed)
              _match(
                20 + i,
                MatchRound.qualification,
                12 + i * 9,
                'Field ${i % 2 + 1}',
                now.add(Duration(hours: h)),
                <String>[i.isEven ? '1698Z' : '229V', '8737H'],
                h < 0 ? 88 : -1,
                <String>[i.isEven ? '229V' : '1698Z', '3588T'],
                h < 0 ? 61 : -1,
                event: today,
              ),
          ],
          rankings: <RankingRecord>[
            RankingRecord(
              id: 9,
              team: const TeamReference(
                id: 18,
                number: '1698Z',
                name: 'Zenith',
              ),
              event: EventReference(
                id: today.id,
                sku: today.sku,
                name: today.name,
              ),
              division: const DivisionSummary(id: 1, name: 'Science'),
              rank: 4,
              wins: 5,
              losses: 1,
              ties: 0,
              wp: 14,
              ap: 40,
              sp: 210,
              highScore: 121,
              averagePoints: 98.2,
              totalPoints: 982,
            ),
          ],
        ),
        17: TeamStatsSnapshot(
          team: team,
          allEvents: <EventSummary>[past, next],
          upcomingEvents: <EventSummary>[next],
          matchHistory: <MatchSummary>[
            _match(
              1,
              MatchRound.quarterfinals,
              1,
              'Mind Flayer',
              at(16, 21),
              <String>['15442X', '98601Y'],
              117,
              <String>['687G', '98601B'],
              0,
            ),
            _match(
              2,
              MatchRound.round16,
              1,
              'Demogorgan',
              at(15, 27),
              <String>['687G', '98601B'],
              44,
              <String>['687B', '98601X'],
              26,
            ),
            _match(
              3,
              MatchRound.qualification,
              50,
              'Demogorgan',
              at(14, 33),
              <String>['98601B', '8737H'],
              86,
              <String>['90262A', '3588T'],
              85,
            ),
            _match(
              4,
              MatchRound.qualification,
              38,
              'Demogorgan',
              at(13, 15),
              <String>['687C', '90262B'],
              0,
              <String>['98601B', '92821A'],
              172,
            ),
          ],
        ),
      },
    ),
  );
  await controller.initialize();
  await controller.updatePreferredSeason(seasonId: 190, refresh: false);
  if (!signedIn) return controller;
  await controller.signUp(
    fullName: 'Albert Zhang',
    email: 'albert@solar.test',
    teamNumber: '98601B',
    password: 'password123',
    confirmPassword: 'password123',
  );
  await controller.signIn(email: 'albert@solar.test', password: 'password123');
  await controller.setFavoriteTeamNumbers(<String>['1698Z', '229V']);
  return controller;
}

Future<void> _shot(WidgetTester tester, String name, {bool wait = true}) async {
  if (wait) await tester.pump(const Duration(milliseconds: 500));
  final element = tester.element(find.byType(MaterialApp).first);
  final boundary =
      element.findAncestorRenderObjectOfType<RenderRepaintBoundary>() ??
      tester.renderObject<RenderRepaintBoundary>(
        find.byType(RepaintBoundary).first,
      );
  await tester.runAsync(() async {
    final image = await boundary.toImage(pixelRatio: 1);
    final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
    File('$_outDir/$name.png').writeAsBytesSync(bytes!.buffer.asUint8List());
  });
}

Future<void> _settle(WidgetTester tester) async {
  for (var i = 0; i < 30; i++) {
    await tester.pump(const Duration(milliseconds: 100));
  }
}

void main() {
  for (final dark in <bool>[false, true]) {
    testWidgets('preview ${dark ? 'dark' : 'light'}', (tester) async {
      await tester.runAsync(_loadFonts);
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1;
      tester.platformDispatcher.platformBrightnessTestValue = dark
          ? Brightness.dark
          : Brightness.light;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);

      final controller = await _controller();
      await tester.pumpWidget(
        RepaintBoundary(child: SolarApp(controller: controller)),
      );
      await tester.pump(const Duration(milliseconds: 1400));
      await _settle(tester);
      final suffix = dark ? '-dark' : '';
      await _shot(tester, 'home$suffix');

      await tester.fling(find.byType(PageView), const Offset(-250, 0), 1000);
      await _settle(tester);
      await _shot(tester, 'home-friend$suffix');
      final hold = await tester.startGesture(const Offset(200, 500));
      for (var i = 0; i < 12; i++) {
        await hold.moveBy(const Offset(12, 0));
        await tester.pump(const Duration(milliseconds: 16));
      }
      await _shot(tester, 'home-mid-swipe$suffix');
      await hold.moveBy(const Offset(120, 0));
      await hold.up();
      await _settle(tester);

      await tester.tap(find.byKey(const ValueKey<String>('home-menu-button')));
      await _settle(tester);
      await _shot(tester, 'profile$suffix');
      await tester.tap(find.byKey(const ValueKey<String>('profile-team')));
      await _settle(tester);
      await _shot(tester, 'profile-team$suffix');
      await tester.tapAt(const Offset(200, 60));
      await _settle(tester);
      await tester.drag(find.byType(ListView).last, const Offset(0, -900));
      await _settle(tester);
      await _shot(tester, 'profile-end$suffix');
      await tester.tap(find.byKey(const ValueKey<String>('profile-delete')));
      await _settle(tester);
      await _shot(tester, 'profile-delete$suffix');
      await tester.tap(find.text('Cancel'));
      await _settle(tester);
      await tester.binding.handlePopRoute();
      await _settle(tester);

      await tester.tap(find.widgetWithText(SolarChip, 'Results'));
      await _settle(tester);
      await _shot(tester, 'home-results$suffix');

      await tester.tap(find.byType(SolarMatchRow).at(2));
      await _settle(tester);
      await _shot(tester, 'match$suffix');
      await tester.tap(
        find.byKey(const ValueKey<String>('match-advanced-stats')),
      );
      await _settle(tester);
      await _shot(tester, 'match-advanced$suffix');
      await tester.tap(find.byKey(const ValueKey<String>('subpage-back')));
      await _settle(tester);

      for (final (key, name) in <(String, String)>[
        ('nav-calendar', 'events'),
        ('nav-rankings', 'rankings'),
        ('nav-tools', 'tools-timer'),
      ]) {
        await tester.tap(find.byKey(ValueKey<String>(key)));
        await _settle(tester);
        await _shot(tester, '$name$suffix');
      }
      await tester.ensureVisible(find.text('Driver skills'));
      await _settle(tester);
      await tester.tap(find.text('Driver skills'));
      await _settle(tester);
      await tester.tap(find.byKey(const ValueKey<String>('skills-add')));
      await _settle(tester);
      await tester.enterText(
        find.byKey(const ValueKey<String>('skills-score')),
        '87',
      );
      await _settle(tester);
      await _shot(tester, 'tools-skills$suffix');
      await tester.tap(find.byKey(const ValueKey<String>('skills-save')));
      await _settle(tester);
      await _shot(tester, 'tools-skills-saved$suffix');
      await tester.tap(find.text('Score'));
      await _settle(tester);
      for (final color in <String>['red', 'yellow', 'blue', 'red']) {
        await tester.tap(find.byKey(ValueKey<String>('more-$color')));
        await _settle(tester);
      }
      await tester.tap(find.byKey(const ValueKey<String>('goal-6')));
      await _settle(tester);
      for (final color in <String>['yellow', 'blue', 'yellow']) {
        await tester.tap(find.byKey(ValueKey<String>('more-$color')));
        await _settle(tester);
      }
      await tester.tap(find.byKey(const ValueKey<String>('toggle-right')));
      await tester.tap(find.byKey(const ValueKey<String>('toggle-far')));
      await _settle(tester);
      await tester.tap(find.byKey(const ValueKey<String>('toggle-far')));
      await _settle(tester);
      // Images only decode in widget tests when loaded outside the fake clock.
      await tester.runAsync(() async {
        final at = tester.element(find.byType(Scaffold).first);
        for (final file in Directory('assets/field').listSync()) {
          await precacheImage(
            AssetImage('assets/field/${file.uri.pathSegments.last}'),
            at,
          );
        }
        await precacheImage(
          const AssetImage('assets/images/override_field_top.jpg'),
          at,
        );
      });
      await _settle(tester);
      await _shot(tester, 'tools-score$suffix');
      await tester.tap(find.text('Notes'));
      await _settle(tester);
      await _shot(tester, 'tools-notes$suffix');
    }, skip: _outDir.isEmpty);
  }

  for (final (suffix, size, dark) in <(String, Size, bool)>[
    ('', const Size(390, 844), false),
    ('-dark', const Size(390, 844), true),
    ('-se', const Size(320, 568), false),
    ('-ipad', const Size(1024, 1366), false),
  ]) {
    testWidgets('onboarding preview$suffix', (tester) async {
      await tester.runAsync(_loadFonts);
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      tester.platformDispatcher.platformBrightnessTestValue = dark
          ? Brightness.dark
          : Brightness.light;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
      final keyboard = FakeViewPadding(bottom: size.height > 600 ? 300 : 216);
      Future<void> next() async {
        await tester.tap(find.byKey(const ValueKey<String>('onboarding-next')));
        await _settle(tester);
      }

      await tester.pumpWidget(
        RepaintBoundary(
          child: SolarApp(controller: await _controller(signedIn: false)),
        ),
      );
      await tester.pump(const Duration(milliseconds: 50));
      await _shot(tester, 'loading$suffix');
      await tester.pump(const Duration(milliseconds: 1400));
      await tester.pump(const Duration(milliseconds: 300));
      await _shot(tester, 'onboarding-1$suffix');
      await tester.pump(const Duration(milliseconds: 1150));
      await _shot(tester, 'onboarding-1b$suffix');
      await next();
      tester.view.viewInsets = keyboard;
      await _settle(tester);
      await _shot(tester, 'onboarding-2-empty$suffix');
      await tester.enterText(
        find.byKey(const ValueKey<String>('onboarding-team')),
        '98601B',
      );
      await _settle(tester);
      await _shot(tester, 'onboarding-2$suffix');
      await tester.tap(find.byKey(const ValueKey<String>('onboarding-next')));
      for (var i = 0; i < 6; i++) {
        await tester.pump(const Duration(milliseconds: 16));
      }
      await tester.runAsync(() async {});
      await _shot(tester, 'onboarding-moving$suffix', wait: false);
      await _settle(tester);
      await _shot(tester, 'onboarding-3$suffix');
      await next();
      for (final team in <String>['1698Z', '229V']) {
        await tester.enterText(
          find.byKey(const ValueKey<String>('team-picker-input')),
          team,
        );
        await tester.pump();
        if (team == '1698Z') {
          await _settle(tester);
          await tester.tap(
            find.byKey(const ValueKey<String>('team-picker-add')),
          );
        }
        await _settle(tester);
      }
      await _shot(tester, 'onboarding-4$suffix');
      await next();
      tester.view.viewInsets = FakeViewPadding.zero;
      await _settle(tester);
      await _shot(tester, 'onboarding-5$suffix');
      await next();
      await _shot(tester, 'home-after$suffix');
    }, skip: _outDir.isEmpty);
  }
}
