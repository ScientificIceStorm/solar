import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;

import 'package:args/args.dart';
import 'package:solar_v6/solar_v6.dart';
import 'package:solar_v6/src/core/solar_competition_scope.dart';
import 'package:solar_v6/src/core/solar_event_freshness.dart';
import 'package:solar_v6/src/core/solar_match_analysis.dart';
import 'package:solar_v6/src/core/solar_season_forecast.dart';
import 'solar_event_information.dart';
import 'solar_division_metrics.dart';
import 'solar_streams.dart';
import 'solar_strength.dart';
import 'solar_teams.dart';
import 'solar_trends.dart';

part 'solar_season_index.dart';
part 'solar_publish_data.dart';
part 'solar_recf.dart';
part 'solar_archive.dart';
part 'solar_team_standings.dart';

const _defaultPort = 8787;
const _siteDirectoryName = 'site';
final _cacheDirectoryName =
    Platform.environment['SOLAR_SITE_CACHE_DIR'] ?? '.solar_rankings_cache';
final _originToken = Platform.environment['SOLAR_ORIGIN_TOKEN']?.trim() ?? '';
const _gradeLevels = <String>['High School', 'Middle School', 'College'];
const _initialRating = 1500.0;
const _fieldKFactor = 92.0;
const _eventConcurrency = 2;
const _divisionConcurrency = 2;
const _cacheTtl = Duration(hours: 12);

Future<Map<int, TeamSummary>>? _teamDirectoryFuture;
final Map<String, Future<Map<String, dynamic>>> _rankingsCache =
    <String, Future<Map<String, dynamic>>>{};
final Map<String, Future<void>> _backgroundRefreshes = <String, Future<void>>{};
final _companionCache = <String, (DateTime, Future<Object>)>{};
final _snapshotLoads = <String, Future<Map<String, dynamic>>>{};
final _snapshotRetryAt = <String, DateTime>{};
final _openSkillSeasonJobs = <int, Future<void>>{};
final _openSkillSeasonRefresh = <int, DateTime>{};
final _openSkillSeasonMatches = <int, Map<(int, int, int), MatchSummary>>{};
final _webcastJobs = <int, Future<void>>{};
final _webcastResults = <int, Map<String, List<String>>>{};
final _webcastRefresh = <int, DateTime>{};

// Event dates may arrive as UTC midnight or as venue midnight converted to UTC.
bool _eventToday(EventSummary event, DateTime now) {
  final start = event.start;
  if (start == null) return false;
  int day(DateTime value) => value.year * 10000 + value.month * 100 + value.day;
  final longitude = event.location.longitude;
  final estimate = longitude == null ? 0 : (longitude * 4).round();
  final country = event.location.country.toLowerCase();
  if (country.startsWith('united states') || country == 'usa') {
    // VEX event dates use a shared Eastern offset for some U.S. venues.
    final utc = now.toUtc();
    final march = DateTime.utc(utc.year, 3, 1);
    final november = DateTime.utc(utc.year, 11, 1);
    DateTime sunday(DateTime month) =>
        month.add(Duration(days: (7 - month.weekday) % 7));
    final observesDst = !const {
      'Arizona',
      'Hawaii',
    }.contains(event.location.region);
    final dst =
        observesDst &&
        !utc.isBefore(sunday(march).add(const Duration(days: 7, hours: 9))) &&
        utc.isBefore(sunday(november).add(const Duration(hours: 8)));
    final west = switch (event.location.region) {
      'California' || 'Washington' || 'Oregon' || 'Nevada' => -8,
      'Arizona' ||
      'Colorado' ||
      'New Mexico' ||
      'Utah' ||
      'Wyoming' ||
      'Montana' => -7,
      'Hawaii' => -10,
      'Georgia' ||
      'Ohio' ||
      'South Carolina' ||
      'North Carolina' ||
      'Virginia' ||
      'West Virginia' ||
      'New York' ||
      'Pennsylvania' ||
      'Maryland' ||
      'New Jersey' ||
      'Delaware' ||
      'Connecticut' ||
      'Rhode Island' ||
      'Massachusetts' ||
      'Vermont' ||
      'New Hampshire' ||
      'Maine' ||
      'District of Columbia' => -5,
      _ => longitude == null ? -5 : (longitude / 15).round(),
    };
    final today = day(utc.add(Duration(hours: west + (dst ? 1 : 0))));
    return today >= day(start.toUtc()) &&
        today <= day((event.end ?? start).toUtc());
  }
  int offset(DateTime value) {
    final utc = value.toUtc();
    final minutes = utc.hour * 60 + utc.minute;
    if (minutes == 0) return estimate;
    final candidates = [-minutes, 1440 - minutes];
    candidates.sort(
      (a, b) => (a - estimate).abs().compareTo((b - estimate).abs()),
    );
    return candidates.first;
  }

  final end = event.end ?? start;
  DateTime venueDate(DateTime value) =>
      value.toUtc().hour == 0 && value.toUtc().minute == 0
      ? value.toUtc()
      : value.toUtc().add(Duration(minutes: offset(value)));
  final today = day(now.toUtc().add(Duration(minutes: offset(start))));
  return today >= day(venueDate(start)) && today <= day(venueDate(end));
}

Future<List<SeasonSummary>> _siteSeasons(SolarApi api) async {
  final snapshot = await _siteSnapshot(
    'seasons',
    const Duration(hours: 12),
    () async {
      final seasons = await api.robotEvents.fetchSeasons(
        programId: solarPrimaryProgramId,
      );
      return {'rows': seasons.map((season) => season.toJson()).toList()};
    },
  );
  return (snapshot['rows'] as List)
      .cast<Map<String, dynamic>>()
      .map(SeasonSummary.fromJson)
      .toList();
}

Future<List<Map<String, dynamic>>> _skillsRows(
  SolarApi api,
  int season,
  String grade,
) async {
  final snapshot = await _siteSnapshot(
    'skills-v2-$season-${_slugify(grade)}',
    const Duration(minutes: 15),
    () async {
      final rows = await api.worldSkills.fetchRankings(
        seasonId: season,
        gradeLevel: grade,
      );
      return {
        'rows': rows
            .where((row) => isSolarPrimaryProgramText(row.program))
            .map((row) => row.toJson())
            .toList(),
      };
    },
  );
  return (snapshot['rows'] as List).cast<Map<String, dynamic>>();
}

int _seasonYear(SeasonSummary season) =>
    int.tryParse(RegExp(r'\b20\d{2}\b').firstMatch(season.name)?[0] ?? '') ?? 0;

Future<int?> _previousSeasonId(SolarApi api, int id) async {
  final seasons = await _siteSeasons(api);
  final current = seasons.where((season) => season.id == id).firstOrNull;
  if (current == null || _seasonYear(current) == 0) return null;
  return (seasons
          .where((season) => _seasonYear(season) < _seasonYear(current))
          .toList()
        ..sort((a, b) => _seasonYear(b).compareTo(_seasonYear(a))))
      .firstOrNull
      ?.id;
}

