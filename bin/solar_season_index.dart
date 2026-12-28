part of 'solar_rankings_site.dart';

bool _scanningWebcastArchive = false;

/// Keeps the current season's lists (skills, events, webcasts) fresh so visitors never wait
/// for VEX on them.
Future<void> _warmCurrentLists(SolarApi api) async {
  try {
    final seasons = await _siteSeasons(api);
    final current = seasons.reduce((a, b) => a.id > b.id ? a : b);
    for (final grade in const ['High School', 'Middle School']) {
      await _skillsRows(api, current.id, grade);
    }
    final events = await _calendar(api, current.id);
    await _seasonWebcasts(current.id, events);
  } on Exception catch (error) {
    stderr.writeln('List warm-up skipped: ${error.runtimeType}');
  }
}

Future<void> _warmCurrentRatings(SolarApi api) async {
  try {
    final seasons = await _siteSeasons(api);
    final current = seasons.reduce((a, b) => a.id > b.id ? a : b);
    await _openSkillLeaderboard(api, current.id, 'All');
  } on Exception {
    // The first leaderboard visit can still start the index.
  }
}

Future<void> _scanWebcastArchive(SolarApi api) async {
  if (_scanningWebcastArchive) return;
  _scanningWebcastArchive = true;
  try {
    final seasons = await _siteSeasons(api);
    for (final season in seasons.reversed) {
      try {
        await _calendar(api, season.id).then((events) async {
          while (_webcastJobs.isNotEmpty) {
            await Future.wait(_webcastJobs.values.toList());
          }
          await _seasonWebcasts(season.id, events);
          await _webcastJobs[season.id];
        });
      } on Exception catch (error) {
        stderr.writeln(
          'Webcast scan skipped season ${season.id}: ${error.runtimeType}',
        );
      }
    }
  } on Exception catch (error) {
    stderr.writeln('Webcast archive unavailable: ${error.runtimeType}');
  } finally {
    _scanningWebcastArchive = false;
  }
}

Future<List<EventSummary>> _calendar(SolarApi api, int season, {bool awaitFresh = false}) async {
  final data = await _siteSnapshot(
    'calendar-map-v1-$season',
    const Duration(minutes: 15),
    () async {
      final events = await api.robotEvents.fetchEvents(season: season);
      events.sort(
        (a, b) => (a.start?.millisecondsSinceEpoch ?? 0).compareTo(
          b.start?.millisecondsSinceEpoch ?? 0,
        ),
      );
      return {'events': events.map((event) => event.toJson()).toList()};
    },
    waitForRefresh: awaitFresh,
  );
  return (data['events'] as List)
      .cast<Map<String, dynamic>>()
      .map(EventSummary.fromJson)
      .toList();
}

Future<Map<String, List<String>>> _seasonWebcasts(
  int season,
  List<EventSummary> events,
) async {
  final results = _webcastResults.putIfAbsent(season, () => {});
  final catalog = await solarWebcastCatalog();
  for (final event in events) {
    final links = {
      ...?catalog[event.sku],
      if (event.livestreamLink.isNotEmpty) event.livestreamLink,
    };
    if (links.isNotEmpty) {
      results[event.sku] = {...?results[event.sku], ...links}.toList();
    }
  }
  if (_webcastRefresh[season]?.isAfter(DateTime.now()) != true &&
      _webcastJobs.isEmpty) {
    _webcastJobs[season] = Future<void>(() async {
      try {
        final now = DateTime.now();
        final ordered = [...events]
          ..sort(
            (a, b) =>
                (a.start?.difference(now).inSeconds.abs() ?? double.infinity)
                    .compareTo(
                      b.start?.difference(now).inSeconds.abs() ??
                          double.infinity,
                    ),
          );
        for (final event in ordered) {
          if (results.containsKey(event.sku)) continue;
          try {
            final data = await _siteSnapshot(
              'webcast-${event.id}',
              const Duration(hours: 12),
              () async {
                final data = await solarEventInformation(
                  event.sku,
                  fallbacks: false,
                );
                await Future<void>.delayed(const Duration(milliseconds: 500));
                if (data['unavailable'] == true) {
                  throw SolarApiException('Event page unavailable');
                }
                return {'webcasts': data['webcasts']};
              },
            );
            final links = (data['webcasts'] as List)
                .whereType<String>()
                .toList();
            if (links.isNotEmpty) results[event.sku] = links;
          } on Exception {
            // Continue if an organizer page is unavailable.
          }
        }
        _webcastRefresh[season] = DateTime.now().add(const Duration(hours: 12));
      } finally {
        _webcastJobs.remove(season);
      }
    });
  }
  return results;
}

