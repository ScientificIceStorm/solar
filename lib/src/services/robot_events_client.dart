import '../core/api_exception.dart';
import '../core/json_api_client.dart';
import '../core/json_utils.dart';
import '../core/solar_competition_scope.dart';
import '../models/robot_events_models.dart';
import 'solar_server_client.dart';

class RobotEventsClient {
  RobotEventsClient({
    required JsonApiClient jsonClient,
    required this.apiKey,
    required this.baseUrl,
    this.server,
  }) : _jsonClient = jsonClient;

  /// Steps in when RobotEvents can't answer; null in tests of this client.
  final SolarServerClient? server;

  /// RobotEvents first, then [backup] on the server.
  Future<T> _orServer<T>(
    Future<T> Function() direct,
    Future<T> Function(SolarServerClient server)? backup,
  ) {
    final server = this.server;
    return server == null || backup == null
        ? direct()
        : solarEither(direct, () => backup(server));
  }

  /// A division's results. A finished event's don't change, so the server's
  /// copy saves RobotEvents the work; while results may still change, its own
  /// answer is the freshest.
  Future<T> _results<T>(
    EventSummary? event,
    int divisionId,
    Future<T> Function() direct,
    T Function(List<MatchSummary> matches, List<RankingRecord> rankings) pick,
  ) {
    final server = this.server;
    if (server == null || event == null || event.sku.trim().isEmpty) {
      return direct();
    }
    final end = event.end ?? event.start;
    final settled = end?.add(const Duration(days: 4));
    Future<T> shared({required bool complete}) async {
      final results = await server.eventResults(event, divisionId);
      if (complete &&
          (results.matches.isEmpty ||
              results.checked == null ||
              results.checked!.isBefore(settled!))) {
        throw SolarApiException('The copy of ${event.sku} is from too early');
      }
      return pick(results.matches, results.rankings);
    }

    return settled != null && settled.isBefore(DateTime.now())
        ? solarEither(() => shared(complete: true), direct)
        : solarEither(direct, () => shared(complete: false));
  }

  final JsonApiClient _jsonClient;
  final String apiKey;
  final String baseUrl;

  Future<List<SeasonSummary>> fetchSeasons({int? programId}) {
    return _orServer(() async {
      final data = await _pagedGet(
        '/seasons',
        query: <String, Object?>{
          ...?programId == null
              ? null
              : <String, Object?>{'program': programId},
        },
      );
      return data.map(SeasonSummary.fromJson).toList(growable: false);
    }, (server) => server.seasons());
  }

  Future<List<TeamSummary>> searchTeams({
    int? id,
    String? number,
    List<int> programIds = solarPrimaryProgramIds,
    int? season,
  }) {
    final wanted = number?.trim() ?? '';
    return _orServer(
      () => _searchTeams(id: id, number: number, programIds: programIds),
      id != null || wanted.isEmpty
          ? null
          : (server) async => <TeamSummary>[
              await server.teamByNumber(wanted, season: season),
            ],
    );
  }

  Future<List<TeamSummary>> _searchTeams({
    required int? id,
    required String? number,
    required List<int> programIds,
  }) async {
    final data = await _pagedGet(
      '/teams',
      query: <String, Object?>{
        ...?id == null ? null : <String, Object?>{'id': id},
        ...?number == null || number.trim().isEmpty
            ? null
            : <String, Object?>{'number': number.trim()},
        ...?programIds.isEmpty
            ? null
            : <String, Object?>{'program': programIds},
      },
    );
    return data.map(TeamSummary.fromJson).toList(growable: false);
  }

  Future<List<EventSummary>> fetchEvents({
    int? id,
    String? sku,
    int? season,
    int? teamId,
    String? teamNumber,
    DateTime? startsAfter,
    int? maxPages,
  }) {
    final team = teamNumber?.trim() ?? '';
    final whole =
        id == null && sku == null && startsAfter == null && maxPages == null;
    return _orServer(
      () => _fetchEvents(
        id: id,
        sku: sku,
        season: season,
        teamId: teamId,
        startsAfter: startsAfter,
        maxPages: maxPages,
      ),
      !whole || season == null || (teamId != null && team.isEmpty)
          ? null
          : teamId == null
          ? (server) => server.events(season)
          : (server) async => (await server.team(team, season: season)).events,
    );
  }

  Future<List<EventSummary>> _fetchEvents({
    required int? id,
    required String? sku,
    required int? season,
    required int? teamId,
    required DateTime? startsAfter,
    required int? maxPages,
  }) async {
    final data = await _pagedGet(
      '/events',
      query: <String, Object?>{
        ...?id == null ? null : <String, Object?>{'id': id},
        ...?sku == null || sku.trim().isEmpty
            ? null
            : <String, Object?>{'sku': sku.trim()},
        ...?season == null ? null : <String, Object?>{'season': season},
        ...?teamId == null ? null : <String, Object?>{'team': teamId},
        if (startsAfter != null) 'start': startsAfter.toUtc().toIso8601String(),
      },
      maxPages: maxPages,
    );
    return data.map(EventSummary.fromJson).toList(growable: false);
  }

  Future<List<TeamSummary>> fetchEventTeams(int eventId) async {
    final data = await _pagedGet('/events/$eventId/teams');
    return data.map(TeamSummary.fromJson).toList(growable: false);
  }

