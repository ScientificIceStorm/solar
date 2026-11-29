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
const String _fontFile = String.fromEnvironment(
  'PREVIEW_FONT',
  defaultValue: r'C:\Windows\Fonts\segoeui.ttf',
);
const String _fontBold = String.fromEnvironment(
  'PREVIEW_FONT_BOLD',
  defaultValue: r'C:\Windows\Fonts\segoeuib.ttf',
);

Future<void> _loadFonts() async {
  final regular = File(_fontFile).readAsBytesSync();
  final bold = File(_fontBold).readAsBytesSync();
  // The app asks for Manrope through google_fonts; stand a system font in for
  // every weight name it can request so text renders as real glyphs.
  final names = <String>[
    'Manrope',
    'Manrope_regular',
    for (final w in <int>[100, 200, 300, 400, 500, 600, 700, 800, 900])
      'Manrope_$w',
    'Roboto',
  ];
  for (final name in names) {
    final heavy = RegExp(r'_(6|7|8|9)00$').hasMatch(name);
    final loader = FontLoader(name)
      ..addFont(Future.value(ByteData.view((heavy ? bold : regular).buffer)));
    await loader.load();
  }
  final iconsPath =
      '${Platform.environment['FLUTTER_ROOT'] ?? r'C:\Users\Dabao\develop\flutter'}'
      r'\bin\cache\artifacts\material_fonts\MaterialIcons-Regular.otf';
  final icons = FontLoader('MaterialIcons')
    ..addFont(
      Future.value(ByteData.view(File(iconsPath).readAsBytesSync().buffer)),
    );
  await icons.load();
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
  int blueScore,
) {
  TeamReference ref(String n) => TeamReference(id: n.hashCode, number: n, name: '');
  return MatchSummary(
    id: id,
    event: const EventReference(id: 300, sku: 'RE-V5RC-26-1', name: 'Beach Brawl'),
    division: const DivisionSummary(id: 1, name: 'Division 1'),
    field: field,
    scheduled: time,
    started: redScore < 0 ? null : time,
    round: round,
    instance: 1,
    matchNumber: number,
    name: 'Match $number',
    alliances: <MatchAlliance>[
      MatchAlliance(color: 'red', score: redScore, teams: red.map(ref).toList()),
      MatchAlliance(color: 'blue', score: blueScore, teams: blue.map(ref).toList()),
    ],
  );
}

Future<AppSessionController> _controller() async {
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
      teamsByNumber: <String, TeamSummary>{'98601B': team},
      snapshotsByTeamId: <int, TeamStatsSnapshot>{
        17: TeamStatsSnapshot(
          team: team,
          allEvents: <EventSummary>[past, next],
          upcomingEvents: <EventSummary>[next],
          matchHistory: <MatchSummary>[
            _match(1, MatchRound.quarterfinals, 1, 'Mind Flayer', at(16, 21),
                <String>['15442X', '98601Y'], 117, <String>['687G', '98601B'], 0),
            _match(2, MatchRound.round16, 1, 'Demogorgan', at(15, 27),
                <String>['687G', '98601B'], 44, <String>['687B', '98601X'], 26),
            _match(3, MatchRound.qualification, 50, 'Demogorgan', at(14, 33),
                <String>['98601B', '8737H'], 86, <String>['90262A', '3588T'], 85),
            _match(4, MatchRound.qualification, 38, 'Demogorgan', at(13, 15),
                <String>['687C', '90262B'], 0, <String>['98601B', '92821A'], 172),
          ],
        ),
      },
    ),
  );
  await controller.initialize();
  await controller.updatePreferredSeason(seasonId: 190, refresh: false);
  await controller.signUp(
    fullName: 'Albert Zhang',
    email: 'albert@solar.test',
    teamNumber: '98601B',
    password: 'password123',
    confirmPassword: 'password123',
  );
  await controller.signIn(email: 'albert@solar.test', password: 'password123');
  return controller;
}

Future<void> _shot(WidgetTester tester, String name) async {
  await tester.pump(const Duration(milliseconds: 500));
  final element = tester.element(find.byType(MaterialApp).first);
  final boundary = element.findAncestorRenderObjectOfType<RenderRepaintBoundary>() ??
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
      tester.platformDispatcher.platformBrightnessTestValue =
          dark ? Brightness.dark : Brightness.light;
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

      await tester.tap(find.widgetWithText(SolarChip, 'Results'));
      await _settle(tester);
      await _shot(tester, 'home-results$suffix');

      await tester.tap(find.byType(SolarMatchRow).at(2));
      await _settle(tester);
      await _shot(tester, 'match$suffix');
      await tester.tap(find.byKey(const ValueKey<String>('match-advanced-stats')));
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
      await tester.tap(find.text('Score'));
      await _settle(tester);
      // Images only decode in widget tests when loaded outside the fake clock.
      await tester.runAsync(
        () => precacheImage(
          const AssetImage('assets/images/override_field_top.jpg'),
          tester.element(find.byType(Scaffold).first),
        ),
      );
      await _settle(tester);
      await _shot(tester, 'tools-score$suffix');
      await tester.tap(find.text('Field notes'));
      await _settle(tester);
      await _shot(tester, 'tools-notes$suffix');
    }, skip: _outDir.isEmpty);
  }
}
