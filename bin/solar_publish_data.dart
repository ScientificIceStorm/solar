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

  final (scored, latestMatch, ranked) = await _publishSeasonNumbers(api, output, season, events, index, skills);
  Future<void> write(String name, Object data) => _writePublic(output, name, data);
  await write('seasons.json', {
    'program': solarPrimaryProgramFilter,
    'gradeLevels': _gradeLevels,
    'seasons': seasons.map((season) => season.toJson()).toList(),
    // Apart from the list above, whose newest season is the one Solar opens with.
    'recf': await _publishLeague(api, output, 'recf', _recfSeasons),
    'ftc': await _publishLeague(api, output, 'ftc', _ftcSeasons),
  });
  await write(
    'events/$season.json',
    events.map((event) => event.toJson()).toList(),
  );
  stdout.writeln(
    'Published ' +
        ranked.toString() +
        ' Solar Scores based on ' +
        scored.toString() +
        ' scored matches through ' +
        latestMatch.toUtc().toIso8601String(),
  );
}

/// Name, school, place and grade of the teams a season's Skills lists leave out, by team id.
final _teamFacts = <int, Map<int, Map<String, dynamic>>>{};

/// Fills [_teamFacts] from teams/<season>.json in [output] and asks VEX for the teams not in there yet. Those are
/// asked for once: a team VEX does not know is kept as an empty entry.
Future<void> _collectTeamFacts(
  SolarApi api,
  Directory output,
  int season,
  _MatchIndex index,
  Map<String, List<Map<String, dynamic>>> skills,
) async {
  final file = File('${output.path}/teams/$season.json');
  final kept = <int, Map<String, dynamic>>{};
  try {
    for (final entry in (jsonDecode(await file.readAsString()) as Map).entries) {
      kept[int.parse('${entry.key}')] = Map<String, dynamic>.from(entry.value as Map);
    }
  } on Exception {
    // None kept yet.
  }
  final listed = {for (final row in skills.values.expand((rows) => rows)) row['teamId'] as int?: row};
  final unlisted = {
    for (final match in index.values)
      for (final side in match.alliances)
        for (final team in side.teams)
          if (!listed.containsKey(team.id)) team.id: team.number.toUpperCase(),
  };
  final asked = unlisted.keys.where((id) => !kept.containsKey(id)).toList();
  try {
    for (var at = 0; at < asked.length; at += 100) {
      final ids = asked.sublist(at, math.min(at + 100, asked.length));
      final found = {for (final team in await api.robotEvents.fetchTeams(ids)) team.id: team};
      for (final id in ids) {
        final team = found[id];
        kept[id] = {
          if (team != null) ...{
            'teamName': team.teamName,
            'organization': team.organization,
            'city': team.location.city,
            'region': team.location.region,
            'country': team.location.country,
            'grade': team.grade,
          },
        };
      }
    }
  } on Exception catch (error) {
    stderr.writeln('Not every team could be looked up: $error');
  }
  if (asked.isNotEmpty) {
    await _writePublic(output, 'teams/$season.json', {for (final entry in kept.entries) '${entry.key}': entry.value});
  }

  SolarPlace place(String number, Map row) => (
    number: number,
    city: '${row['city'] ?? ''}',
    state: '${row['region'] ?? ''}',
    country: '${row['country'] ?? ''}',
    region: '${row['eventRegion'] ?? ''}',
  );
  final facts = {
    for (final MapEntry(key: id, value: number) in unlisted.entries)
      if (kept[id] case final Map<String, dynamic> team when team.isNotEmpty) id: (number, team),
  };
  final regions = solarTeamRegions(
    known: {
      for (final MapEntry(key: id, value: row) in listed.entries)
        if (id != null) id: place('${row['teamNumber']}'.toUpperCase(), row),
    },
    unknown: {for (final MapEntry(key: id, value: (number, team)) in facts.entries) id: place(number, team)},
    matches: index.values.map((match) => [for (final side in match.alliances) for (final team in side.teams) team.id]),
  );
  _teamFacts[season] = {
    for (final MapEntry(key: id, value: (_, team)) in facts.entries)
      id: {'teamId': id, ...team, 'eventRegion': regions[id] ?? ''},
  };
}