typedef _MatchIndex = Map<(int, int, int), MatchSummary>;
final _seasonDivisionSignals = <int, Map<(int, int), Map<String, dynamic>>>{};
final _seasonAwards = <int, Map<int, List<String>>>{};

Map<int, double> _percentiles(Map<int, double> values) {
  final sorted = values.entries.toList()
    ..sort((a, b) => a.value.compareTo(b.value));
  final result = <int, double>{};
  for (var i = 0; i < sorted.length;) {
    var end = i + 1;
    while (end < sorted.length && sorted[end].value == sorted[i].value) {
      end++;
    }
    final percentile = sorted.length == 1
        ? .5
        : (i + end - 1) / (2 * (sorted.length - 1));
    for (; i < end; i++) {
      result[sorted[i].key] = percentile;
    }
  }
  return result;
}

/// Every team's strength this season (see [solarStrengths]), kept until the matches change.
final _strengths = <int, (String, Map<int, SolarStrength>)>{};

Future<Map<int, SolarStrength>> _seasonStrengths(
  SolarApi api,
  int season,
  List<EventSummary> events,
  Iterable<MatchSummary> matches,
) async {
  // Areas and Skills come from both grades' lists, whichever list is being ranked.
  final teams = <int, Map<String, dynamic>>{};
  for (final grade in _gradeLevels.take(2)) {
    try {
      for (final row in await _skillsRows(api, season, grade)) {
        if (row['teamId'] case final int id) teams[id] = row;
      }
    } on Exception {
      // Teams without an area are compared as one group.
    }
  }
  final played = <StrengthMatch>[
    for (final match in matches)
      if (match.round != MatchRound.practice && match.alliances.length == 2 && match.hasPostedResult)
        if (match.started ?? match.scheduled case final DateTime at)
          if (match.alliances.where((side) => side.color.toLowerCase() == 'red').firstOrNull case final red?)
            if (match.alliances.where((side) => side.color.toLowerCase() == 'blue').firstOrNull case final blue?)
              (
                at: at,
                event: match.event.id,
                elimination: match.round != MatchRound.qualification,
                red: [for (final team in red.teams) team.id],
                blue: [for (final team in blue.teams) team.id],
                redScore: red.score,
                blueScore: blue.score,
              ),
  ];
  final points = played.fold(0, (sum, match) => sum + match.redScore + match.blueScore);
  final key = '${played.length} $points ${teams.length}';
  if (_strengths[season] case (final saved, final strengths) when saved == key) return strengths;
  final strengths = solarStrengths(
    played,
    // As of the newest match: a quiet week does not move anyone.
    now: played.fold(DateTime.utc(2000), (last, match) => match.at.isAfter(last) && !match.at.isAfter(DateTime.now()) ? match.at : last),
    bigEvents: {
      for (final event in events)
        if (_classifyEventTier(event).bucket case 'signature' || 'championship') event.id,
    },
    areas: {
      for (final MapEntry(key: id, value: row) in teams.entries)
        id: switch ('${row['country'] ?? ''}') {
          'United States' || 'Canada' when '${row['eventRegion'] ?? ''}'.isNotEmpty => '${row['eventRegion']}',
          final country => country,
        },
    },
    skills: {
      for (final MapEntry(key: id, value: row) in teams.entries)
        if (row['programmingScore'] != null || row['driverScore'] != null)
          id: ((row['programmingScore'] as num?) ?? 0).toDouble() + ((row['driverScore'] as num?) ?? 0),
    },
  );
  _strengths[season] = (key, strengths);
  return strengths;
}

