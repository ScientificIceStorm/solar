import '../../models/robot_events_models.dart';

enum AppThemeModePreference { system, light, dark }

enum AppCompetitionPreference { vexV5, vexIQ, vexU, vexAI }

enum AppFollowMode { single, multi }

enum AppChromeAccentPreference {
  midnight,
  ocean,
  forest,
  sunset,
  graphite,
  light,
  custom,
}

class AppAccount {
  const AppAccount({
    required this.fullName,
    required this.email,
    required this.password,
    required this.team,
    required this.createdAt,
  });

  final String fullName;
  final String email;
  final String password;
  final TeamSummary team;
  final DateTime createdAt;

  String get normalizedEmail => email.trim().toLowerCase();

  AppAccount copyWith({
    String? fullName,
    String? email,
    String? password,
    TeamSummary? team,
    DateTime? createdAt,
  }) {
    return AppAccount(
      fullName: fullName ?? this.fullName,
      email: email ?? this.email,
      password: password ?? this.password,
      team: team ?? this.team,
      createdAt: createdAt ?? this.createdAt,
    );
  }

  factory AppAccount.fromJson(Map<String, dynamic> json) {
    return AppAccount(
      fullName: (json['fullName'] as String?) ?? '',
      email: (json['email'] as String?) ?? '',
      password: (json['password'] as String?) ?? '',
      team: TeamSummary.fromJson(
        Map<String, dynamic>.from(
          (json['team'] as Map<Object?, Object?>?) ??
              const <Object?, Object?>{},
        ),
      ),
      createdAt:
          DateTime.tryParse((json['createdAt'] as String?) ?? '') ??
          DateTime.fromMillisecondsSinceEpoch(0),
    );
  }

  Map<String, Object?> toJson() {
    return <String, Object?>{
      'fullName': fullName,
      'email': normalizedEmail,
      'password': password,
      'team': team.toJson(),
      'createdAt': createdAt.toIso8601String(),
    };
  }
}

class AppSettings {
  const AppSettings({
    required this.hasCompletedOnboarding,
    this.currentUserEmail,
    this.preferredSeasonId,
    this.themeModePreference = AppThemeModePreference.system,
    this.competitionPreference = AppCompetitionPreference.vexV5,
    this.followMode = AppFollowMode.single,
    this.chromeAccentPreference = AppChromeAccentPreference.midnight,
    this.customChromeAccentValue,
    this.dismissedWorldsScheduleAnnouncementId,
    this.notificationCenterSeenAtMillis,
    this.favoriteTeamNumbers = const <String>[],
    this.bookmarkedEventIds = const <int>[],
    this.developerScrimmageEnabled = false,
    this.adjustForDelays = false,
    this.countMatchesUntilNext = false,
    this.offlineMode = false,
    this.liveActivities = true,
    this.gradeLevel,
    this.developerScrimmageStartAtMillis,
    this.teamRatings = const <String, int>{},
  });

  static const empty = AppSettings(hasCompletedOnboarding: false);

  final bool hasCompletedOnboarding;
  final String? currentUserEmail;
  final int? preferredSeasonId;
  final AppThemeModePreference themeModePreference;
  final AppCompetitionPreference competitionPreference;
  final AppFollowMode followMode;
  final AppChromeAccentPreference chromeAccentPreference;
  final int? customChromeAccentValue;
  final String? dismissedWorldsScheduleAnnouncementId;
  final int? notificationCenterSeenAtMillis;
  final List<String> favoriteTeamNumbers;
  final List<int> bookmarkedEventIds;
  final bool developerScrimmageEnabled;

  /// Move upcoming match times back when an event is running late.
  final bool adjustForDelays;

  /// The next-match card counts matches until yours instead of minutes.
  final bool countMatchesUntilNext;

  /// Save your events on the phone and keep them fresh while online.
  final bool offlineMode;

  /// Show the next match on the lock screen and Dynamic Island (iOS).
  final bool liveActivities;

  /// "High School" or "Middle School", picked in onboarding; null follows
  /// the team's grade on RobotEvents.
  final String? gradeLevel;
  final int? developerScrimmageStartAtMillis;
  final Map<String, int> teamRatings;

