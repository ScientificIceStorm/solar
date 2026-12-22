part of 'solar_rankings_site.dart';

/// Exports only the public responses used by the rankings and calendar pages.
Future<void> _publishSolarData(
  SolarApi api,
  Directory output,
  Duration refreshBudget,
) async {
  final seasons = await _siteSeasons(api);
  if (seasons.isEmpty) throw StateError('VEX returned no seasons');
  final season = seasons.reduce((a, b) => a.id > b.id ? a : b).id;
  final events = await _calendar(api, season, awaitFresh: true);
  if (events.isEmpty)
    throw StateError('VEX returned no events for season $season');

  final index = _openSkillSeasonMatches.putIfAbsent(season, () => {});
  await _seedOpenSkillIndex(
    season,
    events.map((event) => event.id).toSet(),
    index,
  );

  final deadline = DateTime.now().add(refreshBudget);
  final skills = <String, List<Map<String, dynamic>>>{};
  for (final grade in _gradeLevels) {
    try {
      skills[grade] = await _skillsRows(api, season, grade);
    } on Exception {
      stderr.writeln(
        'Skills data unavailable for $grade. Keeping its last publication.',
      );
    }
  }
  if (refreshBudget > Duration.zero) {
    await _refreshOpenSkillIndex(
      api,
      season,
      events,
      index,
      deadline: deadline,
    );
  } else {
    _openSkillSeasonRefresh[season] = DateTime.now().add(
      const Duration(hours: 1),
    );
  }

  final scored = index.values
      .where(
        (match) =>
            match.round != MatchRound.practice &&
            match.alliances.length == 2 &&
            match.alliances.every((alliance) => alliance.score >= 0) &&
            match.alliances.any((alliance) => alliance.score > 0),
      )
      .toList();
  final latestMatch = scored
      .map((match) => match.started ?? match.scheduled)
      .whereType<DateTime>()
      .where((at) => at.isBefore(DateTime.now()))
      .fold<DateTime?>(
        null,
        (latest, at) => latest == null || at.isAfter(latest) ? at : latest,
      );
  if (latestMatch == null)
    throw StateError('There are no verified scored matches');

  Future<void> write(String name, Object data) async {
    final file = File('${output.path}/$name');
    await file.parent.create(recursive: true);
    await file.writeAsString(jsonEncode(data));
  }

  final all = await _openSkillLeaderboard(api, season, 'All');
  final rows = all['rows'] as List;
  if (rows.isEmpty) throw StateError('Calculated no Solar Scores');
  final existing = File('${output.path}/openskill/$season/all.json');
  if (await existing.exists()) {
    final previous = jsonDecode(await existing.readAsString()) as Map;
    final previousCount = previous['sourceScoredMatches'] as int? ?? 0;
    final previousLatest = DateTime.tryParse(
      previous['sourceLatestMatchAt'] as String? ?? '',
    );
    if (scored.length < previousCount * .98 ||
        (previousLatest != null && latestMatch.isBefore(previousLatest))) {
      throw StateError(
        'The refreshed index has less match coverage than the published one',
      );
    }
  }
  final generatedAt = DateTime.now().toUtc().toIso8601String();
  for (final grade in ['All', ..._gradeLevels]) {
    final board = grade == 'All'
        ? all
        : await _openSkillLeaderboard(api, season, grade);
    if (grade != 'All' && (board['rows'] as List).isEmpty) continue;
    await write('openskill/$season/${_slugify(grade)}.json', {
      ...board,
      'updating': false,
      '_cachedAt': generatedAt,
      'sourceLatestMatchAt': latestMatch.toUtc().toIso8601String(),
      'sourceScoredMatches': scored.length,
      'snapshot': true,
    });
  }
  for (final entry in skills.entries) {
    if (entry.value.isNotEmpty) {
      await write('skills/$season/${_slugify(entry.key)}.json', entry.value);
    }
  }
  await write('seasons.json', {
    'program': solarPrimaryProgramFilter,
    'gradeLevels': _gradeLevels,
    'seasons': seasons.map((season) => season.toJson()).toList(),
  });
  await write(
    'events/$season.json',
    events.map((event) => event.toJson()).toList(),
  );
  stdout.writeln(
    'Published ' +
        rows.length.toString() +
        ' Solar Scores based on ' +
        scored.length.toString() +
        ' scored matches through ' +
        latestMatch.toUtc().toIso8601String(),
  );
}