Map<int, Map<String, Object>> _combinedRatings(
  int season,
  Map<int, double> base,
  Map<int, SolarStrength> strengths,
  Map<Object?, Map<String, dynamic>> skills,
  Map<int, String> numbers,
) {
  final teamwork = <int, List<double>>{};
  final programming = <int, List<double>>{};
  final appearances = <int, Set<int>>{};
  for (final entry in (_seasonDivisionSignals[season] ?? {}).entries) {
    final teamValues = <int, double>{};
    final apValues = <int, double>{};
    for (final row in (entry.value['rows'] as List).cast<Map>()) {
      final id = row['id'] as int;
      appearances.putIfAbsent(id, () => {}).add(entry.key.$1);
      if (row['opr'] case final num opr) {
        teamValues[id] = opr - (row['dpr'] as num).toDouble();
      }
      if (row['ap'] case final num ap) apValues[id] = ap.toDouble();
    }
    for (final (source, target) in [
      (teamValues, teamwork),
      (apValues, programming),
    ]) {
      if (source.length < 2) continue;
      for (final value in _percentiles(source).entries) {
        target.putIfAbsent(value.key, () => []).add(value.value);
      }
    }
  }
  double mean(List<double> values) =>
      values.reduce((a, b) => a + b) / values.length;
  final awardCounts = <String, int>{};
  final awards = _seasonAwards[season] ?? {};
  for (final winners in awards.values) {
    for (final number in winners) {
      awardCounts.update(number, (count) => count + 1, ifAbsent: () => 1);
    }
  }
  final signals = {
    'teamwork': _percentiles(
      teamwork.map((id, values) => MapEntry(id, mean(values))),
    ),
    'programming': _percentiles({
      for (final id in base.keys)
        if (skills[id]?['programmingScore'] case final num score)
          if (score > 0) id: score.toDouble(),
    }),
    'autonomous': _percentiles(
      programming.map((id, values) => MapEntry(id, mean(values))),
    ),
    'driving': _percentiles({
      for (final id in base.keys)
        if (skills[id]?['driverScore'] case final num score)
          if (score > 0) id: score.toDouble(),
    }),
    'skills': _percentiles({
      for (final id in base.keys)
        if (skills[id]?['combinedScore'] case final num score)
          id: score.toDouble(),
    }),
    'awards': _percentiles({
      for (final id in base.keys)
        if (appearances[id]?.any(awards.containsKey) == true)
          id:
              (awardCounts[numbers[id]?.toUpperCase()] ?? 0) /
              appearances[id]!.where(awards.containsKey).length,
    }),
  };
  final ranks = <String, Map<int, int>>{};
  for (final key in ['openskill', ...signals.keys]) {
    final values = (key == 'openskill' ? base : signals[key]!).entries.toList()
      ..sort((a, b) => b.value.compareTo(a.value));
    ranks[key] = {};
    for (var i = 0; i < values.length; i++) {
      ranks[key]![values[i].key] =
          i > 0 && values[i].value == values[i - 1].value
          ? ranks[key]![values[i - 1].key]!
          : i + 1;
    }
  }
  // How many events a team went to no longer counts: at the top it used to matter more than how
  // good the team was.
  final scores = solarScores({
    for (final id in base.keys)
      if (strengths[id] case final strength?) id: strength,
  });

  return {
    for (final id in base.keys)
      id: {
        'score': scores[id] ?? 0.0,
        if (strengths[id] case final strength?) 'strength': strength.value,
        'awardCount': awardCounts[numbers[id]?.toUpperCase()] ?? 0,
        'componentRanks': {
          for (final entry in ranks.entries)
            if (entry.value.containsKey(id)) entry.key: entry.value[id]!,
        },
      },
  };
}

void _rememberMatches(_MatchIndex index, Object? rows) {
  if (rows is! List) return;
  final divisions = <(int, int), List<MatchSummary>>{};
  for (final json in rows.whereType<Map<String, dynamic>>()) {
    final match = MatchSummary.fromJson(json);
    divisions.putIfAbsent((match.event.id, match.division.id), () => []).add(match);
  }
  for (final match in divisions.values.expand(solarTimedMatches)) {
    index[(match.event.id, match.division.id, match.id)] = match;
  }
}

bool _watchEventResults(EventSummary event, DateTime now) {
  final end = event.end ?? event.start;
  return _eventToday(event, now) ||
      (end != null &&
          !end.isAfter(now) &&
          now.difference(end) < const Duration(days: 3));
}

