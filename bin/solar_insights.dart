part of 'solar_rankings_site.dart';

Map<String, int> _teamAutonomousWinPoints(
  List<RankingRecord> rankings,
  Map<int, EventSummary> events,
) {
  final byDivision = {
    for (final row in rankings) (row.event.id, row.division.id): row,
  };
  var awp = 0;
  var counted = 0;
  var missing = 0;
  for (final row in byDivision.values) {
    final event = events[row.event.id];
    final league =
        event?.eventType.toLowerCase().contains('league') == true ||
        RegExp(
          r'\bleague\b',
          caseSensitive: false,
        ).hasMatch(event?.name ?? row.event.name);
    final played = row.wins + row.losses + row.ties;
    final fromWinPoints = row.wp - 2 * row.wins - row.ties;
    final extra =
        row.awp ??
        (!league &&
                row.wins >= 0 &&
                row.losses >= 0 &&
                row.ties >= 0 &&
                row.wp >= 0 &&
                fromWinPoints >= 0 &&
                fromWinPoints <= played
            ? fromWinPoints
            : null);
    if (extra == null || extra < 0) {
      missing++;
    } else {
      awp += extra;
      counted++;
    }
  }
  return {'awp': awp, 'countedDivisions': counted, 'missingDivisions': missing};
}

class _EventInsight {
  _EventInsight(this.event);

  final EventSummary event;
  final teams = <int>{};
  final scores = <int>[];
  final margins = <int>[];
  int ratedTeams = 0;
  int ties = 0;
  double? priorMean;
  double? priorUpperQuartile;
  double? strength;

  void measureField(Map<int, SolarSkillRating> ratings) {
    // A team needs four prior matches for its rating to count toward field strength.
    final prior = [
      for (final id in teams)
        if (ratings[id] case final SolarSkillRating rating
            when rating.matches >= 4)
          rating.rating,
    ]..sort();
    ratedTeams = prior.length;
    if (ratedTeams < 4 || ratedTeams * 4 < teams.length) return;
    priorMean = prior.reduce((a, b) => a + b) / ratedTeams;
    priorUpperQuartile = prior[((ratedTeams - 1) * .75).round()];
  }

  Map<String, Object?> toJson() {
    final tier = _classifyEventTier(event);
    return {
      'sku': event.sku,
      'name': event.name,
      'date': event.start?.toIso8601String(),
      'region': event.location.region,
      'country': event.location.country,
      'tier': tier.label,
      'bucket': tier.bucket,
      'teams': teams.length,
      'ratedTeams': ratedTeams,
      'qualificationMatches': margins.length,
      'ties': ties,
      'averageScore': scores.isEmpty
          ? null
          : scores.reduce((a, b) => a + b) / scores.length,
      'medianMargin': margins.isEmpty
          ? null
          : (margins[(margins.length - 1) ~/ 2] +
                    margins[margins.length ~/ 2]) /
                2,
      'priorMean': priorMean,
      'priorUpperQuartile': priorUpperQuartile,
      'strength': strength,
    };
  }
}

Future<Map<String, dynamic>> _seasonEventInsights(
  SolarApi api,
  int season,
) async {
  final calendar = await _calendar(api, season);
  final index = _openSkillSeasonMatches.putIfAbsent(season, () => {});
  if (index.isEmpty) {
    await _seedOpenSkillIndex(
      season,
      calendar.map((event) => event.id).toSet(),
      index,
    );
  }
  return _siteSnapshot(
    'event-insights-v1-$season-${index.length}',
    const Duration(minutes: 10),
    () async {
      final now = DateTime.now();
      final fields = {
        for (final event in calendar) event.id: _EventInsight(event),
      };
      final matches = index.values.toList();
      for (final match in matches) {
        final field = fields[match.event.id];
        if (field == null || match.round != MatchRound.qualification) continue;
        final at = match.started ?? match.scheduled;
        if (at == null || at.isAfter(now) || match.alliances.length != 2) {
          continue;
        }
        final a = match.alliances[0].score;
        final b = match.alliances[1].score;
        if (a < 0 || b < 0 || (a == 0 && b == 0)) continue;
        field.teams.addAll(
          match.alliances
              .expand((side) => side.teams)
              .map((team) => team.id)
              .where((id) => id > 0),
        );
        field.scores.addAll([a, b]);
        field.margins.add((a - b).abs());
        if (a == b) field.ties++;
      }
      SolarMatchAnalysis(
        matches,
        now: now,
        openSkill: true,
        onEventStart: (id, ratings) => fields[id]?.measureField(ratings),
      );
      double fieldValue(_EventInsight field) =>
          .65 * field.priorMean! + .35 * field.priorUpperQuartile!;
      final rated =
          fields.values.where((field) => field.priorMean != null).toList()
            ..sort((a, b) => fieldValue(a).compareTo(fieldValue(b)));
      for (var start = 0; start < rated.length;) {
        var end = start + 1;
        while (end < rated.length &&
            fieldValue(rated[end]) == fieldValue(rated[start])) {
          end++;
        }
        final percentile = rated.length == 1
            ? 50.0
            : 100 * (start + end - 1) / 2 / (rated.length - 1);
        for (var i = start; i < end; i++) {
          rated[i].strength = percentile;
        }
        start = end;
      }
      for (final field in fields.values) {
        field.margins.sort();
      }
      return {
        'events': fields.values.map((field) => field.toJson()).toList(),
        'indexedMatches': matches.length,
        'ratedEvents': rated.length,
        'updatedAt': now.toIso8601String(),
      };
    },
  );
}
