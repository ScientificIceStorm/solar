import '../../core/api_exception.dart';
import '../../core/solar_competition_scope.dart';
import '../../core/solar_event_freshness.dart';
import '../../models/open_skill_models.dart';
import '../../models/robot_events_models.dart';
import '../../models/world_skills_models.dart';
import '../../solar_api.dart';
import '../models/team_stats_snapshot.dart';

abstract class TeamDirectoryService {
  Future<TeamSummary> validateTeamNumber(
    String teamNumber, {
    int? preferredSeasonId,
    List<int> programIds = solarPrimaryProgramIds,
  });

  Future<TeamStatsSnapshot> loadTeamStats(
    TeamSummary team, {
    int? preferredSeasonId,
    WorldSkillsEntry? seedWorldSkillsEntry,
    OpenSkillCacheEntry? seedOpenSkillEntry,
  });
}

class SolarTeamDirectoryService implements TeamDirectoryService {
  SolarTeamDirectoryService({required SolarApi api}) : _api = api;

  final SolarApi _api;
  static const _eventsTimeout = Duration(seconds: 16);
  static const _statsTimeout = Duration(seconds: 12);

  @override
  Future<TeamStatsSnapshot> loadTeamStats(
    TeamSummary team, {
    int? preferredSeasonId,
    WorldSkillsEntry? seedWorldSkillsEntry,
    OpenSkillCacheEntry? seedOpenSkillEntry,
  }) async {
    if (!_api.config.hasRobotEventsApiKey) {
      return TeamStatsSnapshot(
        team: team,
        errorMessage: "Stats aren't available in this build.",
      );
    }

    try {
      final missing = <TeamStatsPart>{};
      final allEventsFuture = team.id <= 0
          ? Future<List<EventSummary>>.value(const <EventSummary>[])
          : _safeFuture<List<EventSummary>>(
              () => _loadAllEvents(
                team.id,
                season: preferredSeasonId,
                number: team.number,
              ),
              fallback: const <EventSummary>[],
              timeout: _eventsTimeout,
              onMissing: () => missing.add(TeamStatsPart.events),
            );
      var seasonId = preferredSeasonId;
      seasonId ??= await _resolveSeasonIdOrNull(await allEventsFuture);

      // Only the current season's events (Override), not every season the
      // team has ever played.
      final everySeason = await allEventsFuture;
      final allEvents = seasonId == null
          ? everySeason
          : everySeason
                .where(
                  (event) => event.seasonId <= 0 || event.seasonId == seasonId,
                )
                .toList(growable: false);
      final upcomingEvents = _upcomingEventsFrom(allEvents);
      final gradeLevel = _worldSkillsGradeLevel(team.grade);
      final rankingsFuture = seasonId == null || team.id <= 0
          ? Future<List<RankingRecord>>.value(const <RankingRecord>[])
          : _safeFuture<List<RankingRecord>>(
              () => _loadRankings(
                team.id,
                seasonId: seasonId,
                number: team.number,
              ),
              fallback: const <RankingRecord>[],
              onMissing: () => missing.add(TeamStatsPart.rankings),
            );
      final matchHistoryFuture = seasonId == null || team.id <= 0
          ? Future<List<MatchSummary>>.value(const <MatchSummary>[])
          : _safeFuture<List<MatchSummary>>(
              () => _loadMatchHistory(
                team.id,
                seasonId: seasonId,
                number: team.number,
              ),
              fallback: const <MatchSummary>[],
              onMissing: () => missing.add(TeamStatsPart.matches),
            );
      final worldSkillsFuture = seedWorldSkillsEntry != null || seasonId == null
          ? Future<WorldSkillsEntry?>.value(seedWorldSkillsEntry)
          : _safeNullableFuture<WorldSkillsEntry>(
              () => _loadWorldSkillsEntry(
                seasonId: seasonId!,
                gradeLevel: gradeLevel,
                team: team,
              ),
            );
      final openSkillFuture = Future<OpenSkillCacheEntry?>.value(
        seedOpenSkillEntry,
      );
      if (seasonId == null && team.id > 0) {
        missing.addAll(<TeamStatsPart>[
          TeamStatsPart.rankings,
          TeamStatsPart.matches,
        ]);
      }
      final results = await Future.wait<Object?>(<Future<Object?>>[
        rankingsFuture.then<Object?>((value) => value),
        matchHistoryFuture.then<Object?>((value) => value),
        worldSkillsFuture.then<Object?>((value) => value),
        openSkillFuture.then<Object?>((value) => value),
      ]);
      var rankings = results[0] as List<RankingRecord>;
      var matchHistory = results[1] as List<MatchSummary>;
      final worldSkillsEntry = results[2] as WorldSkillsEntry?;
      final openSkillEntry = results[3] as OpenSkillCacheEntry?;

      // Only when the season is unknown; otherwise an empty Override season
      // stays empty instead of showing an older season.
      if (seasonId == null &&
          team.id > 0 &&
          rankings.isEmpty &&
          matchHistory.isEmpty) {
        rankings = await _safeFuture<List<RankingRecord>>(
          () => _loadRankings(team.id),
          fallback: rankings,
        );
        matchHistory = await _safeFuture<List<MatchSummary>>(
          () => _loadMatchHistory(team.id),
          fallback: matchHistory,
        );
      }

      final hasLiveStats =
          allEvents.isNotEmpty ||
          rankings.isNotEmpty ||
          matchHistory.isNotEmpty ||
          worldSkillsEntry != null ||
          openSkillEntry != null;
      return TeamStatsSnapshot(
        team: team,
        allEvents: allEvents,
        upcomingEvents: upcomingEvents,
        rankings: rankings,
        matchHistory: matchHistory,
        openSkillEntry: openSkillEntry,
        worldSkillsEntry: worldSkillsEntry,
        lastUpdated: DateTime.now(),
        errorMessage: hasLiveStats
            ? null
            : 'This is taking a while. Pull down to try again.',
        missing: missing,
      );
    } on SolarApiException catch (error) {
      return TeamStatsSnapshot(team: team, errorMessage: error.message);
    } catch (_) {
      return TeamStatsSnapshot(
        team: team,
        errorMessage: "Couldn't update this team. Pull down to try again.",
      );
    }
  }