Duration _divisionMatchAge(EventSummary event, DateTime now) {
  if (_eventToday(event, now)) return const Duration(seconds: 15);
  if (_watchEventResults(event, now)) return const Duration(minutes: 1);
  final start = event.start;
  return start != null && start.isAfter(now)
      ? const Duration(minutes: 5)
      : const Duration(hours: 12);
}

/// Whether a finished event's saved matches are empty, were saved while it was still being played, or have no
/// final yet. Results posted after that would otherwise stay missing for weeks.
Future<bool> _savedBeforeResults(EventSummary event, DivisionSummary division, DateTime now) async {
  final end = event.end ?? event.start;
  if (end == null || end.isAfter(now)) return false;
  final saved = await _readSiteSnapshot(_divisionMatchesKey(event.id, division.id));
  final at = DateTime.tryParse(saved?['_cachedAt'] as String? ?? '');
  return at == null ||
      at.isBefore(end.add(const Duration(days: 1))) ||
      (saved?['matches'] as List?)?.isNotEmpty != true ||
      // An event that never posts its final is not asked about forever.
      end.isAfter(now.subtract(const Duration(days: 45))) &&
          !solarResultsLookComplete(
            (saved!['matches'] as List).whereType<Map<String, dynamic>>().map(MatchSummary.fromJson),
          );
}

String _divisionMatchesKey(int event, int? division) =>
    'rated-matches-$event-$division';

Future<Map<String, dynamic>> _officialDivisionStandings(
  SolarApi api,
  EventSummary event,
  DivisionSummary division,
  Duration maxAge,
) => _siteSnapshot(
  'official-standings-${event.id}-${division.id}',
  maxAge,
  () async {
    final rankings = (await api.robotEvents.fetchDivisionRankings(
      eventId: event.id,
      divisionId: division.id,
    )).toList()..sort((a, b) => a.rank.compareTo(b.rank));
    return {'standings': rankings.map((row) => row.toJson()).toList()};
  },
  waitForRefresh: true,
);

Future<Map<String, dynamic>> _officialDivisionMatches(
  SolarApi api,
  EventSummary event,
  DivisionSummary division, {
  required Duration maxAge,
  bool waitForRefresh = false,
  bool backfill = false,
}) {
  final key = _divisionMatchesKey(event.id, division.id);
  return _siteSnapshot(key, maxAge, () async {
    if (backfill) {
      await Future<void>.delayed(const Duration(seconds: 2));
      if (api.isRateLimited) throw SolarApiException('VEX is cooling down');
    }
    final matches = await api.robotEvents.fetchDivisionMatches(
      eventId: event.id,
      divisionId: division.id,
    );
    if (matches.isEmpty &&
        !RegExp(r'\bcancell?ed\b', caseSensitive: false).hasMatch(event.name) &&
        ((await _readSiteSnapshot(key))?['matches'] as List?)?.isNotEmpty ==
            true) {
      throw SolarApiException('VEX returned an empty match list during refresh');
    }
    // Replace the division as a unit. VEX can publish a revised schedule with new match IDs.
    final index = _openSkillSeasonMatches.putIfAbsent(event.seasonId, () => {});
    index.removeWhere((key, _) => key.$1 == event.id && key.$2 == division.id);
    for (final match in solarTimedMatches(matches, event.start)) {
      index[(event.id, division.id, match.id)] = match;
    }
    return {'matches': matches.map((match) => match.toJson()).toList()};
  }, waitForRefresh: waitForRefresh);
}

bool _syncingRecentMatches = false;