  Future<List<RankingRecord>> fetchDivisionRankings({
    required int eventId,
    required int divisionId,
    EventSummary? event,
  }) => _results(event, divisionId, () async {
    final data = await _pagedGet(
      '/events/$eventId/divisions/$divisionId/rankings',
    );
    return data.map(RankingRecord.fromJson).toList();
  }, (_, rankings) => rankings);

  Future<List<MatchSummary>> fetchDivisionMatches({
    required int eventId,
    required int divisionId,
    EventSummary? event,
  }) => _results(event, divisionId, () async {
    final data = await _pagedGet(
      '/events/$eventId/divisions/$divisionId/matches',
    );
    return data.map(MatchSummary.fromJson).toList();
  }, (matches, _) => matches);

  Future<List<SkillAttempt>> fetchEventSkills(
    int eventId, {
    int? teamId,
  }) async {
    final data = await _pagedGet(
      '/events/$eventId/skills',
      query: <String, Object?>{
        ...?teamId == null ? null : <String, Object?>{'team': teamId},
      },
    );
    return data.map(SkillAttempt.fromJson).toList(growable: false);
  }

  Future<List<AwardSummary>> fetchEventAwards(int eventId) async {
    final data = await _pagedGet('/events/$eventId/awards');
    return data.map(AwardSummary.fromJson).toList(growable: false);
  }

  Future<List<MatchSummary>> fetchTeamMatches(
    int teamId, {
    int? season,
    int? eventId,
    String? teamNumber,
  }) {
    final team = teamNumber?.trim() ?? '';
    return _orServer(
      () async {
        final data = await _pagedGet(
          '/teams/$teamId/matches',
          query: <String, Object?>{
            ...?season == null ? null : <String, Object?>{'season': season},
            ...?eventId == null ? null : <String, Object?>{'event': eventId},
          },
        );
        return data.map(MatchSummary.fromJson).toList();
      },
      season == null || team.isEmpty
          ? null
          : (server) async => <MatchSummary>[
              for (final match in (await server.team(
                team,
                season: season,
              )).matches)
                if (eventId == null || match.event.id == eventId) match,
            ],
    );
  }

  Future<List<RankingRecord>> fetchTeamRankings(
    int teamId, {
    int? season,
    String? teamNumber,
  }) {
    final team = teamNumber?.trim().toUpperCase() ?? '';
    return _orServer(
      () async {
        final data = await _pagedGet(
          '/teams/$teamId/rankings',
          query: <String, Object?>{
            ...?season == null ? null : <String, Object?>{'season': season},
          },
        );
        return data.map(RankingRecord.fromJson).toList();
      },
      season == null || team.isEmpty
          ? null
          : (server) => _rankingsFromEvents(server, team, season),
    );
  }

  /// The server lists no rankings by team, so they come from the standings of
  /// each division it played in.
  Future<List<RankingRecord>> _rankingsFromEvents(
    SolarServerClient server,
    String team,
    int season,
  ) async {
    final played = await server.team(team, season: season);
    final events = <int, EventSummary>{
      for (final event in played.events) event.id: event,
    };
    final divisions = <(int, int)>{
      for (final match in played.matches)
        if (events.containsKey(match.event.id))
          (match.event.id, match.division.id),
    };
    final standings = await Future.wait(<Future<List<RankingRecord>>>[
      for (final (event, division) in divisions)
        server
            .eventResults(events[event]!, division)
            .then((results) => results.rankings),
    ]);
    return <RankingRecord>[
      for (final row in standings.expand((rows) => rows))
        if (row.team.number.trim().toUpperCase() == team) row,
    ];
  }

  Future<List<JsonMap>> _pagedGet(
    String path, {
    Map<String, Object?> query = const <String, Object?>{},
    int? maxPages,
  }) async {
    _ensureApiKey();

    final results = <JsonMap>[];
    var currentPage = 1;

    while (true) {
      final payload = await _jsonClient.getJson(
        baseUrl: baseUrl,
        path: path,
        query: <String, Object?>{
          ...query,
          'page': currentPage,
          'per_page': query['per_page'] ?? 250,
        },
        headers: _headers,
      );

      final json = asJsonMap(payload);
      if (json['data'] is! List) {
        throw SolarApiException('VEX returned a response without a data page');
      }
      final pageData = asJsonMapList(json['data']);
      final meta = asJsonMap(json['meta']);
      final serverPage = readInt(meta['current_page'], currentPage);
      final lastPage = readInt(meta['last_page'], currentPage);
      if (serverPage != currentPage ||
          pageData.length != (json['data'] as List).length ||
          (currentPage < lastPage && pageData.isEmpty)) {
        throw SolarApiException('VEX returned an incomplete data page');
      }

      results.addAll(pageData);

      if (serverPage >= lastPage) {
        final total = readInt(meta['total'], -1);
        if (total >= 0 && results.length != total) {
          throw SolarApiException(
            'VEX changed the result set during pagination',
          );
        }
        break;
      }
      if (maxPages != null && currentPage >= maxPages) {
        break;
      }
      currentPage = serverPage + 1;
    }

    return results;
  }

  Map<String, String> get _headers {
    return <String, String>{
      'Authorization': 'Bearer $apiKey',
      'Content-Type': 'application/json',
    };
  }

  void _ensureApiKey() {
    if (apiKey.trim().isEmpty) {
      throw SolarApiException(
        'RobotEvents API key is missing. Set ROBOEVENTS_API_KEY or add robotEventsApiKey to assets/config/solar.local.json.',
      );
    }
  }
}
