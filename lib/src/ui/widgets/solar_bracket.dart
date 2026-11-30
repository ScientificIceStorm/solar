import 'package:flutter/material.dart';

import '../../models/robot_events_models.dart';
import '../theme/solar_ink.dart';
import 'solar_kit.dart';

/// One elimination series: the two alliances and the games they played.
class BracketSeries {
  BracketSeries(this.games);

  /// Games in order (one for most rounds; finals can have more).
  final List<MatchSummary> games;

  List<String> teams(String color) {
    for (final alliance in games.first.alliances) {
      if (alliance.color.toLowerCase().contains(color)) {
        return <String>[
          for (final t in alliance.teams)
            if (t.number.trim().isNotEmpty) t.number.trim(),
        ];
      }
    }
    return const <String>[];
  }

  int _score(MatchSummary game, String color) {
    for (final alliance in game.alliances) {
      if (alliance.color.toLowerCase().contains(color)) return alliance.score;
    }
    return -1;
  }

  List<MatchSummary> get played => <MatchSummary>[
    for (final g in games)
      if (_score(g, 'red') >= 0 &&
          _score(g, 'blue') >= 0 &&
          (_score(g, 'red') + _score(g, 'blue') > 0 || g.started != null))
        g,
  ];

  int wins(String color) {
    final other = color == 'red' ? 'blue' : 'red';
    return played.where((g) => _score(g, color) > _score(g, other)).length;
  }

  /// What to show beside each alliance: the score for a single game, games
  /// won for a longer series, nothing before it's played.
  String shown(String color) {
    final p = played;
    if (p.isEmpty) return '';
    if (games.length == 1 || p.length == 1) {
      return '${_score(p.last, color)}';
    }
    return '${wins(color)}';
  }

  /// "red", "blue", or null while undecided.
  String? get winner {
    final p = played;
    if (p.isEmpty) return null;
    final red = wins('red'), blue = wins('blue');
    if (games.length == 1)
      return red > blue ? 'red' : (blue > red ? 'blue' : null);
    final needed = (games.length ~/ 2) + 1;
    if (red >= needed) return 'red';
    if (blue >= needed) return 'blue';
    return null;
  }
}

class BracketRound {
  const BracketRound(this.name, this.series);
  final String name;
  final List<BracketSeries> series;
}

const List<(MatchRound, String)> _roundOrder = <(MatchRound, String)>[
  (MatchRound.round128, 'Round of 128'),
  (MatchRound.round64, 'Round of 64'),
  (MatchRound.round32, 'Round of 32'),
  (MatchRound.round16, 'Round of 16'),
  (MatchRound.quarterfinals, 'Quarterfinals'),
  (MatchRound.semifinals, 'Semifinals'),
  (MatchRound.finals, 'Final'),
];

/// The elimination rounds in a division's matches, earliest first, each
/// with its series in bracket order.
List<BracketRound> bracketRounds(Iterable<MatchSummary> matches) {
  final out = <BracketRound>[];
  for (final (round, name) in _roundOrder) {
    final bySeries = <int, List<MatchSummary>>{};
    for (final m in matches) {
      if (m.round != round) continue;
      bySeries.putIfAbsent(m.instance, () => <MatchSummary>[]).add(m);
    }
    if (bySeries.isEmpty) continue;
    final series = (bySeries.keys.toList()..sort())
        .map(
          (k) => BracketSeries(
            bySeries[k]!
              ..sort((a, b) => a.matchNumber.compareTo(b.matchNumber)),
          ),
        )
        .toList();
    out.add(BracketRound(name, series));
  }
  return out;
}

/// A quiet bracket: one column per round, each series a small two-row box
/// (red over blue), winners in full ink and the rest muted, joined by hairline
/// connectors. Scrolls sideways when it doesn't fit.
class SolarBracket extends StatelessWidget {
  const SolarBracket({
    required this.rounds,
    required this.onTap,
    this.highlightTeamNumber,
    this.filter = '',
    super.key,
  });

  final List<BracketRound> rounds;
  final ValueChanged<BracketSeries> onTap;
  final String? highlightTeamNumber;

  /// Series without a matching team fade back (the event page's search).
  final String filter;

  static const double _boxW = 172;
  static const double _boxH = 64;
  static const double _gapY = 14;
  static const double _gapX = 30;
  static const double _labelH = 30;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final first = rounds.first.series.length;
    final unit = _boxH + _gapY;
    final height = first * unit - _gapY;

    // Each column's box positions: centred on the two series that feed it
    // when the bracket pairs up cleanly, otherwise spread evenly.
    final tops = <List<double>>[];
    final paired = <bool>[];
    for (var c = 0; c < rounds.length; c++) {
      final n = rounds[c].series.length;
      if (c == 0) {
        tops.add(<double>[for (var j = 0; j < n; j++) j * unit]);
        paired.add(false);
        continue;
      }
      final prev = tops[c - 1];
      final clean = prev.length == n * 2;
      paired.add(clean);
      tops.add(<double>[
        for (var j = 0; j < n; j++)
          clean
              ? (prev[2 * j] + prev[2 * j + 1]) / 2
              : (j + 0.5) * height / n - _boxH / 2,
      ]);
    }

