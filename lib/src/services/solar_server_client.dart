import 'dart:async';

import 'package:http/http.dart' as http;

import '../core/api_exception.dart';
import '../core/json_api_client.dart';
import '../core/json_utils.dart';
import '../models/robot_events_models.dart';

/// Schedules and results from skyloft.tech, which keeps its own copies of
/// RobotEvents and shares them between everyone. It answers when RobotEvents
/// is limiting requests, slow or down, and spares it the finished events.
class SolarServerClient {
  SolarServerClient({http.Client? httpClient, this.baseUrl = _live})
    : _json = JsonApiClient(
        httpClient ?? http.Client(),
        requestSpacing: Duration.zero,
        requestTimeout: const Duration(seconds: 15),
      );

  static const String _live = 'https://skyloft.tech/api';

  final String baseUrl;
  final JsonApiClient _json;

  /// Answers kept a moment, since a page's matches and standings arrive in
  /// the same one.
  static const Duration _shared = Duration(seconds: 15);
  final Map<String, (DateTime, Future<Object?>)> _recent =
      <String, (DateTime, Future<Object?>)>{};

  Future<Object?> _get(String path, Map<String, Object?> query) {
    final key = '$path?$query';
    final recent = _recent[key];
    if (recent != null && DateTime.now().difference(recent.$1) < _shared) {
      return recent.$2;
    }
    final answer = _json
        .getJson(baseUrl: baseUrl, path: path, query: query)
        .then<Object?>((value) => value);
    _recent[key] = (DateTime.now(), answer);
    answer.then<void>((_) {}, onError: (Object _) => _recent.remove(key));
    return answer;
  }

  /// One division's matches and standings, and when they were last checked.
  Future<
    ({
      List<MatchSummary> matches,
      List<RankingRecord> rankings,
      DateTime? checked,
    })
  >
  eventResults(EventSummary event, int divisionId) async {
    final body = asJsonMap(
      await _get('/event', <String, Object?>{
        'sku': event.sku,
        'division': divisionId,
      }),
    );
    final matches = body['matches'];
    final standings = body['standings'];
    if (matches is! List || standings is! List) {
      throw SolarApiException('No results for ${event.sku} yet');
    }
    final reference = <String, Object?>{
      'id': event.id,
      'sku': event.sku,
      'name': event.name,
    };
    return (
      matches: <MatchSummary>[
        for (final row in asJsonMapList(matches))
          MatchSummary.fromJson(<String, dynamic>{...row, 'event': reference}),
      ],
      rankings: <RankingRecord>[
        for (final row in asJsonMapList(standings))
          RankingRecord.fromJson(<String, dynamic>{...row, 'event': reference}),
      ],
      checked: DateTime.tryParse(readString(body['matchesUpdatedAt'])),
    );
  }

  /// A team's events (coming up too) and matches this season.
  Future<({List<EventSummary> events, List<MatchSummary> matches})> team(
    String number, {
    required int season,
  }) async {
    final body = asJsonMap(
      await _get('/team', <String, Object?>{
        'seasonId': season,
        'number': number.trim().toUpperCase(),
      }),
    );
    if (body['events'] is! List || body['matches'] is! List) {
      throw SolarApiException('No season for $number yet');
    }
    final events = asJsonMapList(
      body['events'],
    ).map(EventSummary.fromJson).toList();
    final byId = <int, EventSummary>{for (final e in events) e.id: e};
    return (
      events: events,
      matches: <MatchSummary>[
        for (final row in asJsonMapList(body['matches']))
          MatchSummary.fromJson(<String, dynamic>{
            ...row,
            // Its matches name the event without its code.
            'event': switch (byId[readInt(asJsonMap(row['event'])['id'])]) {
              final EventSummary event => <String, Object?>{
                'id': event.id,
                'sku': event.sku,
                'name': event.name,
              },
              null => row['event'],
            },
          }),
      ],
    );
  }

  /// The team with this exact number.
  Future<TeamSummary> teamByNumber(String number, {int? season}) async {
    final body = asJsonMap(
      await _get('/team', <String, Object?>{
        'seasonId': season ?? (await seasons()).first.id,
        'number': number.trim().toUpperCase(),
        'summary': 1,
      }),
    );
    final team = asJsonMap(body['team']);
    if (team.isEmpty) throw SolarApiException('No team $number found');
    return TeamSummary.fromJson(team);
  }

  /// This program's seasons, newest first.
  Future<List<SeasonSummary>> seasons() async {
    final body = asJsonMap(await _get('/seasons', const <String, Object?>{}));
    final seasons = asJsonMapList(
      body['seasons'],
    ).map(SeasonSummary.fromJson).toList();
    if (seasons.isEmpty) throw SolarApiException('No seasons yet');
    return seasons;
  }

  /// Every event of a season.
  Future<List<EventSummary>> events(int season) async {
    final body = await _get('/events', <String, Object?>{'seasonId': season});
    final events = asJsonMapList(
      body is Map ? body['events'] : body,
    ).map(EventSummary.fromJson).toList();
    if (events.isEmpty) throw SolarApiException('No events yet');
    return events;
  }

  void close() => _json.close();
}

/// [first]'s answer, or [second]'s if it fails or takes longer than
/// [patience]. Whichever arrives first wins; [first]'s error is the one
/// reported when neither works.
Future<T> solarEither<T>(
  Future<T> Function() first,
  Future<T> Function() second, {
  Duration patience = const Duration(seconds: 4),
}) {
  final answer = Completer<T>();
  Object? failure;
  StackTrace? trace;
  var failed = 0;
  var started = false;
  Timer? wait;

  void lost(Object error, StackTrace stack, {required bool primary}) {
    if (primary || failure == null) {
      failure = error;
      trace = stack;
    }
    if (++failed == 2 && !answer.isCompleted) {
      answer.completeError(failure!, trace);
    }
  }

  void won(T value) {
    wait?.cancel();
    if (!answer.isCompleted) answer.complete(value);
  }

  void startSecond() {
    wait?.cancel();
    if (started || answer.isCompleted) return;
    started = true;
    Future<T>.sync(second).then(
      won,
      onError: (Object error, StackTrace stack) =>
          lost(error, stack, primary: false),
    );
  }

  Future<T>.sync(first).then(
    won,
    onError: (Object error, StackTrace stack) {
      lost(error, stack, primary: true);
      startSecond();
    },
  );
  wait = Timer(patience, startSecond);
  return answer.future;
}
