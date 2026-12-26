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
  double? forecast,
}) => {
  ...MatchSummary.fromJson({
    'id': id,
    'event': {'id': 7},
    'division': {'id': 1},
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
    expect((totals['forecast'], totals['favorites']), (2, 1));
  });

  test('keeps each team’s own record', () {
    final first = team('1A');
    expect((first['qualWins'], first['qualLosses']), (1, 1));
    expect((first['elimWins'], first['elimLosses']), (0, 1));
    expect(first['high'], 65);
    expect(first['autoPoints'], 6);
    expect(team('3A')['autoPoints'], isNull);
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

  test('takes the overconfidence out of a forecast', () {
    final calibration = (trends['calibration'] as List).cast<Map>();
    expect(calibration.map((row) => row['from']), [50, 55, 60, 65, 70, 75, 80, 85]);
    // 95% becomes about 84%, and 80% about 72%.
    expect(calibration.singleWhere((row) => row['from'] == 80)['matches'], 1);
    expect(calibration.singleWhere((row) => row['from'] == 70)['matches'], 1);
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
