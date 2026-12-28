import '../models/robot_events_models.dart';

DateTime solarEventDay(DateTime value) {
  // VEX publishes calendar dates as midnight UTC or midnight Eastern.
  return DateTime(value.year, value.month, value.day);
}

bool solarEventIsUnderway(EventSummary event, DateTime now) {
  final start = event.start;
  if (start == null) return false;
  final local = now.toLocal();
  final today = DateTime(local.year, local.month, local.day);
  return !solarEventDay(start).isAfter(today) &&
      !solarEventDay(event.end ?? start).isBefore(today);
}

List<MatchSummary> solarPendingCompetitionMatches(
  Iterable<MatchSummary> schedule,
  DateTime now,
) {
  final local = now.toLocal();
  final today = DateTime(local.year, local.month, local.day);
  return schedule.where((match) {
    final time = match.scheduled ?? match.started;
    return match.round != MatchRound.none &&
        match.round != MatchRound.practice &&
        !match.hasPostedResult &&
        (time == null || !time.isBefore(today));
  }).toList()..sort(
    (a, b) => (a.scheduled ?? a.started ?? now).compareTo(
      b.scheduled ?? b.started ?? now,
    ),
  );
}

/// Whether [event]'s results may still be changing, so saved copies of them
/// should only be trusted briefly.
///
/// Event dates are calendar days, often posted as midnight, so [EventSummary.end]
/// can already be in the past while the last day's matches are being played, and
/// scores can be uploaded or corrected after the event is over. The window
/// therefore runs from a day before the start until three days after the end
/// date.
bool solarEventResultsMayChange(EventSummary event, DateTime now) {
  final start = event.start ?? event.end;
  if (start == null) return false;
  final end = event.end ?? start;
  return now.isAfter(start.subtract(const Duration(days: 1))) &&
      now.isBefore(end.add(const Duration(days: 3)));
}

/// Whether [matches] are all of a division's results as far as one can tell: every qualification has a score and
/// a final was played. Some organizers post their playoffs days after the event.
bool solarResultsLookComplete(Iterable<MatchSummary> matches) =>
    matches.any((match) => match.round == MatchRound.finals && match.hasPostedResult) &&
    matches.every((match) => match.round != MatchRound.qualification || match.hasPostedResult);

const _roundOrder = [
  MatchRound.practice,
  MatchRound.qualification,
  MatchRound.round128,
  MatchRound.round64,
  MatchRound.round32,
  MatchRound.round16,
  MatchRound.quarterfinals,
  MatchRound.semifinals,
  MatchRound.finals,
];

/// [matches] without the older copy of a result that was posted twice. An organizer who enters results again
/// leaves both copies up for a while: the same match, time, teams and score under a new id.
List<MatchSummary> solarWithoutRepeats(Iterable<MatchSummary> matches) {
  final newest = <String, MatchSummary>{}, all = matches.toList();
  String key(MatchSummary match) => [
    match.event.id, match.division.id, match.round, match.instance, match.matchNumber, match.started ?? match.scheduled,
    for (final side in match.alliances) ...[side.color, side.score, ...side.teams.map((team) => team.number).toList()..sort()],
  ].join(' ');
  bool counts(MatchSummary match) => match.hasPostedResult && match.alliances.every((side) => side.teams.isNotEmpty);
  for (final match in all.where(counts)) {
    newest.update(key(match), (other) => other.id > match.id ? other : match, ifAbsent: () => match);
  }
  return [for (final match in all) if (!counts(match) || newest[key(match)]!.id == match.id) match];
}

/// One division's [matches] with a time for every result. Playoffs are often posted without one, and were played
/// after everything that has one. [day] is used when nothing has a time.
List<MatchSummary> solarTimedMatches(List<MatchSummary> matches, [DateTime? day]) {
  final ordered = solarWithoutRepeats(matches)..sort((a, b) {
    final round = _roundOrder.indexOf(a.round).compareTo(_roundOrder.indexOf(b.round));
    if (round != 0) return round;
    final instance = a.instance.compareTo(b.instance);
    return instance != 0 ? instance : a.matchNumber.compareTo(b.matchNumber);
  });
  var last = day?.add(const Duration(hours: 10));
  for (final match in ordered) {
    if (match.started ?? match.scheduled case final DateTime at when last == null || at.isAfter(last)) last = at;
  }
  return [
    for (final match in ordered)
      if (last == null || match.started != null || match.scheduled != null || !match.hasPostedResult)
        match
      else
        MatchSummary.fromJson({
          ...match.toJson(),
          'started': (last = last.add(const Duration(minutes: 5))).toIso8601String(),
        }),
  ];
}