  @override
  Future<TeamSummary> validateTeamNumber(
    String teamNumber, {
    int? preferredSeasonId,
    List<int> programIds = solarPrimaryProgramIds,
  }) async {
    final normalizedNumber = teamNumber.trim().toUpperCase();
    if (normalizedNumber.isEmpty) {
      throw const FormatException('Enter your team number.');
    }

    if (!_api.config.hasRobotEventsApiKey) {
      throw const FormatException("Teams can't be looked up in this build.");
    }

    final matches = await _api.robotEvents.searchTeams(
      number: normalizedNumber,
      programIds: programIds,
      season: preferredSeasonId,
    );
    final exactMatch = matches.where((team) {
      return team.number.trim().toUpperCase() == normalizedNumber;
    }).toList();

    if (exactMatch.isEmpty) {
      throw FormatException("There's no team $normalizedNumber this season.");
    }

    exactMatch.sort((a, b) {
      if (a.registered == b.registered) {
        return a.teamName.compareTo(b.teamName);
      }
      return a.registered ? -1 : 1;
    });

    if (preferredSeasonId == null || exactMatch.length == 1) {
      return exactMatch.first;
    }

    final scoredTeams = await Future.wait<(TeamSummary, int)>(
      exactMatch.map((team) async {
        try {
          final events = await _api.robotEvents.fetchEvents(
            teamId: team.id,
            season: preferredSeasonId,
          );
          return (team, events.length);
        } catch (_) {
          return (team, 0);
        }
      }),
    );

    scoredTeams.sort((a, b) {
      if (a.$2 != b.$2) {
        return b.$2.compareTo(a.$2);
      }
      if (a.$1.registered != b.$1.registered) {
        return a.$1.registered ? -1 : 1;
      }
      return a.$1.teamName.compareTo(b.$1.teamName);
    });

    return scoredTeams.first.$1;
  }

