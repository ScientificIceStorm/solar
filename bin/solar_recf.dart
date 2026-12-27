part of 'solar_rankings_site.dart';

/// The RECF seasons Solar follows, by the number it gives them (see scripts/find-recf.mjs).
const _recfSeasons = {902026: ('RECF Achieve 2026-2027: Pinnacle', 'RECF Achieve')};

/// The same for FIRST Tech Challenge (see scripts/find-ftc.mjs).
const _ftcSeasons = {702026: ('FIRST Tech Challenge 2026-2027: BioBuzz', 'FTC')};

/// Ranks the teams of another competition the way VEX's are ranked, from the events a script saved in
/// `<league>/<season>/`. They are never mixed: teams, matches and rankings stay in seasons of their own.
/// Returns the seasons that can be shown. Trouble here never holds up the VEX numbers.
Future<List<Map<String, Object?>>> _publishLeague(
  SolarApi api,
  Directory output,
  String league,
  Map<int, (String, String)> seasons,
) async {
  final shown = <Map<String, Object?>>[];
  for (final MapEntry(key: season, value: (name, program)) in seasons.entries) {
    try {
      if (await _publishLeagueSeason(api, output, league, season, program)) {
        shown.add({'id': season, 'name': name, 'programId': 0, 'programName': program});
      }
    } on Object catch (error) {
      stderr.writeln('$program was not published: $error');
      if (await File('${output.path}/ratings/$season/all.json').exists()) {
        shown.add({'id': season, 'name': name, 'programId': 0, 'programName': program});
      }
    }
  }
  return shown;
}

const _roundOrder = [
  MatchRound.practice,
  MatchRound.qualification,
  MatchRound.round32,
  MatchRound.round16,
  MatchRound.quarterfinals,
  MatchRound.semifinals,
  MatchRound.finals,
];

/// Eliminations are often posted without a time. They were played after everything that has one.
List<MatchSummary> _recfTimed(List<MatchSummary> matches, DateTime day) {
  final ordered = [...matches]..sort((a, b) {
    final round = _roundOrder.indexOf(a.round).compareTo(_roundOrder.indexOf(b.round));
    if (round != 0) return round;
    final instance = a.instance.compareTo(b.instance);
    return instance != 0 ? instance : a.matchNumber.compareTo(b.matchNumber);
  });
  var last = ordered.map((match) => match.started ?? match.scheduled).whereType<DateTime>().fold(
    day.add(const Duration(hours: 10)),
    (latest, at) => at.isAfter(latest) ? at : latest,
  );
  return [
    for (final match in ordered)
      if (match.started != null || match.scheduled != null || !match.hasPostedResult)
        match
      else
        MatchSummary.fromJson({
          ...match.toJson(),
          'started': (last = last.add(const Duration(minutes: 5))).toIso8601String(),
        }),
  ];
}