  AppSettings copyWith({
    bool? hasCompletedOnboarding,
    String? currentUserEmail,
    int? preferredSeasonId,
    AppThemeModePreference? themeModePreference,
    AppCompetitionPreference? competitionPreference,
    AppFollowMode? followMode,
    AppChromeAccentPreference? chromeAccentPreference,
    int? customChromeAccentValue,
    String? dismissedWorldsScheduleAnnouncementId,
    int? notificationCenterSeenAtMillis,
    List<String>? favoriteTeamNumbers,
    List<int>? bookmarkedEventIds,
    bool? developerScrimmageEnabled,
    bool? adjustForDelays,
    bool? countMatchesUntilNext,
    bool? offlineMode,
    bool? liveActivities,
    String? gradeLevel,
    int? developerScrimmageStartAtMillis,
    Map<String, int>? teamRatings,
    bool clearCurrentUserEmail = false,
    bool clearPreferredSeasonId = false,
    bool clearDismissedWorldsScheduleAnnouncementId = false,
    bool clearNotificationCenterSeenAtMillis = false,
    bool clearCustomChromeAccentValue = false,
    bool clearDeveloperScrimmageStartAtMillis = false,
  }) {
    return AppSettings(
      hasCompletedOnboarding:
          hasCompletedOnboarding ?? this.hasCompletedOnboarding,
      currentUserEmail: clearCurrentUserEmail
          ? null
          : currentUserEmail ?? this.currentUserEmail,
      preferredSeasonId: clearPreferredSeasonId
          ? null
          : preferredSeasonId ?? this.preferredSeasonId,
      themeModePreference: themeModePreference ?? this.themeModePreference,
      competitionPreference:
          competitionPreference ?? this.competitionPreference,
      followMode: followMode ?? this.followMode,
      chromeAccentPreference:
          chromeAccentPreference ?? this.chromeAccentPreference,
      customChromeAccentValue: clearCustomChromeAccentValue
          ? null
          : customChromeAccentValue ?? this.customChromeAccentValue,
      dismissedWorldsScheduleAnnouncementId:
          clearDismissedWorldsScheduleAnnouncementId
          ? null
          : dismissedWorldsScheduleAnnouncementId ??
                this.dismissedWorldsScheduleAnnouncementId,
      notificationCenterSeenAtMillis: clearNotificationCenterSeenAtMillis
          ? null
          : notificationCenterSeenAtMillis ??
                this.notificationCenterSeenAtMillis,
      favoriteTeamNumbers: favoriteTeamNumbers ?? this.favoriteTeamNumbers,
      bookmarkedEventIds: bookmarkedEventIds ?? this.bookmarkedEventIds,
      developerScrimmageEnabled:
          developerScrimmageEnabled ?? this.developerScrimmageEnabled,
      adjustForDelays: adjustForDelays ?? this.adjustForDelays,
      countMatchesUntilNext:
          countMatchesUntilNext ?? this.countMatchesUntilNext,
      offlineMode: offlineMode ?? this.offlineMode,
      liveActivities: liveActivities ?? this.liveActivities,
      gradeLevel: gradeLevel ?? this.gradeLevel,
      developerScrimmageStartAtMillis: clearDeveloperScrimmageStartAtMillis
          ? null
          : developerScrimmageStartAtMillis ??
                this.developerScrimmageStartAtMillis,
      teamRatings: teamRatings ?? this.teamRatings,
    );
  }