  Future<List<EventSummary>> _loadAllEvents(
    int teamId, {
    int? season,
    String? number,
  }) async {
    final events = await _api.robotEvents.fetchEvents(
      teamId: teamId,
      season: season,
      teamNumber: number,
    );
    events.sort((a, b) {
      final aStart = a.start ?? DateTime.fromMillisecondsSinceEpoch(0);
      final bStart = b.start ?? DateTime.fromMillisecondsSinceEpoch(0);
      return aStart.compareTo(bStart);
    });
    return events;
  }

  List<EventSummary> _upcomingEventsFrom(List<EventSummary> allEvents) {
    final now = DateTime.now();
    final upcoming = allEvents
        .where((event) {
          final anchor = event.end ?? event.start;
          return anchor == null ||
              solarEventIsUnderway(event, now) ||
              !anchor.isBefore(now);
        })
        .toList(growable: false);
    return upcoming.take(6).toList(growable: false);
  }

  Future<List<RankingRecord>> _loadRankings(
    int teamId, {
    int? seasonId,
    String? number,
  }) async {
    final rankings = await _api.robotEvents.fetchTeamRankings(
      teamId,
      season: seasonId,
      teamNumber: number,
    );
    rankings.sort((a, b) {
      final aRank = a.rank < 0 ? 9999 : a.rank;
      final bRank = b.rank < 0 ? 9999 : b.rank;
      return aRank.compareTo(bRank);
    });
    return rankings;
  }

  Future<List<MatchSummary>> _loadMatchHistory(
    int teamId, {
    int? seasonId,
    String? number,
  }) async {
    final matches = await _api.robotEvents.fetchTeamMatches(
      teamId,
      season: seasonId,
      teamNumber: number,
    );
    matches.sort((a, b) {
      final aDate =
          a.started ?? a.scheduled ?? DateTime.fromMillisecondsSinceEpoch(0);
      final bDate =
          b.started ?? b.scheduled ?? DateTime.fromMillisecondsSinceEpoch(0);
      return aDate.compareTo(bDate);
    });
    return matches;
  }

  Future<int> _resolveSeasonId(
    List<EventSummary> allEvents, {
    int? preferredSeasonId,
  }) async {
    if (preferredSeasonId != null) {
      return preferredSeasonId;
    }

    final upcoming = _upcomingEventsFrom(allEvents);
    if (upcoming.isNotEmpty) {
      return upcoming.first.seasonId;
    }

    if (allEvents.isNotEmpty) {
      return allEvents.last.seasonId;
    }

    final seasons = await _api.robotEvents.fetchSeasons(
      programId: solarPrimaryProgramId,
    );
    if (seasons.isEmpty) {
      throw SolarApiException('No RobotEvents seasons were available.');
    }

    seasons.sort((a, b) {
      return compareSolarSeasonPriority(
        leftName: a.name,
        leftId: a.id,
        rightName: b.name,
        rightId: b.id,
      );
    });
    return seasons.first.id;
  }

  Future<int?> _resolveSeasonIdOrNull(List<EventSummary> allEvents) async {
    try {
      return await _resolveSeasonId(allEvents).timeout(_statsTimeout);
    } catch (_) {
      return null;
    }
  }

  Future<WorldSkillsEntry?> _loadWorldSkillsEntry({
    required int seasonId,
    required String gradeLevel,
    required TeamSummary team,
  }) async {
    final directMatch = await _loadWorldSkillsEntryForGrade(
      seasonId: seasonId,
      gradeLevel: gradeLevel,
      team: team,
    );
    if (directMatch != null) {
      return directMatch;
    }

    final alternateGradeLevel = _alternateGradeLevel(gradeLevel);
    if (alternateGradeLevel == null || alternateGradeLevel == gradeLevel) {
      return null;
    }

    return _loadWorldSkillsEntryForGrade(
      seasonId: seasonId,
      gradeLevel: alternateGradeLevel,
      team: team,
    );
  }

