import 'dart:convert';

import 'package:http/http.dart' as http;

import '../../app/app_session_controller.dart';
import 'solar_disk_cache_store.dart';

/// One team's season numbers exactly as skyloft.tech shows them.
class SkyloftRating {
  const SkyloftRating({
    this.teamNumber = '',
    this.teamId = 0,
    this.teamName = '',
    this.organization = '',
    required this.rank,
    required this.opr,
    required this.dpr,
    required this.ccwm,
    required this.score,
  });

  final String teamNumber;
  final int teamId;
  final String teamName;
  final String organization;

  /// Solar rank in the season and grade.
  final int? rank;
  final double? opr;
  final double? dpr;
  final double? ccwm;

  /// Solar score (0-100).
  final double? score;

  factory SkyloftRating.fromJson(Map<String, dynamic> row) => SkyloftRating(
    teamNumber: '${row['teamNumber'] ?? ''}'.trim().toUpperCase(),
    teamId: _int(row['teamId']) ?? 0,
    teamName: '${row['teamName'] ?? ''}'.trim(),
    organization: '${row['organization'] ?? ''}'.trim(),
    rank: _int(row['rank']),
    opr: _double(row['opr']),
    dpr: _double(row['dpr']),
    ccwm: _double(row['ccwm']),
    score: _double(row['score']),
  );

  Map<String, dynamic> toJson() => {
    'teamNumber': teamNumber,
    'teamId': teamId,
    'teamName': teamName,
    'organization': organization,
    'rank': rank,
    'opr': opr,
    'dpr': dpr,
    'ccwm': ccwm,
    'score': score,
  };
}

/// Reads the same season ratings the website uses
/// (`skyloft.tech/api/openskill`), so OPR, DPR, CCWM and Solar rank match
/// what people see on the site. A verified table is saved across app launches.
class SkyloftRatings {
  SkyloftRatings({http.Client? client, SolarDiskCacheStore? cacheStore})
    : _client = client,
      _cache = cacheStore ?? SolarDiskCacheStore.instance;

  static final SkyloftRatings instance = SkyloftRatings();

  static const String _base = 'https://skyloft.tech';
  static const _namespace = 'solar_score_board_v1';
  static const _fresh = Duration(minutes: 3);
  final http.Client? _client;
  final SolarDiskCacheStore _cache;

  final _tables = <String, (DateTime, List<SkyloftRating>)>{};
  final _pending = <String, Future<List<SkyloftRating>>>{};

  Future<int?> _season(AppSessionController controller) async {
    final preferred = controller.preferredSeasonId;
    if (preferred != null) return preferred;
    return controller.resolveDefaultWorldSkillsSeasonId();
  }

  Future<List<SkyloftRating>> cachedBoard(int season, String grade) async =>
      _tables['$season|$grade']?.$2 ??
      await _cache.readList<SkyloftRating>(
        namespace: _namespace,
        key: '$season|$grade',
        fromJson: SkyloftRating.fromJson,
        allowExpired: true,
      ) ??
      const [];

  Future<List<SkyloftRating>> board(
    int season,
    String grade, {
    bool force = false,
  }) {
    final key = '$season|$grade';
    return _pending.putIfAbsent(
      key,
      () =>
          Future<List<SkyloftRating>>.sync(() async {
            final memory = _tables[key];
            if (!force &&
                memory != null &&
                DateTime.now().difference(memory.$1) < _fresh) {
              return memory.$2;
            }
            if (!force) {
              final fresh = await _cache.readList<SkyloftRating>(
                namespace: _namespace,
                key: key,
                fromJson: SkyloftRating.fromJson,
              );
              if (fresh != null) return fresh;
            }
            final saved = await cachedBoard(season, grade);
            final uri = Uri.parse('$_base/api/openskill').replace(
              queryParameters: <String, String>{
                'seasonId': '$season',
                'gradeLevel': grade,
              },
            );
            try {
              final get = _client?.get ?? http.get;
              final response = await get(
                uri,
                headers: const {'Accept': 'application/json'},
              ).timeout(const Duration(seconds: 6));
              if (response.statusCode != 200) {
                throw StateError('Solar scores unavailable');
              }
              final body = jsonDecode(response.body);
              final rows = body is Map ? body['rows'] : body;
              if (rows is! List) {
                throw const FormatException('Missing Solar scores');
              }
              final ratings = <String, SkyloftRating>{};
              for (final row in rows.whereType<Map<String, dynamic>>()) {
                final rating = SkyloftRating.fromJson(row);
                if (rating.teamNumber.isNotEmpty && rating.score != null) {
                  ratings[rating.teamNumber] = rating;
                }
              }
              if (body is Map &&
                  body['updating'] == true &&
                  (ratings.isEmpty || ratings.length < saved.length)) {
                throw StateError('Solar scores are updating');
              }
              if (rows.isNotEmpty && ratings.isEmpty) {
                throw const FormatException('Invalid Solar scores');
              }
              final sorted = ratings.values.toList()
                ..sort(
                  (a, b) =>
                      (a.rank ?? (1 << 30)).compareTo(b.rank ?? (1 << 30)),
                );
              _tables[key] = (DateTime.now(), sorted);
              await _cache.writeList(
                namespace: _namespace,
                key: key,
                items: sorted,
                toJson: (rating) => rating.toJson(),
                ttl: _fresh,
              );
              return sorted;
            } catch (_) {
              if (saved.isNotEmpty) return saved;
              rethrow;
            }
          }).whenComplete(() {
            _pending.remove(key);
          }),
    );
  }

  /// Use the team's grade for its displayed rank, then check the combined board.
  Future<SkyloftRating?> forTeam(
    AppSessionController controller,
    String teamNumber, {
    String? grade,
  }) async {
    final season = await _season(controller);
    if (season == null) return null;
    final key = teamNumber.trim().toUpperCase();
    for (final g in <String>{
      if (grade != null && grade.isNotEmpty) grade,
      'All',
    }) {
      final rows = await board(season, g).catchError((_) => <SkyloftRating>[]);
      final hit = rows.where((rating) => rating.teamNumber == key).firstOrNull;
      if (hit != null) return hit;
    }
    return null;
  }

  /// Ratings for many teams at once (for standings and match pages).
  Future<Map<String, SkyloftRating>> forTeams(
    AppSessionController controller,
    Iterable<String> teamNumbers,
  ) async {
    final numbers = teamNumbers
        .map((number) => number.trim().toUpperCase())
        .toSet();
    if (numbers.isEmpty) return {};
    final season = await _season(controller);
    if (season == null) return {};
    final rows = await board(
      season,
      'All',
    ).catchError((_) => <SkyloftRating>[]);
    return {
      for (final row in rows)
        if (numbers.contains(row.teamNumber)) row.teamNumber: row,
    };
  }
}

int? _int(Object? value) =>
    value is num ? value.toInt() : int.tryParse('${value ?? ''}');

double? _double(Object? value) =>
    value is num ? value.toDouble() : double.tryParse('${value ?? ''}');