Future<void> _syncRecentMatches(SolarApi api) async {
  if (_syncingRecentMatches || api.isRateLimited) return;
  _syncingRecentMatches = true;
  try {
    final seasons = await _siteSeasons(api);
    final latest = seasons.reduce((a, b) => a.id > b.id ? a : b);
    final now = DateTime.now();
    final events = (await _calendar(api, latest.id)).where(
      (event) => _watchEventResults(event, now) &&
          !RegExp(r'\bcancell?ed\b', caseSensitive: false).hasMatch(event.name),
    ).toList()..sort((a, b) =>
        (_eventToday(b, now) ? 1 : 0).compareTo(_eventToday(a, now) ? 1 : 0));
    for (final event in events) {
      for (final division in event.divisions) {
        if (api.isRateLimited) return;
        try {
          await _officialDivisionMatches(
            api,
            event,
            division,
            maxAge: _eventToday(event, now)
                ? const Duration(minutes: 2)
                : const Duration(minutes: 15),
            waitForRefresh: true,
          );
        } on Exception {
          // Leave the last verified division data in place and try again next cycle.
        }
      }
    }
  } on Exception {
    // A temporary calendar failure must not stop the next refresh.
  } finally {
    _syncingRecentMatches = false;
  }
}

Future<void> _seedOpenSkillIndex(
  int season,
  Set<int> eventIds,
  _MatchIndex index,
) async {
  for (final cache in [
    if (Platform.environment['SOLAR_SITE_SEED_DIR'] case final String seed)
      Directory(seed),
    Directory('$_cacheDirectoryName/companion'),
  ]) {
    if (!await cache.exists()) continue;
    await for (final file in cache.list()) {
      if (file is! File) continue;
      final name = file.uri.pathSegments.last;
      final divisionEvent = RegExp(
        r'^(?:division-v[3456]|rated-matches)-(\d+)-\d+\.json$',
      ).firstMatch(name);
      final teamHistory =
          name.startsWith('team-matches-') && name.endsWith('-$season.json');
      final signals = RegExp(
        r'^rating-signals-(\d+)-(\d+)\.json$',
      ).firstMatch(name);
      final awards = RegExp(r'^rating-awards-(\d+)\.json$').firstMatch(name);
      final auxiliaryEvent = int.tryParse(signals?[1] ?? awards?[1] ?? '');
      if (!teamHistory &&
          !eventIds.contains(auxiliaryEvent) &&
          (divisionEvent == null ||
              !eventIds.contains(int.tryParse(divisionEvent[1]!)))) {
        continue;
      }
      try {
        final value =
            jsonDecode(await file.readAsString()) as Map<String, dynamic>;
        if (signals != null) {
          _seasonDivisionSignals.putIfAbsent(
            season,
            () => {},
          )[(int.parse(signals[1]!), int.parse(signals[2]!))] = value;
        } else if (awards != null) {
          _seasonAwards.putIfAbsent(season, () => {})[int.parse(awards[1]!)] =
              (value['winners'] as List).whereType<String>().toList();
        } else {
          _rememberMatches(index, value['matches']);
        }
      } on Exception {
        // Invalid snapshots can be rebuilt.
      }
    }
  }
}

