import 'package:flutter_test/flutter_test.dart';
import 'package:solar_v6/solar_v6.dart';

import '../bin/solar_trends.dart';

final _start = DateTime.utc(2026, 10, 3, 16);

/// One finished match, as a [SolarMatchAnalysis] row.
Map<String, Object?> _row(
  int id,
  List<String> red,
  int redScore,
  int blueScore,
  List<String> blue, {
  int round = 2,
  int division = 1,
  double? forecast,
}) => {
  ...MatchSummary.fromJson({
    'id': id,
    'event': {'id': 7},
    'division': {'id': division},
    'round': round,
    'instance': 1,
    'matchnum': id,
    'name': 'Qualifier #$id',
    'started': _start.add(Duration(minutes: 6 * id)).toIso8601String(),
    'alliances': [
      for (final (color, score, teams) in [('red', redScore, red), ('blue', blueScore, blue)])
        {
          'color': color,
          'score': score,
          'teams': [
            for (final team in teams)
              {
                'team': {'id': team.hashCode, 'name': team},
              },
          ],
        },
    ],
  }).toJson(),
  'completed': true,
  'forecast': forecast == null ? null : {'red': forecast, 'blue': 1 - forecast},
};

void main() {
  final event = EventSummary.fromJson({
    'id': 7,
    'sku': 'RE-V5RC-26-0007',
    'name': 'Test Signature Event',
    'start': _start.toIso8601String(),
    'end': _start.add(const Duration(days: 1)).toIso8601String(),
    'seasonId': 204,
  });
  final result = solarTrends(
    season: 204,
    events: [event],
    rows: [
      _row(1, ['1A', '2A'], 60, 40, ['3A', '4A'], forecast: .95),
      _row(2, ['1A', '3A'], 30, 30, ['2A', '4A']),
      _row(3, ['1A', '4A'], 10, 90, ['2A', '3A'], forecast: .8),
      _row(4, ['2A', '3A'], 70, 65, ['1A', '4A'], round: 5),
    ],
    board: [
      {
        'teamNumber': '1A',
        'rank': 1,
        'score': 90,
        'skill': {'rating': 30},
      },
    ],
    autoPoints: const {'1A': 6},
    now: _start.add(const Duration(days: 2)),
  );
  final trends = result['trends']!;
  final columns = (result['teams']!['columns'] as List).cast<String>();
  Map<String, Object?> team(String number) => Map.fromIterables(
    columns,
    ((result['teams']!['teams'] as Map)[number] as List).cast<Object?>(),
  );

  test('counts wins, ties, rounds and averages', () {
    final totals = trends['totals'] as Map;
    expect(totals['matches'], 4);
    expect((totals['red'], totals['blue'], totals['ties']), (2, 1, 1));
    expect((totals['qualifications'], totals['eliminations']), (3, 1));
    expect(totals['average'], closeTo((60 + 40 + 30 + 30 + 10 + 90 + 70 + 65) / 8, .05));
    // The first match has no earlier results, the second is a tie and the third even.
    expect((totals['forecast'], totals['favorites']), (1, 1));
  });

  test('keeps each team’s own record', () {
    final first = team('1A');
    expect((first['qualWins'], first['qualLosses']), (1, 1));
    expect((first['elimWins'], first['elimLosses']), (0, 1));
    expect(first['high'], 65);
    expect(first['autoPoints'], 6);
    expect(team('3A')['autoPoints'], isNull);
  });

  test('a team RobotEvents no longer knows is not a team of its own', () {
    final odd = solarTrends(
      season: 204,
      events: [event],
      rows: [
        _row(1, ['1A', 'Missing'], 60, 40, ['3A', '4A']),
      ],
      board: const [],
      autoPoints: const {},
      now: _start.add(const Duration(days: 9)),
    );
    expect((odd['teams']!['teams'] as Map).keys, unorderedEquals(['1A', '3A', '4A']));
  });

  test('when division winners meet in several finals, the last one names the champion', () {
    final trends = solarTrends(
      season: 204,
      events: [event],
      rows: [
        _row(1, ['1A', '2A'], 60, 40, ['3A', '4A'], round: 5),
        _row(2, ['5A', '6A'], 60, 40, ['7A', '8A'], round: 5, division: 2),
        _row(3, ['1A', '2A'], 44, 20, ['9A', '9B'], round: 5, division: 100),
        _row(4, ['5A', '6A'], 55, 46, ['9C', '9D'], round: 5, division: 101),
        _row(5, ['1A', '2A'], 18, 61, ['5A', '6A'], round: 5, division: 102),
      ],
      board: const [],
      autoPoints: const {},
      now: _start.add(const Duration(days: 10)),
    )['trends']!;
    final at = (trends['eventColumns'] as List).indexOf('champions');
    expect(((trends['events'] as Map)[event.sku] as List)[at], '5A 6A');
  });

  test('a final without team numbers names no champion', () {
    final rows = [
      _row(1, ['1A', '2A'], 60, 40, ['3A', '4A']),
      _row(2, [], 50, 20, ['3A', '4A'], round: 5),
    ];
    final odd = solarTrends(
      season: 204,
      events: [event],
      rows: rows,
      board: const [],
      autoPoints: const {},
      now: _start.add(const Duration(days: 9)),
    );
    expect(((odd['trends']!['events'] as Map)['RE-V5RC-26-0007'] as List)[9], isNot(contains('A')));
  });

  test('chances come from earlier results only', () {
    // Nobody had played before the first match, and the second is a tie.
    expect((result['odds']!['red'] as List).cast<int>().take(2), [1, 0]);
    final calibration = (trends['calibration'] as List).cast<Map>();
    expect(calibration.map((row) => row['from']), [50, 55, 60, 65, 70, 75, 80, 85, 90]);
    expect(calibration.fold<int>(0, (sum, row) => sum + (row['matches'] as int)), 1);
  });

  test('every match is kept in short, with the chance it had', () {
    final short = result['matches']!, teams = (short['teams'] as List).cast<String>();
    final played = ((short['events'] as Map)['RE-V5RC-26-0007'] as List).cast<List>();
    expect(played.first.sublist(3, 5), [60, 40]);
    expect([for (final place in played.first[1] as List) teams[place as int]], ['1A', '2A']);
    expect(played.first[5], isNull, reason: 'nobody had played yet');
    expect(played.first[0], 'Q1');
    expect([for (final match in played.take(2)) match[6]], [1, 1], reason: 'numbers count on from the match before');
    expect(played[1][7], 360, reason: 'six minutes later');
  });

  test('the same lead decides more matches in FTC', () {
    int second(int season) {
      final built = solarTrends(
        season: season,
        events: [event],
        rows: [
          _row(1, ['1A', '2A'], 60, 40, ['3A', '4A']),
          _row(2, ['1A', '2A'], 60, 40, ['3A', '4A']),
        ],
        board: const [],
        autoPoints: const {},
        now: _start.add(const Duration(days: 2)),
      );
      expect((built['form'] as Map)['sure'], season == 204 ? isNull : 1.5);
      return (built['odds']!['red'] as List).cast<int>()[3];
    }

    expect(second(204), greaterThan(50));
    expect(second(702026), greaterThan(second(204)));
  });

  test('keeps what a team added after each of its events', () {
    final progress = result['progress']!;
    expect(progress['events'], [7]);
    final day = (progress['days'] as List).last as List;
    expect(day, [_start.add(const Duration(minutes: 24)).millisecondsSinceEpoch ~/ Duration.millisecondsPerDay, result['form']!['usual']]);
    final own = ((progress['teams'] as Map)['1A'] as List).cast<int>();
    expect(own, [0, (progress['days'] as List).length - 1, ((result['form']!['teams'] as Map)['1A'] as List)[0]]);
  });

  test('a team that adds more is favored, never past 95%', () {
    final form = SolarForm();
    double? chance;
    for (var game = 0; game < 40; game++) {
      final at = _start.add(Duration(minutes: 6 * game));
      chance = form.play(at, ['1A', '2A'], ['3A', '4A'], 120, 10);
      if (game == 0) expect(chance, isNull);
      if (game == 1) expect(chance, allOf(greaterThan(.55), lessThan(.95)));
    }
    expect(chance, .95);
    expect(form.play(_start.add(const Duration(days: 1)), ['3A', '4A'], ['1A', '2A'], 10, 120), closeTo(.05, 1e-9));
    final teams = form.toJson()['teams']! as Map;
    expect((teams['1A'] as List)[0], greaterThan((teams['3A'] as List)[0] as int));
  });

  test('says nothing about how strong an event was when most teams have no score', () {
    final columns = (trends['eventColumns'] as List).cast<String>();
    final row = (trends['events'] as Map)['RE-V5RC-26-0007'] as List;
    expect(row[columns.indexOf('strength')], isNull);
    expect(row[columns.indexOf('matches')], 4);
  });

  test('the small leaderboard keeps every team in order, to three decimals', () {
    final small = solarCompactBoard({
      'updating': false,
      'rows': [
        {
          'teamNumber': '1A', 'rank': 1, 'score': 98.62290400, //
          'skill': {'mean': 50.7333343, 'wins': 88},
          'componentRanks': {'openskill': 2},
        },
        {'teamNumber': '2B', 'rank': 2},
      ],
    });
    final columns = small['columns']! as List, skill = small['skill']! as List;
    final rows = (small['rows']! as List).cast<List>();
    expect(small['updating'], false);
    expect([for (final row in rows) row[columns.indexOf('teamNumber')]], ['1A', '2B']);
    expect(rows.first[columns.indexOf('score')], 98.623);
    expect(rows.first[columns.length + skill.indexOf('wins')], 88);
    expect(rows.first[columns.length + skill.length], 2);
    expect(rows.last[columns.length], isNull);
  });
}
