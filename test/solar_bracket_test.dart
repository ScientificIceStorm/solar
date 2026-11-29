import 'package:flutter_test/flutter_test.dart';
import 'package:solar_v6/src/models/robot_events_models.dart';
import 'package:solar_v6/src/ui/widgets/solar_bracket.dart';

MatchSummary _game(int round, int series, int game, int red, int blue) {
  Map<String, dynamic> side(String color, String a, String b, int score) =>
      <String, dynamic>{
        'color': color,
        'score': score,
        'teams': [
          {'team': {'id': a.hashCode, 'name': a}},
          {'team': {'id': b.hashCode, 'name': b}},
        ],
      };
  return MatchSummary.fromJson(<String, dynamic>{
    'id': round * 1000 + series * 10 + game,
    'round': round,
    'instance': series,
    'matchnum': game,
    'name': 'M',
    'event': {'id': 1},
    'division': {'id': 1},
    'alliances': [
      side('red', 'R$series', 'r$series', red),
      side('blue', 'B$series', 'b$series', blue),
    ],
  });
}

void main() {
  test('rounds come out in bracket order with series in slot order', () {
    final rounds = bracketRounds([
      _game(5, 1, 1, 0, 0), // final, best of three, one game played below
      _game(5, 1, 2, 0, 0),
      _game(3, 2, 1, 90, 40), // quarterfinal 2
      _game(3, 1, 1, 30, 70), // quarterfinal 1
      _game(4, 1, 1, 60, 61), // semifinal
    ]);
    expect(rounds.map((r) => r.name), ['Quarterfinals', 'Semifinals', 'Final']);
    expect(rounds.first.series.first.teams('red'), ['R1', 'r1']);
    expect(rounds.first.series.first.winner, 'blue');
    expect(rounds.first.series.first.shown('red'), '30');
    expect(rounds[1].series.single.winner, 'blue');
    expect(rounds.last.series.single.winner, isNull, reason: 'not played yet');
  });

  test('a best-of-three final is decided by games won', () {
    final rounds = bracketRounds([
      _game(5, 1, 1, 80, 70),
      _game(5, 1, 2, 60, 75),
      _game(5, 1, 3, 90, 50),
    ]);
    final finals = rounds.single.series.single;
    expect(finals.shown('red'), '2');
    expect(finals.shown('blue'), '1');
    expect(finals.winner, 'red');
  });
}