Future<bool> _publishLeagueSeason(
  SolarApi api,
  Directory output,
  String league,
  int season,
  String program,
) async {
  final folder = Directory('${output.path}/$league/$season');
  if (!await folder.exists()) return false;
  final pages = <Map<String, dynamic>>[];
  await for (final file in folder.list()) {
    if (file is! File || !RegExp(r'[A-Z]{3}\d{4}[A-Z0-9_-]+\.json$').hasMatch(file.path)) continue;
    pages.add(jsonDecode(await file.readAsString()) as Map<String, dynamic>);
  }
  if (pages.isEmpty) return false;
  pages.sort((a, b) => '${a['event']['start']}${a['event']['sku']}'.compareTo('${b['event']['start']}${b['event']['sku']}'));
  final events = [for (final page in pages) EventSummary.fromJson(page['event'] as Map<String, dynamic>)];

  final index = <(int, int, int), MatchSummary>{};
  final signals = <(int, int), Map<String, dynamic>>{};
  final awards = <int, List<String>>{};
  final teams = <String, Map<String, dynamic>>{};
  final homes = <String, Map<(String, String), int>>{};
  final entered = <String, List<String>>{};
  final known = <String, Map<String, String>>{};
  for (var i = 0; i < pages.length; i++) {
    final page = pages[i], event = events[i];
    void meet(Map row, {String? name, String? organization}) {
      final number = '${row['number']}';
      final team = teams.putIfAbsent(number, () => {'teamNumber': number, 'teamId': row['id'], 'program': program});
      if (name?.isNotEmpty == true) team['teamName'] = name;
      // "Achieve_12" is only the RECF's own code for a club without a name.
      if (organization?.isNotEmpty == true && !RegExp(r'^[A-Za-z]+_\d+$').hasMatch(organization!)) team['organization'] = organization;
      final skus = entered.putIfAbsent(number, () => []);
      if (skus.isEmpty || skus.last != event.sku) {
        skus.add(event.sku);
        final home = ('${page['region']}', event.location.country);
        homes.putIfAbsent(number, () => {}).update(home, (count) => count + 1, ifAbsent: () => 1);
      }
    }

    for (final row in (page['roster'] as List).cast<Map>()) {
      meet(row, name: '${row['teamName']}', organization: '${row['organization']}');
      // FTC says where a team is from.
      final home = (row['location'] as Map?) ?? const {};
      if ('${home['country'] ?? ''}'.isNotEmpty) {
        final region = '${home['region']}'.isEmpty ? '${home['country']}' : '${home['region']}';
        known['${row['number']}'] = {'eventRegion': region, 'region': region, 'country': '${home['country']}'};
      }
    }
    for (final division in (page['divisions'] as List).cast<Map<String, dynamic>>()) {
      final matches = _recfTimed([
        for (final match in (division['matches'] as List).cast<Map<String, dynamic>>()) MatchSummary.fromJson(match),
      ], event.end ?? event.start!);
      for (final match in matches) {
        index[(event.id, match.division.id, match.id)] = match;
        for (final team in match.alliances.expand((side) => side.teams)) {
          meet({'number': team.number, 'id': team.id});
        }
      }
      final metrics = solarDivisionMetrics(matches);
      final ratings = SolarMatchAnalysis(matches, now: DateTime.now(), openSkill: true).ratings;
      signals[(event.id, division['id'] as int)] = {
        'rows': [
          for (final entry in metrics.entries) {'id': entry.key, ...entry.value},
        ],
      };
      for (final row in (division['standings'] as List).cast<Map<String, dynamic>>()) {
        meet(row['team'] as Map);
        if (ratings[row['team']['id']] case final rating? when rating.matches > 0) row['skill'] = rating.toJson();
        for (final entry in (metrics[row['team']['id']] ?? const <String, double>{}).entries) {
          row[entry.key] = double.parse(entry.value.toStringAsFixed(2));
        }
      }
    }
    final runs = <String, Map<String, num>>{};
    for (final run in (page['skills'] as List).cast<Map>()) {
      meet(run['team'] as Map);
      runs.putIfAbsent('${run['team']['number']}', () => {})['${run['type']}'] = run['score'] as num;
    }
    for (final MapEntry(key: number, value: run) in runs.entries) {
      final driver = run['driver'] ?? 0, coding = run['programming'] ?? 0;
      final team = teams[number]!;
      team['maxDriverScore'] = math.max(driver, (team['maxDriverScore'] as num?) ?? 0);
      team['maxProgrammingScore'] = math.max(coding, (team['maxProgrammingScore'] as num?) ?? 0);
      if (driver + coding <= ((team['combinedScore'] as num?) ?? 0)) continue;
      team.addAll({
        'combinedScore': driver + coding,
        'driverScore': driver,
        'programmingScore': coding,
        'eventSku': event.sku,
        'eventStartDate': '${page['event']['start']}'.substring(0, 10),
      });
    }
    if ((page['awards'] as List).isNotEmpty) {
      awards[event.id] = [
        for (final award in (page['awards'] as List).cast<Map>()) ...(award['recipients'] as List).cast<String>(),
      ];
    }
    final file = File('${folder.path}/${event.sku}.json');
    final text = jsonEncode(page);
    if (await file.readAsString() != text) await file.writeAsString(text);
  }
  // The RECF shows a team's organization but not where it is: the area it goes to most stands in.
  for (final MapEntry(key: number, value: places) in homes.entries) {
    final (region, country) = places.entries.reduce((a, b) => b.value > a.value ? b : a).key;
    teams[number]!.addAll(
      known[number] ?? {'eventRegion': region, 'region': region.split(' - ').first, 'country': country},
    );
  }

  Future<void> keep(String key, Map<String, dynamic> value) =>
      _siteSnapshot(key, Duration.zero, () async => value, waitForRefresh: true);
  await keep('calendar-map-v1-$season', {'events': events.map((event) => event.toJson()).toList()});
  // One list: neither says which teams are in middle school.
  await keep('skills-v2-$season-high-school', {'rows': teams.values.toList()});
  await keep('skills-v2-$season-middle-school', {'rows': <Object>[]});
  _openSkillSeasonMatches[season] = index;
  _seasonDivisionSignals[season] = signals;
  _seasonAwards[season] = awards;
  _openSkillSeasonRefresh[season] = DateTime.now().add(const Duration(hours: 1));

  Future<void> write(String name, Object data) => _writePublic(output, name, data);

  final runs = [
    for (final team in teams.values)
      if ((team['combinedScore'] as num? ?? 0) > 0) team,
  ]..sort((a, b) {
    for (final key in ['combinedScore', 'programmingScore', 'maxProgrammingScore', 'maxDriverScore']) {
      final order = (b[key] as num).compareTo(a[key] as num);
      if (order != 0) return order;
    }
    return '${a['teamNumber']}'.compareTo('${b['teamNumber']}');
  });
  final (scored, _, ranked) = await _publishSeasonNumbers(api, output, season, events, index, {
    'High School': [
      for (var i = 0; i < runs.length; i++) {...runs[i], 'rank': i + 1},
    ],
  });
  await write('events/$season.json', [
    for (var i = 0; i < events.length; i++)
      {
        ...events[i].toJson(),
        // What the event page says, for the calendar's level filter and team counts.
        'grades': pages[i]['grades'],
        'kind': pages[i]['kind'],
      },
  ]);
  await write('$league/$season/webcasts.json', {
    for (final page in pages)
      if (page['webcasts'] case [final Object first, ...]) '${page['event']['sku']}': [first],
  });
  await write('$league/$season/teams.json', {
    'season': season,
    'teams': {
      for (final team in teams.values)
        team['teamNumber']: [
          team['teamName'] ?? '',
          team['organization'] ?? '',
          team['region'] ?? '',
          team['country'] ?? '',
          entered[team['teamNumber']],
        ],
    },
  });
  stdout.writeln('$program: $ranked teams ranked from $scored matches at ${events.length} events');
  return true;
}
