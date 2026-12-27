import 'dart:math' as math;
import 'dart:typed_data';

/// One scored match, as [solarStrengths] reads it. Teams are their ids.
typedef StrengthMatch = ({
  DateTime at,
  int event,
  bool elimination,
  List<int> red,
  List<int> blue,
  int redScore,
  int blueScore,
});

/// How strong every team is, from the whole season at once.
///
/// OpenSkill reads matches in order: a win counts by what the opponents were worth on that day, and a
/// team that only meets its neighbours keeps climbing on them. This keeps OpenSkill's idea of a match
/// (partners' strengths add up, the stronger side wins more often) but finds the strengths that explain
/// all of the season's matches together. So opponents count as what they turned out to be, and an area
/// is only as strong as its teams did when they met others. On top of that:
///
/// - how much a match was won by counts as much as who won it;
/// - matches fade over time, half in 45 days;
/// - eliminations and Signature events count double. This is a choice: it neither helped nor hurt;
/// - a team with few matches starts from what its area, its Skills scores and its own scoring suggest.
///
/// Settings were chosen on Oct 10 to Nov 20, 2026. In the month after, the side it favored won 68% of
/// the matches (66% for the ranking before it), and 73% (67%) between teams of different areas.
class SolarStrength {
  const SolarStrength(this.value, this.doubt);

  /// In log-odds: a team at +1 with an average partner beats an average alliance 73% of the time.
  final double value;
  final double doubt;

  /// What the ranking goes by: half of the doubt is held against a team.
  double get cautious => value - .5 * doubt;
}

/// The Solar score, 0 to 100: how often a team would beat the season's middle team if both had an
/// equally good partner. 1.78 turns strengths into winning chances (fitted with the settings below).
Map<int, double> solarScores(Map<int, SolarStrength> strengths) {
  if (strengths.isEmpty) return const {};
  final sorted = [for (final strength in strengths.values) strength.cautious]..sort();
  final middle = (sorted[(sorted.length - 1) ~/ 2] + sorted[sorted.length ~/ 2]) / 2;
  return {
    for (final MapEntry(key: id, value: strength) in strengths.entries)
      id: 100 * _chance(1.78 * (strength.cautious - middle)),
  };
}

const _halfLife = 45.0, _marginShare = .5, _marginSteep = 1.5;
const _teamSpread = .4, _areaSpread = .2, _skillsPull = .1, _scorePull = .2, _scoreRidge = 3.0;

