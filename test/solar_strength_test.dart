import 'package:flutter_test/flutter_test.dart';

import '../bin/solar_strength.dart';

final _start = DateTime.utc(2026, 10, 3, 16);
var _count = 0;

StrengthMatch _match(List<int> red, int redScore, int blueScore, List<int> blue, {int event = 1, int day = 0}) => (
  at: _start.add(Duration(days: day, minutes: _count++)),
  event: event,
  elimination: false,
  red: red,
  blue: blue,
  redScore: redScore,
  blueScore: blueScore,
);

/// Each pair of [teams] plays every other pair, and the team with the lower number is better.
List<StrengthMatch> _round(List<int> teams, {int event = 1}) => [
  for (var a = 0; a < 4; a++)
    for (var b = 0; b < 3; b++)
      () {
        final order = [teams[a], for (var i = 0; i < 4; i++) if (i != a) teams[i]];
        final red = [order[0], order[1 + b]], blue = [for (var i = 1; i < 4; i++) if (i != 1 + b) order[i]];
        final lead = blue.fold<int>(0, (sum, team) => sum + team % 10) - red.fold<int>(0, (sum, team) => sum + team % 10);
        return _match(red, 60 + 8 * lead, 60 - 8 * lead, blue, event: event);
      }(),
];

Map<int, SolarStrength> _solve(List<StrengthMatch> matches, {Set<int> big = const {}, Map<int, String> areas = const {}}) =>
    solarStrengths(matches, now: _start.add(const Duration(days: 30)), bigEvents: big, areas: areas);

void main() {
  test('better teams come out stronger, and nothing comes from nothing', () {
    final strengths = _solve(_round([1, 2, 3, 4]));
    expect([for (final id in [1, 2, 3, 4]) strengths[id]!.value], orderedEquals([...strengths.values.map((s) => s.value)]..sort((a, b) => b.compareTo(a))));
    expect(strengths.values.every((strength) => strength.doubt > 0 && strength.doubt < .5), isTrue);
    expect(_solve(const []), isEmpty);
    expect(solarScores(const {}), isEmpty);
  });

  test('the same results count for more against teams that beat others', () {
    // 1 and 11 beat their neighbours equally. Then 11's neighbours lose to 1's at a shared event.
    final home = [
      for (var game = 0; game < 6; game++) ...[
        _match([1, 4], 70, 50, [2, 3]),
        _match([11, 14], 70, 50, [12, 13], event: 2),
      ],
    ];
    final even = _solve(home);
    expect(even[1]!.value, closeTo(even[11]!.value, .02));
    final met = _solve([
      ...home,
      for (var game = 0; game < 6; game++) _match([2, 3], 90, 25, [12, 13], event: 3, day: 7),
    ]);
    expect(met[1]!.value, greaterThan(met[11]!.value + .1));
  });

  test('order of the list, unplayed matches and later ones change nothing', () {
    final matches = _round([1, 2, 3, 4]), strengths = _solve(matches);
    final odd = _solve([
      ...matches.reversed,
      _match([1, 2], 0, 0, [3, 4]),
      _match([1, 2], 5, 90, [3, 4], day: 60),
      _match([1], 5, 90, [3, 4]),
    ]);
    for (final id in strengths.keys) {
      expect(odd[id]!.value, closeTo(strengths[id]!.value, 1e-3));
    }
  });

  test('the middle team scores 50, and doubt costs a little', () {
    final scores = solarScores(const {
      1: SolarStrength(1, .2), 2: SolarStrength(0, .2), 3: SolarStrength(-1, .2), 4: SolarStrength(1, .4), 5: SolarStrength(-2, .2), //
    });
    expect(scores[2], closeTo(50, 1e-9));
    expect(scores[1]!, greaterThan(scores[4]!));
    expect(scores.values.every((score) => score > 0 && score < 100), isTrue);
  });
}