  factory AppSettings.fromJson(Map<String, dynamic> json) {
    return AppSettings(
      hasCompletedOnboarding:
          (json['hasCompletedOnboarding'] as bool?) ?? false,
      currentUserEmail:
          (json['currentUserEmail'] as String?)?.trim().isEmpty ?? true
          ? null
          : (json['currentUserEmail'] as String).trim().toLowerCase(),
      preferredSeasonId: json['preferredSeasonId'] is num
          ? (json['preferredSeasonId'] as num).toInt()
          : null,
      themeModePreference: _themeModeFromJson(json['themeModePreference']),
      competitionPreference: _competitionFromJson(
        json['competitionPreference'],
      ),
      followMode: _followModeFromJson(
        json['followMode'],
        fallback:
            ((json['favoriteTeamNumbers'] as List<Object?>?)
                    ?.whereType<String>()
                    .where((value) => value.trim().isNotEmpty)
                    .isNotEmpty ??
                false)
            ? AppFollowMode.multi
            : AppFollowMode.single,
      ),
      chromeAccentPreference: _chromeAccentFromJson(
        json['chromeAccentPreference'],
      ),
      customChromeAccentValue: json['customChromeAccentValue'] is num
          ? (json['customChromeAccentValue'] as num).toInt()
          : null,
      dismissedWorldsScheduleAnnouncementId:
          (json['dismissedWorldsScheduleAnnouncementId'] as String?)
                  ?.trim()
                  .isEmpty ??
              true
          ? null
          : (json['dismissedWorldsScheduleAnnouncementId'] as String).trim(),
      notificationCenterSeenAtMillis:
          json['notificationCenterSeenAtMillis'] is num
          ? (json['notificationCenterSeenAtMillis'] as num).toInt()
          : null,
      favoriteTeamNumbers:
          ((json['favoriteTeamNumbers'] as List<Object?>?) ?? const <Object?>[])
              .whereType<String>()
              .map((value) => value.trim().toUpperCase())
              .where((value) => value.isNotEmpty)
              .toList(growable: false),
      bookmarkedEventIds:
          ((json['bookmarkedEventIds'] as List<Object?>?) ?? const <Object?>[])
              .whereType<num>()
              .map((value) => value.toInt())
              .where((value) => value > 0)
              .toList(growable: false),
      developerScrimmageEnabled:
          (json['developerScrimmageEnabled'] as bool?) ?? false,
      adjustForDelays: (json['adjustForDelays'] as bool?) ?? false,
      countMatchesUntilNext: (json['countMatchesUntilNext'] as bool?) ?? false,
      offlineMode: (json['offlineMode'] as bool?) ?? false,
      liveActivities: (json['liveActivities'] as bool?) ?? true,
      gradeLevel: json['gradeLevel'] as String?,
      developerScrimmageStartAtMillis:
          json['developerScrimmageStartAtMillis'] is num
          ? (json['developerScrimmageStartAtMillis'] as num).toInt()
          : null,
      teamRatings:
          ((json['teamRatings'] as Map<Object?, Object?>?) ??
                  const <Object?, Object?>{})
              .map((key, value) {
                final normalizedKey =
                    (key as String?)?.trim().toUpperCase() ?? '';
                final rating = value is num ? value.toInt() : 0;
                return MapEntry(normalizedKey, rating.clamp(1, 5));
              })
            ..removeWhere((key, value) => key.isEmpty),
    );
  }

  Map<String, Object?> toJson() {
    return <String, Object?>{
      'hasCompletedOnboarding': hasCompletedOnboarding,
      'currentUserEmail': currentUserEmail,
      'preferredSeasonId': preferredSeasonId,
      'themeModePreference': themeModePreference.name,
      'competitionPreference': competitionPreference.name,
      'followMode': followMode.name,
      'chromeAccentPreference': chromeAccentPreference.name,
      'customChromeAccentValue': customChromeAccentValue,
      'dismissedWorldsScheduleAnnouncementId':
          dismissedWorldsScheduleAnnouncementId,
      'notificationCenterSeenAtMillis': notificationCenterSeenAtMillis,
      'favoriteTeamNumbers': favoriteTeamNumbers,
      'bookmarkedEventIds': bookmarkedEventIds,
      'developerScrimmageEnabled': developerScrimmageEnabled,
      'adjustForDelays': adjustForDelays,
      'countMatchesUntilNext': countMatchesUntilNext,
      'offlineMode': offlineMode,
      'liveActivities': liveActivities,
      'gradeLevel': gradeLevel,
      'developerScrimmageStartAtMillis': developerScrimmageStartAtMillis,
      'teamRatings': teamRatings,
    };
  }
}

AppFollowMode _followModeFromJson(
  Object? value, {
  required AppFollowMode fallback,
}) {
  final raw = (value as String?)?.trim();
  for (final followMode in AppFollowMode.values) {
    if (followMode.name == raw) {
      return followMode;
    }
  }
  return fallback;
}

AppThemeModePreference _themeModeFromJson(Object? value) {
  final raw = (value as String?)?.trim();
  for (final mode in AppThemeModePreference.values) {
    if (mode.name == raw) {
      return mode;
    }
  }
  return AppThemeModePreference.system;
}

AppCompetitionPreference _competitionFromJson(Object? value) {
  final raw = (value as String?)?.trim();
  for (final competition in AppCompetitionPreference.values) {
    if (competition.name == raw) {
      return competition;
    }
  }
  return AppCompetitionPreference.vexV5;
}

AppChromeAccentPreference _chromeAccentFromJson(Object? value) {
  final raw = (value as String?)?.trim();
  for (final accent in AppChromeAccentPreference.values) {
    if (accent.name == raw) {
      return accent;
    }
  }
  return AppChromeAccentPreference.midnight;
}
