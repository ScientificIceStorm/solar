import 'package:flutter/services.dart';

import '../models/robot_events_models.dart';
import '../ui/models/solar_notification_center_snapshot.dart';
import '../ui/models/team_stats_snapshot.dart';
import '../ui/services/solar_running_late.dart';

/// What iOS currently allows for the app.
class SolarCompanionStatus {
  const SolarCompanionStatus({
    this.supported = false,
    this.liveActivitiesAllowed = false,
    this.liveActivityShowing = false,
    this.notifications = 'unknown',
  });

  /// Live Activities exist on this device (iOS 16.1+).
  final bool supported;
  final bool liveActivitiesAllowed;
  final bool liveActivityShowing;

  /// "allowed", "denied", "notDetermined" or "unknown".
  final String notifications;
}

class SolarIosCompanionService {
  const SolarIosCompanionService();

  static const MethodChannel _channel = MethodChannel('solar/ios_companion');

  Future<void> sync({
    required String teamNumber,
    required SolarNotificationCenterSnapshot snapshot,
    TeamStatsSnapshot? teamStats,
    bool liveActivities = true,
    Map<int, DateTime> nudges = const <int, DateTime>{},
  }) async {
    try {
      await _channel.invokeMethod<void>('syncCompanion', <String, Object?>{
        'teamNumber': teamNumber,
        'liveActivities': liveActivities,
        'teamName': teamStats?.team.teamName,
        'recordLabel': teamStats?.recordLabel,
        'worldRankLabel': teamStats?.skillsRankLabel,
        'solarizeRankLabel': teamStats?.openSkillEntry == null
            ? null
            : '#${teamStats!.openSkillEntry!.ranking}',
        'rankingSummary': snapshot.focusRankingSummary,
        'predictedScoreLine': null,
        'redWinChance': _redWinChance(snapshot),
        ..._standingPayload(snapshot),
        'upcoming': _upcomingPayload(snapshot),
        'schedule': _schedulePayload(teamNumber, snapshot, nudges),
        'recentResults': snapshot.recentResults
            .map<Map<String, Object?>>(_resultPayload)
            .toList(growable: false),
        'updatedAt': DateTime.now().millisecondsSinceEpoch,
      });
    } on MissingPluginException {
      // iOS-only bridge.
    } on PlatformException {
      // Keep the app responsive even if native sync is unavailable.
    }
  }

  Future<SolarCompanionStatus> status() async {
    try {
      final map = await _channel.invokeMapMethod<String, Object?>(
        'companionStatus',
      );
      if (map == null) return const SolarCompanionStatus();
      return SolarCompanionStatus(
        supported: map['supported'] == true,
        liveActivitiesAllowed: map['liveActivitiesAllowed'] == true,
        liveActivityShowing: map['liveActivityShowing'] == true,
        notifications: (map['notifications'] as String?) ?? 'unknown',
      );
    } on MissingPluginException {
      return const SolarCompanionStatus();
    } on PlatformException {
      return const SolarCompanionStatus();
    }
  }

  Future<void> openSettings() async {
    try {
      await _channel.invokeMethod<void>('openSettings');
    } on MissingPluginException {
      // iOS-only bridge.
    } on PlatformException {
      // Ignore bridge errors.
    }
  }

  Future<bool> previewLiveActivity() async {
    try {
      return await _channel.invokeMethod<bool>('previewLiveActivity') ?? false;
    } on MissingPluginException {
      return false;
    } on PlatformException {
      return false;
    }
  }

  Future<void> clear() async {
    try {
      await _channel.invokeMethod<void>('clearCompanion');
    } on MissingPluginException {
      // iOS-only bridge.
    } on PlatformException {
      // Ignore bridge errors.
    }
  }

  Map<String, Object?>? _upcomingPayload(
    SolarNotificationCenterSnapshot snapshot,
  ) {
    final match = snapshot.upcomingMatch;
    if (match == null) {
      return null;
    }

    final scheduledAt = _estimatedScheduledAt(snapshot);
    if (scheduledAt == null) {
      return null;
    }

    return <String, Object?>{
      'id': match.id,
      'eventName': snapshot.upcomingEvent?.name ?? match.event.name,
      'divisionName': match.division.name,
      'matchName': match.name,
      'matchLabel': _matchLabel(match),
      'fieldName': match.field,
      'scheduledAt': scheduledAt.millisecondsSinceEpoch,
      'redAlliance': _allianceLabel(match, 'red'),
      'blueAlliance': _allianceLabel(match, 'blue'),
    };
  }

  Map<String, Object?> _resultPayload(SolarRecentMatchResult result) {
    return <String, Object?>{
      'id': result.match.id,
      'eventName': result.event?.name ?? result.match.event.name,
      'divisionName': result.match.division.name,
      'matchName': result.match.name,
      'matchLabel': _matchLabel(result.match),
      'fieldName': result.match.field,
      'completedAt': result.completedAt?.millisecondsSinceEpoch,
      'allianceColor': result.allianceColor,
      'allianceScore': result.allianceScore,
      'opponentScore': result.opponentScore,
      'redAlliance': _allianceLabel(result.match, 'red'),
      'blueAlliance': _allianceLabel(result.match, 'blue'),
    };
  }

  /// Red's chance to win the next match, 0-100, as skyloft.tech shows it.
  int? _redWinChance(SolarNotificationCenterSnapshot snapshot) {
    final forecast = snapshot.upcomingForecast;
    if (forecast == null) {
      return null;
    }
    return (forecast.red * 100).round().clamp(0, 100);
  }

