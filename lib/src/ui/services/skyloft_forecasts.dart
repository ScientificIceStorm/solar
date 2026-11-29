import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;

import 'package:http/http.dart' as http;

import '../../app/app_session_controller.dart';
import '../../models/robot_events_models.dart';
import 'skyloft_ratings.dart';

/// Red and blue win chances for one match, as skyloft.tech shows them.
class SkyloftForecast {
  const SkyloftForecast({
    required this.red,
    required this.blue,
    this.estimated = false,
  });

  final double red;
  final double blue;

  /// True when the site had no forecast and this one comes from the teams'
  /// skyloft.tech OPR instead.
  final bool estimated;

  double chanceFor(String color) =>
      color.toLowerCase().contains('blue') ? blue : red;

  String get favored => red >= blue ? 'red' : 'blue';
}

/// Match forecasts from the website's event data (`/api/event?sku=`). Each
/// forecast is made only from matches played before it, so a finished match
/// shows what was expected going in, not a number fitted to the result.
/// Matches with too little earlier data have no forecast.
class SkyloftForecasts {
  SkyloftForecasts._();

  static final SkyloftForecasts instance = SkyloftForecasts._();

  static const Duration _fresh = Duration(minutes: 3);

  final Map<String, (DateTime, Future<Map<int, SkyloftForecast>>)> _events =
      <String, (DateTime, Future<Map<int, SkyloftForecast>>)>{};

  Future<Map<int, SkyloftForecast>> _event(String sku) {
    final cached = _events[sku];
    if (cached != null && DateTime.now().difference(cached.$1) < _fresh) {
      return cached.$2;
    }
    final future = _load(sku);
    _events[sku] = (DateTime.now(), future);
    return future;
  }

  Future<Map<int, SkyloftForecast>> _load(String sku) async {
    try {
      final uri = Uri.parse(
        'https://skyloft.tech/api/event',
      ).replace(queryParameters: <String, String>{'sku': sku});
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
      final matches = body is Map ? body['matches'] : null;
      final result = <int, SkyloftForecast>{};
      if (matches is List) {
        for (final match in matches.whereType<Map>()) {
          final id = match['id'];
          final forecast = match['forecast'];
          if (id is num && forecast is Map) {
            final red = forecast['red'];
            final blue = forecast['blue'];
            if (red is num && blue is num) {
              result[id.toInt()] = SkyloftForecast(
                red: red.toDouble(),
                blue: blue.toDouble(),
              );
            }
          }
        }
      }
      return result;
    } catch (_) {
      // Try again next time instead of keeping the failure.
      _events.remove(sku);
      return const <int, SkyloftForecast>{};
    }
  }

  /// The site's forecast for [match]; when it has none, an estimate from the
  /// two alliances' skyloft.tech OPR. Null only when neither exists.
  Future<SkyloftForecast?> forMatchOrEstimate(
    AppSessionController controller,
    MatchSummary match,
  ) async {
    final site = await forMatch(match);
    if (site != null) return site;
    MatchAlliance? side(String color) => match.alliances
        .where((a) => a.color.toLowerCase().contains(color))
        .firstOrNull;
    final red = side('red');
    final blue = side('blue');
    if (red == null ||
        blue == null ||
        red.teams.isEmpty ||
        blue.teams.isEmpty) {
      return null;
    }
    final ratings = await SkyloftRatings.instance.forTeams(controller, <String>[
      for (final t in red.teams) t.number,
      for (final t in blue.teams) t.number,
    ]);
    double? total(MatchAlliance alliance) {
      var sum = 0.0;
      for (final team in alliance.teams) {
        final opr = ratings[team.number.trim().toUpperCase()]?.opr;
        if (opr == null) return null;
        sum += opr;
      }
      return sum;
    }

    final redOpr = total(red);
    final blueOpr = total(blue);
    if (redOpr == null || blueOpr == null) return null;
    // Slope fitted to skyloft.tech's own forecasts (64 matches, three
    // events); on 66 played matches its favourite won 74% of the time.
    const slope = 0.0251;
    final p = 1 / (1 + math.exp(-slope * (redOpr - blueOpr)));
    return SkyloftForecast(red: p, blue: 1 - p, estimated: true);
  }

  /// The forecast for [match], or null when the site has none.
  Future<SkyloftForecast?> forMatch(MatchSummary match) async {
    final sku = match.event.sku.trim();
    if (sku.isEmpty) return null;
    return (await _event(sku))[match.id];
  }
}