Future<void> _refreshOpenSkillIndex(
  SolarApi api,
  int season,
  List<EventSummary> events,
  _MatchIndex index, {
  DateTime? deadline,
}) async {
  try {
    final now = DateTime.now();
    final started = events.reversed
        .where((event) => event.start?.isBefore(now) == true)
        .toList();
    await _mapWithConcurrency(started, 1, (event, _) async {
      if (api.isRateLimited || (deadline != null && DateTime.now().isAfter(deadline))) return;
      for (final division in event.divisions) {
        try {
          final unfinished = await _savedBeforeResults(event, division, now);
          final data = await _officialDivisionMatches(
            api,
            event,
            division,
            maxAge: _watchEventResults(event, now)
                ? const Duration(minutes: 5)
                : unfinished
                ? const Duration(days: 2)
                : Duration(days: deadline == null ? 14 : 45),
            waitForRefresh: true,
            backfill: true,
          );
          index.removeWhere((key, _) => key.$1 == event.id && key.$2 == division.id);
          _rememberMatches(index, data['matches']);
          final matches = (data['matches'] as List)
              .cast<Map<String, dynamic>>()
              .map(MatchSummary.fromJson)
              .toList();
          if (matches.isEmpty) continue;
          final signals = await _siteSnapshot(
            'rating-signals-${event.id}-${division.id}',
            Duration(hours: deadline != null && !unfinished && !_watchEventResults(event, now) ? 720 : 3),
            () async {
              final standings = await _officialDivisionStandings(
                api,
                event,
                division,
                const Duration(hours: 3),
              );
              final rankings = (standings['standings'] as List)
                  .cast<Map<String, dynamic>>()
                  .map(RankingRecord.fromJson);
              final metrics = solarDivisionMetrics(matches);
              return {
                'rows': [
                  for (final row in rankings)
                    if (row.wins + row.losses + row.ties > 0)
                      {
                        'id': row.team.id,
                        ...?metrics[row.team.id],
                        if (row.ap >= 0)
                          'ap': row.ap / (row.wins + row.losses + row.ties),
                      },
                ],
              };
            },
          );
          _seasonDivisionSignals.putIfAbsent(
            season,
            () => {},
          )[(event.id, division.id)] = signals;
        } on Object {
          // Retain the last posted match results if a division is unavailable.
        }
      }
      if (event.end?.isBefore(now) == true && !api.isRateLimited) {
        try {
          final awards = await _siteSnapshot(
            'rating-awards-${event.id}',
            Duration(days: deadline != null && !_watchEventResults(event, now) ? 30 : 1),
            () async {
              final rows = await api.robotEvents.fetchEventAwards(event.id);
              return {
                'winners': [
                  for (final row in rows)
                    ...row.recipients.map((number) => number.toUpperCase()),
                ],
              };
            },
          );
          _seasonAwards.putIfAbsent(season, () => {})[event.id] =
              (awards['winners'] as List).cast<String>();
        } on Exception {
          // Leave awards unavailable until refreshed.
        }
      }
    });
    _openSkillSeasonRefresh[season] = DateTime.now().add(
      api.isRateLimited
          ? const Duration(minutes: 2)
          : const Duration(minutes: 30),
    );
  } finally {
    _openSkillSeasonJobs.remove(season);
  }
}