Map<int, SolarStrength> solarStrengths(
  Iterable<StrengthMatch> matches, {
  required DateTime now,
  required Set<int> bigEvents,

  /// Where each team plays, for teams that are known. Best Skills total by team.
  Map<int, String> areas = const {},
  Map<int, double> skills = const {},
}) {
  final played = [
    for (final match in matches)
      if (match.red.length == 2 &&
          match.blue.length == 2 &&
          {...match.red, ...match.blue}.length == 4 &&
          math.min(match.redScore, match.blueScore) >= 0 &&
          match.redScore + match.blueScore > 0 &&
          !match.at.isAfter(now))
        match,
  ]..sort((a, b) => a.at.compareTo(b.at));
  if (played.isEmpty) return const {};
  final ids = <int, int>{};
  final n = played.length;
  final who = Int32List(4 * n);
  for (var i = 0; i < n; i++) {
    final sides = [...played[i].red, ...played[i].blue];
    for (var k = 0; k < 4; k++) {
      who[4 * i + k] = ids.putIfAbsent(sides[k], () => ids.length);
    }
  }
  final teams = ids.length;
  final names = <String, int>{};
  final area = Int32List(teams);
  ids.forEach((id, i) => area[i] = names.putIfAbsent(areas[id] ?? '', () => names.length));

  // Each match: how much it counts, how red did (0 to 1), and both scores against the usual one.
  final weight = Float64List(n), result = Float64List(n);
  final redShare = Float64List(n), blueShare = Float64List(n);
  var from = 0;
  var recent = 0.0, season = 0.0;
  for (var i = 0; i < n; i++) {
    final match = played[i];
    while (match.at.difference(played[from].at) > const Duration(days: 28)) {
      recent -= (played[from].redScore + played[from].blueScore) / 2;
      from++;
    }
    final usual = i - from > 200 ? recent / (i - from) : i > 50 ? season / i : 40.0;
    final average = (match.redScore + match.blueScore) / 2;
    recent += average;
    season += average;
    final days = now.difference(match.at).inSeconds / Duration.secondsPerDay;
    weight[i] =
        math.pow(.5, days / _halfLife) *
        (match.elimination ? 2.0 : 1.0) *
        (bigEvents.contains(match.event) ? 2.0 : 1.0);
    final won = match.redScore > match.blueScore ? 1.0 : match.redScore < match.blueScore ? 0.0 : .5;
    final margin = (match.redScore - match.blueScore) / usual;
    result[i] = (1 - _marginShare) * won + _marginShare * _chance(_marginSteep * margin);
    redShare[i] = math.min(match.redScore / usual, 3) - 1;
    blueShare[i] = math.min(match.blueScore / usual, 3) - 1;
  }

  // How much each team adds to its alliance's score.
  final target = Float64List(teams);
  for (var i = 0; i < n; i++) {
    for (var k = 0; k < 4; k++) {
      target[who[4 * i + k]] += weight[i] * (k < 2 ? redShare[i] : blueShare[i]);
    }
  }
  final adds = _solve(target, (x, out) {
    for (var t = 0; t < teams; t++) {
      out[t] = _scoreRidge * x[t];
    }
    for (var i = 0; i < 2 * n; i++) {
      final a = who[2 * i], b = who[2 * i + 1];
      final pull = weight[i >> 1] * (x[a] + x[b]);
      out[a] += pull;
      out[b] += pull;
    }
  }, 1e-6);

  // Where a team starts before its own results are looked at.
  final known = <int, double>{
    for (final entry in skills.entries)
      if (ids[entry.key] case final int team) team: math.sqrt(math.max(0, entry.value)),
  };
  final mean = known.isEmpty ? 0.0 : known.values.reduce((a, b) => a + b) / known.length;
  final spread = known.isEmpty
      ? 1.0
      : math.sqrt(known.values.fold(0.0, (sum, x) => sum + (x - mean) * (x - mean)) / known.length) + 1e-9;
  final start = Float64List(teams);
  for (var t = 0; t < teams; t++) {
    start[t] = _scorePull * adds[t] / .25 + (known.containsKey(t) ? _skillsPull * (known[t]! - mean) / spread : 0);
  }

  // The most likely strengths (one per team, one per area), by Newton's method.
  final size = teams + names.length;
  final own = Float64List(size), base = Float64List(n), curve = Float64List(n);
  double lead(Float64List x, int i) {
    var sum = 0.0;
    for (var k = 0; k < 4; k++) {
      final team = who[4 * i + k];
      final value = x[team] + x[teams + area[team]];
      sum += k < 2 ? value : -value;
    }
    return sum;
  }

  for (var i = 0; i < n; i++) {
    base[i] = start[who[4 * i]] + start[who[4 * i + 1]] - start[who[4 * i + 2]] - start[who[4 * i + 3]];
  }
  double tight(int j) => j < teams ? 1 / (_teamSpread * _teamSpread) : 1 / (_areaSpread * _areaSpread);
  void spreadOut(double value, int i, Float64List out) {
    for (var k = 0; k < 4; k++) {
      final team = who[4 * i + k];
      final signed = k < 2 ? value : -value;
      out[team] += signed;
      out[teams + area[team]] += signed;
    }
  }

  for (var round = 0; round < 12; round++) {
    final slope = Float64List(size);
    for (var i = 0; i < n; i++) {
      final chance = _chance(base[i] + lead(own, i));
      curve[i] = weight[i] * chance * (1 - chance) + 1e-9;
      spreadOut(weight[i] * (result[i] - chance), i, slope);
    }
    for (var j = 0; j < size; j++) {
      slope[j] -= tight(j) * own[j];
    }
    final step = _solve(slope, (x, out) {
      for (var j = 0; j < size; j++) {
        out[j] = tight(j) * x[j];
      }
      for (var i = 0; i < n; i++) {
        spreadOut(curve[i] * lead(x, i), i, out);
      }
    }, 1e-5);
    var largest = 0.0;
    for (var j = 0; j < size; j++) {
      own[j] += step[j];
      largest = math.max(largest, step[j].abs());
    }
    if (largest < 1e-3) break;
  }
  final certain = Float64List(teams)..fillRange(0, teams, tight(0));
  for (var i = 0; i < n; i++) {
    for (var k = 0; k < 4; k++) {
      certain[who[4 * i + k]] += curve[i];
    }
  }
  return {
    for (final MapEntry(key: id, value: t) in ids.entries)
      id: SolarStrength(start[t] + own[t] + own[teams + area[t]], 1 / math.sqrt(certain[t])),
  };
}

double _chance(double x) => 1 / (1 + math.exp(-x.clamp(-30.0, 30.0)));

/// x with A x = [b], by conjugate gradients. [times] writes A x into its second argument.
Float64List _solve(Float64List b, void Function(Float64List, Float64List) times, double close) {
  final x = Float64List(b.length), rest = Float64List.fromList(b), way = Float64List.fromList(b);
  final image = Float64List(b.length);
  double dot(Float64List p, Float64List q) {
    var sum = 0.0;
    for (var i = 0; i < p.length; i++) {
      sum += p[i] * q[i];
    }
    return sum;
  }

  var left = dot(rest, rest);
  final enough = close * close * left;
  for (var turn = 0; turn < 400 && left > enough && left > 0; turn++) {
    times(way, image);
    final step = left / dot(way, image);
    for (var i = 0; i < x.length; i++) {
      x[i] += step * way[i];
      rest[i] -= step * image[i];
    }
    final next = dot(rest, rest);
    for (var i = 0; i < x.length; i++) {
      way[i] = rest[i] + next / left * way[i];
    }
    left = next;
  }
  return x;
}
