import 'dart:collection';
import 'dart:math' as math;

import 'package:solar_v6/solar_v6.dart';

/// What the season's results say as a whole, worked out from every scored match.
///
/// [rows] are a [SolarMatchAnalysis]'s rows: matches in time order. [board] is the 'All' leaderboard (rank, score and skill by team number).
/// [autoPoints] is each team's average Autonomous Points per qualification match, by team number.
///
/// Returns 'trends' (totals, spreads, weeks, records and one short row per event), 'teams' (one
/// short row per team), 'form' (what each team adds to a score now), 'progress' (the same after
/// each of its events), 'odds' (every match's chance beforehand) and 'matches' (every match in short), kept apart
/// because most pages need only some of them.
Map<String, Map<String, Object?>> solarTrends({
  required int season,
  required List<EventSummary> events,
  required Iterable<Map<String, Object?>> rows,
  required List<Map> board,
  Map<String, double> autoPoints = const {},
  required DateTime now,
}) {
  final standing = {
    for (final row in board)
      if (row['teamNumber'] case final String number)
        number.toUpperCase(): (
          rank: (row['rank'] as num?)?.toInt() ?? 1 << 30,
          score: (row['score'] as num?)?.toDouble(),
          rating: ((row['skill'] as Map?)?['rating'] as num?)?.toDouble(),
        ),
  };
  // How strong each team is over the whole season (bin/solar_strength.dart), for matches to come.
  final strengths = {
    for (final row in board)
      if ((row['teamNumber'], row['strength']) case (final String number, final num strength))
        number.toUpperCase(): strength.toDouble(),
  };
  final byId = {for (final event in events) event.id: event};
  final matches = <_Played>[
    for (final row in rows)
      if (row['completed'] == true) ?_Played.from(row, byId),
  ];
  // In the order they were played, each match gets its chance before its result is learned from.
  final form = SolarForm(sure: SolarForm.sureOf(season));
  // What each team added after each of its events, in the order it finished them.
  final progress = <String, Map<int, (int, double)>>{};
  // Days since 1970, with the usual score at the end of each.
  final days = <int, double>{};
  for (final match in [...matches]..sort((a, b) {
    final order = a.at.compareTo(b.at);
    return order != 0 ? order : a.id.compareTo(b.id);
  })) {
    match.redChance = form.play(match.at, match.red, match.blue, match.redScore, match.blueScore);
    final day = match.at.millisecondsSinceEpoch ~/ Duration.millisecondsPerDay;
    days[day] = form._usual;
    for (final team in [...match.red, ...match.blue]) {
      final value = form.valueOf(team);
      if (value == null) continue;
      progress.putIfAbsent(team, () => {})
        ..remove(match.event.id)
        ..[match.event.id] = (day, value);
    }
  }

  final winning = <int>[], losing = <int>[], scores = <int>[];
  final qualScores = <int>[], margins = <int>[], qualMargins = <int>[];
  final weeks = <String, List<_Played>>{};
  final rounds = <String, List<_Played>>{};
  final perEvent = <int, List<_Played>>{};
  final teams = <String, _TeamSeason>{};
  final calibration = List.generate(9, (_) => [0, 0]);
  final progression = <Map<String, Object?>>[];
  final duos = <String, _Duo>{};
  var red = 0, blue = 0, ties = 0, redPoints = 0, bluePoints = 0;
  var close = 0, blowouts = 0, shutouts = 0, decided = 0, favorites = 0;
  var record = -1;

  for (final match in matches) {
    redPoints += match.redScore;
    bluePoints += match.blueScore;
    if (match.redScore > match.blueScore) {
      red++;
    } else if (match.blueScore > match.redScore) {
      blue++;
    } else {
      ties++;
    }
    scores.addAll([match.redScore, match.blueScore]);
    margins.add(match.margin);
    if (match.margin <= 10) close++;
    if (match.margin >= 100) blowouts++;
    if (match.low == 0) shutouts++;
    if (match.margin > 0) {
      winning.add(match.high);
      losing.add(match.low);
    }
    if (match.round == 'qualification') {
      qualScores.addAll([match.redScore, match.blueScore]);
      qualMargins.add(match.margin);
    }
    if (match.favoriteWon case final bool won) {
      decided++;
      if (won) favorites++;
      final bucket = ((match.favorite! - .5) * 20).floor().clamp(0, 8);
      calibration[bucket][0]++;
      if (won) calibration[bucket][1]++;
    }
    if (match.high > record) {
      record = match.high;
      progression.add(match.toJson());
    }
    weeks.putIfAbsent(_weekOf(match.at), () => []).add(match);
    rounds.putIfAbsent(match.round, () => []).add(match);
    perEvent.putIfAbsent(match.event.id, () => []).add(match);
    for (final isRed in const [true, false]) {
      final own = isRed ? match.red : match.blue;
      final other = isRed ? match.blue : match.red;
      final chance = match.redChance == null
          ? null
          : isRed
          ? match.redChance!
          : 1 - match.redChance!;
      final opponents = [for (final team in other) ?standing[team]?.rating];
      final facedTop = other.any((team) => (standing[team]?.rank ?? 101) <= 100);
      if (own.length == 2 && !own.contains('MISSING')) {
        duos
            .putIfAbsent(([...own]..sort()).join(' '), _Duo.new)
            .add(isRed ? match.redScore : match.blueScore, isRed ? match.blueScore : match.redScore);
      }
      for (final team in own) {
        if (team == 'MISSING') continue;
        teams
            .putIfAbsent(team, _TeamSeason.new)
            .add(
              match,
              scored: isRed ? match.redScore : match.blueScore,
              conceded: isRed ? match.blueScore : match.redScore,
              chance: chance,
              opponents: opponents,
              partners: [
                for (final mate in own)
                  if (mate != team) ?standing[mate]?.rating,
              ],
              facedTop: facedTop,
            );
      }
    }
  }

  final eventRows = <String, List<Object?>>{};
  for (final entry in perEvent.entries) {
    final played = entry.value;
    final event = played.first.event;
    if (event.sku.isEmpty) continue;
    final attending = {
      for (final match in played) ...[...match.red, ...match.blue],
    };
    final strengths = [for (final team in attending) ?standing[team]?.score];
    final eventScores = [
      for (final match in played) ...[match.redScore, match.blueScore],
    ]..sort();
    final forecast = played.where((match) => match.favoriteWon != null);
    final finished = event.end != null && _dayAfter(event.end!).isBefore(now);
    final champions = finished ? _champions(played) : const <String>[];
    for (final team in champions) {
      teams[team]?.titles++;
    }
    eventRows[event.sku] = [
      attending.length,
      played.length,
      _round(_mean(eventScores)),
      _quantile(eventScores, .5),
      eventScores.last,
      _round(_mean([for (final match in played) match.margin])),
      _round(100 * played.where((match) => match.margin <= 10).length / played.length),
      // Known for too few of the teams, an average says nothing about the event.
      strengths.length < .6 * attending.length ? null : _round(_mean(strengths)),
      forecast.length < 10
          ? null
          : _round(
              100 * forecast.where((match) => match.favoriteWon!).length / forecast.length,
            ),
      champions.join(' '),
      attending.where((team) => (standing[team]?.rank ?? 101) <= 100).length,
    ];
  }

  for (final list in [winning, losing, scores, qualScores, margins, qualMargins]) {
    list.sort();
  }
  Map<String, Object?> spread(List<int> values) => {
    for (final share in const [10, 25, 50, 75, 90, 99])
      '$share': _quantile(values, share / 100),
  };
  List<Map<String, Object?>> best(num Function(_Played) by, [bool Function(_Played)? only]) =>
      (matches.where(only ?? (_) => true).toList()..sort((a, b) {
            final order = by(b).compareTo(by(a)), margin = b.margin.compareTo(a.margin);
            return order != 0 ? order : margin != 0 ? margin : a.at.compareTo(b.at);
          }))
          .take(25)
          .map((match) => match.toJson())
          .toList();
  final streaks = [
    for (final entry in teams.entries)
      if (entry.value.bestStreak >= 8) (entry.key, entry.value),
  ]..sort((a, b) {
      final order = b.$2.bestStreak.compareTo(a.$2.bestStreak);
      return order != 0 ? order : a.$1.compareTo(b.$1);
    });

  return {
    'trends': {
      'season': season,
      'through': matches.isEmpty ? null : matches.last.at.toUtc().toIso8601String(),
      'totals': {
        'matches': matches.length,
        'qualifications': qualMargins.length,
        'eliminations': matches.length - qualMargins.length,
        'events': perEvent.length,
        'teams': teams.length,
        'red': red,
        'blue': blue,
        'ties': ties,
        if (matches.isNotEmpty) ...{
          'average': _round(_mean(scores)),
          'redAverage': _round(redPoints / matches.length),
          'blueAverage': _round(bluePoints / matches.length),
          'median': _quantile(scores, .5),
          'winningMedian': _quantile(winning, .5),
          'losingMedian': _quantile(losing, .5),
          'marginMedian': _quantile(margins, .5),
        },
        'close': close,
        'blowouts': blowouts,
        'shutouts': shutouts,
        'forecast': decided,
        'favorites': favorites,
      },
      'spread': {'score': spread(qualScores), 'margin': spread(qualMargins)},
      'histogram': {
        'step': 10,
        'winning': _histogram(winning, 10),
        'losing': _histogram(losing, 10),
        'margin': _histogram(margins, 10),
      },
      'weeks': [
        for (final week in weeks.keys.toList()..sort())
          () {
            final played = weeks[week]!;
            final points = [
              for (final match in played) ...[match.redScore, match.blueScore],
            ]..sort();
            return {
              'week': week,
              'matches': played.length,
              'events': played.map((match) => match.event.id).toSet().length,
              'average': _round(_mean(points)),
              'median': _quantile(points, .5),
              'p90': _quantile(points, .9),
              'high': points.last,
            };
          }(),
      ],
      'rounds': [
        for (final round in const [
          'qualification', 'round32', 'round16', 'quarterfinals', 'semifinals', 'finals',
        ])
          if (rounds[round] case final List<_Played> played)
            () {
              final forecast = played.where((match) => match.favoriteWon != null);
              return {
                'round': round,
                'matches': played.length,
                'average': _round(_mean([
                  for (final match in played) ...[match.redScore, match.blueScore],
                ])),
                'winning': _round(_mean([for (final match in played) match.high])),
                'margin': _round(_mean([for (final match in played) match.margin])),
                'red': played.where((match) => match.redScore > match.blueScore).length,
                'blue': played.where((match) => match.blueScore > match.redScore).length,
                'forecast': forecast.length,
                'favorites': forecast.where((match) => match.favoriteWon!).length,
              };
            }(),
      ],
      'calibration': [
        for (var i = 0; i < 9; i++)
          {'from': 50 + 5 * i, 'matches': calibration[i][0], 'won': calibration[i][1]},
      ],
      'records': {
        'high': best((match) => match.high),
        'combined': best((match) => match.redScore + match.blueScore),
        'margin': best((match) => match.margin),
        'losing': best((match) => match.low, (match) => match.margin > 0),
        'upsets': best(
          (match) => match.favorite ?? 0,
          (match) => match.favoriteWon == false,
        ),
        'streaks': [
          for (final (team, season) in streaks.take(25))
            {
              'team': team,
              'wins': season.bestStreak,
              'from': season.bestFrom!.toUtc().toIso8601String(),
              'to': season.bestTo!.toUtc().toIso8601String(),
              'active': season.streak == season.bestStreak,
            },
        ],
        // Pairs that have played together most successfully: wins above an even record, then points.
        'duos': [
          for (final entry
              in (duos.entries.where((duo) => duo.value.matches >= 5).toList()..sort((a, b) {
                    final order = (b.value.wins - b.value.losses).compareTo(
                      a.value.wins - a.value.losses,
                    );
                    if (order != 0) return order;
                    final points = b.value.average.compareTo(a.value.average);
                    return points != 0 ? points : a.key.compareTo(b.key);
                  }))
                  .take(25))
            {
              'teams': entry.key.split(' '),
              'wins': entry.value.wins,
              'losses': entry.value.losses,
              'ties': entry.value.matches - entry.value.wins - entry.value.losses,
              'average': _round(entry.value.average),
              'high': entry.value.high,
            },
        ],
        'progression': progression,
      },
      'eventColumns': const [
        'teams', 'matches', 'average', 'median', 'high', 'margin', 'close', 'strength',
        'favorites', 'champions', 'top100',
      ],
      'events': eventRows,
    },
    'teams': {
      'season': season,
      'through': matches.isEmpty ? null : matches.last.at.toUtc().toIso8601String(),
      'columns': _TeamSeason.columns,
      'teams': {
        for (final team in teams.keys.toList()..sort())
          team: teams[team]!.toList(autoPoints[team]),
      },
    },
    'form': {'season': season, ...form.toJson(strengths)},
    'odds': {'season': season, 'red': _packedOdds(matches)},
    'matches': {'season': season, ..._packedMatches(matches)},
    'progress': () {
      // Teams as event index, day index, value in thousandths, event index, …
      final events = {for (final path in progress.values) ...path.keys}.toList()..sort();
      final eventAt = {for (final (at, id) in events.indexed) id: at};
      final dayAt = {for (final (at, day) in days.keys.indexed) day: at};
      return <String, Object?>{
        'season': season,
        'events': events,
        'days': [for (final entry in days.entries) [entry.key, _round(entry.value)]],
        'teams': {
          for (final team in progress.keys.toList()..sort())
            team: [
              for (final MapEntry(key: event, value: (day, value)) in progress[team]!.entries) ...[
                eventAt[event]!,
                dayAt[day]!,
                (value * 1000).round(),
              ],
            ],
        },
      };
    }(),
  };
}

