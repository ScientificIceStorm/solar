import 'package:flutter_test/flutter_test.dart';
import 'package:solar_v6/src/models/robot_events_models.dart';
import 'package:solar_v6/src/ui/services/solar_opr.dart';

MatchSummary _match(
  int n,
  List<String> red,
  int redScore,
  List<String> blue,
  int blueScore,
) {
  Map<String, dynamic> side(String color, List<String> teams, int score) =>
      <String, dynamic>{
        'color': color,
        'score': score,
        'teams': [
          for (final t in teams)
            {
              'team': {'id': t.hashCode, 'name': t},
            },
        ],
      };
  return MatchSummary.fromJson(<String, dynamic>{
    'id': n,
    'round': 2,
    'instance': 1,
    'matchnum': n,
    'name': 'Qualifier #$n',
    'event': {'id': 1, 'name': 'E', 'code': 'E'},
    'division': {'id': 1, 'name': 'D'},
    'alliances': [side('red', red, redScore), side('blue', blue, blueScore)],
  });
}

void main() {
  test('OPR recovers each team contribution from alliance scores', () {
    // True OPRs: A 30, B 20, C 10, D 40. Scores are exact sums.
    final opr = {'A': 30, 'B': 20, 'C': 10, 'D': 40};
    int sum(List<String> t) => t.map((x) => opr[x]!).reduce((a, b) => a + b);
    final pairings = <(List<String>, List<String>)>[
      (['A', 'B'], ['C', 'D']),
      (['A', 'C'], ['B', 'D']),
      (['A', 'D'], ['B', 'C']),
      (['B', 'C'], ['A', 'D']),
      (['B', 'D'], ['A', 'C']),
    ];
    var n = 0;
    final matches = [
      for (final p in pairings) _match(++n, p.$1, sum(p.$1), p.$2, sum(p.$2)),
    ];
    final result = computeOpr(matches);
    expect(result['A']!.opr, closeTo(30, .1));
    expect(result['D']!.opr, closeTo(40, .1));
    expect(result['A']!.matches, 5);
    expect(
      result['A']!.ccwm,
      closeTo(result['A']!.opr - result['A']!.dpr, 1e-9),
    );
  });

  test('unplayed and non-qualification matches are ignored', () {
    expect(
      computeOpr([
        _match(1, ['A', 'B'], 0, ['C', 'D'], 0),
      ]),
      isEmpty,
    );
  });
}