  Map<String, Object?> _standingPayload(
    SolarNotificationCenterSnapshot snapshot,
  ) {
    final ranking = snapshot.focusRanking;
    if (ranking == null) {
      return const <String, Object?>{};
    }
    int? points(int value) => value >= 0 ? value : null;
    return <String, Object?>{
      'eventRank': ranking.rank > 0 ? ranking.rank : null,
      'eventTeamCount': snapshot.focusRankingTeamCount,
      'eventRecord': '${ranking.wins}-${ranking.losses}-${ranking.ties}',
      'wp': points(ranking.wp),
      'ap': points(ranking.ap),
      'sp': points(ranking.sp),
    };
  }

  /// The team's remaining matches at the event: the large widget shows the
  /// first two, and iOS schedules alerts 10 and 5 minutes before each.
  List<Map<String, Object?>> _schedulePayload(
    String teamNumber,
    SolarNotificationCenterSnapshot snapshot,
    Map<int, DateTime> nudges,
  ) {
    final upcoming = snapshot.upcomingMatch;
    final upcomingAt = _estimatedScheduledAt(snapshot);
    // If the event is running late, later matches will be too.
    final base = upcoming?.scheduled ?? upcoming?.started;
    final delay = upcomingAt != null && base != null
        ? upcomingAt.difference(base)
        : Duration.zero;
    return snapshot.upcomingSchedule
        .map<Map<String, Object?>>((match) {
          final at = match.id == upcoming?.id
              ? upcomingAt
              : (match.scheduled ?? match.started)?.add(delay);
          final color = _allianceColorOf(teamNumber, match);
          return <String, Object?>{
            'id': match.id,
            'matchLabel': _matchLabel(match),
            'fieldName': match.field,
            'scheduledAt': at?.millisecondsSinceEpoch,
            'allianceColor': color,
            'partners': color == null
                ? null
                : _partnersOf(teamNumber, match, color),
            'redAlliance': _allianceLabel(match, 'red'),
            'blueAlliance': _allianceLabel(match, 'blue'),
            'nudgeAt': nudges[match.id]?.add(delay).millisecondsSinceEpoch,
          };
        })
        .toList(growable: false);
  }

  String _partnersOf(String teamNumber, MatchSummary match, String color) {
    final key = teamNumber.trim().toUpperCase();
    for (final alliance in match.alliances) {
      if (!alliance.color.toLowerCase().contains(color)) continue;
      return alliance.teams
          .map((team) => team.number.trim())
          .where((n) => n.isNotEmpty && n.toUpperCase() != key)
          .join(' · ');
    }
    return '';
  }

  String? _allianceColorOf(String teamNumber, MatchSummary match) {
    final key = teamNumber.trim().toUpperCase();
    for (final alliance in match.alliances) {
      if (alliance.teams.any(
        (team) => team.number.trim().toUpperCase() == key,
      )) {
        final color = alliance.color.trim().toLowerCase();
        return color.contains('red')
            ? 'red'
            : color.contains('blue')
            ? 'blue'
            : null;
      }
    }
    return null;
  }

  String _allianceLabel(MatchSummary match, String color) {
    for (final alliance in match.alliances) {
      if (alliance.color.trim().toLowerCase() == color) {
        return alliance.teams
            .map<String>((team) => team.number)
            .where((value) => value.trim().isNotEmpty)
            .join(' · ');
      }
    }
    return '';
  }

  /// When the next match should start: the schedule, or, with "Adjust for
  /// delays" on, the schedule plus how late the event is running.
  DateTime? _estimatedScheduledAt(SolarNotificationCenterSnapshot snapshot) {
    final upcoming = snapshot.upcomingMatch;
    if (upcoming == null) {
      return null;
    }

    final base = upcoming.scheduled ?? upcoming.started;
    if (base == null) {
      return null;
    }
    final lateness = SolarRunningLate.instance;
    if (!lateness.enabled) return base;

    // The division's delay when its matches have been loaded; otherwise
    // learn it from the team's own results at this event.
    final known = lateness.delayFor(upcoming);
    if (known > Duration.zero) return base.add(known);
    lateness.learn(<MatchSummary>[
      for (final result in snapshot.recentResults)
        if (result.match.event.id == upcoming.event.id) result.match,
    ]);
    return base.add(lateness.delayFor(upcoming));
  }

  String _matchLabel(MatchSummary match) {
    switch (match.round) {
      case MatchRound.qualification:
        final number = match.matchNumber > 0
            ? match.matchNumber
            : match.instance;
        return number > 0 ? 'Q$number' : 'Q';
      case MatchRound.quarterfinals:
        return _eliminationLabel('QF', match);
      case MatchRound.semifinals:
        return _eliminationLabel('SF', match);
      case MatchRound.finals:
        return _eliminationLabel('F', match);
      case MatchRound.round16:
        return _eliminationLabel('R16', match);
      case MatchRound.round32:
        return _eliminationLabel('R32', match);
      case MatchRound.round64:
        return _eliminationLabel('R64', match);
      case MatchRound.round128:
        return _eliminationLabel('R128', match);
      case MatchRound.practice:
        final number = match.matchNumber > 0
            ? match.matchNumber
            : match.instance;
        return number > 0 ? 'P$number' : 'P';
      default:
        return match.name.trim().isEmpty ? 'Match' : match.name.trim();
    }
  }

  String _eliminationLabel(String prefix, MatchSummary match) {
    final series = match.instance > 0 ? '${match.instance}' : '';
    final game = match.matchNumber > 0 ? '${match.matchNumber}' : '';
    if (series.isNotEmpty && game.isNotEmpty) {
      return '$prefix$series-$game';
    }
    if (series.isNotEmpty) {
      return '$prefix$series';
    }
    if (game.isNotEmpty) {
      return '$prefix$game';
    }
    return prefix;
  }
}
