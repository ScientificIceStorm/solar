import '../models/robot_events_models.dart';
import '../ui/models/solar_notification_center_snapshot.dart';
import '../ui/widgets/solar_match_row.dart';

/// A notification ready to hand to the phone.
class SolarAlert {
  const SolarAlert({
    required this.id,
    required this.title,
    required this.body,
    this.at,
  });

  final String id;
  final String title;
  final String body;

  /// When it should go off; null means now.
  final DateTime? at;

  Map<String, Object?> toJson() => <String, Object?>{
    'id': id,
    'title': title,
    'body': body,
    'at': at?.millisecondsSinceEpoch,
  };
}

/// What one team has been told so far, kept between launches.
class SolarAlertLog {
  const SolarAlertLog({
    this.announcedUpTo,
    this.reminders = const <String, int>{},
  });

  factory SolarAlertLog.fromJson(Map<String, dynamic> json) => SolarAlertLog(
    announcedUpTo: json['announcedUpTo'] == null
        ? null
        : DateTime.fromMillisecondsSinceEpoch(
            (json['announcedUpTo'] as num).toInt(),
          ),
    reminders: <String, int>{
      for (final entry in (json['reminders'] as Map? ?? const {}).entries)
        '${entry.key}': (entry.value as num).toInt(),
    },
  );

  /// When the last match whose result they've had was played.
  final DateTime? announcedUpTo;

  /// Reminder id to when it goes (or went) off.
  final Map<String, int> reminders;

  Set<String> wentOff(DateTime now) => <String>{
    for (final entry in reminders.entries)
      if (entry.value <= now.millisecondsSinceEpoch) entry.key,
  };

  Map<String, dynamic> toJson() => <String, dynamic>{
    'announcedUpTo': announcedUpTo?.millisecondsSinceEpoch,
    'reminders': reminders,
  };
}

/// Everything the phone needs for one sync, and the log to keep after it.
class SolarAlertPlan {
  const SolarAlertPlan({
    required this.reminders,
    required this.result,
    required this.log,
  });

  final List<SolarAlert> reminders;
  final SolarAlert? result;
  final SolarAlertLog log;
}

/// Decides what is worth a notification.
///
/// Reminders are worked out for every match still to come, so the phone can
/// set them off on time with the app closed. A result is announced once, only
/// when it is news: newer than anything announced before, and just played.
/// Older results never ping, however late they turn up.
abstract final class SolarMatchAlerts {
  static const List<int> minutesBefore = <int>[10, 5];

  /// How long after a match starts its result is still news.
  static const Duration fresh = Duration(minutes: 30);

  /// iOS keeps 64 waiting notifications: 24 matches with two reminders each,
  /// plus a few "2 matches away" nudges, leaves room.
  static const int _mostMatches = 24;
  static const int _mostNudges = 8;

  static DateTime? _playedAt(MatchSummary match) =>
      match.started ?? match.scheduled;

  /// How late (or early) the event is running, from the last match played.
  static Duration delayAt(int eventId, List<SolarRecentMatchResult> results) {
    MatchSummary? last;
    for (final result in results) {
      final match = result.match;
      if (match.event.id != eventId ||
          match.started == null ||
          match.scheduled == null) {
        continue;
      }
      if (last == null || match.started!.isAfter(last.started!)) last = match;
    }
    if (last == null) return Duration.zero;
    final delay = last.started!.difference(last.scheduled!);
    return delay.inMinutes < -20 || delay.inMinutes > 45
        ? Duration.zero
        : delay;
  }

  /// When a match will probably start. A delay only carries over to matches
  /// coming up soon; breaks soak it up after that.
  ///
  /// [delayOf] says how late a match's division is running, when the app knows
  /// better than the team's own results (or was told not to adjust at all).
  static DateTime? expectedStart(
    MatchSummary match,
    List<SolarRecentMatchResult> results,
    DateTime now, {
    Duration Function(MatchSummary match)? delayOf,
  }) {
    final scheduled = match.scheduled ?? match.started;
    if (scheduled == null) return null;
    if (scheduled.difference(now) > const Duration(minutes: 90)) {
      return scheduled;
    }
    return scheduled.add(
      delayOf?.call(match) ?? delayAt(match.event.id, results),
    );
  }

