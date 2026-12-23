import '../models/robot_events_models.dart';

DateTime solarEventDay(DateTime value) {
  // VEX publishes calendar dates as midnight UTC or midnight Eastern.
  return DateTime(value.year, value.month, value.day);
}

/// Calendar days from today to the event's first day; null without a date.
int? solarDaysUntilEvent(EventSummary event, DateTime now) {
  if (event.start == null) return null;
  final start = solarEventDay(event.start!);
  final today = now.toLocal();
  // Counted in UTC so a clock change in between doesn't lose a day.
  return DateTime.utc(
    start.year,
    start.month,
    start.day,
  ).difference(DateTime.utc(today.year, today.month, today.day)).inDays;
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
