import '../models/robot_events_models.dart';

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