/// Every match in short, by event: name ('Q12' for a qualifier), the teams of each side as places in
/// 'teams', the score, red's chance in percent (null when nobody could tell), then its number and the
/// second it started, both counted from the match before it (null when no start was posted), and its
/// division when that is not the first.
Map<String, Object?> _packedMatches(List<_Played> matches) {
  final teams = <String, int>{}, events = <String, List<Object?>>{};
  final last = <String, (int, int)>{};
  int place(String team) => teams.putIfAbsent(team, () => teams.length);
  for (final match in matches) {
    if (match.event.sku.isEmpty) continue;
    final (id, second) = last[match.event.sku] ?? (0, 0);
    final started = match.started == null ? null : match.started!.millisecondsSinceEpoch ~/ 1000;
    last[match.event.sku] = (match.id, started ?? second);
    events.putIfAbsent(match.event.sku, () => []).add([
      match.name.replaceFirst(RegExp(r'^Qualifier #?'), 'Q'),
      [for (final team in match.red) place(team)],
      [for (final team in match.blue) place(team)],
      match.redScore,
      match.blueScore,
      match.redChance == null ? null : (100 * match.redChance!).round(),
      match.id - id,
      started == null ? null : started - second,
      if (match.division != 1) match.division,
    ]);
  }
  return {'teams': teams.keys.toList(), 'events': events};
}

