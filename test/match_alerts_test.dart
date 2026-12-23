import 'package:flutter_test/flutter_test.dart';
import 'package:solar_v6/src/app/solar_match_alerts.dart';
import 'package:solar_v6/src/models/robot_events_models.dart';
import 'package:solar_v6/src/ui/models/solar_notification_center_snapshot.dart';

final DateTime _nine = DateTime(2026, 12, 5, 9);

DateTime _at(int minutes) => _nine.add(Duration(minutes: minutes));

MatchSummary _match(int number, {required int at, int? started}) =>
    MatchSummary.fromJson(<String, dynamic>{
      'id': number,
      'event': <String, dynamic>{'id': 1, 'name': 'Cavalier Classic'},
      'division': <String, dynamic>{'id': 1, 'name': 'Main'},
      'round': 2,
      'instance': 1,
      'matchnum': number,
      'field': 'Field 2',
      'name': 'Qualifier #$number',
      'scheduled': _at(at).toIso8601String(),
      'started': started == null ? null : _at(started).toIso8601String(),
      'alliances': <Map<String, dynamic>>[
        <String, dynamic>{
          'color': 'red',
          'score': 0,
          'teams': <Map<String, dynamic>>[
            <String, dynamic>{
              'team': <String, dynamic>{'id': 1, 'name': '98601Y'},
            },
          ],
        },
      ],
    });

SolarRecentMatchResult _result(
  MatchSummary match, {
  int us = 90,
  int them = 40,
}) => SolarRecentMatchResult(
  event: null,
  match: match,
  allianceColor: 'red',
  allianceScore: us,
  opponentScore: them,
);

SolarAlertPlan _plan(
  SolarAlertLog log,
  int now, {
  List<MatchSummary> pending = const <MatchSummary>[],
  List<SolarRecentMatchResult> results = const <SolarRecentMatchResult>[],
}) => SolarMatchAlerts.plan(
  teamNumber: '98601Y',
  pending: pending,
  results: results,
  log: log,
  now: _at(now),
);

void main() {
  final q1 = _result(_match(1, at: 0, started: 0));
  final q20 = _result(_match(20, at: 120, started: 120));
  final q56 = _result(_match(56, at: 300, started: 300), us: 30);

  test('a phone that has never synced hears nothing about old matches', () {
    final plan = _plan(const SolarAlertLog(), 305, results: [q56, q20, q1]);
    expect(plan.result, isNull);
    expect(_plan(plan.log, 306, results: [q56, q20, q1]).result, isNull);
  });

  test('each result pings once, and only the newest', () {
    var log = _plan(const SolarAlertLog(), 1).log;
    final first = _plan(log, 6, results: [q1]);
    expect(first.result?.title, 'You won Q1');
    log = first.log;

    // The app was closed for Q20; only Q56 is news by now.
    final last = _plan(log, 305, results: [q56, q20, q1]);
    expect(last.result?.title, 'You lost Q56');
    expect(last.result?.body, '30–40 at Cavalier Classic');
    log = last.log;

    // Whatever order or subset RobotEvents sends back, Q1 stays quiet.
    for (final results in <List<SolarRecentMatchResult>>[
      [q56, q20, q1],
      [q1],
      [q20, q1],
      [],
      [q1, q56],
    ]) {
      final again = _plan(log, 307, results: results);
      expect(again.result, isNull);
      log = SolarAlertLog.fromJson(again.log.toJson());
    }
  });

  test('a result from hours ago is not news', () {
    final log = _plan(const SolarAlertLog(), 1).log;
    expect(_plan(log, 200, results: [q1]).result, isNull);
  });

  test('every match to come has reminders 10 and 5 minutes before', () {
    final plan = _plan(
      const SolarAlertLog(),
      0,
      pending: [_match(5, at: 30), _match(9, at: 200)],
    );
    expect(
      plan.reminders.map((alert) => (alert.title, alert.at)),
      <(String, DateTime)>[
        ('Q5 in 10 minutes', _at(20)),
        ('Q5 in 5 minutes', _at(25)),
        ('Q9 in 10 minutes', _at(190)),
        ('Q9 in 5 minutes', _at(195)),
      ],
    );
  });

  test('reminders move when the event runs late, and never repeat', () {
    final q5 = _match(5, at: 30);
    final before = _plan(const SolarAlertLog(), 0, pending: [q5]);
    // Q3 started 8 minutes late, after the 10 minute reminder went off.
    final late = _result(_match(3, at: 13, started: 21));
    final after = _plan(before.log, 22, pending: [q5], results: [late]);
    expect(after.reminders.map((alert) => (alert.title, alert.at)), [
      ('Q5 in 5 minutes', _at(33)),
    ]);
  });

  test('iOS never gets more reminders than it keeps', () {
    final plan = _plan(
      const SolarAlertLog(),
      0,
      pending: [for (var i = 1; i < 90; i++) _match(i, at: i * 20)],
    );
    expect(plan.reminders.length, lessThan(64));
  });

  test(
    'two matches away gets a nudge, unless the reminder is right behind',
    () {
      List<String> titles(int twoAwayAt) => <String>[
        for (final alert in SolarMatchAlerts.reminders(
          teamNumber: '98601Y',
          pending: [_match(9, at: 60)],
          results: const [],
          now: _at(0),
          twoAway: {9: _at(twoAwayAt)},
        ))
          alert.title,
      ];
      expect(titles(44), [
        'Q9 is 2 matches away',
        'Q9 in 10 minutes',
        'Q9 in 5 minutes',
      ]);
      expect(titles(50), ['Q9 in 10 minutes', 'Q9 in 5 minutes']);
    },
  );

  test('times only move for a late event when asked to', () {
    final late = [_result(_match(1, at: 0, started: 20))];
    DateTime? start(Duration Function(MatchSummary)? delayOf) =>
        SolarMatchAlerts.expectedStart(
          _match(9, at: 60),
          late,
          _at(20),
          delayOf: delayOf,
        );
    expect(start((_) => Duration.zero), _at(60));
    expect(start((_) => const Duration(minutes: 20)), _at(80));
  });
}
