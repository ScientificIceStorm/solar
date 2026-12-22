import '../../models/robot_events_models.dart';

/// How far behind its schedule each event division is running, learned from
/// the matches that have already started. When the user turns on "Adjust for
/// delays", upcoming match times (and the alerts before them) move back by
/// that much.
class SolarRunningLate {
  SolarRunningLate._();

  static final SolarRunningLate instance = SolarRunningLate._();

  /// Mirrors the user's setting; the controller keeps it in sync.
  bool enabled = false;

  /// Below this the schedule is treated as on time.
  static const Duration threshold = Duration(minutes: 3);

  /// Longer gaps are lunch breaks or day changes, not a running delay.
  static const Duration _maxGap = Duration(minutes: 90);

  /// Per division: the delay, and the scheduled time of the newest started
  /// match it came from (so an older or smaller list can't overwrite it).
  final Map<String, (Duration, DateTime)> _delays =
      <String, (Duration, DateTime)>{};

  String _key(int eventId, int divisionId) => '$eventId|$divisionId';

  /// Learns from a list of matches (a division's, or a team's at an event).
  /// Uses the most recently scheduled matches that have started: the median
  /// of their (started - scheduled), so one odd match doesn't swing it.
  void learn(Iterable<MatchSummary> matches) {
    final byDivision = <String, List<MatchSummary>>{};
    for (final match in matches) {
      if (match.started == null || match.scheduled == null) continue;
      byDivision
          .putIfAbsent(
            _key(match.event.id, match.division.id),
            () => <MatchSummary>[],
          )
          .add(match);
    }
    byDivision.forEach((key, played) {
      played.sort((a, b) => b.scheduled!.compareTo(a.scheduled!));
      final recent = played
          .take(5)
          .map((m) => m.started!.difference(m.scheduled!))
          .where((gap) => gap.abs() <= _maxGap)
          .toList();
      if (recent.isEmpty) return;
      recent.sort();
      final median = recent[recent.length ~/ 2];
      final newest = played.first.scheduled!;
      final known = _delays[key];
      if (known != null && known.$2.isAfter(newest)) return;
      _delays[key] = (median.isNegative ? Duration.zero : median, newest);
    });
  }

  /// The division's current delay, or zero when it's on time or unknown.
  Duration delayFor(MatchSummary match) {
    final delay = _delays[_key(match.event.id, match.division.id)]?.$1;
    if (delay == null || delay < threshold) return Duration.zero;
    return delay;
  }

  /// The delay to plan around: nothing unless the user asked for it.
  Duration appliedDelay(MatchSummary match) =>
      enabled ? delayFor(match) : Duration.zero;

  /// When an unplayed match should actually start, if the setting is on and
  /// the event is running late; otherwise null (show the schedule).
  DateTime? expectedStart(MatchSummary match) {
    if (!enabled || match.started != null || match.scheduled == null) {
      return null;
    }
    final delay = delayFor(match);
    if (delay == Duration.zero) return null;
    return match.scheduled!.add(delay);
  }

  /// The time to show for a match: when it started, when it's expected to
  /// start (running late), or when it's scheduled.
  DateTime? displayTime(MatchSummary match) =>
      match.started ?? expectedStart(match) ?? match.scheduled;
}