class _Played {
  _Played._(this.id, this.event, this.name, this.round, this.division, this.at, this.started, this.red,
      this.blue, this.redScore, this.blueScore, this.redOut, this.blueOut);

  static _Played? from(Map<String, Object?> row, Map<int, EventSummary> events) {
    final match = MatchSummary.fromJson(row);
    final at = match.started ?? match.scheduled;
    final event = events[match.event.id];
    if (at == null || event == null || match.alliances.length != 2) return null;
    MatchAlliance? side(String color) => match.alliances
        .where((alliance) => alliance.color.toLowerCase() == color)
        .firstOrNull;
    final red = side('red'), blue = side('blue');
    if (red == null || blue == null) return null;
    List<String> numbers(MatchAlliance alliance) => [
      for (final team in alliance.teams)
        if (team.number.isNotEmpty) team.number.toUpperCase(),
    ];
    bool out(MatchAlliance alliance) =>
        alliance.teams.isNotEmpty &&
        alliance.teams.every((team) => alliance.disqualifiedTeamIds.contains(team.id));
    return _Played._(match.id, event, match.name, match.round.label, match.division.id, at,
        match.started, numbers(red), numbers(blue), red.score, blue.score, out(red), out(blue));
  }

  final int id;
  final EventSummary event;
  final String name;
  final String round;
  final int division;
  final DateTime at;
  final DateTime? started;
  final List<String> red;
  final List<String> blue;
  final int redScore;
  final int blueScore;

