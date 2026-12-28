import 'package:flutter_test/flutter_test.dart';
import 'package:solar_v6/solar_v6.dart';
import 'package:solar_v6/src/core/solar_event_freshness.dart';

MatchSummary _match(int round, {bool played = true}) => MatchSummary.fromJson({
  'id': round, 'round': round, 'instance': 1, 'matchnum': 1, 'name': 'M', 'scored': played,
  'event': {'id': 1, 'name': 'E', 'code': 'RE-1'}, 'division': {'id': 1, 'name': 'D'},
  'alliances': [
    {'color': 'red', 'score': played ? 40 : 0, 'teams': []},
    {'color': 'blue', 'score': played ? 20 : 0, 'teams': []},
  ],
});

void main() {
  test('playoffs posted without a time come after the last match that has one, in the order of their rounds', () {
    final at = DateTime.utc(2026, 11, 28, 20);
    final timed = MatchSummary.fromJson({..._match(2).toJson(), 'started': at.toIso8601String()});
    final list = solarTimedMatches([_match(5), _match(3), _match(4, played: false), timed]);
    expect(list.map((match) => match.round), [MatchRound.qualification, MatchRound.quarterfinals, MatchRound.semifinals, MatchRound.finals]);
    expect(list.first.started, at);
    expect(list[1].started, at.add(const Duration(minutes: 5)));
    expect(list[2].started, isNull);
    expect(list.last.started, at.add(const Duration(minutes: 10)));
    expect(solarTimedMatches([_match(5)]).single.started, isNull);
  });

  test('results are complete once every qualification and a final have a score', () {
    final qualification = _match(2), last = _match(5);
    expect(qualification.round, MatchRound.qualification);
    expect(last.round, MatchRound.finals);
    expect(solarResultsLookComplete([]), isFalse);
    expect(solarResultsLookComplete([qualification]), isFalse);
    expect(solarResultsLookComplete([qualification, last]), isTrue);
    // A best of three that ended after two matches leaves its third one empty.
    expect(solarResultsLookComplete([qualification, last, _match(5, played: false)]), isTrue);
    expect(solarResultsLookComplete([_match(2, played: false), last]), isFalse);
    expect(solarResultsLookComplete([qualification, _match(5, played: false)]), isFalse);
  });
}
