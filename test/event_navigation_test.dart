import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:html/parser.dart' as html;
import 'package:solar_v6/src/app/app_session_controller.dart';
import 'package:solar_v6/src/app/solar_app_scope.dart';
import 'package:solar_v6/src/models/robot_events_models.dart';
import 'package:solar_v6/src/services/solar_public_event_page.dart';
import 'package:solar_v6/src/ui/pages/event_details_screen.dart';
import 'package:solar_v6/src/ui/services/in_memory_account_repository.dart';
import 'package:solar_v6/src/ui/services/solar_disk_cache_store.dart';
import 'package:solar_v6/src/ui/services/team_directory_service.dart';
import 'package:solar_v6/src/ui/theme/solar_ink.dart';
import 'package:solar_v6/src/ui/widgets/solar_kit.dart';
import 'package:solar_v6/src/ui/widgets/solar_match_row.dart';
import 'package:solar_v6/src/ui/widgets/solar_season_menu.dart';

void main() {
  test('uses the official calendar date for an all-day VEX event', () {
    final start = DateTime.parse('2026-12-20T00:00:00Z');
    expect(solarDateRange(start, start), 'Dec 20, 2026');
    expect(solarEventShortDate(start), 'Dec 20');
  });

  test('reads the agenda from an official event page', () {
    final page = html.parse('''
      <button aria-controls="agenda">Agenda</button>
      <div id="agenda"><h3>Agenda</h3><p>8am - Pits open</p>
      <p>915am - Matches begin</p></div>
    ''');
    final sections = solarEventSections(
      page,
      solarOfficialEventUrl('RE-V5RC-26-4599'),
    );
    expect(sections.single['title'], 'Agenda');
    expect(sections.single['text'], '8am - Pits open\n915am - Matches begin');
  });

  testWidgets('event guide switches tabs and reloads the active results', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(375, 720));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final controller = _EventController();
    addTearDown(controller.dispose);
    final event = EventSummary.fromJson({
      'id': 204,
      'name': 'Override Championship',
    });
    await tester.pumpWidget(
      MaterialApp(
        home: SolarAppScope(
          controller: controller,
          child: EventDetailsScreen(event: event, initialTab: 'Matches'),
        ),
      ),
    );
    await tester.pumpAndSettle();

    Finder tabChip(String label) =>
        find.ancestor(of: find.text(label), matching: find.byType(SolarChip));
    expect(tester.widget<SolarChip>(tabChip('Matches')).selected, isTrue);
    for (final tab in ['Skills', 'Awards']) {
      final label = tabChip(tab);
      await tester.ensureVisible(label);
      await tester.tap(label);
      await tester.pumpAndSettle();
      expect(tester.widget<SolarChip>(label).selected, isTrue);
    }
    expect(find.text('Design Award'), findsOneWidget);

    await tester.tap(find.byTooltip('Reload event results'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 350));
    expect(controller.awardLoads, [false, true]);
    expect(find.text('Refreshing'), findsOneWidget);
    expect(find.text('Design Award'), findsOneWidget);

    controller.updated.complete([
      AwardSummary.fromJson({'id': 2, 'title': 'Excellence Award'}),
    ]);
    await tester.pumpAndSettle();
    expect(find.text('Excellence Award'), findsOneWidget);
    expect(find.text('Design Award'), findsNothing);
    expect(find.text('Refreshing'), findsNothing);
  });

  testWidgets('season menu opens beside its trigger and returns a selection', (
    tester,
  ) async {
    int? selected;
    const trigger = ValueKey('season-trigger');
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Padding(
            padding: const EdgeInsets.fromLTRB(24, 80, 0, 0),
            child: SolarSeasonMenu(
              selectedSeasonId: 204,
              seasons: const [
                SeasonSummary(
                  id: 204,
                  name: 'Override',
                  programId: 1,
                  programName: 'V5RC',
                ),
                SeasonSummary(
                  id: 197,
                  name: 'Push Back',
                  programId: 1,
                  programName: 'V5RC',
                ),
              ],
              onSelected: (id) => selected = id,
              builder: (_, open, _, _) => TextButton(
                key: trigger,
                onPressed: open,
                child: const Text('Season'),
              ),
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.byKey(trigger));
    await tester.pumpAndSettle();
    expect(
      tester.getTopLeft(find.text('Override')).dy,
      greaterThan(tester.getBottomLeft(find.byKey(trigger)).dy),
    );
    expect(find.byIcon(Icons.check_rounded), findsOneWidget);
    await tester.tap(find.text('Push Back'));
    await tester.pumpAndSettle();
    expect(selected, 197);
    expect(find.text('Push Back'), findsNothing);
  });

  testWidgets('builds only a window of a long event match list', (
    tester,
  ) async {
    final controller = _EventController(
      matches: [
        for (var number = 1; number <= 160; number++)
          MatchSummary.fromJson({'id': number, 'round': 2, 'matchnum': number}),
      ],
    );
    addTearDown(controller.dispose);
    await tester.pumpWidget(
      MaterialApp(
        home: SolarAppScope(
          controller: controller,
          child: EventDetailsScreen(
            event: EventSummary.fromJson({
              'id': 204,
              'name': 'Override Championship',
            }),
            initialTab: 'Matches',
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byType(SolarMatchRow), findsWidgets);
    expect(find.byType(SolarMatchRow).evaluate().length, lessThan(25));
    expect(find.byKey(const ValueKey<int>(1)), findsNothing);
    await tester.scrollUntilVisible(
      find.byKey(const ValueKey<int>(1)),
      500,
      scrollable: find.descendant(
        of: find.byType(CustomScrollView),
        matching: find.byType(Scrollable),
      ),
    );
    expect(find.byKey(const ValueKey<int>(1)), findsOneWidget);
  });

  testWidgets('header and segment actions send one haptic per tap', (
    tester,
  ) async {
    final feedback = <MethodCall>[];
    final messenger =
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    messenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
      if (call.method == 'HapticFeedback.vibrate') feedback.add(call);
      return null;
    });
    addTearDown(
      () => messenger.setMockMethodCallHandler(SystemChannels.platform, null),
    );
    var presses = 0;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Column(
            children: [
              SolarHeaderButton(
                icon: Icons.refresh,
                tooltip: 'Reload',
                onTap: () => presses++,
              ),
              const SolarHeaderButton(
                icon: Icons.star,
                tooltip: 'Disabled',
                onTap: null,
              ),
              SolarSegments(
                labels: const ['One', 'Two'],
                selected: 'One',
                onSelected: (_) => presses++,
              ),
            ],
          ),
        ),
      ),
    );
    await tester.tap(find.byTooltip('Reload'));
    await tester.tap(find.text('Two'));
    await tester.tap(find.byTooltip('Disabled'));
    expect(presses, 2);
    expect(feedback, hasLength(2));
  });
}

class _EventController extends AppSessionController {
  _EventController({this.matches = const []})
    : super(
        repository: InMemoryAccountRepository(),
        teamDirectory: FakeTeamDirectoryService(teamsByNumber: {}),
        cacheStore: SolarDiskCacheStore.inMemory(),
      );

  final awardLoads = <bool>[];
  final List<MatchSummary> matches;
  final updated = Completer<List<AwardSummary>>();

  @override
  Future<List<MatchSummary>> fetchDivisionMatches({
    required int eventId,
    required int divisionId,
    bool force = false,
  }) async => matches;

  @override
  Future<List<SkillAttempt>> fetchEventSkills(
    int eventId, {
    bool force = false,
  }) async => [];

  @override
  Future<List<AwardSummary>> fetchEventAwards(
    int eventId, {
    bool force = false,
  }) async {
    awardLoads.add(force);
    if (force) return updated.future;
    return [
      AwardSummary.fromJson({'id': 1, 'title': 'Design Award'}),
    ];
  }
}
