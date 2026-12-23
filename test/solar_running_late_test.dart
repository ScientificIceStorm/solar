import 'package:flutter_test/flutter_test.dart';
import 'package:solar_v6/src/models/robot_events_models.dart';
import 'package:solar_v6/src/ui/services/solar_running_late.dart';

final DateTime _day = DateTime.utc(2026, 12, 5, 9);

MatchSummary _match(int n, {int? lateBy}) {
  final scheduled = _day.add(Duration(minutes: 7 * n));
  return MatchSummary.fromJson(<String, dynamic>{
    'id': n,
    'round': 2,
    'instance': 1,
    'matchnum': n,
    'name': 'Qualifier #$n',
    'event': {'id': 77, 'name': 'E', 'code': 'E'},
    'division': {'id': 1, 'name': 'D'},
    'scheduled': scheduled.toIso8601String(),
    if (lateBy != null)
      'started': scheduled.add(Duration(minutes: lateBy)).toIso8601String(),
    'alliances': const [],
  });
}

void main() {
  final late = SolarRunningLate.instance;
  tearDown(() => late.enabled = false);

  test('upcoming matches move back by the recent median delay', () {
    late.learn([
      _match(1, lateBy: 2),
      _match(2, lateBy: 9),
      _match(3, lateBy: 12),
      _match(4, lateBy: 11),
      _match(5, lateBy: 40), // one odd match doesn't swing it
      _match(6),
    ]);
    final next = _match(6);
    late.enabled = false;
    expect(late.expectedStart(next), isNull, reason: 'off by default');
    expect(late.displayTime(next), next.scheduled);

    late.enabled = true;
    expect(late.delayFor(next), const Duration(minutes: 11));
    expect(
      late.expectedStart(next),
      next.scheduled!.add(const Duration(minutes: 11)),
    );
  });

  test('played matches keep their real start; small delays are ignored', () {
    late.enabled = true;
    final played = _match(10, lateBy: 15);
    late.learn([played]);
    expect(late.displayTime(played), played.started);

    final onTime = MatchSummary.fromJson(<String, dynamic>{
      'id': 1,
      'round': 2,
      'event': {'id': 78},
      'division': {'id': 1},
      'scheduled': _day.toIso8601String(),
      'started': _day.add(const Duration(minutes: 2)).toIso8601String(),
      'alliances': const [],
    });
    late.learn([onTime]);
    final next = MatchSummary.fromJson(<String, dynamic>{
      'id': 2,
      'round': 2,
      'event': {'id': 78},
      'division': {'id': 1},
      'scheduled': _day.add(const Duration(minutes: 7)).toIso8601String(),
      'alliances': const [],
    });
    expect(late.expectedStart(next), isNull);
  });
}