Future<void> _writePublic(Directory output, String name, Object data) async {
  final file = File('${output.path}/$name');
  await file.parent.create(recursive: true);
  await file.writeAsString(jsonEncode(data));
}

/// Writes everything Solar works out from a season's matches. Returns how many matches that was, when
/// the newest one was played, and how many teams were ranked.
Future<(int, DateTime, int)> _publishSeasonNumbers(
  SolarApi api,
  Directory output,
  int season,
  List<EventSummary> events,
  _MatchIndex index,
  Map<String, List<Map<String, dynamic>>> skills,
) async {
  Future<void> write(String name, Object data) => _writePublic(output, name, data);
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

  await _collectTeamFacts(api, output, season, index, skills);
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
    final published = <String, Object?>{
      ...board,
      'updating': false,
      '_cachedAt': generatedAt,
      'sourceLatestMatchAt': latestMatch.toUtc().toIso8601String(),
      'sourceScoredMatches': scored.length,
      'snapshot': true,
    };
    await write('openskill/$season/${_slugify(grade)}.json', published);
    await write('ratings/$season/${_slugify(grade)}.json', solarCompactBoard(published));
  }
  for (final entry in skills.entries) {
    if (entry.value.isNotEmpty) {
      await write('skills/$season/${_slugify(entry.key)}.json', entry.value);
    }
  }
  final trends = _seasonTrends(season, events, index, all['rows'] as List);
  await write('trends/$season.json', {...trends['trends']!, '_cachedAt': generatedAt});
  await write('team-stats/$season.json', trends['teams']!);
  await write('form/$season.json', trends['form']!);
  await write('odds/$season.json', trends['odds']!);
  await write('matches/$season.json', trends['matches']!);
  await write('progress/$season.json', trends['progress']!);
  return (scored.length, latestMatch, rows.length);
}

Map<String, Map<String, Object?>> _seasonTrends(
  int season,
  List<EventSummary> events,
  _MatchIndex index,
  List board,
) {
  final now = _ratingNow();
  final analysis = SolarMatchAnalysis(
    index.values,
    now: now,
    conservativeOdds: true,
    openSkill: true,
    eventWeights: {
      for (final event in events) event.id: _classifyEventTier(event).weight,
    },
  );
  // Autonomous Points per qualification, across every division a team was ranked in.
  final numbers = <int, String>{};
  final played = <(int, int, int), int>{};
  for (final match in index.values) {
    if (match.round != MatchRound.qualification || !match.hasPostedResult) continue;
    for (final team in match.alliances.expand((alliance) => alliance.teams)) {
      numbers[team.id] = team.number.toUpperCase();
      played.update((match.event.id, match.division.id, team.id), (n) => n + 1, ifAbsent: () => 1);
    }
  }
  final auto = <int, (double, int)>{};
  for (final entry in (_seasonDivisionSignals[season] ?? {}).entries) {
    for (final row in (entry.value['rows'] as List).whereType<Map>()) {
      final id = row['id'] as int;
      final count = played[(entry.key.$1, entry.key.$2, id)] ?? 0;
      final ap = row['ap'];
      if (ap is! num || count == 0) continue;
      final (sum, matches) = auto[id] ?? (0.0, 0);
      auto[id] = (sum + ap * count, matches + count);
    }
  }
  return solarTrends(
    season: season,
    events: events,
    rows: analysis.rows,
    board: board.whereType<Map>().toList(),
    autoPoints: {
      for (final entry in auto.entries)
        if (numbers[entry.key] case final String number) number: entry.value.$1 / entry.value.$2,
    },
    now: now,
  );
}
