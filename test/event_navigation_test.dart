import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:solar_v6/src/app/app_session_controller.dart';
import 'package:solar_v6/src/app/solar_app_scope.dart';
import 'package:solar_v6/src/models/robot_events_models.dart';
import 'package:solar_v6/src/ui/pages/event_details_screen.dart';
import 'package:solar_v6/src/ui/services/in_memory_account_repository.dart';
import 'package:solar_v6/src/ui/services/solar_disk_cache_store.dart';
import 'package:solar_v6/src/ui/services/team_directory_service.dart';
import 'package:solar_v6/src/ui/theme/solar_ink.dart';
import 'package:solar_v6/src/ui/widgets/solar_season_menu.dart';

void main() {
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
          child: EventDetailsScreen(event: event),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final guide = find.byType(SolarSegments);
    // Nothing posted yet, so who's coming is first.
    expect(tester.widget<SolarSegments>(guide).selected, 'Teams');
    for (final tab in ['Skills', 'Awards']) {
      final label = find.descendant(of: guide, matching: find.text(tab));
      await tester.ensureVisible(label);
      await tester.tap(label);
      await tester.pumpAndSettle();
      expect(tester.widget<SolarSegments>(guide).selected, tab);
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
}

class _EventController extends AppSessionController {
  _EventController()
    : super(
        repository: InMemoryAccountRepository(),
        teamDirectory: FakeTeamDirectoryService(teamsByNumber: {}),
        cacheStore: SolarDiskCacheStore.inMemory(),
      );

  final awardLoads = <bool>[];
  final updated = Completer<List<AwardSummary>>();

  @override
  Future<List<MatchSummary>> fetchDivisionMatches({
    required int eventId,
    required int divisionId,
    bool force = false,
  }) async => [];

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
