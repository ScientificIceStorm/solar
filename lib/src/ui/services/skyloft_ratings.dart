import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import '../../app/app_session_controller.dart';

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
}

/// Reads the same season ratings the website uses
/// (`skyloft.tech/api/openskill`), so OPR, DPR, CCWM and Solar rank match
/// what people see on the site. One download per season and grade, kept for
/// the session.
class SkyloftRatings {
  SkyloftRatings._();

  static final SkyloftRatings instance = SkyloftRatings._();

  static const String _base = 'https://skyloft.tech';
  static const List<String> _grades = <String>[
    'High School',
    'Middle School',
    'College',
  ];

  final Map<String, Future<Map<String, SkyloftRating>>> _tables =
      <String, Future<Map<String, SkyloftRating>>>{};
  int? _defaultSeason;

  Future<int?> _season(AppSessionController controller) async {
    final preferred = controller.preferredSeasonId;
    if (preferred != null) return preferred;
    _defaultSeason ??= await controller.resolveDefaultWorldSkillsSeasonId();
    return _defaultSeason;
  }

  Future<Map<String, SkyloftRating>> _table(int season, String grade) {
    return _tables.putIfAbsent('$season|$grade', () async {
      try {
        final uri = Uri.parse('$_base/api/openskill').replace(
          queryParameters: <String, String>{
            'seasonId': '$season',
            'gradeLevel': grade,
          },
        );
        final response = await http
            .get(
              uri,
              headers: const <String, String>{'Accept': 'application/json'},
            )
            .timeout(const Duration(seconds: 25));
        if (response.statusCode != 200) {
          throw StateError('status ${response.statusCode}');
        }
        final body = jsonDecode(response.body);
        final rows = body is Map ? body['rows'] : body;
        final table = <String, SkyloftRating>{};
        if (rows is List) {
          for (final row in rows.whereType<Map>()) {
            final number = '${row['teamNumber'] ?? ''}'.trim().toUpperCase();
            if (number.isEmpty) continue;
            table[number] = SkyloftRating(
              teamNumber: '${row['teamNumber']}'.trim(),
              teamId: _int(row['teamId']) ?? 0,
              teamName: '${row['teamName'] ?? ''}'.trim(),
              organization: '${row['organization'] ?? ''}'.trim(),
              rank: _int(row['rank']),
              opr: _double(row['opr']),
              dpr: _double(row['dpr']),
              ccwm: _double(row['ccwm']),
              score: _double(row['score']),
            );
          }
        }
        return table;
      } catch (_) {
        // Let a later call try again rather than caching the failure.
        unawaited(Future<void>(() => _tables.remove('$season|$grade')));
        return const <String, SkyloftRating>{};
      }
    });
  }

  /// The rating for one team. [grade] narrows the lookup to one table; without
  /// it the high school table is checked first, then the others.
  Future<SkyloftRating?> forTeam(
    AppSessionController controller,
    String teamNumber, {
    String? grade,
  }) async {
    final season = await _season(controller);
    if (season == null) return null;
    final key = teamNumber.trim().toUpperCase();
    final order = <String>[
      if (grade != null && _grades.contains(grade)) grade,
      ..._grades.where((g) => g != grade),
    ];
    for (final g in order) {
      final hit = (await _table(season, g))[key];
      if (hit != null) return hit;
    }
    return null;
  }

  /// The whole Solar score leaderboard for a season and grade, best first.
  Future<List<SkyloftRating>> board(int seasonId, String grade) async {
    final rows = (await _table(seasonId, grade)).values.toList()
      ..sort((a, b) => (a.rank ?? 1 << 30).compareTo(b.rank ?? 1 << 30));
    return rows;
  }

  /// Ratings for many teams at once (for standings and match pages).
  Future<Map<String, SkyloftRating>> forTeams(
    AppSessionController controller,
    Iterable<String> teamNumbers,
  ) async {
    final result = <String, SkyloftRating>{};
    for (final number in teamNumbers.toSet()) {
      final rating = await forTeam(controller, number);
      if (rating != null) result[number.trim().toUpperCase()] = rating;
    }
    return result;
  }
}

int? _int(Object? value) =>
    value is num ? value.toInt() : int.tryParse('${value ?? ''}');

double? _double(Object? value) =>
    value is num ? value.toDouble() : double.tryParse('${value ?? ''}');