  Future<WorldSkillsEntry?> _loadWorldSkillsEntryForGrade({
    required int seasonId,
    required String gradeLevel,
    required TeamSummary team,
  }) async {
    try {
      final entries =
          (await _api.worldSkills.fetchRankings(
                seasonId: seasonId,
                gradeLevel: gradeLevel,
              ))
              .where((entry) {
                return isSolarPrimaryProgramText(entry.program);
              })
              .toList(growable: false);
      for (final entry in entries) {
        if (entry.teamId == team.id ||
            entry.teamNumber.trim().toUpperCase() ==
                team.number.trim().toUpperCase()) {
          return entry;
        }
      }
    } catch (_) {
      return null;
    }

    return null;
  }

  String? _alternateGradeLevel(String gradeLevel) {
    final normalized = gradeLevel.trim().toLowerCase();
    if (normalized == 'middle school') {
      return 'High School';
    }
    if (normalized == 'high school') {
      return 'Middle School';
    }
    if (normalized == 'elementary school') {
      return 'Middle School';
    }
    return null;
  }

  Future<T> _safeFuture<T>(
    Future<T> Function() loader, {
    required T fallback,
    Duration timeout = _statsTimeout,
    int attempts = 2,
    void Function()? onMissing,
  }) async {
    for (var attempt = 0; attempt < attempts; attempt++) {
      try {
        return await loader().timeout(timeout);
      } catch (_) {
        if (attempt == attempts - 1) {
          onMissing?.call();
          return fallback;
        }
      }
    }
    return fallback;
  }

  Future<T?> _safeNullableFuture<T>(
    Future<T?> Function() loader, {
    Duration timeout = _statsTimeout,
    int attempts = 2,
  }) async {
    for (var attempt = 0; attempt < attempts; attempt++) {
      try {
        return await loader().timeout(timeout);
      } catch (_) {
        if (attempt == attempts - 1) {
          return null;
        }
      }
    }
    return null;
  }

  String _worldSkillsGradeLevel(String grade) {
    final normalized = grade.trim().toLowerCase();
    if (normalized.contains('middle')) {
      return 'Middle School';
    }
    return 'High School';
  }
}

class FakeTeamDirectoryService implements TeamDirectoryService {
  FakeTeamDirectoryService({
    required Map<String, TeamSummary> teamsByNumber,
    Map<int, TeamStatsSnapshot>? snapshotsByTeamId,
  }) : _teamsByNumber = Map<String, TeamSummary>.fromEntries(
         teamsByNumber.entries.map((entry) {
           return MapEntry(entry.key.trim().toUpperCase(), entry.value);
         }),
       ),
       _snapshotsByTeamId =
           snapshotsByTeamId ?? const <int, TeamStatsSnapshot>{};

  final Map<String, TeamSummary> _teamsByNumber;
  final Map<int, TeamStatsSnapshot> _snapshotsByTeamId;

  @override
  Future<TeamStatsSnapshot> loadTeamStats(
    TeamSummary team, {
    int? preferredSeasonId,
    WorldSkillsEntry? seedWorldSkillsEntry,
    OpenSkillCacheEntry? seedOpenSkillEntry,
  }) async {
    return _snapshotsByTeamId[team.id] ?? TeamStatsSnapshot(team: team);
  }

  @override
  Future<TeamSummary> validateTeamNumber(
    String teamNumber, {
    int? preferredSeasonId,
    List<int> programIds = solarPrimaryProgramIds,
  }) async {
    final normalizedNumber = teamNumber.trim().toUpperCase();
    final team = _teamsByNumber[normalizedNumber];
    if (team == null) {
      throw FormatException("There's no team $normalizedNumber this season.");
    }
    return team;
  }
}