Future<Map<String, dynamic>> _siteSnapshot(
  String key,
  Duration maxAge,
  Future<Map<String, dynamic>> Function() load, {
  bool waitForRefresh = false,
  bool Function(Map<String, dynamic>)? shouldSave,
  // Results that are still changing: refresh in the visitors' queue rather than
  // behind it, where a busy server could hold them back indefinitely.
  bool urgent = false,
}) async {
  final file = File('$_cacheDirectoryName/companion/$key.json');
  final previous = await _readSiteSnapshot(key);
  final saved = previous != null && shouldSave?.call(previous) != false
      ? previous
      : null;
  final now = DateTime.now();
  final timestamp = DateTime.tryParse(saved?['_cachedAt'] as String? ?? '');
  if (timestamp != null && now.difference(timestamp) < maxAge) {
    return saved!;
  }
  _snapshotRetryAt.removeWhere((_, retryAt) => !retryAt.isAfter(now));
  if (_snapshotRetryAt.containsKey(key)) {
    if (saved != null) return saved;
    throw SolarApiException('Snapshot refresh is cooling down');
  }
  final refreshing = saved != null && !waitForRefresh && !urgent;
  final pending = _snapshotLoads.putIfAbsent(key, () async {
    try {
      final value = {
        ...await (refreshing
            ? runZoned(load, zoneValues: {#solarBackground: true})
            : load()),
        '_cachedAt': DateTime.now().toIso8601String(),
      };
      if (shouldSave?.call(value) == false) return saved ?? value;
      try {
        await file.parent.create(recursive: true);
        final temporary = File('${file.path}.tmp');
        await temporary.writeAsString(jsonEncode(value));
        await temporary.rename(file.path);
      } on FileSystemException {
        // Cache failures should not prevent the live response.
      }
      return value;
    } on Exception catch (error) {
      final retry = error is SolarApiException ? error.retryAfter : null;
      // Rate limits say how long to wait; anything else is retried soon.
      _snapshotRetryAt[key] = DateTime.now().add(
        retry ?? const Duration(seconds: 8),
      );
      rethrow;
    } finally {
      _snapshotLoads.remove(key);
    }
  });
  if (saved != null && !waitForRefresh) {
    unawaited(pending.then<void>((_) {}, onError: (Object _, StackTrace _) {}));
    return saved;
  }
  try {
    return await pending;
  } on Exception {
    if (saved != null) return saved;
    rethrow;
  }
}

/// Whether a saved snapshot is older than [maxAge], so a newer one is on its way.
bool _snapshotStale(Map<String, dynamic> snapshot, Duration maxAge) {
  final saved = DateTime.tryParse(snapshot['_cachedAt'] as String? ?? '');
  return saved == null || DateTime.now().difference(saved) >= maxAge;
}

/// Until the season index has finished its first load after a restart, odds
/// rest on partial history: they are marked provisional and refreshed within
/// a minute instead of being kept for hours.
bool _seasonLoading(int season) => _openSkillSeasonRefresh[season] == null;

const _provisional = '_provisional';

/// Scored matches from [season] to rate the teams in [matches] with: the
/// season index, plus each team's saved match history when [savedTeams] is
/// set or the index doesn't know most of them yet (e.g. right after a
/// restart). Matches from [exceptEvent] don't count as already known.
Future<List<MatchSummary>> _seasonHistory(
  int season,
  List<MatchSummary> matches, {
  int? exceptEvent,
  bool savedTeams = false,
}) async {
  final history = <MatchSummary>[...?_openSkillSeasonMatches[season]?.values];
  if (season <= 0) return history;
  final teamIds = {
    for (final match in matches)
      for (final alliance in match.alliances)
        for (final team in alliance.teams)
          if (team.id > 0) team.id,
  };
  final known = {
    for (final match in history)
      if (match.event.id != exceptEvent)
        for (final alliance in match.alliances)
          for (final team in alliance.teams) team.id,
  };
  if (!savedTeams &&
      !_seasonLoading(season) &&
      known.intersection(teamIds).length * 2 >= teamIds.length) {
    return history;
  }
  await _mapWithConcurrency(teamIds.toList(), 4, (team, _) async {
    final saved = await _readSiteSnapshot('team-matches-$team-$season');
    history.addAll(
      (saved?['matches'] as List? ?? []).whereType<Map<String, dynamic>>().map(
        MatchSummary.fromJson,
      ),
    );
  });
  return history;
}

// ---- Fixed predictions ------------------------------------------------------------------------
// A match's win probability is what Solar said before it started, and it never moves after.
// The models rerun as results arrive (late results from other events, the real start time
// replacing the schedule, the season index warming up), which would otherwise re-predict
// matches that are already over. Per event, 'pending' keeps the latest forecast of each match
// still to play; once a match has started, 'locked' keeps that forecast for good.
final _forecastStores = <int, Future<Map<String, Map<String, dynamic>>>>{};
final _forecastWrites = <int, Future<void>>{};

bool _matchUnderway(Map<String, dynamic> row) =>
    row['completed'] == true || row['started'] != null;

Future<Map<String, Map<String, dynamic>>> _forecastStore(int eventId) =>
    _forecastStores.putIfAbsent(eventId, () async {
      final saved = await _readSiteSnapshot('forecast-locks-v1-$eventId');
      Map<String, dynamic> part(String name) => {
        ...?(saved?[name] as Map?)?.cast<String, dynamic>(),
      };
      return {'pending': part('pending'), 'locked': part('locked')};
    });

void _saveForecastStore(int eventId) {
  _forecastWrites[eventId] ??= Future<void>.delayed(
    const Duration(seconds: 2),
    () async {
      _forecastWrites.remove(eventId);
      final store = await _forecastStore(eventId);
      final file = File(
        '$_cacheDirectoryName/companion/forecast-locks-v1-$eventId.json',
      );
      try {
        await file.parent.create(recursive: true);
        final temporary = File('${file.path}.tmp');
        await temporary.writeAsString(jsonEncode(store));
        await temporary.rename(file.path);
      } on FileSystemException {
        // The next request locks it again.
      }
    },
  );
}

/// [rows] (match JSON with 'forecast') with each started match's forecast fixed. While
/// [learn] is false (the season model is still loading, or the data is partial) forecasts
/// are shown but not remembered, so a provisional number never becomes the fixed one.
Future<List<Map<String, dynamic>>> _lockForecasts(
  List<Map<String, dynamic>> rows, {
  required bool learn,
}) async {
  final out = <Map<String, dynamic>>[];
  final changed = <int>{};
  for (final row in rows) {
    final eventId = (row['event'] as Map?)?['id'];
    if (eventId is! int || eventId <= 0) {
      out.add(row);
      continue;
    }
    final store = await _forecastStore(eventId);
    final locked = store['locked']!, pending = store['pending']!;
    final id = '${row['id']}';
    final forecast = row['forecast'];
    if (_matchUnderway(row)) {
      var fixed = locked[id];
      if (fixed == null && learn) {
        fixed = pending.remove(id) ?? forecast;
        if (fixed != null) {
          locked[id] = fixed;
          changed.add(eventId);
        }
      }
      fixed ??= pending[id];
      out.add(fixed == null ? row : {...row, 'forecast': fixed});
    } else {
      if (learn &&
          forecast != null &&
          jsonEncode(pending[id]) != jsonEncode(forecast)) {
        pending[id] = forecast;
        changed.add(eventId);
      }
      out.add(row);
    }
  }
  changed.forEach(_saveForecastStore);
  return out;
}

/// [profile] with its matches' forecasts fixed (see [_lockForecasts]).
Future<Map<String, dynamic>> _lockProfile(
  Map<String, dynamic> profile, {
  required bool learn,
}) async {
  final rows = (profile['matches'] as List? ?? [])
      .whereType<Map<String, dynamic>>()
      .toList();
  if (rows.isEmpty) return profile;
  return {...profile, 'matches': await _lockForecasts(rows, learn: learn)};
}

/// [profile] with each match's forecast from the season model (see
/// SolarSeasonForecast), rated against everyone in the season rather than
/// only this team's own matches.
Future<Map<String, dynamic>> _withSeasonOdds(
  int season,
  String number,
  Map<String, dynamic> profile, {
  required bool live,
}) async {
  final rows = (profile['matches'] as List? ?? [])
      .whereType<Map<String, dynamic>>()
      .toList();
  if (rows.isEmpty) return profile;
  Map<String, dynamic> odds;
  try {
    // Keyed by the exact match list, so odds saved for a quick partial
    // profile are never reused for the full one (or after new matches).
    final ids = [for (final row in rows) row['id']]
      ..sort((a, b) => '$a'.compareTo('$b'));
    final digest = ids.fold<int>(
      ids.length,
      (hash, id) => (hash * 31 + '$id'.hashCode) & 0x7fffffff,
    );
    final key = 'team-odds-v3-$season-$number-$digest';
    final saved = await _readSiteSnapshot(key);
    odds = await _siteSnapshot(
      key,
      live || saved?[_provisional] == true
          ? const Duration(minutes: 1)
          : const Duration(hours: 3),
      () async {
        final loading = _seasonLoading(season);
        final matches = rows.map(MatchSummary.fromJson).toList();
        final forecast = SolarSeasonForecast.forMatches(
          await _seasonHistory(season, matches),
          matches,
        );
        return {
          for (final entry in forecast.entries) '${entry.key}': entry.value,
          if (loading) _provisional: true,
        };
      },
    ).timeout(const Duration(seconds: 4));
  } on Object {
    return _lockProfile(profile, learn: false);
  }
  return _lockProfile({
    ...profile,
    'matches': [
      for (final row in rows)
        {...row, 'forecast': odds['${row['id']}'] ?? row['forecast']},
    ],
  }, learn: odds[_provisional] != true && profile['partial'] != true);
}

Future<Map<String, Object?>> _previousEventOdds(
  SolarApi api,
  EventSummary event,
  List<MatchSummary> matches,
) async {
  final start = event.start;
  if (start == null || event.seasonId <= 0 || matches.isEmpty) return {};
  final teamIds = matches
      .expand((match) => match.alliances)
      .expand((alliance) => alliance.teams)
      .map((team) => team.id)
      .where((id) => id > 0)
      .toSet()
      .toList();
  final history = <MatchSummary>[
    ...?_openSkillSeasonMatches[event.seasonId]?.values,
  ];
  Future<List<MatchSummary>> savedHistory(int team, int season) async {
    final saved = await _readSiteSnapshot('team-matches-$team-$season');
    return (saved?['matches'] as List? ?? [])
        .whereType<Map<String, dynamic>>()
        .map(MatchSummary.fromJson)
        .toList();
  }

  await _mapWithConcurrency(teamIds, 2, (team, _) async {
    history.addAll(await savedHistory(team, event.seasonId));
  });
  final now = DateTime.now();
  final prior = SolarMatchAnalysis.beforeEvent(
    history,
    eventId: event.id,
    cutoff: start.isBefore(now) ? start : now,
    openSkill: true,
  );
  final missing = teamIds
      .where((id) => (prior.ratings[id]?.matches ?? 0) == 0)
      .toList();
  final previousMatches = <MatchSummary>[];
  if (missing.isNotEmpty) {
    final previousSeason = await _previousSeasonId(api, event.seasonId);
    if (previousSeason != null) {
      previousMatches.addAll(
        _openSkillSeasonMatches[previousSeason]?.values ?? [],
      );
      await _mapWithConcurrency(missing, 2, (team, _) async {
        previousMatches.addAll(await savedHistory(team, previousSeason));
      });
    }
  }
  final previous = SolarMatchAnalysis.beforeEvent(
    previousMatches,
    eventId: event.id,
    cutoff: start,
    openSkill: true,
  );
  final analysis = SolarMatchAnalysis(
    matches,
    now: now,
    prior: prior,
    conservativeOdds: true,
    openSkill: true,
    previousSeason: previous.ratings,
  );
  return {for (final row in analysis.rows) '${row['id']}': row['forecast']};
}

Future<Object> _companionData(
  String key,
  Future<Object> Function() load,
) async {
  final now = DateTime.now();
  _companionCache.removeWhere((_, entry) => entry.$1.isBefore(now));
  final pending = _companionCache.putIfAbsent(
    key,
    () => (now.add(const Duration(minutes: 5)), load()),
  );
  try {
    return await pending.$2;
  } catch (_) {
    if (identical(_companionCache[key], pending)) _companionCache.remove(key);
    rethrow;
  }
}

Future<void> main(List<String> arguments) async {
  final parser = ArgParser()
    ..addOption('host', defaultsTo: '127.0.0.1')
    ..addOption('port', defaultsTo: '$_defaultPort')
    ..addOption('publish-dir', help: 'Build public data snapshots and exit')
    ..addOption('archive-season', help: 'With --publish-dir: only this finished season, from --archive-from')
    ..addOption('archive-from', help: 'Folder with the kept results of that season')
    ..addOption('refresh-minutes', defaultsTo: '18', help: 'Time budget for the season refresh')
    ..addFlag('help', abbr: 'h', negatable: false);

  final results = parser.parse(arguments);
  if (results['help'] as bool) {
    stdout.writeln(
      'Usage: dart run bin/solar_rankings_site.dart [--host 127.0.0.1] [--port 8787]',
    );
    stdout.writeln(parser.usage);
    return;
  }

  final host = (results['host'] as String).trim();
  final port = int.tryParse(results['port'] as String) ?? _defaultPort;
  final api = await SolarApi.fromLocalConfig(
    configFilePath: await File('solar.local.json').exists()
        ? 'solar.local.json'
        : 'assets/config/solar.local.json',
  );
  if (results['publish-dir'] case final String path) {
    try {
      final minutes = int.parse(results['refresh-minutes'] as String);
      if (results['archive-season'] case final String season) {
        await _publishArchive(api, Directory(path), int.parse(season), Directory(results['archive-from'] as String));
      } else {
        await _publishSolarData(api, Directory(path), Duration(minutes: minutes));
      }
    } finally {
      api.close();
    }
    return;
  }
  final siteDirectory = Directory(_siteDirectoryName);

  if (!await siteDirectory.exists()) {
    stderr.writeln(
      'Missing "$_siteDirectoryName" directory. Run this command from the project root.',
    );
    exitCode = 1;
    api.close();
    return;
  }

  final server = await HttpServer.bind(host, port);
  server.autoCompress = true;
  stdout.writeln('Solar rankings site running at http://$host:$port');
  // On a hosted server (SOLAR_BACKGROUND=1, or Railway) the API keeps
  // lists, ratings and live results warm by itself.
  if (Platform.environment['SOLAR_BACKGROUND'] == '1' ||
      Platform.environment['RAILWAY_ENVIRONMENT'] != null) {
    // Background work queues behind every visitor's request to VEX.
    Future<void> background(Future<void> Function() work) =>
        runZoned(work, zoneValues: {#solarBackground: true});
    unawaited(background(() => _warmCurrentLists(api)));
    unawaited(background(() => _warmCurrentRatings(api)));
    unawaited(background(() => _scanWebcastArchive(api)));
    unawaited(background(() => _syncRecentMatches(api)));
    Timer.periodic(const Duration(minutes: 1), (_) {
      unawaited(background(() => _syncRecentMatches(api)));
    });
    Timer.periodic(const Duration(minutes: 10), (_) {
      unawaited(background(() => _warmCurrentLists(api)));
    });
    Timer.periodic(const Duration(days: 1), (_) {
      unawaited(background(() => _scanWebcastArchive(api)));
    });
  }

  ProcessSignal.sigint.watch().listen((_) async {
    await server.close(force: true);
    api.close();
    exit(0);
  });

  await for (final request in server) {
    unawaited(_handleRequest(request, api: api, siteDirectory: siteDirectory));
  }
}

Future<void> _handleRequest(
  HttpRequest request, {
  required SolarApi api,
  required Directory siteDirectory,
}) async {
  try {
    if (request.method == 'OPTIONS') {
      _applyApiHeaders(request.response);
      request.response.statusCode = HttpStatus.noContent;
      await request.response.close();
      return;
    }

    final path = request.uri.path;
    if (path.startsWith('/api/') &&
        _originToken.isNotEmpty &&
        request.headers['X-Solar-Origin-Token']?.singleOrNull != _originToken) {
      return _writeError(request.response, HttpStatus.forbidden, 'Forbidden.');
    }
    if (path == '/api/health') {
      return _writeJson(request.response, <String, dynamic>{
        'ok': true,
        'config': api.config.toSafeJson(),
      });
    }

    if (path == '/api/seasons') {
      final seasons = await _companionData('seasons', () async {
        final values = await _siteSeasons(api);
        return values.map((season) => season.toJson()).toList();
      });

      return _writeJson(request.response, <String, dynamic>{
        'program': solarPrimaryProgramFilter,
        'gradeLevels': _gradeLevels,
        'seasons': seasons,
      }, maxAge: const Duration(minutes: 5));
    }

    if (path == '/api/event') {
      final sku = (request.uri.queryParameters['sku'] ?? '').toUpperCase();
      final divisionId = int.tryParse(
        request.uri.queryParameters['division'] ?? '',
      );
      if (!RegExp(r'^(RE|VE)-[A-Z0-9-]{4,40}$').hasMatch(sku)) {
        return _writeError(
          request.response,
          HttpStatus.badRequest,
          'Invalid event code.',
        );
      }
      final savedLookup = await _readSiteSnapshot('event-$sku');
      final snapshot = await _siteSnapshot(
        'event-$sku',
        savedLookup != null && savedLookup['event'] == null
            ? const Duration(minutes: 1)
            : const Duration(minutes: 30),
        () async {
          final season = int.tryParse(
            request.uri.queryParameters['seasonId'] ?? '',
          );
          // Most pages ask without a season, so look through every saved season calendar
          // before asking VEX (which can be slow or rate-limited).
          final seasons = <int>[
            if (season != null && season > 0) season,
            ...(await _siteSeasons(api).catchError((Object _) => <SeasonSummary>[]))
                .map((item) => item.id)
                .where((id) => id != season),
          ];
          for (final id in seasons) {
            final calendar = await _readSiteSnapshot('calendar-map-v1-$id');
            final savedEvent = (calendar?['events'] as List? ?? [])
                .whereType<Map<String, dynamic>>()
                .where((event) => event['sku'] == sku)
                .firstOrNull;
            if (savedEvent != null) return {'event': savedEvent};
          }
          final event =
              (await api.robotEvents
                      .fetchEvents(sku: sku)
                      .timeout(const Duration(seconds: 15)))
                  .where((item) => item.sku == sku)
                  .firstOrNull;
          return {'event': event?.toJson()};
        },
      );
      final rawEvent = snapshot['event'];
      if (rawEvent is! Map<String, dynamic>) {
        return _writeError(
          request.response,
          HttpStatus.notFound,
          'Event not found.',
        );
      }
      final event = EventSummary.fromJson(rawEvent);
      if (request.uri.queryParameters['scouting'] == '1') {
        final maxAge = _watchEventResults(event, DateTime.now())
            ? const Duration(minutes: 2)
            : const Duration(days: 1);
        final previous = await _readSiteSnapshot('scouting-event-${event.id}');
        Future<List?> load(
          String field,
          Future<List<Map<String, dynamic>>> Function() fetch,
        ) async {
          try {
            final data = await _siteSnapshot(
              'scouting-$field-${event.id}',
              maxAge,
              () async => {field: await fetch()},
            ).timeout(const Duration(seconds: 8));
            return data[field] as List;
          } on Exception {
            return previous?[field] as List?;
          }
        }
        final (skills, awards) = await (
          load('skills', () async => (await api.robotEvents.fetchEventSkills(event.id))
              .map((row) => row.toJson()).toList()),
          load('awards', () async => (await api.robotEvents.fetchEventAwards(event.id))
              .map((row) => row.toJson()).toList()),
        ).wait;
        if (skills == null && awards == null) {
          return _writeError(request.response, HttpStatus.serviceUnavailable,
            'VEX Events has not returned Skills or awards. Try again shortly.');
        }
        final partial = skills == null || awards == null;
        if (partial) request.response.headers.set('Cache-Control', 'no-store');
        return _writeJson(request.response, {
          'skills': ?skills,
          'awards': ?awards,
          if (partial) 'partial': true,
        });
      }
      if (request.uri.queryParameters['information'] == '1') {
        final information = await _eventInformation(event.sku, event: event);
        return _writeJson(
          request.response,
          information,
          maxAge: information['unavailable'] == true
              ? null
              : const Duration(minutes: 1),
        );
      }
      if (request.uri.queryParameters['roster'] == '1') {
        try {
          final roster = await _siteSnapshot(
            'roster-${event.id}',
            const Duration(minutes: 10),
            () async {
              final teams = (await api.robotEvents.fetchEventTeams(
                event.id,
              )).toList()..sort((a, b) => a.number.compareTo(b.number));
              return {'teams': teams.map((team) => team.toJson()).toList()};
            },
          ).timeout(const Duration(seconds: 7));
          return _writeJson(
            request.response,
            roster['teams'] as List,
            maxAge: const Duration(minutes: 2),
          );
        } on TimeoutException {
          return _writeError(
            request.response,
            HttpStatus.serviceUnavailable,
            'VEX Events is taking too long to return the registered teams.',
          );
        } on SolarApiException catch (error) {
          if (error.statusCode != 429) rethrow;
          return _writeError(
            request.response,
            HttpStatus.serviceUnavailable,
            'VEX Events is temporarily limiting roster requests.',
          );
        }
      }
      final division = divisionId == null
          ? event.divisions.firstOrNull
          : event.divisions.where((item) => item.id == divisionId).firstOrNull;
      if (divisionId != null && division == null) {
        return _writeError(
          request.response,
          HttpStatus.notFound,
          'Division not found.',
        );
      }
      final now = DateTime.now();
      final active = _eventToday(event, now);
      final monitorResults = _watchEventResults(event, now);
      final matchMaxAge = _divisionMatchAge(event, now);
      final divisionKey = 'division-v6-${event.id}-${division?.id}';
      final savedDivision = await _readSiteSnapshot(divisionKey);

      Future<List<Map<String, dynamic>>> savedStandings() async {
        final rows = savedDivision?['standings'];
        if (rows is List && rows.isNotEmpty) {
          return rows.cast<Map<String, dynamic>>();
        }
        final seed = await _readSiteSnapshot(
          'standings-${event.id}-${division?.id}',
        );
        return (seed?['standings'] as List? ?? [])
            .cast<Map<String, dynamic>>();
      }

      // Also true for a few days afterwards, while late scores are still posted.
      final settling = !active && solarEventResultsMayChange(event, now);
      Future<Map<String, dynamic>> indexedDivision() async {
        final cached = await _readSiteSnapshot(
          _divisionMatchesKey(event.id, division?.id),
        );
        final divisionAt = DateTime.tryParse(
          (savedDivision?['matchesUpdatedAt'] ?? savedDivision?['_cachedAt']) as String? ?? '',
        );
        final matchesAt = DateTime.tryParse(cached?['_cachedAt'] as String? ?? '');
        if (savedDivision != null &&
            (matchesAt == null || divisionAt?.isBefore(matchesAt) == false)) {
          return {
            ...savedDivision,
            'matchesUpdatedAt': divisionAt?.toUtc().toIso8601String(),
            'partial': true,
          };
        }
        final indexed = <(int, int, int), MatchSummary>{};
        _rememberMatches(indexed, cached?['matches']);
        if (cached == null) {
          for (final entry
              in _openSkillSeasonMatches[event.seasonId]?.entries ??
                  const <MapEntry<(int, int, int), MatchSummary>>[]) {
            if (entry.key.$1 == event.id && entry.key.$2 == division?.id) {
              indexed[entry.key] = entry.value;
            }
          }
        }
        final standings = await savedStandings();
        return {
          'event': event.toJson(),
          'division': division?.toJson(),
          'matchesUpdatedAt': matchesAt?.toUtc().toIso8601String(),
          if (standings.isNotEmpty) ...{
            'standings': standings,
            'standingsSource': 'previous',
          },
          'matches': SolarMatchAnalysis(
            indexed.values,
            now: now,
            openSkill: true,
          ).rows,
          'partial': true,
        };
      }

      final detailsOnly =
          request.uri.queryParameters['streams'] == '1' ||
          request.uri.queryParameters['history'] == '1';
      // Match videos for a finished event were found ahead of time (see
      // deploy/build_match_videos.py): the server can't read YouTube's
      // broadcast times itself without YOUTUBE_API_KEY.
      final recordedVideos = request.uri.queryParameters['streams'] == '1'
          ? await _recordedMatchVideos(event.id, division?.id)
          : const <String, dynamic>{};
      if (recordedVideos.isNotEmpty &&
          event.end != null &&
          now.difference(event.end!) > const Duration(days: 2)) {
        return _writeJson(request.response, recordedVideos);
      }
      // When RobotEvents had no standings (or the request failed) the saved
      // snapshot is retried within a minute instead of being kept all day.
      final standingsPending =
          const {
            'previous',
            'missing',
            'retrying',
          }.contains(savedDivision?['standingsSource']) ||
          savedDivision?[_provisional] == true;
      final snapshotLoad = _siteSnapshot(
        divisionKey,
        active
            ? matchMaxAge
            : savedDivision?['standingsSource'] == 'retrying'
            ? const Duration(seconds: 15)
            : standingsPending
            ? const Duration(minutes: 1)
            : matchMaxAge,
        () async {
          if (division == null) {
            return <String, Object?>{'event': event.toJson()};
          }
          // A failed rankings request (VEX rate limits right after a restart) is not the
          // same as RobotEvents having no standings: say so, and retry soon.
          var standingsFailed = false;
          // Finish all match pages before placing the optional standings request in the VEX queue.
          final matchSnapshot = await _officialDivisionMatches(
            api,
            event,
            division,
            maxAge: matchMaxAge,
            waitForRefresh: true,
          );
          final standingsAge = active
              ? const Duration(seconds: 45)
              : monitorResults
              ? const Duration(minutes: 2)
              : const Duration(hours: 12);
          var rows = <Map<String, dynamic>>[];
          var standingsStale = false;
          try {
            final official = await _officialDivisionStandings(
              api, event, division, standingsAge,
            );
            rows = (official['standings'] as List).cast<Map<String, dynamic>>();
            final standingsAt = DateTime.tryParse(official['_cachedAt'] as String? ?? '');
            standingsStale = standingsAt != null && now.difference(standingsAt) >= standingsAge;
          } on Exception {
            standingsFailed = true;
          }
          final matchesAt = DateTime.tryParse(matchSnapshot['_cachedAt'] as String? ?? '');
          final matches = (matchSnapshot['matches'] as List)
              .cast<Map<String, dynamic>>()
              .map(MatchSummary.fromJson)
              .toList();
          final seasonHistory =
              _openSkillSeasonMatches[event.seasonId]?.values ??
              const <MatchSummary>[];
          final prior = SolarMatchAnalysis.beforeEvent(
            seasonHistory,
            eventId: event.id,
            cutoff: event.start ?? now,
            openSkill: true,
          );
          final analysis = SolarMatchAnalysis(
            matches,
            now: DateTime.now(),
            prior: prior,
            conservativeOdds: true,
            openSkill: true,
          );
          final metrics = solarDivisionMetrics(matches);
          final divisionRatings = prior.ratings.isEmpty
              ? analysis.ratings
              : SolarMatchAnalysis(matches, now: now, openSkill: true).ratings;
          // A failed or empty rankings request must not wipe standings that
          // were already posted: keep the last official ones and retry soon.
          // (Standings can't be rebuilt from scores; DQs and corrections only
          // show up in RobotEvents' own rankings.)
          String? source = standingsStale ? 'previous' : null;
          if (rows.isEmpty) {
            final previous = await savedStandings();
            if (previous.isNotEmpty) {
              rows = previous;
              source = 'previous';
            } else if (standingsFailed) {
              source = 'retrying';
            } else if (matches.any(
              (match) =>
                  match.round == MatchRound.qualification &&
                  match.alliances.any((alliance) => alliance.score > 0),
            )) {
              source = 'missing';
            }
          }
          final oddsLoading = _seasonLoading(event.seasonId);
          final seasonOdds = SolarSeasonForecast.forMatches(
            await _seasonHistory(
              event.seasonId,
              matches,
              exceptEvent: event.id,
            ),
            matches,
          );
          return <String, Object?>{
            'event': event.toJson(),
            'division': division.toJson(),
            'active': active,
            'matchesUpdatedAt': matchesAt?.toUtc().toIso8601String(),
            if (matchesAt == null || now.difference(matchesAt) >= matchMaxAge)
              'matchesStale': true,
            'standingsSource': ?source,
            if (oddsLoading) _provisional: true,
            'standings': rows
                .map(
                  (row) => {
                    ...row,
                    'skill': divisionRatings[(row['team'] as Map)['id']]
                        ?.toJson() ?? row['skill'],
                    ...?metrics[(row['team'] as Map)['id']],
                  },
                )
                .toList(),
            // Score-based season odds (see SolarSeasonForecast); the rating
            // forecast stays only for teams with no scored match yet.
            'matches': [
              for (final row in analysis.rows)
                {...row, 'forecast': seasonOdds[row['id']] ?? row['forecast']},
            ],
          };
        },
        waitForRefresh: monitorResults,
        // Don't give an old match snapshot a fresh timestamp when VEX is unavailable.
        shouldSave: (data) => data['matchesStale'] != true,
        urgent: active || settling,
      );
      final data = detailsOnly
          ? await snapshotLoad
          : await snapshotLoad
                .timeout(const Duration(seconds: 3), onTimeout: indexedDivision)
                .onError<Object>((_, _) => indexedDivision());
      final rows =
          (data['matches'] as List?)?.cast<Map<String, dynamic>>() ?? [];
      if (request.uri.queryParameters['streams'] == '1' && division != null) {
        final streams = await _siteSnapshot(
          'streams-v8-${event.id}-${division.id}',
          active ? const Duration(minutes: 2) : const Duration(hours: 2),
          () async => {
            'rows': await solarMatchStreams(
              event,
              division,
              rows.map(MatchSummary.fromJson),
              () async =>
                  ((await _eventInformation(
                            event.sku,
                            event: event,
                          ))['webcasts']
                          as List)
                      .cast<String>(),
            ),
          },
        );
        return _writeJson(request.response, {
          ...recordedVideos,
          ...streams['rows'] as Map,
        });
      }
      if (request.uri.queryParameters['history'] == '1' && division != null) {
        final oddsKey = 'odds-season-v2-${event.id}-${division.id}';
        final savedOdds = await _readSiteSnapshot(oddsKey);
        final odds = await _siteSnapshot(
          oddsKey,
          savedOdds?[_provisional] == true
              ? const Duration(minutes: 1)
              : active
              ? const Duration(minutes: 2)
              : const Duration(hours: 6),
          () async {
            final loading = _seasonLoading(event.seasonId);
            final matches = rows.map(MatchSummary.fromJson).toList();
            final previous = await _previousEventOdds(api, event, matches);
            final season = SolarSeasonForecast.forMatches(
              await _seasonHistory(
                event.seasonId,
                matches,
                exceptEvent: event.id,
                savedTeams: true,
              ),
              matches,
            );
            return {
              ...previous,
              for (final entry in season.entries) '${entry.key}': entry.value,
              if (loading) _provisional: true,
            };
          },
        );
        // Matches already under way keep the forecast they had before they started.
        final fixed = await _lockForecasts([
          for (final row in rows)
            if (odds['${row['id']}'] != null)
              {...row, 'forecast': odds['${row['id']}']},
        ], learn: odds[_provisional] != true);
        return _writeJson(request.response, {
          ...odds,
          for (final row in fixed) '${row['id']}': row['forecast'],
        });
      }
      if (monitorResults) request.response.headers.set('X-Solar-Live', '1');
      final checkedMatches = DateTime.tryParse(
        (data['matchesUpdatedAt'] ?? data['_cachedAt']) as String? ?? '',
      );
      final matchesStale = monitorResults &&
          (checkedMatches == null ||
              DateTime.now().difference(checkedMatches) >
                  matchMaxAge + const Duration(seconds: 10));
      // Partial data and standings still to come must not sit in the edge cache.
      if (data['partial'] == true ||
          matchesStale ||
          data['matchesStale'] == true ||
          const {'retrying', 'missing'}.contains(data['standingsSource'])) {
        request.response.headers.set('Cache-Control', 'no-store');
      }
      if (rows.isEmpty && (data['partial'] == true || matchesStale)) {
        request.response.headers.set('X-Solar-Matches-Pending', '1');
      }
      return _writeJson(request.response, {
        ...data,
        'matches': await _lockForecasts(
          rows,
          learn: data[_provisional] != true && data['partial'] != true,
        ),
        'active': active,
        'monitorResults': monitorResults,
        'matchesUpdatedAt': checkedMatches?.toUtc().toIso8601String(),
        if (matchesStale) 'matchesStale': true,
        'settling': settling,
        'nextLiveCheck': event.start?.toIso8601String(),
      }, maxAge: data['partial'] == true ? null : const Duration(seconds: 10));
    }

    if (const {
      '/api/skills',
      '/api/events',
      '/api/team',
      '/api/openskill',
      '/api/webcasts',
    }.contains(path)) {
      final query = request.uri.queryParameters;
      final season = int.tryParse(query['seasonId'] ?? '');
      final grade = query['gradeLevel'] ?? 'High School';
      final number = (query['number'] ?? '').trim().toUpperCase();
      if (season == null ||
          season <= 0 ||
          (path == '/api/skills' && !_gradeLevels.contains(grade)) ||
          (path == '/api/openskill' &&
              grade != 'All' &&
              !_gradeLevels.contains(grade)) ||
          (path == '/api/team' &&
              !RegExp(r'^[A-Z0-9]{1,12}$').hasMatch(number))) {
        return _writeError(
          request.response,
          HttpStatus.badRequest,
          'Invalid filters.',
        );
      }
      if (path == '/api/openskill') {
        // A cold index may need another request. Keep its loading response out of both caches.
        bool isPending(Map<String, dynamic> board) =>
            board['updating'] == true && (board['rows'] as List).isEmpty;
        final board = await _siteSnapshot(
          'leaderboard-v3-$season-${grade.replaceAll(' ', '-')}',
          const Duration(minutes: 5),
          () => _openSkillLeaderboard(api, season, grade),
          shouldSave: (board) => !isPending(board),
        ).timeout(
          const Duration(seconds: 12),
          onTimeout: () => {'rows': <Object>[], 'updating': true},
        );
        final pending = isPending(board);
        if (pending) request.response.headers.set('Cache-Control', 'no-store');
        return _writeJson(
          request.response,
          board,
          maxAge: pending ? null : const Duration(minutes: 2),
        );
      }
      if (path == '/api/webcasts') {
        final calendar = await _calendar(api, season);
        return _writeJson(
          request.response,
          await _seasonWebcasts(season, calendar),
        );
      }
      if (path == '/api/skills') {
        return _writeJson(
          request.response,
          await _skillsRows(api, season, grade),
          maxAge: const Duration(minutes: 1),
        );
      }
      if (path == '/api/events') {
        final events = await _calendar(api, season);
        return _writeJson(
          request.response,
          events.map((event) => event.toJson()).toList(),
          maxAge: const Duration(minutes: 1),
        );
      }
      final profileKey = 'profile-$season-$number';
      final savedProfile = await _readSiteSnapshot(profileKey);
      final indexedMatches =
          (_openSkillSeasonMatches[season]?.values ?? const <MatchSummary>[])
              .where(
                (match) => match.alliances.any(
                  (alliance) => alliance.teams.any(
                    (team) => team.number.toUpperCase() == number,
                  ),
                ),
              )
              .toList();
      final indexedTeam = indexedMatches
          .expand((match) => match.alliances)
          .expand((alliance) => alliance.teams)
          .where((team) => team.number.toUpperCase() == number)
          .firstOrNull;
      final indexedEventIds = indexedMatches
          .map((match) => match.event.id)
          .toSet();
      final calendar = await _readSiteSnapshot('calendar-map-v1-$season');
      final eventsById = {
        for (final event in [
          ...(calendar?['events'] as List? ?? []),
          ...(savedProfile?['events'] as List? ?? []),
        ].whereType<Map<String, dynamic>>().map(EventSummary.fromJson))
          if (indexedEventIds.contains(event.id) ||
              (savedProfile?['events'] as List? ?? []).any(
                (row) => row is Map && row['id'] == event.id,
              ))
            event.id: event,
      };
      final liveHint = eventsById.values.any(
        (event) => _eventToday(event, DateTime.now()),
      );
      final settlingHint = eventsById.values.any(
        (event) => solarEventResultsMayChange(event, DateTime.now()),
      );
      final profileMaxAge = liveHint
          ? const Duration(seconds: 25)
          : settlingHint
          ? const Duration(minutes: 1)
          : const Duration(minutes: 15);
      Future<Map<String, dynamic>?> lookup() async {
        if (api.isRateLimited) return null;
        try {
          return await _lookupTeam(
            api,
            number,
          ).timeout(const Duration(seconds: 2), onTimeout: () => null);
        } on Exception {
          return null;
        }
      }

      // Who the team is. The match index knows only its id and number, so before falling back
      // to that, take the name, school and place from the season ratings list (saved, so no
      // VEX request), and fetch the full record in the background for next time.
      Future<Object?> identity() async {
        final known =
            savedProfile?['team'] ??
            (await _readSiteSnapshot('team-identity-$number'))?['team'];
        if (known != null) return known;
        if (indexedTeam == null) return lookup();
        unawaited(
          runZoned(lookup, zoneValues: {#solarBackground: true})
              .then<void>((_) {}, onError: (Object _, StackTrace _) {}),
        );
        final board = await _readSiteSnapshot('leaderboard-v3-$season-All');
        final row = (board?['rows'] as List? ?? [])
            .whereType<Map<String, dynamic>>()
            .where((row) => '${row['teamNumber']}'.toUpperCase() == number)
            .firstOrNull;
        return {
          'id': indexedTeam.id,
          'number': number,
          if (row != null) ...{
            'teamName': row['teamName'] ?? '',
            'organization': row['organization'] ?? '',
            'location': {
              'city': row['city'] ?? '',
              'region': row['region'] ?? '',
              'country': row['country'] ?? '',
            },
          },
        };
      }
      if (query['awp'] == '1') {
        final data = await _siteSnapshot(
          'team-awp-v1-$season-$number',
          liveHint ? const Duration(minutes: 2) : const Duration(hours: 2),
          () async {
            final team = await identity();
            final teamId = team is Map ? team['id'] : null;
            if (teamId is! int || teamId <= 0) {
              throw SolarApiException('Could not look up team standings');
            }
            final ranks = await api.robotEvents.fetchTeamRankings(teamId, season: season);
            if (ranks.isEmpty) return {'awp': 0, 'countedDivisions': 0, 'missingDivisions': 0};
            final eventTypes = {
              for (final event in eventsById.values) event.id: event,
            };
            if (ranks.any((row) => row.awp == null && (eventTypes[row.event.id]?.eventType.isEmpty ?? true))) {
              for (final event in await api.robotEvents.fetchEvents(teamId: teamId, season: season)
                  .catchError((Object _) => <EventSummary>[])) {
                eventTypes[event.id] = event;
              }
            }
            return _teamAutonomousWinPoints(ranks, eventTypes);
          },
        );
        return _writeJson(request.response, data, maxAge: const Duration(minutes: 2));
      }
      if (query['history'] == '1') {
        // The team's OpenSkill rating and rank after each event it played (account dashboard).
        final team = await identity();
        final teamId = team is Map && team['id'] is int ? team['id'] as int : indexedTeam?.id;
        // Ranks against a nearly empty season would mislead; say so and let the page retry.
        // (The shipped season snapshot fills the index within seconds of a restart; the full
        // crawl that ends _seasonLoading can take hours and only adds recent results.)
        if (_seasonLoading(season) && (_openSkillSeasonMatches[season]?.length ?? 0) < 2000) {
          return _writeJson(request.response, {'events': [], 'loading': true});
        }
        // The team's own saved matches too: right after a restart the season index
        // may not hold them yet.
        final known = <(int, int, int), MatchSummary>{
          for (final match in indexedMatches) (match.event.id, match.division.id, match.id): match,
        };
        _rememberMatches(known, savedProfile?['matches']);
        final teamMatches = known.values.toList();
        final data = await _siteSnapshot(
          'team-history-v2-$season-$number-${_openSkillSeasonMatches[season]?.length ?? 0}-${teamMatches.length}',
          const Duration(hours: 1),
          () async => {
            'events': _ratingHistory(season, teamMatches, teamId, eventsById),
          },
        );
        return _writeJson(request.response, data, maxAge: const Duration(minutes: 10));
      }
      if (query['upcoming'] == '1') {
        // Only the newest season can have upcoming events; don't ask VEX about the others.
        final newest = (await _siteSeasons(api).catchError((Object _) => <SeasonSummary>[]))
            .fold<int>(0, (best, item) => math.max(best, item.id));
        if (newest > 0 && season < newest) {
          return _writeJson(request.response, {'events': <Object>[]}, maxAge: const Duration(hours: 1));
        }
        final data = await _siteSnapshot(
          'team-registrations-$season-$number',
          const Duration(minutes: 15),
          () async {
            // Waits for the lookup itself; it throws if VEX can't be asked.
            final team =
                savedProfile?['team'] ?? await _lookupTeam(api, number);
            if (team is! Map || team['id'] is! int) {
              return {'events': <Object>[]};
            }
            final now = DateTime.now();
            final entries = await api.robotEvents.fetchEvents(
              teamId: team['id'] as int,
              season: season,
              startsAfter: now.subtract(const Duration(days: 1)),
            );
            return {'events': entries.map((event) => event.toJson()).toList()};
          },
        );
        final now = DateTime.now();
        final upcoming =
            (data['events'] as List? ?? [])
                .whereType<Map<String, dynamic>>()
                .map(EventSummary.fromJson)
                .where((event) => event.start?.isAfter(now) == true)
                .toList()
              ..sort((a, b) => a.start!.compareTo(b.start!));
        return _writeJson(request.response, {
          'events': upcoming.map((event) => event.toJson()).toList(),
        }, maxAge: const Duration(minutes: 3));
      }
      if (query['summary'] == '1') {
        final team = await identity();
        return _writeJson(
          request.response,
          {'team': team, 'skill': savedProfile?['skill']},
          maxAge: team == null ? null : const Duration(minutes: 1),
        );
      }
      Future<Map<String, dynamic>> indexedProfile() async {
        final analysis = SolarMatchAnalysis(
          indexedMatches,
          now: DateTime.now(),
          conservativeOdds: true,
          openSkill: true,
        );
        return {
          'team': await identity() ?? {'number': number},
          'events': eventsById.values.map((event) => event.toJson()).toList(),
          'matches': analysis.rows,
          'skill': analysis.ratings[indexedTeam?.id]?.toJson(),
          'partial': true,
        };
      }

      final data =
          await _siteSnapshot(
                profileKey,
                profileMaxAge,
                () async {
                  if (api.isRateLimited) {
                    throw SolarApiException('VEX is cooling down');
                  }
                  final identity =
                      savedProfile?['team'] as Map<String, dynamic>? ??
                      await _lookupTeam(api, number);
                  if (identity == null) return <String, Object?>{'team': null};
                  final team = TeamSummary.fromJson(identity);
                  // The whole season's matches, so results from an event that
                  // has finished, or that this profile hasn't seen, arrive too.
                  final matches = <(int, int, int), MatchSummary>{};
                  _rememberMatches(matches, savedProfile?['matches']);
                  // Fetched directly, so a failed request leaves the saved
                  // profile marked as old instead of passing it off as new.
                  for (final match in await api.robotEvents.fetchTeamMatches(
                    team.id,
                    season: season,
                  )) {
                    matches[(match.event.id, match.division.id, match.id)] =
                        match;
                  }
                  var events = eventsById.values.toList();
                  final listed = events.map((event) => event.id).toSet();
                  if (savedProfile?['team'] == null ||
                      matches.values.any(
                        (match) => !listed.contains(match.event.id),
                      )) {
                    events = await api.robotEvents.fetchEvents(
                      teamId: team.id,
                      season: season,
                    );
                  }
                  _rememberMatches(
                    _openSkillSeasonMatches.putIfAbsent(season, () => {}),
                    matches.values.map((match) => match.toJson()).toList(),
                  );
                  final analysis = SolarMatchAnalysis(
                    matches.values,
                    now: DateTime.now(),
                    conservativeOdds: true,
                    openSkill: true,
                  );
                  return {
                    'team': team.toJson(),
                    'events': events.map((event) => event.toJson()).toList(),
                    'skill': analysis.ratings[team.id]?.toJson(),
                    'matches': analysis.rows,
                  };
                },
                urgent: liveHint || settlingHint,
              )
              .timeout(const Duration(seconds: 3), onTimeout: indexedProfile)
              .onError<Exception>((_, _) => indexedProfile());
      final live =
          liveHint ||
          (data['events'] as List? ?? [])
              .whereType<Map<String, dynamic>>()
              .map(EventSummary.fromJson)
              .any((event) => _eventToday(event, DateTime.now()));
      final settling =
          !live &&
          (settlingHint ||
              (data['events'] as List? ?? [])
                  .whereType<Map<String, dynamic>>()
                  .map(EventSummary.fromJson)
                  .any(
                    (event) =>
                        solarEventResultsMayChange(event, DateTime.now()),
                  ));
      final stale =
          data['partial'] != true && _snapshotStale(data, profileMaxAge);
      final changing = live || settling || stale;
      if (changing) request.response.headers.set('X-Solar-Live', '1');
      if (data['partial'] == true) {
        request.response.headers.set('Cache-Control', 'no-store');
      }
      return _writeJson(
        request.response,
        {
          ...await _withSeasonOdds(season, number, data, live: live),
          'active': live,
          'settling': settling,
          'stale': stale,
        },
        maxAge: data['partial'] == true
            ? null
            : changing
            ? const Duration(seconds: 5)
            : const Duration(seconds: 30),
      );
    }

    if (path == '/api/rankings') {
      final seasonId = int.tryParse(
        request.uri.queryParameters['seasonId'] ?? '',
      );
      final gradeLevel =
          (request.uri.queryParameters['gradeLevel'] ?? 'High School').trim();
      final forceRefresh =
          request.uri.queryParameters['refresh'] == '1' ||
          request.uri.queryParameters['refresh'] == 'true';

      if (seasonId == null) {
        return _writeError(
          request.response,
          HttpStatus.badRequest,
          'Missing or invalid seasonId query parameter.',
        );
      }

      final payload = await _loadRankingsPayload(
        api,
        seasonId: seasonId,
        gradeLevel: gradeLevel,
        forceRefresh: forceRefresh,
      );
      return _writeJson(request.response, payload);
    }

    final isDetailPage = RegExp(
      r'^/(event/(?:RE|VE)-[A-Z0-9-]+|team/[A-Z0-9]+)$',
      caseSensitive: false,
    ).hasMatch(path);
    final assetPath = path == '/' || isDetailPage
        ? '/index.html'
        : const {'/privacy': '/privacy.html', '/terms': '/terms.html'}[path] ?? path;
    if (!const {
      '/index.html',
      '/styles.css',
      '/app.js',
      '/map.js',
      '/profile.js',
      '/account.js',
      '/theme.js',
      '/privacy.html',
      '/terms.html',
      '/california-counties.json',
      '/solar-photo.jpg',
      '/solar-aurora.jpg',
      '/manrope.woff2',
    }.contains(assetPath)) {
      return _writeError(request.response, HttpStatus.notFound, 'Not found.');
    }
    final file = File(
      '${siteDirectory.path}${assetPath.replaceAll('/', Platform.pathSeparator)}',
    );
    if (!await file.exists()) {
      return _writeError(request.response, HttpStatus.notFound, 'Not found.');
    }

    request.response.headers.contentType = _contentTypeFor(file.path);
    await request.response.addStream(file.openRead());
    await request.response.close();
  } catch (error, stackTrace) {
    stderr.writeln('Site error: $error');
    // RobotEvents being busy or unreachable is temporary: say so, and when to
    // ask again. Anything else is a fault here.
    final upstream = error is SolarApiException ? error : null;
    if (upstream == null) stderr.writeln(stackTrace);
    try {
      if (upstream?.retryAfter case final Duration wait) {
        request.response.headers.set('Retry-After', '${wait.inSeconds}');
      }
      await _writeError(
        request.response,
        upstream == null
            ? HttpStatus.internalServerError
            : upstream.statusCode == HttpStatus.tooManyRequests
            ? HttpStatus.tooManyRequests
            : HttpStatus.serviceUnavailable,
        'Solar could not load this data. Try again shortly.',
      );
    } on Object {
      // The visitor left, or part of the response had already been sent.
    }
  }
}

Future<Map<String, dynamic>?> _lookupTeam(SolarApi api, String number) async {
  final saved = await _readSiteSnapshot('team-identity-$number');
  final snapshot = await _siteSnapshot(
    'team-identity-$number',
    saved != null && saved['team'] == null
        ? const Duration(minutes: 10)
        : const Duration(days: 1),
    () async {
      final teams = await api.robotEvents.searchTeams(number: number);
      final team = teams
          .where((team) => team.number.toUpperCase() == number)
          .firstOrNull;
      return {'team': team?.toJson()};
    },
  );
  return snapshot['team'] as Map<String, dynamic>?;
}

/// A team's OpenSkill rating after each event it played this season: the season model
/// re-run with only the results posted by the end of that event, so each point is what
/// Solar knew then. Rank is by conservative rating among teams rated at that time.
List<Map<String, Object?>> _ratingHistory(
  int season,
  List<MatchSummary> teamMatches,
  int? teamId,
  Map<int, EventSummary> events,
) {
  if (teamId == null) return const [];
  final all = {
    for (final match in [...?_openSkillSeasonMatches[season]?.values, ...teamMatches])
      (match.event.id, match.division.id, match.id): match,
  }.values.toList();
  final ends = <int, DateTime>{};
  for (final match in teamMatches) {
    final time = match.started ?? match.scheduled;
    if (time == null) continue;
    final current = ends[match.event.id];
    if (current == null || time.isAfter(current)) ends[match.event.id] = time;
  }
  final ordered = ends.entries.toList()..sort((a, b) => a.value.compareTo(b.value));
  final rows = <Map<String, Object?>>[];
  for (final entry in ordered) {
    final analysis = SolarMatchAnalysis(
      all,
      now: entry.value.add(const Duration(hours: 2)),
      openSkill: true,
    );
    final rating = analysis.ratings[teamId];
    final rated = [
      for (final other in analysis.ratings.values)
        if (other.matches > 0) other.rating,
    ]..sort((a, b) => b.compareTo(a));
    final event = events[entry.key];
    rows.add({
      'eventId': entry.key,
      'sku': event?.sku,
      'name': event?.name,
      'date': entry.value.toIso8601String(),
      'mean': rating?.mean,
      'uncertainty': rating == null ? null : math.sqrt(rating.variance),
      'rating': rating?.rating,
      'rank': rating == null || rating.matches == 0
          ? null
          : rated.indexWhere((value) => value <= rating.rating) + 1,
      'rated': rated.length,
      'wins': rating?.wins,
      'losses': rating?.losses,
      'draws': rating?.draws,
    });
  }
  return rows;
}

/// Match id → replay link shipped in the deployment's seed folder for
/// [event]'s [division]; empty when there is none.
Future<Map<String, dynamic>> _recordedMatchVideos(
  int event,
  int? division,
) async {
  final seed = Platform.environment['SOLAR_SITE_SEED_DIR'];
  if (seed == null || division == null) return const {};
  try {
    final data = jsonDecode(
      await File('$seed/match-videos-$event-$division.json').readAsString(),
    );
    final rows = data is Map ? data['rows'] : null;
    return rows is Map<String, dynamic> ? rows : const {};
  } on Exception {
    return const {};
  }
}

Future<Map<String, dynamic>?> _readSiteSnapshot(String key) async {
  for (final directory in [
    '$_cacheDirectoryName/companion',
    if (Platform.environment['SOLAR_SITE_SEED_DIR'] case final String seed)
      seed,
  ]) {
    try {
      final file = File('$directory/$key.json');
      return jsonDecode(await file.readAsString()) as Map<String, dynamic>;
    } on Exception {
      // A deployment can ship a public snapshot for a cold cache.
    }
  }
  return null;
}

Future<Map<String, dynamic>> _eventInformation(
  String sku, {
  EventSummary? event,
}) async {
  final key = 'event-information-v4-$sku';
  final saved = await _readSiteSnapshot(key);
  return _siteSnapshot(key, saved?['unavailable'] == true
      ? const Duration(minutes: 1)
      : const Duration(minutes: 15), () async {
    final information = await solarEventInformation(sku);
    // A page that failed to load must not replace details already saved.
    if (information['unavailable'] == true &&
        (saved?['sections'] as List?)?.isNotEmpty == true) {
      throw SolarApiException('Event page unavailable');
    }
    final webcasts = (information['webcasts'] as List? ?? [])
        .whereType<String>()
        .toList();
    return {
      ...information,
      // Only streams that were live around this event's dates.
      'webcasts': await solarWebcastsDuring(webcasts, event?.start, event?.end),
    };
  });
}

Future<Map<String, dynamic>> _loadRankingsPayload(
  SolarApi api, {
  required int seasonId,
  required String gradeLevel,
  required bool forceRefresh,
}) async {
  final cacheKey = '$seasonId::$gradeLevel';
  final cacheFile = _cacheFileFor(seasonId: seasonId, gradeLevel: gradeLevel);

  if (forceRefresh) {
    _rankingsCache.remove(cacheKey);
    return _rankingsCache.putIfAbsent(cacheKey, () async {
      try {
        final payload = await _buildRankingsPayload(
          api,
          seasonId: seasonId,
          gradeLevel: gradeLevel,
        );
        await _writeCachedPayload(cacheFile, payload);
        return payload;
      } catch (_) {
        _rankingsCache.remove(cacheKey);
        rethrow;
      }
    });
  }

  final cachedPayload = await _readCachedPayload(cacheFile);
  if (cachedPayload != null) {
    if (_isPayloadStale(cachedPayload)) {
      unawaited(
        _scheduleBackgroundRefresh(
          api,
          cacheKey: cacheKey,
          cacheFile: cacheFile,
          seasonId: seasonId,
          gradeLevel: gradeLevel,
        ),
      );
    }
    return cachedPayload;
  }

  return _rankingsCache.putIfAbsent(cacheKey, () async {
    try {
      final payload = await _buildRankingsPayload(
        api,
        seasonId: seasonId,
        gradeLevel: gradeLevel,
      );
      await _writeCachedPayload(cacheFile, payload);
      return payload;
    } catch (_) {
      _rankingsCache.remove(cacheKey);
      rethrow;
    }
  });
}

Future<void> _scheduleBackgroundRefresh(
  SolarApi api, {
  required String cacheKey,
  required File cacheFile,
  required int seasonId,
  required String gradeLevel,
}) {
  return _backgroundRefreshes.putIfAbsent(cacheKey, () async {
    stdout.writeln(
      'Refreshing cached rankings for $seasonId / $gradeLevel in the background...',
    );
    try {
      final payload = await _buildRankingsPayload(
        api,
        seasonId: seasonId,
        gradeLevel: gradeLevel,
      );
      await _writeCachedPayload(cacheFile, payload);
      _rankingsCache[cacheKey] = Future<Map<String, dynamic>>.value(payload);
    } catch (error) {
      stderr.writeln(
        'Background rankings refresh failed for $seasonId / $gradeLevel: $error',
      );
    } finally {
      _backgroundRefreshes.remove(cacheKey);
    }
  });
}

Future<Map<String, dynamic>> _buildRankingsPayload(
  SolarApi api, {
  required int seasonId,
  required String gradeLevel,
}) async {
  final teamDirectory = await _loadTeamDirectory(api);
  final divisions = await _collectSeasonDivisions(
    api,
    seasonId: seasonId,
    gradeLevel: gradeLevel,
    teamDirectory: teamDirectory,
  );
  final rows = _buildPublishedRows(divisions: divisions);

  return <String, dynamic>{
    'generatedAt': DateTime.now().toUtc().toIso8601String(),
    'seasonId': seasonId,
    'gradeLevel': gradeLevel,
    'regions': _buildRegions(rows),
    'warning': rows.isEmpty
        ? 'No completed ${gradeLevel.toLowerCase()} standings were available for this season.'
        : null,
    'methodology': <String, dynamic>{
      'id': 'match-field-v2',
      'source': 'solar-localhost',
      'summary':
          'Built from RobotEvents match-derived division standings only. Ratings weight stronger fields and bigger events more heavily, so signature and championship results count more without replaying every single match feed.',
    },
    'matchRows': rows,
  };
}

Future<Map<String, dynamic>?> _readCachedPayload(File file) async {
  for (final candidate in _snapshotCandidatesFor(file)) {
    try {
      if (!await candidate.exists()) {
        continue;
      }

      final raw = await candidate.readAsString();
      final decoded = jsonDecode(raw);
      final payload = decoded is Map<String, dynamic>
          ? decoded
          : decoded is Map
          ? decoded.cast<String, dynamic>()
          : null;

      if (payload == null || payload['matchRows'] is! List) {
        continue;
      }

      return payload;
    } catch (error) {
      stderr.writeln(
        'Skipping unreadable rankings cache at ${candidate.path}: $error',
      );
    }
  }

  return null;
}

Future<void> _writeCachedPayload(
  File file,
  Map<String, dynamic> payload,
) async {
  await file.parent.create(recursive: true);
  await file.writeAsString('${jsonEncode(payload)}\n');
}

bool _isPayloadStale(Map<String, dynamic> payload) {
  final generatedAtRaw = payload['generatedAt'];
  if (generatedAtRaw is! String || generatedAtRaw.trim().isEmpty) {
    return true;
  }

  final generatedAt = DateTime.tryParse(generatedAtRaw)?.toUtc();
  if (generatedAt == null) {
    return true;
  }

  return DateTime.now().toUtc().difference(generatedAt) > _cacheTtl;
}

File _cacheFileFor({required int seasonId, required String gradeLevel}) {
  return File(
    '$_cacheDirectoryName${Platform.pathSeparator}$seasonId-${_slugify(gradeLevel)}.json',
  );
}

List<File> _snapshotCandidatesFor(File primaryFile) {
  final candidates = <File>[primaryFile];
  final fileName = primaryFile.uri.pathSegments.last;
  final customRankingsDir = Platform.environment['SKYLOFT_RANKINGS_DIR'];

  if (customRankingsDir != null && customRankingsDir.trim().isNotEmpty) {
    candidates.add(
      File('${customRankingsDir.trim()}${Platform.pathSeparator}$fileName'),
    );
  }

  final userProfile = Platform.environment['USERPROFILE'];
  if (userProfile != null && userProfile.trim().isNotEmpty) {
    candidates.add(
      File(
        '$userProfile${Platform.pathSeparator}Documents${Platform.pathSeparator}GitHub${Platform.pathSeparator}skyloft.tech${Platform.pathSeparator}assets${Platform.pathSeparator}data${Platform.pathSeparator}rankings${Platform.pathSeparator}$fileName',
      ),
    );
  }

  return candidates;
}

Future<Map<int, TeamSummary>> _loadTeamDirectory(SolarApi api) {
  return _teamDirectoryFuture ??= () async {
    stdout.writeln('Loading Solar team directory...');
    final teams = await api.robotEvents.searchTeams(
      programIds: solarPrimaryProgramIds,
    );
    final directory = <int, TeamSummary>{};
    for (final team in teams) {
      if (team.id <= 0) {
        continue;
      }
      directory[team.id] = team;
    }
    stdout.writeln('Loaded ${directory.length} teams.');
    return directory;
  }();
}

Future<List<_DivisionSnapshot>> _collectSeasonDivisions(
  SolarApi api, {
  required int seasonId,
  required String gradeLevel,
  required Map<int, TeamSummary> teamDirectory,
}) async {
  final events = await api.robotEvents.fetchEvents(season: seasonId);
  final divisions = <_DivisionSnapshot>[];
  var processed = 0;

  await _mapWithConcurrency<EventSummary>(events, _eventConcurrency, (
    event,
    eventIndex,
  ) async {
    processed += 1;
    if (processed == 1 || processed % 50 == 0 || processed == events.length) {
      stdout.writeln(
        'Processed $processed/${events.length} events for season $seasonId...',
      );
    }

    if (event.divisions.isEmpty) {
      return;
    }

    final eventTier = _classifyEventTier(event);
    await _mapWithConcurrency<DivisionSummary>(
      event.divisions,
      _divisionConcurrency,
      (division, divisionIndex) async {
        final rawRankings = await api.robotEvents.fetchDivisionRankings(
          eventId: event.id,
          divisionId: division.id,
        );

        if (rawRankings.isEmpty) {
          return;
        }

        final entries = <_NormalizedRankingEntry>[];
        for (final rawRanking in rawRankings) {
          final normalized = _normalizeRankingRecord(rawRanking, teamDirectory);
          if (normalized == null || normalized.gradeLevel != gradeLevel) {
            continue;
          }
          entries.add(normalized);
        }

        if (entries.isEmpty) {
          return;
        }

        entries.sort((left, right) {
          final rankCompare = left.rank.compareTo(right.rank);
          if (rankCompare != 0) {
            return rankCompare;
          }
          return left.teamNumber.compareTo(right.teamNumber);
        });

        final pointValues = entries
            .map((entry) => entry.averagePoints)
            .where((value) => value > 0)
            .toList(growable: false);

        divisions.add(
          _DivisionSnapshot(
            eventId: event.id,
            eventName: event.name,
            eventWeight: eventTier.weight,
            eventBucket: eventTier.bucket,
            timestamp:
                _toTimestamp(event.end) ?? _toTimestamp(event.start) ?? 0,
            divisionId: division.id,
            divisionName: division.name,
            entries: entries
                .map(
                  (entry) => entry.copyWith(
                    pointsPct: _normalizeToUnit(
                      entry.averagePoints,
                      pointValues,
                    ),
                  ),
                )
                .toList(growable: false),
          ),
        );
      },
    );
  });

  return divisions;
}

List<Map<String, dynamic>> _buildPublishedRows({
  required List<_DivisionSnapshot> divisions,
}) {
  if (divisions.isEmpty) {
    return const <Map<String, dynamic>>[];
  }

  final teamStates = <int, _TeamRatingState>{};
  final orderedDivisions = List<_DivisionSnapshot>.from(divisions)
    ..sort(_compareDivisionsChronologically);

  _TeamRatingState getState(_NormalizedRankingEntry entry) {
    return teamStates.putIfAbsent(
      entry.teamId,
      () => _TeamRatingState(
        teamId: entry.teamId,
        teamNumber: entry.teamNumber,
        teamName: entry.teamName,
        organization: entry.organization,
        city: entry.city,
        region: entry.region,
        country: entry.country,
        regionLabel: entry.regionLabel,
      ),
    );
  }

  for (final division in orderedDivisions) {
    final size = division.entries.length;
    if (size == 0) {
      continue;
    }

    final sizeWeight = 1 + math.min(0.18, _log2(size + 1) / 10);
    final ratingsAtStart = <int, double>{};

    for (final entry in division.entries) {
      ratingsAtStart[entry.teamId] = getState(entry).rating;
    }

    final divisionAverage = _average(ratingsAtStart.values);

    for (final entry in division.entries) {
      final state = getState(entry);
      final opponentRatings = division.entries
          .where((candidate) => candidate.teamId != entry.teamId)
          .map(
            (candidate) => ratingsAtStart[candidate.teamId] ?? divisionAverage,
          );
      final opponentFieldRating = _average(opponentRatings);

      final winPct = entry.matchesPlayed > 0
          ? (entry.wins + entry.ties * 0.5) / entry.matchesPlayed
          : 0.5;
      final rankPct = size <= 1
          ? 1.0
          : 1 - ((math.max(entry.rank, 1) - 1) / (size - 1));
      final performance =
          winPct * 0.58 + rankPct * 0.27 + entry.pointsPct * 0.15;
      final expected = _expectedOutcome(state.rating, opponentFieldRating);
      final activityWeight =
          1 + math.min(0.14, _log2(entry.matchesPlayed + 1) / 12);
      final delta =
          _fieldKFactor *
          division.eventWeight *
          sizeWeight *
          activityWeight *
          (performance - expected);

      state.rating += delta;
      state.matchesPlayed += entry.matchesPlayed;
      state.wins += entry.wins;
      state.losses += entry.losses;
      state.ties += entry.ties;
      state.eventIds.add(division.eventId);
      state.averagePointsWeighted += entry.averagePoints * entry.matchesPlayed;
      state.fieldSamples.add(
        _FieldSample(
          fieldRating: opponentFieldRating,
          weight: division.eventWeight * sizeWeight,
        ),
      );

      switch (division.eventBucket) {
        case 'signature':
          state.signatureEvents.add(division.eventId);
          break;
        case 'championship':
          state.championshipEvents.add(division.eventId);
          break;
        default:
          state.localEvents.add(division.eventId);
          break;
      }
    }
  }

  final rows =
      teamStates.values
          .where((state) => state.matchesPlayed > 0)
          .map(_toPublishedRow)
          .toList(growable: false)
        ..sort((left, right) {
          final ratingCompare = (right['matchRating'] as double).compareTo(
            left['matchRating'] as double,
          );
          if (ratingCompare != 0) {
            return ratingCompare;
          }

          final strengthCompare = (right['scheduleStrength'] as double)
              .compareTo(left['scheduleStrength'] as double);
          if (strengthCompare != 0) {
            return strengthCompare;
          }

          final winPctCompare = (right['winPct'] as double).compareTo(
            left['winPct'] as double,
          );
          if (winPctCompare != 0) {
            return winPctCompare;
          }

          final avgPointsCompare = (right['averagePoints'] as double).compareTo(
            left['averagePoints'] as double,
          );
          if (avgPointsCompare != 0) {
            return avgPointsCompare;
          }

          return (left['teamNumber'] as String).compareTo(
            right['teamNumber'] as String,
          );
        });

  return List<Map<String, dynamic>>.generate(rows.length, (index) {
    return <String, dynamic>{...rows[index], 'rank': index + 1};
  }, growable: false);
}

Map<String, dynamic> _toPublishedRow(_TeamRatingState state) {
  final scheduleStrength = _computeFieldStrength(state.fieldSamples);
  final averagePoints = state.matchesPlayed > 0
      ? state.averagePointsWeighted / state.matchesPlayed
      : 0.0;
  final winPct = state.matchesPlayed > 0
      ? (state.wins + state.ties * 0.5) / state.matchesPlayed
      : 0.0;
  final sampleSize = state.matchesPlayed + state.eventIds.length * 2;
  final confidence = math.min(1.0, math.sqrt(sampleSize / 26));
  final stabilizedRating =
      _initialRating + (state.rating - _initialRating) * confidence;

  return <String, dynamic>{
    'rank': 0,
    'teamId': state.teamId,
    'teamNumber': state.teamNumber,
    'teamName': state.teamName,
    'organization': state.organization,
    'city': state.city,
    'region': state.region,
    'country': state.country,
    'regionLabel': state.regionLabel,
    'matchRating': _roundTo(stabilizedRating, 1),
    'rawMatchRating': _roundTo(state.rating, 1),
    'scheduleStrength': _roundTo(scheduleStrength, 1),
    'matchesPlayed': state.matchesPlayed,
    'wins': state.wins,
    'losses': state.losses,
    'ties': state.ties,
    'winPct': _roundTo(winPct * 100, 1),
    'averagePoints': _roundTo(averagePoints, 1),
    'signatureEvents': state.signatureEvents.length,
    'championshipEvents': state.championshipEvents.length,
    'localEvents': state.localEvents.length,
    'confidence': _roundTo(confidence * 100, 1),
    'meta': _buildMetaLabel(
      state: state,
      scheduleStrength: scheduleStrength,
      averagePoints: averagePoints,
      confidence: confidence,
    ),
  };
}

String _buildMetaLabel({
  required _TeamRatingState state,
  required double scheduleStrength,
  required double averagePoints,
  required double confidence,
}) {
  final record = '${state.wins}-${state.losses}-${state.ties}';
  final parts = <String>[
    record,
    'Field ${_formatSigned(scheduleStrength)}',
    'Avg ${_roundTo(averagePoints, 1).toStringAsFixed(1)}',
  ];

  if (state.signatureEvents.isNotEmpty) {
    parts.add('${state.signatureEvents.length} sig');
  } else if (state.championshipEvents.isNotEmpty) {
    parts.add('${state.championshipEvents.length} champ');
  } else {
    parts.add('${state.localEvents.length} local');
  }

  if (confidence < 0.68) {
    parts.add('small sample');
  }

  return parts.join(' | ');
}

double _computeFieldStrength(List<_FieldSample> samples) {
  if (samples.isEmpty) {
    return 0;
  }

  final totalWeight = samples.fold<double>(
    0,
    (sum, sample) => sum + sample.weight,
  );
  if (totalWeight <= 0) {
    return 0;
  }

  final weighted =
      samples.fold<double>(
        0,
        (sum, sample) => sum + sample.fieldRating * sample.weight,
      ) /
      totalWeight;

  return weighted - _initialRating;
}

_NormalizedRankingEntry? _normalizeRankingRecord(
  RankingRecord rawRanking,
  Map<int, TeamSummary> teamDirectory,
) {
  final teamId = rawRanking.team.id;
  final team = teamDirectory[teamId];
  final gradeLevel = _normalizeGrade(team?.grade ?? '');

  if (team == null || gradeLevel == null) {
    return null;
  }

  final wins = math.max(0, rawRanking.wins);
  final losses = math.max(0, rawRanking.losses);
  final ties = math.max(0, rawRanking.ties);
  final matchesPlayed = wins + losses + ties;

  if (matchesPlayed <= 0) {
    return null;
  }

  return _NormalizedRankingEntry(
    teamId: teamId,
    teamNumber: team.number.isNotEmpty ? team.number : rawRanking.team.number,
    teamName: team.teamName.isNotEmpty ? team.teamName : rawRanking.team.name,
    organization: team.organization,
    city: team.location.city,
    region: team.location.region,
    country: team.location.country,
    regionLabel: _buildRegionLabel(team),
    gradeLevel: gradeLevel,
    rank: math.max(1, rawRanking.rank <= 0 ? 9999 : rawRanking.rank),
    wins: wins,
    losses: losses,
    ties: ties,
    matchesPlayed: matchesPlayed,
    averagePoints: rawRanking.averagePoints < 0 ? 0 : rawRanking.averagePoints,
    pointsPct: 0.5,
  );
}

List<String> _buildRegions(List<Map<String, dynamic>> rows) {
  final unique = <String>{'All Regions'};
  for (final row in rows) {
    final regionLabel = row['regionLabel'] as String? ?? '';
    if (regionLabel.isNotEmpty) {
      unique.add(regionLabel);
    }
  }

  final regions = unique.toList(growable: false);
  regions.sort((left, right) {
    if (left == 'All Regions') {
      return -1;
    }
    if (right == 'All Regions') {
      return 1;
    }
    return left.compareTo(right);
  });
  return regions;
}

_EventTier _classifyEventTier(EventSummary event) {
  final haystack = _normalizeText('${event.name} ${event.sku}');

  if (haystack.contains('world championship')) {
    return const _EventTier(
      label: 'World Championship',
      bucket: 'championship',
      weight: 2.2,
    );
  }

  if (haystack.contains('signature')) {
    return const _EventTier(
      label: 'Signature',
      bucket: 'signature',
      weight: 1.85,
    );
  }

  if (haystack.contains('national championship')) {
    return const _EventTier(
      label: 'National Championship',
      bucket: 'championship',
      weight: 1.7,
    );
  }

  if (haystack.contains('state championship') ||
      haystack.contains('regional championship') ||
      haystack.contains('region championship') ||
      haystack.contains('provincial championship')) {
    return const _EventTier(
      label: 'Regional Championship',
      bucket: 'championship',
      weight: 1.5,
    );
  }

  if (haystack.contains('championship')) {
    return const _EventTier(
      label: 'Championship',
      bucket: 'championship',
      weight: 1.38,
    );
  }

  if (haystack.contains('league')) {
    return const _EventTier(label: 'League', bucket: 'local', weight: 0.96);
  }

  return const _EventTier(label: 'Local', bucket: 'local', weight: 1.0);
}

int _compareDivisionsChronologically(
  _DivisionSnapshot left,
  _DivisionSnapshot right,
) {
  if (left.timestamp != right.timestamp) {
    return left.timestamp.compareTo(right.timestamp);
  }
  if (left.eventId != right.eventId) {
    return left.eventId.compareTo(right.eventId);
  }
  return left.divisionId.compareTo(right.divisionId);
}

String _buildRegionLabel(TeamSummary team) {
  final region = team.location.region.trim();
  final country = team.location.country.trim();

  if (region.isNotEmpty && country.isNotEmpty) {
    if (country == 'United States' ||
        country == 'Canada' ||
        country == 'Mexico') {
      return region;
    }
    return country;
  }

  return region.isNotEmpty
      ? region
      : country.isNotEmpty
      ? country
      : 'Unknown Region';
}

String? _normalizeGrade(String value) {
  final normalized = _normalizeText(value);
  if (normalized.isEmpty) {
    return null;
  }

  if (normalized.contains('college') || normalized.contains('university')) {
    return 'College';
  }
  if (normalized.contains('middle')) {
    return 'Middle School';
  }
  if (normalized.contains('high') || normalized.contains('secondary')) {
    return 'High School';
  }
  return null;
}

double _expectedOutcome(double firstRating, double secondRating) {
  return 1 / (1 + math.pow(10, (secondRating - firstRating) / 400));
}

double _normalizeToUnit(double value, List<double> population) {
  if (population.isEmpty) {
    return 0.5;
  }

  final minValue = population.reduce(math.min);
  final maxValue = population.reduce(math.max);
  if (minValue == maxValue) {
    return 0.5;
  }

  return ((value - minValue) / (maxValue - minValue)).clamp(0.0, 1.0);
}

double _average(Iterable<double> values) {
  final list = values.toList(growable: false);
  if (list.isEmpty) {
    return _initialRating;
  }
  return list.reduce((left, right) => left + right) / list.length;
}

double _roundTo(double value, int digits) {
  final factor = math.pow(10, digits).toDouble();
  return (value * factor).round() / factor;
}

String _formatSigned(double value) {
  final rounded = _roundTo(value, 0).toInt();
  if (rounded > 0) {
    return '+$rounded';
  }
  return '$rounded';
}

double _log2(num value) {
  return math.log(value) / math.ln2;
}

String _normalizeText(String value) {
  return value.trim().toLowerCase().replaceAll(RegExp(r'\s+'), ' ');
}

String _slugify(String value) {
  return value
      .trim()
      .toLowerCase()
      .replaceAll(RegExp(r'[^a-z0-9]+'), '-')
      .replaceAll(RegExp(r'^-+|-+$'), '');
}

int? _toTimestamp(DateTime? value) {
  return value?.millisecondsSinceEpoch;
}

Future<void> _mapWithConcurrency<T>(
  List<T> items,
  int concurrency,
  Future<void> Function(T item, int index) worker,
) async {
  if (items.isEmpty) {
    return;
  }

  var cursor = 0;

  Future<void> consume() async {
    while (true) {
      final currentIndex = cursor;
      if (currentIndex >= items.length) {
        break;
      }
      cursor += 1;
      await worker(items[currentIndex], currentIndex);
    }
  }

  await Future.wait<void>(
    List<Future<void>>.generate(
      math.min(concurrency, items.length),
      (_) => consume(),
      growable: false,
    ),
  );
}

Future<void> _writeJson(
  HttpResponse response,
  Object value, {
  Duration? maxAge,
}) async {
  _applyApiHeaders(response);
  if (maxAge != null) {
    response.headers.set(
      'Cache-Control',
      'public, max-age=${maxAge.inSeconds}',
    );
  }
  response.headers.contentType = ContentType.json;
  response.write(jsonEncode(value));
  await response.close();
}

Future<void> _writeError(
  HttpResponse response,
  int statusCode,
  String message,
) async {
  response.statusCode = statusCode;
  response.headers.set('Cache-Control', 'no-store');
  _applyApiHeaders(response);
  response.headers.contentType = ContentType.json;
  response.write(jsonEncode(<String, dynamic>{'error': message}));
  await response.close();
}

void _applyApiHeaders(HttpResponse response) {
  response.headers.set('Access-Control-Allow-Origin', '*');
  response.headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
  response.headers.set('Access-Control-Allow-Headers', 'Content-Type');
}

ContentType _contentTypeFor(String path) {
  if (path.endsWith('.woff2')) return ContentType('font', 'woff2');
  if (path.endsWith('.css')) {
    return ContentType('text', 'css', charset: 'utf-8');
  }
  if (path.endsWith('.js')) {
    return ContentType('application', 'javascript', charset: 'utf-8');
  }
  if (path.endsWith('.json')) {
    return ContentType.json;
  }
  if (path.endsWith('.svg')) {
    return ContentType('image', 'svg+xml');
  }
  if (path.endsWith('.png')) {
    return ContentType('image', 'png');
  }
  if (path.endsWith('.jpg') || path.endsWith('.jpeg')) {
    return ContentType('image', 'jpeg');
  }
  if (path.endsWith('.webp')) {
    return ContentType('image', 'webp');
  }
  return ContentType.html;
}

class _EventTier {
  const _EventTier({
    required this.label,
    required this.bucket,
    required this.weight,
  });

  final String label;
  final String bucket;
  final double weight;
}

class _DivisionSnapshot {
  const _DivisionSnapshot({
    required this.eventId,
    required this.eventName,
    required this.eventWeight,
    required this.eventBucket,
    required this.timestamp,
    required this.divisionId,
    required this.divisionName,
    required this.entries,
  });

  final int eventId;
  final String eventName;
  final double eventWeight;
  final String eventBucket;
  final int timestamp;
  final int divisionId;
  final String divisionName;
  final List<_NormalizedRankingEntry> entries;
}

class _NormalizedRankingEntry {
  const _NormalizedRankingEntry({
    required this.teamId,
    required this.teamNumber,
    required this.teamName,
    required this.organization,
    required this.city,
    required this.region,
    required this.country,
    required this.regionLabel,
    required this.gradeLevel,
    required this.rank,
    required this.wins,
    required this.losses,
    required this.ties,
    required this.matchesPlayed,
    required this.averagePoints,
    required this.pointsPct,
  });

  final int teamId;
  final String teamNumber;
  final String teamName;
  final String organization;
  final String city;
  final String region;
  final String country;
  final String regionLabel;
  final String gradeLevel;
  final int rank;
  final int wins;
  final int losses;
  final int ties;
  final int matchesPlayed;
  final double averagePoints;
  final double pointsPct;

  _NormalizedRankingEntry copyWith({double? pointsPct}) {
    return _NormalizedRankingEntry(
      teamId: teamId,
      teamNumber: teamNumber,
      teamName: teamName,
      organization: organization,
      city: city,
      region: region,
      country: country,
      regionLabel: regionLabel,
      gradeLevel: gradeLevel,
      rank: rank,
      wins: wins,
      losses: losses,
      ties: ties,
      matchesPlayed: matchesPlayed,
      averagePoints: averagePoints,
      pointsPct: pointsPct ?? this.pointsPct,
    );
  }
}

class _TeamRatingState {
  _TeamRatingState({
    required this.teamId,
    required this.teamNumber,
    required this.teamName,
    required this.organization,
    required this.city,
    required this.region,
    required this.country,
    required this.regionLabel,
  });

  final int teamId;
  final String teamNumber;
  final String teamName;
  final String organization;
  final String city;
  final String region;
  final String country;
  final String regionLabel;

  double rating = _initialRating;
  int matchesPlayed = 0;
  int wins = 0;
  int losses = 0;
  int ties = 0;
  final Set<int> eventIds = <int>{};
  final Set<int> signatureEvents = <int>{};
  final Set<int> championshipEvents = <int>{};
  final Set<int> localEvents = <int>{};
  double averagePointsWeighted = 0;
  final List<_FieldSample> fieldSamples = <_FieldSample>[];
}

class _FieldSample {
  const _FieldSample({required this.fieldRating, required this.weight});

  final double fieldRating;
  final double weight;
}
