import '../../models/robot_events_models.dart';

/// One team's offensive and defensive power ratings.
class SolarOprRow {
  const SolarOprRow({
    required this.opr,
    required this.dpr,
    required this.matches,
  });

  final double opr;
  final double dpr;

  /// Scored qualification matches the team played in the calculation.
  final int matches;

  double get ccwm => opr - dpr;
}

/// OPR and DPR by least squares over a division's scored qualification
/// matches, the usual way: each alliance's score is the sum of its teams'
/// OPRs, and its opponents' score the sum of its teams' DPRs. Used when
/// skyloft.tech has no season rating for a team (for example a team with no
/// skills runs yet), so even a single event gives numbers.
Map<String, SolarOprRow> computeOpr(Iterable<MatchSummary> matches) {
  final rows = <(List<String>, int, int)>[]; // teams, own score, opponent score
  for (final match in matches) {
    if (match.round != MatchRound.qualification) continue;
    final red = _alliance(match, 'red');
    final blue = _alliance(match, 'blue');
    if (red == null || blue == null) continue;
    // Unplayed matches come back as 0-0 or negative; skip them.
    if (red.score < 0 || blue.score < 0 || red.score + blue.score == 0) {
      continue;
    }
    final redTeams = _numbers(red), blueTeams = _numbers(blue);
    if (redTeams.isEmpty || blueTeams.isEmpty) continue;
    rows.add((redTeams, red.score, blue.score));
    rows.add((blueTeams, blue.score, red.score));
  }
  if (rows.isEmpty) return const <String, SolarOprRow>{};

  final index = <String, int>{};
  for (final row in rows) {
    for (final team in row.$1) {
      index.putIfAbsent(team, () => index.length);
    }
  }
  final n = index.length;
  // Normal equations AᵀA x = Aᵀb, built directly since A is 0/1.
  final ata = List<List<double>>.generate(n, (_) => List<double>.filled(n, 0));
  final atOwn = List<double>.filled(n, 0);
  final atOpp = List<double>.filled(n, 0);
  final played = List<int>.filled(n, 0);
  for (final row in rows) {
    final ids = row.$1.map((t) => index[t]!).toList(growable: false);
    for (final i in ids) {
      atOwn[i] += row.$2;
      atOpp[i] += row.$3;
      played[i]++;
      for (final j in ids) {
        ata[i][j] += 1;
      }
    }
  }
  // A small ridge keeps the system solvable when a few teams always play
  // together (common early in an event) without changing well-posed answers.
  for (var i = 0; i < n; i++) {
    ata[i][i] += 1e-3;
  }
  final opr = _solve(ata, atOwn);
  final dpr = _solve(ata, atOpp);
  if (opr == null || dpr == null) return const <String, SolarOprRow>{};
  return <String, SolarOprRow>{
    for (final entry in index.entries)
      entry.key: SolarOprRow(
        opr: opr[entry.value],
        dpr: dpr[entry.value],
        // Each match adds one row per alliance; the team is in one of them.
        matches: played[entry.value],
      ),
  };
}

/// Combines a team's per-event ratings into one, weighted by matches played.
SolarOprRow? combineOpr(Iterable<SolarOprRow> perEvent) {
  var weight = 0, opr = 0.0, dpr = 0.0;
  for (final row in perEvent) {
    weight += row.matches;
    opr += row.opr * row.matches;
    dpr += row.dpr * row.matches;
  }
  if (weight == 0) return null;
  return SolarOprRow(opr: opr / weight, dpr: dpr / weight, matches: weight);
}

MatchAlliance? _alliance(MatchSummary match, String color) {
  for (final alliance in match.alliances) {
    if (alliance.color.toLowerCase().contains(color)) return alliance;
  }
  return null;
}

List<String> _numbers(MatchAlliance alliance) => <String>[
  for (final team in alliance.teams)
    if (team.number.trim().isNotEmpty) team.number.trim().toUpperCase(),
];

/// Gaussian elimination with partial pivoting. The matrix is copied.
List<double>? _solve(List<List<double>> matrix, List<double> rhs) {
  final n = rhs.length;
  final a = <List<double>>[
    for (var i = 0; i < n; i++) <double>[...matrix[i], rhs[i]],
  ];
  for (var col = 0; col < n; col++) {
    var pivot = col;
    for (var row = col + 1; row < n; row++) {
      if (a[row][col].abs() > a[pivot][col].abs()) pivot = row;
    }
    if (a[pivot][col].abs() < 1e-12) return null;
    if (pivot != col) {
      final tmp = a[pivot];
      a[pivot] = a[col];
      a[col] = tmp;
    }
    final p = a[col][col];
    for (var row = col + 1; row < n; row++) {
      final f = a[row][col] / p;
      if (f == 0) continue;
      for (var k = col; k <= n; k++) {
        a[row][k] -= f * a[col][k];
      }
    }
  }
  final x = List<double>.filled(n, 0);
  for (var row = n - 1; row >= 0; row--) {
    var sum = a[row][n];
    for (var k = row + 1; k < n; k++) {
      sum -= a[row][k] * x[k];
    }
    x[row] = sum / a[row][row];
  }
  return x;
}
