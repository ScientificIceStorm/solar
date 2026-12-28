part of 'solar_rankings_site.dart';

/// The moment a season is looked at from: now, or for an archived season shortly after its last match, so
/// that its teams are not rated as if they had been away ever since.
DateTime? _archiveNow;
DateTime _ratingNow() => _archiveNow ?? DateTime.now();

/// Works out a finished season from results kept in [raw]: events.json, and for every event
/// matches-<event>-<division>.json, rankings-<event>-<division>.json and awards-<event>.json, each a list
/// as RobotEvents gives it.
Future<void> _publishArchive(SolarApi api, Directory output, int season, Directory raw) async {
  Future<List<Map<String, dynamic>>> read(String name) async {
    final file = File('${raw.path}/$name.json');
    if (!await file.exists()) return const [];
    return (jsonDecode(await file.readAsString()) as List).cast<Map<String, dynamic>>();
  }

  final events = [for (final row in await read('events')) EventSummary.fromJson(row)];
  if (events.isEmpty) throw StateError('No events.json in ${raw.path}');
  final index = <(int, int, int), MatchSummary>{};
  final signals = <(int, int), Map<String, dynamic>>{};
  final awards = <int, List<String>>{};
  DateTime? last;
  for (final event in events) {
    for (final division in event.divisions) {
      final matches = solarTimedMatches([
        for (final row in await read('matches-${event.id}-${division.id}')) MatchSummary.fromJson(row),
      ], event.start);
      if (matches.isEmpty) continue;
      for (final match in matches) {
        index[(event.id, division.id, match.id)] = match;
        if (match.started ?? match.scheduled case final DateTime at
            when at.isBefore(DateTime.now()) && (last == null || at.isAfter(last))) {
          last = at;
        }
      }
      final metrics = solarDivisionMetrics(matches);
      signals[(event.id, division.id)] = {
        'rows': [
          for (final row in (await read('rankings-${event.id}-${division.id}')).map(RankingRecord.fromJson))
            if (row.wins + row.losses + row.ties > 0)
              {
                'id': row.team.id,
                ...?metrics[row.team.id],
                if (row.ap >= 0) 'ap': row.ap / (row.wins + row.losses + row.ties),
              },
        ],
      };
    }
    final won = await read('awards-${event.id}');
    if (won.isNotEmpty) {
      awards[event.id] = [
        for (final award in won.map(AwardSummary.fromJson)) ...award.recipients.map((number) => number.toUpperCase()),
      ];
    }
  }
  if (last == null) throw StateError('No matches in ${raw.path}');
  _archiveNow = last.add(const Duration(days: 3));
  await _siteSnapshot(
    'calendar-map-v1-$season',
    Duration.zero,
    () async => {'events': events.map((event) => event.toJson()).toList()},
    waitForRefresh: true,
  );
  _openSkillSeasonMatches[season] = index;
  _seasonDivisionSignals[season] = signals;
  _seasonAwards[season] = awards;
  _openSkillSeasonRefresh[season] = DateTime.now().add(const Duration(hours: 6));
  final skills = <String, List<Map<String, dynamic>>>{
    for (final grade in _gradeLevels) grade: await _skillsRows(api, season, grade),
  };
  final (scored, latest, ranked) = await _publishSeasonNumbers(api, output, season, events, index, skills);
  stdout.writeln('Season $season: $ranked teams ranked from $scored matches at ${events.length} events, through ${latest.toIso8601String()}');
}