  /// Whether every team of the side was disqualified, which loses a playoff match whatever the score.
  final bool redOut, blueOut;

  /// Red's chance of winning before the match (see [SolarForm]), when any of its teams had played.
  double? redChance;

  int get high => math.max(redScore, blueScore);
  int get low => math.min(redScore, blueScore);
  int get margin => high - low;
  double? get favorite => redChance == null ? null : math.max(redChance!, 1 - redChance!);

  /// Whether the favored side won. Null for ties, even odds and matches nobody could forecast.
  bool? get favoriteWon => redChance == null || redChance == .5 || margin == 0
      ? null
      : (redChance! > .5) == (redScore > blueScore);

  Map<String, Object?> toJson() => {
    'sku': event.sku,
    'event': event.name,
    'match': name,
    'at': at.toUtc().toIso8601String(),
    'red': red,
    'blue': blue,
    'score': [redScore, blueScore],
    if (redChance != null) 'redChance': double.parse(redChance!.toStringAsFixed(3)),
  };
}

class _Duo {
  var matches = 0, wins = 0, losses = 0, high = 0, _points = 0;
  double get average => _points / matches;

  void add(int scored, int conceded) {
    matches++;
    _points += scored;
    high = math.max(high, scored);
    if (scored > conceded) wins++;
    if (scored < conceded) losses++;
  }
}

