import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:solar_v6/src/app/app_session_controller.dart';
import 'package:solar_v6/src/app/solar_app_scope.dart';
import 'package:solar_v6/src/ui/models/skills_run.dart';
import 'package:solar_v6/src/ui/pages/field_notes.dart';
import 'package:solar_v6/src/ui/pages/match_timer.dart';
import 'package:solar_v6/src/ui/pages/score_calculator.dart';
import 'package:solar_v6/src/ui/services/in_memory_account_repository.dart';
import 'package:solar_v6/src/ui/services/solar_disk_cache_store.dart';
import 'package:solar_v6/src/ui/services/team_directory_service.dart';

class _NoTeams implements TeamDirectoryService {
  @override
  dynamic noSuchMethod(Invocation invocation) =>
      throw StateError('No network in this test');
}

Future<AppSessionController> _show(WidgetTester tester, Widget page) async {
  tester.view.physicalSize = const Size(390, 1400);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final controller = AppSessionController(
    cacheStore: SolarDiskCacheStore.inMemory(),
    repository: InMemoryAccountRepository(),
    teamDirectory: _NoTeams(),
  );
  await controller.initialize();
  await controller.createLocalAccount(teamNumber: '98601Y');
  await tester.pumpWidget(
    SolarAppScope(
      controller: controller,
      child: MaterialApp(home: Scaffold(body: page)),
    ),
  );
  return controller;
}

Finder _key(String key) => find.byKey(ValueKey<String>(key));

String _text(WidgetTester tester, String key) {
  final text = tester.widget<Text>(_key(key));
  return text.data ?? text.textSpan!.toPlainText();
}

void main() {
  Future<void> run(WidgetTester tester, int seconds) async {
    for (var i = 0; i < seconds * 10; i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }
  }

  testWidgets('a full match runs auton, waits, then runs driver', (
    tester,
  ) async {
    await _show(tester, const MatchTimer());
    expect(_text(tester, 'timer-clock'), '0:15.0');
    await tester.tap(_key('timer-action'));
    await run(tester, 4);
    expect(_text(tester, 'timer-status'), 'Auton');
    await run(tester, 16);
    expect(_text(tester, 'timer-status'), 'Auton is over');
    expect(find.text('Start driver'), findsOneWidget);

    await tester.tap(_key('timer-action'));
    await run(tester, 70);
    expect(_text(tester, 'timer-status'), 'Driver');

    // Pausing really stops the clock.
    await tester.tap(_key('timer-action'));
    await tester.pump();
    final paused = _text(tester, 'timer-clock');
    await run(tester, 20);
    expect(_text(tester, 'timer-clock'), paused);
    await tester.tap(_key('timer-action'));
    await run(tester, 36);
    expect(_text(tester, 'timer-status'), "Time's up");
    expect(_text(tester, 'timer-clock'), '0:00.0');
  });

  testWidgets('a skills run ends by saving its score', (tester) async {
    final controller = await _show(tester, const MatchTimer());
    await tester.ensureVisible(find.text('Driver skills'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Driver skills'));
    await tester.pumpAndSettle();
    expect(find.text('What did you score?'), findsNothing);
    await tester.tap(_key('timer-action'));
    await run(tester, 65);
    expect(_text(tester, 'timer-status'), "Time's up");
    expect(find.text('What did you score?'), findsOneWidget);
    await tester.enterText(_key('skills-score'), '87');
    await tester.pump();
    await tester.tap(_key('skills-save'));
    await tester.pumpAndSettle();
    expect(controller.bestSkillsScore(SkillsRunKind.driver), 87);
    expect(controller.bestSkillsScore(SkillsRunKind.auton), isNull);
    expect(find.text('What did you score?'), findsNothing);
    expect(find.text('87'), findsWidgets);

    await tester.tap(find.byTooltip('Delete 87'));
    await tester.pumpAndSettle();
    expect(controller.skillsRuns, isEmpty);
  });

  testWidgets('field notes draw shapes, undo them and survive a tab change', (
    tester,
  ) async {
    clearFieldNotes();
    addTearDown(clearFieldNotes);
    await _show(tester, const FieldNotes());
    final field = _key('field-notes-canvas');
    int drawn() => fieldNoteShapes().length;

    Future<void> drag(Offset by) async {
      final finger = await tester.startGesture(tester.getCenter(field));
      await finger.moveBy(by / 2);
      await finger.moveBy(by / 2);
      await finger.up();
      await tester.pump();
    }

    for (final tool in <String>['pen', 'line', 'arrow', 'circle', 'box']) {
      await tester.tap(_key('tool-$tool'));
      await tester.pumpAndSettle();
      await drag(const Offset(40, -60));
    }
    // An X is put down with a tap; a shape too small to be meant is dropped.
    await tester.tap(_key('tool-mark'));
    await tester.tap(field);
    await tester.tap(_key('tool-circle'));
    await tester.tap(field);
    await tester.pumpAndSettle();
    expect(fieldNoteShapes(), <String>[
      'pen',
      'line',
      'arrow',
      'circle',
      'box',
      'mark',
    ]);

    await tester.tap(find.text('Undo'));
    await tester.pump();
    expect(drawn(), 5);

    await _show(tester, const SizedBox());
    await _show(tester, const FieldNotes());
    expect(drawn(), 5);
    await tester.tap(find.text('Clear'));
    await tester.pump();
    expect(drawn(), 0);
  });

  testWidgets('yellow pins go to whoever owns the toggle', (tester) async {
    await _show(tester, const ScoreCalculator());
    expect(_text(tester, 'score-total'), '0  –  0');
    await tester.tap(_key('goal-6'));
    await tester.pumpAndSettle();
    await tester.tap(_key('more-yellow'));
    await tester.pumpAndSettle();
    await tester.tap(_key('more-red'));
    await tester.pumpAndSettle();
    expect(_text(tester, 'score-total'), '5  –  0');
    await tester.tap(_key('toggle-right'));
    await tester.pumpAndSettle();
    expect(_text(tester, 'score-total'), '15  –  0');
    await tester.tap(_key('toggle-right'));
    await tester.pumpAndSettle();
    expect(_text(tester, 'score-total'), '5  –  10');

    // The midfield goal goes by who parks more robots.
    await tester.tap(_key('goal-4'));
    await tester.pumpAndSettle();
    await tester.tap(_key('more-yellow'));
    await tester.pumpAndSettle();
    expect(_text(tester, 'score-total'), '5  –  10');
    await tester.tap(_key('parked-red'));
    await tester.pumpAndSettle();
    expect(_text(tester, 'score-total'), '23  –  10');
    await tester.tap(_key('auton-blue'));
    await tester.pumpAndSettle();
    expect(_text(tester, 'score-total'), '23  –  22');

    await tester.tap(find.text('Clear'));
    await tester.pumpAndSettle();
    expect(_text(tester, 'score-total'), '0  –  0');
  });
}