    final width = rounds.length * _boxW + (rounds.length - 1) * _gapX;
    final mine = highlightTeamNumber?.trim().toUpperCase();
    final q = filter.trim().toUpperCase();

    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      physics: const BouncingScrollPhysics(),
      padding: const EdgeInsets.symmetric(horizontal: 20),
      child: SizedBox(
        width: width,
        height: height + _labelH,
        child: Stack(
          children: <Widget>[
            Positioned.fill(
              top: _labelH,
              child: CustomPaint(
                painter: _Connectors(
                  tops: tops,
                  paired: paired,
                  color: ink.line,
                ),
              ),
            ),
            for (var c = 0; c < rounds.length; c++) ...<Widget>[
              Positioned(
                left: c * (_boxW + _gapX),
                top: 0,
                width: _boxW,
                child: Text(
                  rounds[c].name,
                  style: TextStyle(
                    color: ink.muted,
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              for (var j = 0; j < rounds[c].series.length; j++)
                Positioned(
                  left: c * (_boxW + _gapX),
                  top: _labelH + tops[c][j],
                  width: _boxW,
                  height: _boxH,
                  child: _SeriesBox(
                    series: rounds[c].series[j],
                    mine: mine,
                    dimmed:
                        q.isNotEmpty &&
                        !<String>[
                          ...rounds[c].series[j].teams('red'),
                          ...rounds[c].series[j].teams('blue'),
                        ].any((t) => t.toUpperCase().contains(q)),
                    onTap: () => onTap(rounds[c].series[j]),
                  ),
                ),
            ],
          ],
        ),
      ),
    );
  }
}

class _SeriesBox extends StatelessWidget {
  const _SeriesBox({
    required this.series,
    required this.mine,
    required this.dimmed,
    required this.onTap,
  });

  final BracketSeries series;
  final String? mine;
  final bool dimmed;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final winner = series.winner;
    final ours =
        mine != null &&
        <String>[
          ...series.teams('red'),
          ...series.teams('blue'),
        ].any((t) => t.toUpperCase() == mine);

    Widget row(String color) {
      final lost = winner != null && winner != color;
      final teams = series.teams(color);
      return Expanded(
        child: Row(
          children: <Widget>[
            Container(
              width: 3,
              height: 18,
              decoration: BoxDecoration(
                color: color == 'red' ? ink.red : ink.blue,
                borderRadius: BorderRadius.circular(2),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                teams.isEmpty ? 'TBD' : teams.join(' '),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  color: lost ? ink.muted : ink.ink,
                  fontSize: 12.5,
                  fontWeight: winner == color
                      ? FontWeight.w700
                      : FontWeight.w500,
                ),
              ),
            ),
            Text(
              series.shown(color),
              style: TextStyle(
                color: lost ? ink.muted : ink.ink,
                fontSize: 12.5,
                fontWeight: winner == color ? FontWeight.w700 : FontWeight.w500,
                fontFeatures: const <FontFeature>[FontFeature.tabularFigures()],
              ),
            ),
          ],
        ),
      );
    }

    return AnimatedOpacity(
      duration: const Duration(milliseconds: 200),
      opacity: dimmed ? 0.3 : 1,
      child: SolarPressable(
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          decoration: BoxDecoration(
            color: ink.soft,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
              color: ours ? ink.ink : Colors.transparent,
              width: 1.2,
            ),
          ),
          child: Column(children: <Widget>[row('red'), row('blue')]),
        ),
      ),
    );
  }
}

class _Connectors extends CustomPainter {
  _Connectors({required this.tops, required this.paired, required this.color});

  final List<List<double>> tops;
  final List<bool> paired;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..strokeWidth = 1.2
      ..style = PaintingStyle.stroke;
    const w = SolarBracket._boxW, gx = SolarBracket._gapX;
    const h = SolarBracket._boxH;
    for (var c = 1; c < tops.length; c++) {
      if (!paired[c]) continue;
      final xRight = (c - 1) * (w + gx) + w;
      final xMid = xRight + gx / 2;
      final xLeft = c * (w + gx);
      for (var j = 0; j < tops[c].length; j++) {
        final a = tops[c - 1][2 * j] + h / 2;
        final b = tops[c - 1][2 * j + 1] + h / 2;
        final mid = tops[c][j] + h / 2;
        final path = Path()
          ..moveTo(xRight, a)
          ..lineTo(xMid, a)
          ..lineTo(xMid, b)
          ..lineTo(xRight, b)
          ..moveTo(xMid, mid)
          ..lineTo(xLeft, mid);
        canvas.drawPath(path, paint);
      }
    }
  }

  @override
  bool shouldRepaint(_Connectors old) =>
      old.tops != tops || old.paired != paired || old.color != color;
}