class _TeamSeason {
  static const columns = [
    'high', 'median', 'spread', 'qualWins', 'qualLosses', 'elimWins', 'elimLosses', 'bestStreak',
    'streak', 'closeWins', 'closeLosses', 'topWins', 'topLosses', 'opponents', 'partners',
    'expected', 'forecast', 'titles', 'autoPoints', 'last', 'recentWins', 'recentLosses',
    'recentEdge',
  ];

  /// The last [_recent] matches: +1 won, -1 lost, 0 tied, with the chance forecast beforehand.
  static const _recent = 10;
  final _form = <(int, double?)>[];

  final _scores = <int>[];
  final _opponents = <double>[];
  final _partners = <double>[];
  var _qualWins = 0, _qualLosses = 0, _elimWins = 0, _elimLosses = 0;
  var _closeWins = 0, _closeLosses = 0, _topWins = 0, _topLosses = 0;
  var _forecastWins = 0, _expected = 0.0, _forecast = 0;
  var titles = 0, streak = 0, bestStreak = 0;
  DateTime? _from, bestFrom, bestTo, _last;

  void add(
    _Played match, {
    required int scored,
    required int conceded,
    required double? chance,
    required List<double> opponents,
    required List<double> partners,
    required bool facedTop,
  }) {
    _scores.add(scored);
    _opponents.addAll(opponents);
    _partners.addAll(partners);
    _last = match.at;
    final won = scored > conceded, lost = scored < conceded;
    _form.add((won ? 1 : lost ? -1 : 0, chance));
    if (_form.length > _recent) _form.removeAt(0);
    if (match.round == 'qualification') {
      if (won) _qualWins++;
      if (lost) _qualLosses++;
    } else {
      if (won) _elimWins++;
      if (lost) _elimLosses++;
    }
    if (match.margin <= 10) {
      if (won) _closeWins++;
      if (lost) _closeLosses++;
    }
    if (facedTop) {
      if (won) _topWins++;
      if (lost) _topLosses++;
    }
    if (chance != null && match.margin > 0) {
      _forecast++;
      _expected += chance;
      if (won) _forecastWins++;
    }
    if (!won) {
      streak = 0;
      return;
    }
    if (streak++ == 0) _from = match.at;
    if (streak > bestStreak) {
      bestStreak = streak;
      bestFrom = _from;
      bestTo = match.at;
    }
  }