Future<Map<String, Object>> _openSkillLeaderboard(
  SolarApi api,
  int season,
  String grade,
) async {
  final events = await _calendar(api, season);
  final index = _openSkillSeasonMatches.putIfAbsent(season, () => {});
  // Up to two seasons index at once, so someone browsing an old season never
  // holds up the current season's refresh (and vice versa).
  bool canStart() =>
      !_openSkillSeasonJobs.containsKey(season) &&
      _openSkillSeasonJobs.length < 2;
  if (_openSkillSeasonRefresh[season]?.isAfter(DateTime.now()) != true &&
      canStart()) {
    if (!_seasonDivisionSignals.containsKey(season)) {
      await _seedOpenSkillIndex(
        season,
        events.map((event) => event.id).toSet(),
        index,
      );
    }
    if (canStart()) {
      _openSkillSeasonJobs[season] = Future<void>(
        () => _refreshOpenSkillIndex(api, season, events, index),
      );
    }
  }
  final grades = grade == 'All' ? _gradeLevels.take(2) : [grade];
  final directory = Future.wait(
    grades.map((level) async {
      try {
        return await _skillsRows(api, season, level);
      } on Exception {
        return <Map<String, dynamic>>[];
      }
    }),
  );
  final lists = await (grade == 'All'
      ? directory.timeout(
          const Duration(milliseconds: 500),
          onTimeout: () => [],
        )
      : directory);
  final metadata = {
    for (final team in lists.expand((list) => list)) team['teamId']: team,
  };
  final counted = {for (final match in solarWithoutRepeats(index.values)) (match.event.id, match.division.id, match.id)};
  index.removeWhere((key, _) => !counted.contains(key));
  // Teams without a Skills run.
  final people = _teamFacts[season] ?? const <int, Map<String, dynamic>>{};
  final numbers = {
    for (final match in index.values)
      for (final alliance in match.alliances)
        for (final team in alliance.teams) team.id: team.number,
  };
  final analysis = SolarMatchAnalysis(
    index.values,
    now: _ratingNow(),
    conservativeOdds: true,
    openSkill: true,
    eventWeights: {
      for (final event in events) event.id: _classifyEventTier(event).weight,
    },
  );
  final eventCoverage = <int, Set<int>>{};
  final points = <int, (int, int, int)>{};
  // Every result, also where a robot was missing or a team disqualified.
  final results = <int, (int, int, int)>{};
  for (final row in analysis.rows.where((row) => row['completed'] == true)) {
    final match = MatchSummary.fromJson(row);
    final alliances = match.alliances;
    if (alliances.length != 2) continue;
    for (var i = 0; i < 2; i++) {
      final side = alliances[i];
      for (final team in side.teams) {
        final (wins, losses, draws) = results[team.id] ?? (0, 0, 0);
        final lead = side.score - alliances[1 - i].score;
        results[team.id] = (wins + (lead > 0 ? 1 : 0), losses + (lead < 0 ? 1 : 0), draws + (lead == 0 ? 1 : 0));
        if (side.disqualifiedTeamIds.contains(team.id)) continue;
        eventCoverage.putIfAbsent(team.id, () => {}).add(match.event.id);
        final (scored, conceded, count) = points[team.id] ?? (0, 0, 0);
        points[team.id] = (
          scored + side.score,
          conceded + alliances[1 - i].score,
          count + 1,
        );
      }
    }
  }
  final divisionTotals = <int, (double, double, int)>{};
  for (final division in (_seasonDivisionSignals[season] ?? {}).values) {
    for (final row in (division['rows'] as List).whereType<Map>()) {
      final id = row['id'] as int;
      final opr = row['opr'];
      final dpr = row['dpr'];
      if (opr is! num || dpr is! num) continue;
      final (offense, defense, count) = divisionTotals[id] ?? (0.0, 0.0, 0);
      divisionTotals[id] = (offense + opr, defense + dpr, count + 1);
    }
  }
  // Solar ranks by strength: OpenSkill's idea of a match, worked out over the whole season at once.
  final combined = _combinedRatings(
    season,
    {
      for (final entry in analysis.ratings.entries)
        if (entry.value.matches > 0) entry.key: entry.value.rating,
    },
    await _seasonStrengths(api, season, events, index.values),
    metadata,
    numbers,
  );
  final rows =
      [
        for (final entry in analysis.ratings.entries)
          if (entry.value.matches > 0 &&
              // RobotEvents calls a team it no longer knows "Missing".
              numbers[entry.key]?.toLowerCase() != 'missing' &&
              (grade == 'All' || metadata.containsKey(entry.key) || people[entry.key]?['grade'] == grade))
            {
              'teamNumber': numbers[entry.key],
              ...?(metadata[entry.key] ?? people[entry.key]),
              'skill': {
                ...entry.value.toJson(),
                if (results[entry.key] case (final wins, final losses, final draws)) ...{
                  'wins': wins,
                  'losses': losses,
                  'draws': draws,
                  'matches': wins + losses + draws,
                },
              },
              ...?combined[entry.key],
              'eventsPlayed': eventCoverage[entry.key]?.length ?? 0,
              if (points[entry.key] case final p?) ...{
                'averagePoints': p.$1 / p.$3,
                'averageConceded': p.$2 / p.$3,
                'scoredMatches': p.$3,
              },
              if (divisionTotals[entry.key] case final p?) ...{
                'opr': p.$1 / p.$3,
                'dpr': p.$2 / p.$3,
                'ccwm': (p.$1 - p.$2) / p.$3,
              },
            },
      ]..sort((a, b) {
        final comparison = (b['score'] as num).compareTo(a['score'] as num);
        return comparison != 0
            ? comparison
            : '${a['teamNumber']}'.compareTo('${b['teamNumber']}');
      });
  final board = <String, Object>{
    'rows': [
      for (var i = 0; i < rows.length; i++) {...rows[i], 'rank': i + 1},
    ],
    'updating': _openSkillSeasonJobs.containsKey(season),
  };
  // Never swap a full ranking for one built from a half-loaded index (as
  // happens while the season reloads): keep the last full one until the new
  // one covers at least as much of the season.
  final key = '$season-$grade';
  final served =
      _servedLeaderboards[key] ??
      await _readSiteSnapshot(
        'leaderboard-v3-$season-${grade.replaceAll(' ', '-')}',
      );
  if (served != null &&
      rows.length < .9 * ((served['rows'] as List?)?.length ?? 0)) {
    return Map<String, Object>.from({
      for (final entry in served.entries)
        if (entry.value != null) entry.key: entry.value,
      'updating': true,
    });
  }
  _servedLeaderboards[key] = board;
  return board;
}

final _servedLeaderboards = <String, Map<String, dynamic>>{};