  static List<SolarAlert> reminders({
    required String teamNumber,
    required List<MatchSummary> pending,
    required List<SolarRecentMatchResult> results,
    required DateTime now,
    Set<String> alreadyWentOff = const <String>{},
    Map<int, DateTime> twoAway = const <int, DateTime>{},
    Duration Function(MatchSummary match)? delayOf,
  }) {
    final alerts = <SolarAlert>[];
    var nudged = 0;
    for (final match in pending.take(_mostMatches)) {
      final start = expectedStart(match, results, now, delayOf: delayOf);
      if (start == null) continue;
      final scheduled = match.scheduled ?? match.started!;
      // When the match two before this one starts: time to head over. Not
      // worth it right on top of the 10 minute reminder.
      final nudge = twoAway[match.id]?.add(start.difference(scheduled));
      final nudgeId = 'solar.upcoming.${match.id}.nudge';
      if (nudge != null &&
          nudged < _mostNudges &&
          nudge.isAfter(now) &&
          start.difference(nudge) > const Duration(minutes: 11) &&
          !alreadyWentOff.contains(nudgeId)) {
        nudged += 1;
        alerts.add(
          SolarAlert(
            id: nudgeId,
            title: '${solarMatchScreenLabel(match)} is 2 matches away',
            body: _who(match, teamNumber),
            at: nudge,
          ),
        );
      }
      for (final minutes in minutesBefore) {
        final at = start.subtract(Duration(minutes: minutes));
        final id = 'solar.upcoming.${match.id}.$minutes';
        // A match that slips doesn't get the same reminder twice.
        if (!at.isAfter(now) || alreadyWentOff.contains(id)) continue;
        alerts.add(
          SolarAlert(
            id: id,
            title: '${solarMatchScreenLabel(match)} in $minutes minutes',
            body: _who(match, teamNumber),
            at: at,
          ),
        );
      }
    }
    return alerts;
  }

  /// "Red with 8737H, Field 2".
  static String _who(MatchSummary match, String teamNumber) {
    final key = teamNumber.trim().toUpperCase();
    var side = '';
    for (final alliance in match.alliances) {
      final numbers = alliance.teams
          .map((team) => team.number.trim().toUpperCase())
          .toList();
      if (!numbers.contains(key)) continue;
      final partners = numbers.where((n) => n != key && n.isNotEmpty);
      final color = alliance.color.toLowerCase().contains('blue')
          ? 'Blue'
          : 'Red';
      side = partners.isEmpty ? color : '$color with ${partners.join(', ')}';
      break;
    }
    return <String>[
      side,
      match.field.trim(),
    ].where((part) => part.isNotEmpty).join(', ');
  }

  /// The newest result, by when it was played.
  static DateTime? newestResult(
    List<SolarRecentMatchResult> results,
    DateTime now,
  ) {
    DateTime? newest;
    for (final result in results) {
      final at = _playedAt(result.match);
      if (at == null || at.isAfter(now)) continue;
      if (newest == null || at.isAfter(newest)) newest = at;
    }
    return newest;
  }

  /// The result to announce, if there is one. [announcedUpTo] is when the
  /// last match we told them about was played; null on a phone that has never
  /// synced, which starts from here without a word.
  static SolarAlert? result({
    required List<SolarRecentMatchResult> results,
    required DateTime? announcedUpTo,
    required DateTime now,
  }) {
    if (announcedUpTo == null) return null;
    final newest = newestResult(results, now);
    if (newest == null ||
        !newest.isAfter(announcedUpTo) ||
        now.difference(newest) > fresh) {
      return null;
    }
    final result = results.firstWhere((r) => _playedAt(r.match) == newest);
    final label = solarMatchScreenLabel(result.match);
    final event = (result.event?.name ?? result.match.event.name).trim();
    return SolarAlert(
      id: 'solar.result',
      title: result.tied
          ? 'You tied $label'
          : result.won
          ? 'You won $label'
          : 'You lost $label',
      body:
          '${result.allianceScore}–${result.opponentScore}'
          '${event.isEmpty ? '' : ' at $event'}',
    );
  }

  static SolarAlertPlan plan({
    required String teamNumber,
    required List<MatchSummary> pending,
    required List<SolarRecentMatchResult> results,
    required SolarAlertLog log,
    required DateTime now,
    Map<int, DateTime> twoAway = const <int, DateTime>{},
    Duration Function(MatchSummary match)? delayOf,
  }) {
    final wentOff = log.wentOff(now);
    final next = reminders(
      teamNumber: teamNumber,
      pending: pending,
      results: results,
      now: now,
      alreadyWentOff: wentOff,
      twoAway: twoAway,
      delayOf: delayOf,
    );
    final newest = newestResult(results, now);
    final before = log.announcedUpTo;
    final yesterday = now
        .subtract(const Duration(days: 1))
        .millisecondsSinceEpoch;
    return SolarAlertPlan(
      reminders: next,
      result: result(results: results, announcedUpTo: before, now: now),
      log: SolarAlertLog(
        announcedUpTo: before == null
            // Nothing played yet still counts as a first look.
            ? newest ?? DateTime.fromMillisecondsSinceEpoch(0)
            : newest != null && newest.isAfter(before)
            ? newest
            : before,
        reminders: <String, int>{
          for (final id in wentOff)
            if (log.reminders[id]! > yesterday) id: log.reminders[id]!,
          for (final alert in next) alert.id: alert.at!.millisecondsSinceEpoch,
        },
      ),
    );
  }
}