  List<Object?> toList(double? autoPoints) {
    final sorted = [..._scores]..sort();
    final mean = _mean(_scores);
    final variance = _scores.length < 2
        ? null
        : _scores.fold<double>(0, (sum, value) => sum + (value - mean) * (value - mean)) /
              (_scores.length - 1);
    // Recent wins minus the wins forecast for those same matches, once there are enough of them.
    final judged = [for (final (result, chance) in _form) if (chance != null && result != 0) (result, chance)];
    final edge = judged.fold<double>(0, (sum, game) => sum + (game.$1 > 0 ? 1 : 0) - game.$2);
    return [
      sorted.last,
      _quantile(sorted, .5),
      variance == null ? null : _round(math.sqrt(variance)),
      _qualWins, _qualLosses, _elimWins, _elimLosses, bestStreak, streak, //
      _closeWins, _closeLosses, _topWins, _topLosses,
      _opponents.isEmpty ? null : _round(_mean(_opponents)),
      _partners.isEmpty ? null : _round(_mean(_partners)),
      // Wins the forecasts expected, then the wins the team got in those same matches.
      _round(_expected), _forecast == 0 ? null : _forecastWins,
      titles,
      autoPoints == null ? null : _round(autoPoints),
      _last!.toUtc().toIso8601String().substring(0, 10),
      _form.where((game) => game.$1 > 0).length,
      _form.where((game) => game.$1 < 0).length,
      judged.length < 8 ? null : _round(edge),
    ];
  }
}

/// The alliance that won the finals: those of the event's FINAL division (100) when it has one. Division winners
/// may meet in several (100 and 101, then 102); the last one decides.
/// An event whose divisions each ran their own finals has no single champion.
List<String> _champions(List<_Played> played) {
  final finals = played.where((match) => match.round == 'finals').toList();
  final divisions = finals.map((match) => match.division).toSet();
  final last = divisions.fold(0, math.max);
  final division = last >= 100 ? last : divisions.singleOrNull;
  if (division == null) return const [];
  final wins = <String, int>{};
  String key(List<String> teams) => ([...teams]..sort()).join(' ');
  if (played.any((match) => match.name.startsWith('Playoff'))) return _doubleEliminationChampions(played, key);
  for (final match in finals.where((match) => match.division == division)) {
    if (match.margin == 0) continue;
    final winner = key(match.redScore > match.blueScore ? match.red : match.blue);
    // A final posted without its team numbers cannot name a champion.
    if (winner.isEmpty) continue;
    wins[winner] = (wins[winner] ?? 0) + 1;
  }
  if (wins.isEmpty) return const [];
  final most = wins.values.reduce(math.max);
  final leaders = [for (final entry in wins.entries) if (entry.value == most) entry.key];
  return leaders.length == 1 ? leaders.single.split(' ') : const [];
}

/// FTC's playoffs are double elimination: an alliance is out after its second loss, so the final may
/// need a second match and its wins alone do not tell who won.
List<String> _doubleEliminationChampions(List<_Played> played, String Function(List<String>) key) {
  final losses = <String, int>{}, finalists = <String>{};
  for (final match in played.where((match) => match.round == 'semifinals' || match.round == 'finals')) {
    final red = key(match.red), blue = key(match.blue);
    if (red.isEmpty || blue.isEmpty) return const [];
    if (match.round == 'finals') finalists.addAll([red, blue]);
    final uneven = match.redOut != match.blueOut;
    if (match.margin == 0 && !uneven) continue;
    final loser = (uneven ? match.blueOut : match.redScore > match.blueScore) ? blue : red;
    losses[loser] = (losses[loser] ?? 0) + 1;
  }
  final left = finalists.where((alliance) => (losses[alliance] ?? 0) < 2).toList();
  return left.length == 1 ? left.single.split(' ') : const [];
}

DateTime _dayAfter(DateTime day) => day.add(const Duration(days: 1));

/// The Monday that starts the match's week, in UTC.
String _weekOf(DateTime at) {
  final day = at.toUtc();
  return DateTime.utc(day.year, day.month, day.day - (day.weekday - 1))
      .toIso8601String()
      .substring(0, 10);
}

double _mean(List<num> values) =>
    values.isEmpty ? 0 : values.fold<double>(0, (sum, value) => sum + value) / values.length;

double _round(double value) => (value * 10).round() / 10;

/// The value a [share] of the way through [sorted], between neighbours when it falls between them.
num? _quantile(List<int> sorted, double share) {
  if (sorted.isEmpty) return null;
  final at = share * (sorted.length - 1);
  final low = at.floor();
  if (low == at) return sorted[low];
  return _round(sorted[low] + (sorted[low + 1] - sorted[low]) * (at - low));
}

List<int> _histogram(List<int> sorted, int step) {
  if (sorted.isEmpty) return const [];
  final counts = List.filled(sorted.last ~/ step + 1, 0);
  for (final value in sorted) {
    counts[value ~/ step]++;
  }
  return counts;
}

/// How much each team adds to its alliance's score, learned match by match, and the chances that
/// gives. `site/stats.js` has the same steps, for matches played since this ran; keep them equal.
///
/// Everything is a share of the season's usual alliance score, so scores that climb during a season
/// do not matter. Each team has a value and how unsure it still is; a result moves the unsure teams
/// most. What a team allows was tried too and did not help. The numbers were fitted on the 14,729
/// matches before Nov 14, 2026. On the 18,150 after it the favorite won 72% of the time (62% with
/// OpenSkill), and every step from 50% to 90% came true within 3 points.
class SolarForm {
  SolarForm({this.sure = 1});

  /// How much surer a lead makes the chance than in VEX. Without it FTC's favorites won far more often
  /// than predicted. 1.5 fitted the 8,420 matches before Dec 1, 2026 best, and on the 9,064 after it
  /// every step came true within 3 points.
  final double sure;
  static double sureOf(int season) => season ~/ 10000 == 70 ? 1.5 : 1;

  static const _start = -.21, _unsure = .1, _aging = .14 / 30, _noise = .35, _base = .75;
  static const _limit = 1.3, _steep = 3.06, _most = .95;

  final _teams = <String, _Form>{};
  // Average alliance score of each match in the last four weeks, and of the season.
  final _recent = Queue<(DateTime, double)>();
  double _recentSum = 0, _seasonSum = 0;
  int _seasonCount = 0;

  double get _usual => _recent.length > 200
      ? _recentSum / _recent.length
      : _seasonCount > 0
      ? _seasonSum / _seasonCount
      : 40;

  /// Red's chance before this match, then learns from its score. Null when none of the teams had
  /// played before, or a side is not two teams.
  double? play(DateTime at, List<String> red, List<String> blue, int redScore, int blueScore) {
    while (_recent.isNotEmpty && at.difference(_recent.first.$1) > const Duration(days: 28)) {
      _recentSum -= _recent.removeFirst().$2;
    }
    double? chance;
    if (red.length == 2 && blue.length == 2) {
      final known = [...red, ...blue].any(_teams.containsKey);
      List<_Form> forms(List<String> side) => [
        for (final team in side) _teams.putIfAbsent(team, () => _Form(_start, _unsure, at))..age(at),
      ];
      final own = forms(red), other = forms(blue);
      final lead = _value(own) - _value(other);
      if (known) {
        final x = _steep * sure * lead / math.sqrt(1 + _doubt(own) + _doubt(other));
        chance = (1 / (1 + math.exp(-x))).clamp(1 - _most, _most);
      }
      final usual = _usual;
      for (final (side, score) in [(own, redScore), (other, blueScore)]) {
        final miss = (score / usual - _base - _value(side)).clamp(-_limit, _limit);
        final spread = _doubt(side) + _noise;
        for (final team in side) {
          final share = team.doubt / spread;
          team.value += share * miss;
          team.doubt *= 1 - share;
        }
      }
    }
    final average = (redScore + blueScore) / 2;
    _recent.add((at, average));
    _recentSum += average;
    _seasonSum += average;
    _seasonCount++;
    return chance;
  }

  double? valueOf(String team) => _teams[team]?.value;

  static double _value(List<_Form> side) => side.fold(0, (sum, team) => sum + team.value);
  static double _doubt(List<_Form> side) => side.fold(0, (sum, team) => sum + team.doubt);

  /// Team → its value and doubt in thousandths, the hour it last played (since 1970), and its
  /// strength in thousandths when [strengths] has it.
  Map<String, Object?> toJson([Map<String, double> strengths = const {}]) => {
    'usual': _round(_usual),
    if (sure != 1) 'sure': sure,
    'teams': {
      for (final team in _teams.keys.toList()..sort())
        team: [
          (_teams[team]!.value * 1000).round(),
          (_teams[team]!.doubt * 1000).round(),
          _teams[team]!.at.millisecondsSinceEpoch ~/ Duration.millisecondsPerHour,
          if (strengths[team] case final strength?) (strength * 1000).round(),
        ],
    },
  };
}

class _Form {
  _Form(this.value, this.doubt, this.at);
  double value, doubt;
  DateTime at;

  /// Robots change between events, so a team is less sure again after a break.
  void age(DateTime now) {
    final days = now.difference(at).inMilliseconds / Duration.millisecondsPerDay;
    if (days > 1) {
      doubt = math.min(SolarForm._unsure, doubt + SolarForm._aging * math.min(days, 60));
    }
    at = now;
  }
}

/// Match id and red's chance in percent (0 when nobody could tell), one after the other. Ids are
/// steps from the one before.
List<int> _packedOdds(List<_Played> matches) {
  var last = 0;
  return [
    for (final match in [...matches]..sort((a, b) => a.id.compareTo(b.id))) ...[
      () {
        final step = match.id - last;
        last = match.id;
        return step;
      }(),
      ((match.redChance ?? 0) * 100).round(),
    ],
  ];
}

const _boardFields = [
  'teamNumber', 'rank', 'teamId', 'teamName', 'organization', 'city', 'region', 'country', //
  'eventRegion', 'combinedScore', 'programmingScore', 'driverScore', 'score', 'eventsPlayed',
  'averagePoints', 'averageConceded', 'scoredMatches', 'opr', 'dpr', 'ccwm', 'awardCount',
];
const _skillFields = ['mean', 'uncertainty', 'rating', 'wins', 'losses', 'draws', 'matches'];
const _rankFields = [
  'openskill', 'teamwork', 'programming', 'autonomous', 'driving', 'skills', 'awards', //
];

/// The leaderboard [board] as the website reads it: field names once, then one list per team, with
/// numbers to three decimals. Less than half the download of the full file, which the apps use.
Map<String, Object?> solarCompactBoard(Map<String, Object?> board) {
  Object? short(Object? value) =>
      value is double ? double.parse(value.toStringAsFixed(3)) : value;
  return {
    for (final entry in board.entries)
      if (entry.key != 'rows') entry.key: entry.value,
    'columns': _boardFields,
    'skill': _skillFields,
    'componentRanks': _rankFields,
    'rows': [
      for (final row in board['rows']! as List)
        [
          for (final field in _boardFields) short((row as Map)[field]),
          for (final field in _skillFields) short((row as Map)['skill']?[field]),
          for (final field in _rankFields) short((row as Map)['componentRanks']?[field]),
        ],
    ],
  };
}
