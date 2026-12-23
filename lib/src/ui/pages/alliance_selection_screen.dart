import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../app/solar_app_scope.dart';
import '../../models/robot_events_models.dart';
import '../services/skyloft_ratings.dart';
import '../services/solar_opr.dart';
import '../services/solar_scouting.dart';
import '../theme/solar_ink.dart';
import '../widgets/scout_notes_view.dart';
import '../widgets/solar_kit.dart';
import '../widgets/solar_search_route.dart';
import '../widgets/solar_match_row.dart';
import '../widgets/solar_team_link.dart';
import 'profile_screen.dart' show showSolarSheet;

/// Alliance selection: go through the division's teams one card at a time
/// and swipe right for yes, left for no, or mark unsure; then see the whole
/// list in ranking order with where you stand. Marks stay on the phone.
class AllianceSelectionScreen extends StatefulWidget {
  const AllianceSelectionScreen({
    required this.event,
    required this.divisionId,
    super.key,
  });

  final EventSummary event;
  final int divisionId;

  static Future<void> open(
    BuildContext context, {
    required EventSummary event,
    required int divisionId,
  }) {
    return Navigator.of(context).push(
      solarPageRoute<void>(
        context,
        (_) => AllianceSelectionScreen(event: event, divisionId: divisionId),
      ),
    );
  }

  @override
  State<AllianceSelectionScreen> createState() =>
      _AllianceSelectionScreenState();
}

/// Your matches with or against one team: how many, and how they went for
/// you.
class _Shared {
  int wins = 0;
  int losses = 0;
  int ties = 0;
  String? last;

  int get count => wins + losses + ties;
  String get record => '$wins–$losses${ties > 0 ? '–$ties' : ''}';
}

/// One team in the division with what the card shows.
class _Candidate {
  _Candidate({required this.ranking, this.rating, this.opr});

  final RankingRecord ranking;
  final SkyloftRating? rating;
  final SolarOprRow? opr;

  /// This season, at any event.
  final _Shared together = _Shared();
  final _Shared against = _Shared();

  String get number => ranking.team.number.trim().toUpperCase();
  String get name {
    final fromRating = rating?.teamName.trim() ?? '';
    if (fromRating.isNotEmpty) return fromRating;
    return ranking.team.name.trim();
  }
}

class _AllianceSelectionScreenState extends State<AllianceSelectionScreen> {
  final SolarScouting _scouting = SolarScouting.instance;
  Future<List<_Candidate>>? _load;
  bool _list = false;
  String _filter = 'All';

  /// Marks made on this screen, newest last, for Undo.
  final List<String> _history = <String>[];

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _load ??= _fetch();
  }

  Future<List<_Candidate>> _fetch() async {
    final controller = SolarAppScope.of(context);
    await _scouting.load();
    final rankings = await controller.fetchDivisionRankings(
      eventId: widget.event.id,
      divisionId: widget.divisionId,
    );
    List<MatchSummary> matches = const <MatchSummary>[];
    try {
      matches = await controller.fetchDivisionMatches(
        eventId: widget.event.id,
        divisionId: widget.divisionId,
      );
    } catch (_) {}
    Map<String, SkyloftRating> ratings = const <String, SkyloftRating>{};
    try {
      ratings = await SkyloftRatings.instance.forTeams(
        controller,
        rankings.map((r) => r.team.number),
      );
    } catch (_) {}
    final opr = computeOpr(matches);
    final mine = controller.currentAccount?.team.number.trim().toUpperCase();
    final list = <_Candidate>[
      for (final r in rankings)
        _Candidate(
          ranking: r,
          rating:
              ratings[r.team.number.trim().toUpperCase()] ??
              ratings[r.team.number],
          opr: opr[r.team.number.trim().toUpperCase()],
        ),
    ]..sort((a, b) => a.ranking.rank.compareTo(b.ranking.rank));
    if (mine != null) {
      _addShared(list, mine, <MatchSummary>[
        ...?controller.teamStats?.matchHistory,
        ...matches,
      ]);
    }
    return list;
  }

  /// Goes through your played matches this season (and this division's) and
  /// counts, for each team, the ones you played with them and against them.
  void _addShared(
    List<_Candidate> teams,
    String mine,
    List<MatchSummary> matches,
  ) {
    final byNumber = <String, _Candidate>{for (final c in teams) c.number: c};
    final seen = <int>{};
    DateTime when(MatchSummary m) => m.started ?? m.scheduled ?? DateTime(0);
    final ordered = matches.toList()
      ..sort((a, b) => when(a).compareTo(when(b)));
    for (final m in ordered) {
      if (!seen.add(m.id) || m.alliances.length < 2) continue;
      MatchAlliance? ours;
      MatchAlliance? theirs;
      for (final a in m.alliances) {
        if (a.teams.any((t) => t.number.trim().toUpperCase() == mine)) {
          ours = a;
        } else {
          theirs = a;
        }
      }
      if (ours == null || theirs == null) continue;
      final played = m.started != null || ours.score + theirs.score > 0;
      if (!played) continue;
      final label = solarMatchScreenLabel(m);
      void count(_Shared s) {
        if (ours!.score > theirs!.score) {
          s.wins++;
        } else if (ours.score < theirs.score) {
          s.losses++;
        } else {
          s.ties++;
        }
        s.last = label;
      }

      for (final t in ours.teams) {
        final c = byNumber[t.number.trim().toUpperCase()];
        if (c != null && c.number != mine) count(c.together);
      }
      for (final t in theirs.teams) {
        final c = byNumber[t.number.trim().toUpperCase()];
        if (c != null) count(c.against);
      }
    }
  }

  void _mark(String team, PickMark mark) {
    HapticFeedback.mediumImpact();
    _scouting.setPick(widget.event.id, team, mark);
    _history.add(team);
  }

  void _undo() {
    if (_history.isEmpty) return;
    HapticFeedback.selectionClick();
    _scouting.setPick(widget.event.id, _history.removeLast(), null);
  }

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final mine = SolarAppScope.of(
      context,
    ).currentAccount?.team.number.trim().toUpperCase();
    return SolarPage(
      child: FutureBuilder<List<_Candidate>>(
        future: _load,
        builder: (context, snapshot) {
          final teams = snapshot.data;
          return ListenableBuilder(
            listenable: _scouting,
            builder: (context, _) {
              final picks = _scouting.picks(widget.event.id);
              final myRank = teams
                  ?.where((c) => c.number == mine)
                  .map((c) => c.ranking.rank)
                  .firstOrNull;
              final header = <Widget>[
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 20),
                  child: Row(
                    children: <Widget>[
                      const SolarBackButton(),
                      const SolarHomeButton(),
                      const Spacer(),
                      if (!_list && _history.isNotEmpty)
                        SolarChip(
                          key: const ValueKey<String>('pick-undo'),
                          label: 'Undo',
                          selected: false,
                          onTap: () => setState(_undo),
                        ),
                    ],
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 18, 20, 0),
                  child: Text('Pick list', style: solarTitleStyle(ink)),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 4, 20, 0),
                  child: Text(
                    widget.event.name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(color: ink.muted, fontSize: 13),
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 14, 20, 0),
                  child: SolarSegments(
                    key: const ValueKey<String>('pick-mode'),
                    labels: const <String>['Swipe', 'List'],
                    selected: _list ? 'List' : 'Swipe',
                    onSelected: (v) => setState(() => _list = v == 'List'),
                  ),
                ),
              ];
              if (teams == null) {
                return ListView(
                  children: <Widget>[
                    ...header,
                    SolarNote(
                      snapshot.hasError
                          ? 'Standings could not load.'
                          : 'Loading the division…',
                      loading: !snapshot.hasError,
                    ),
                  ],
                );
              }
              if (teams.isEmpty) {
                return ListView(
                  children: <Widget>[
                    ...header,
                    const SolarNote(
                      'Rankings aren’t posted yet. Come back once '
                      'qualification matches have been played.',
                    ),
                  ],
                );
              }
              if (_list) {
                return _listView(context, header, teams, picks, mine);
              }
              final left = teams
                  .where(
                    (c) => c.number != mine && !picks.containsKey(c.number),
                  )
                  .toList();
              // Just marked the last team: go straight to the list.
              if (left.isEmpty && _history.isNotEmpty) {
                WidgetsBinding.instance.addPostFrameCallback((_) {
                  if (mounted && !_list) setState(() => _list = true);
                });
              }
              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  ...header,
                  Padding(
                    padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
                    child: Text(
                      left.isEmpty
                          ? 'Every team is marked.'
                          : '${left.length} to go',
                      style: TextStyle(color: ink.muted, fontSize: 13),
                    ),
                  ),
                  // A card's worth, with the buttons close under it even on a
                  // tall screen.
                  Flexible(
                    child: Center(
                      heightFactor: 1,
                      child: left.isEmpty
                          ? SolarPillButton(
                              label: 'See the list',
                              primary: false,
                              height: 48,
                              onTap: () => setState(() => _list = true),
                            )
                          : Container(
                              // Card-sized on a wide screen too.
                              constraints: const BoxConstraints(
                                maxWidth: 560,
                                maxHeight: 520,
                              ),
                              padding: const EdgeInsets.fromLTRB(20, 14, 20, 0),
                              child: Stack(
                                fit: StackFit.expand,
                                children: <Widget>[
                                  // The next card waits just behind, so one
                                  // flows into the next.
                                  if (left.length > 1)
                                    IgnorePointer(
                                      child: Transform.translate(
                                        offset: const Offset(0, 12),
                                        child: Transform.scale(
                                          scale: 0.94,
                                          child: Opacity(
                                            opacity: 0.55,
                                            child: _TeamCard(
                                              candidate: left[1],
                                              myRank: myRank,
                                              note: '',
                                            ),
                                          ),
                                        ),
                                      ),
                                    ),
                                  _ComeForward(
                                    key: ValueKey<String>(
                                      'front-${left.first.number}',
                                    ),
                                    child: _SwipeCard(
                                      key: ValueKey<String>(
                                        'card-${left.first.number}',
                                      ),
                                      onSwipe: (yes) => setState(
                                        () => _mark(
                                          left.first.number,
                                          yes ? PickMark.yes : PickMark.no,
                                        ),
                                      ),
                                      child: _TeamCard(
                                        candidate: left.first,
                                        myRank: myRank,
                                        note: scoutNoteSummary(
                                          _scouting.note(
                                            left.first.number,
                                            widget.event.id,
                                          ),
                                        ),
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                    ),
                  ),
                  if (left.isNotEmpty)
                    Padding(
                      padding: EdgeInsets.fromLTRB(
                        20,
                        16,
                        20,
                        MediaQuery.paddingOf(context).bottom + 16,
                      ),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: <Widget>[
                          _DeckButton(
                            key: const ValueKey<String>('pick-no'),
                            icon: Icons.close_rounded,
                            label: 'No',
                            onTap: () => setState(
                              () => _mark(left.first.number, PickMark.no),
                            ),
                          ),
                          const SizedBox(width: 18),
                          _DeckButton(
                            key: const ValueKey<String>('pick-unsure'),
                            icon: Icons.question_mark_rounded,
                            label: 'Unsure',
                            small: true,
                            onTap: () => setState(
                              () => _mark(left.first.number, PickMark.unsure),
                            ),
                          ),
                          const SizedBox(width: 18),
                          _DeckButton(
                            key: const ValueKey<String>('pick-yes'),
                            icon: Icons.check_rounded,
                            label: 'Yes',
                            solid: true,
                            onTap: () => setState(
                              () => _mark(left.first.number, PickMark.yes),
                            ),
                          ),
                        ],
                      ),
                    ),
                ],
              );
            },
          );
        },
      ),
    );
  }

  Widget _listView(
    BuildContext context,
    List<Widget> header,
    List<_Candidate> teams,
    Map<String, PickMark> picks,
    String? mine,
  ) {
    final shown = teams.where((c) {
      if (_filter == 'All') return true;
      final mark = picks[c.number];
      return switch (_filter) {
        'Yes' => mark == PickMark.yes,
        'Unsure' => mark == PickMark.unsure,
        'No' => mark == PickMark.no,
        _ => true,
      };
    }).toList();
    return ListView(
      padding: EdgeInsets.only(
        bottom: MediaQuery.paddingOf(context).bottom + 24,
      ),
      children: <Widget>[
        ...header,
        SolarChipRow(
          padding: const EdgeInsets.fromLTRB(20, 12, 20, 4),
          labels: const <String>['All', 'Yes', 'Unsure', 'No'],
          selected: _filter,
          onSelected: (v) => setState(() => _filter = v),
        ),
        if (shown.isEmpty)
          SolarNote('No teams marked ${_filter.toLowerCase()} yet.'),
        for (final c in shown)
          _ListRow(
            candidate: c,
            mine: c.number == mine,
            mark: picks[c.number],
            onTap: c.number == mine
                ? null
                : () => _chooseMark(context, c, picks[c.number]),
          ),
        if (_filter == 'All' && picks.isNotEmpty)
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 22, 20, 0),
            child: Align(
              alignment: Alignment.centerLeft,
              child: SolarChip(
                label: 'Start over',
                selected: false,
                onTap: () {
                  _scouting.clearPicks(widget.event.id);
                  _history.clear();
                  setState(() {});
                },
              ),
            ),
          ),
      ],
    );
  }

  void _chooseMark(BuildContext context, _Candidate c, PickMark? current) {
    showSolarSheet<void>(
      context,
      title: c.number,
      builder: (sheet) => Column(
        children: <Widget>[
          for (final (mark, label) in const <(PickMark?, String)>[
            (PickMark.yes, 'Yes'),
            (PickMark.unsure, 'Unsure'),
            (PickMark.no, 'No'),
            (null, 'Not marked'),
          ])
            SolarRow(
              padding: EdgeInsets.zero,
              title: label,
              trailing: mark == current
                  ? Icon(Icons.check_rounded, color: SolarInk.of(sheet).ink)
                  : null,
              onTap: () {
                _scouting.setPick(widget.event.id, c.number, mark);
                Navigator.of(sheet).pop();
              },
            ),
          SolarRow(
            padding: EdgeInsets.zero,
            divider: false,
            title: 'Open team',
            onTap: () {
              Navigator.of(sheet).pop();
              openSolarTeamProfileForReference(
                context,
                teamNumber: c.number,
                teamId: c.ranking.team.id,
                teamName: c.name,
              );
            },
          ),
        ],
      ),
    );
  }
}

/// The new front card grows from where the waiting card sat, so the deck
/// moves on smoothly.
class _ComeForward extends StatelessWidget {
  const _ComeForward({required this.child, super.key});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return TweenAnimationBuilder<double>(
      tween: Tween<double>(begin: 0, end: 1),
      duration: const Duration(milliseconds: 260),
      curve: Curves.easeOutCubic,
      builder: (context, t, child) => Transform.translate(
        offset: Offset(0, 12 * (1 - t)),
        child: Transform.scale(
          scale: 0.94 + 0.06 * t,
          child: Opacity(opacity: 0.55 + 0.45 * t, child: child),
        ),
      ),
      child: child,
    );
  }
}

/// Where a team ranks against you: "3 places above you".
String _relative(int rank, int? myRank) {
  if (myRank == null || myRank <= 0) return 'Ranked #$rank';
  final gap = rank - myRank;
  if (gap == 0) return 'Ranked #$rank';
  final places = gap.abs() == 1 ? 'place' : 'places';
  return gap < 0
      ? 'Ranked #$rank · ${gap.abs()} $places above you'
      : 'Ranked #$rank · $gap $places below you';
}

class _TeamCard extends StatelessWidget {
  const _TeamCard({
    required this.candidate,
    required this.myRank,
    required this.note,
  });

  final _Candidate candidate;
  final int? myRank;
  final String note;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final r = candidate.ranking;
    final rating = candidate.rating;
    String fixed(double? v) => v == null ? '--' : v.toStringAsFixed(1);
    final stats = <(String, String)>[
      ('Record', '${r.wins}–${r.losses}–${r.ties}'),
      ('WP · AP · SP', '${r.wp} · ${r.ap} · ${r.sp}'),
      ('OPR here', fixed(candidate.opr?.opr)),
      ('Solar rank', rating?.rank == null ? '--' : '#${rating!.rank}'),
      ('Season OPR', fixed(rating?.opr)),
      ('High score', '${r.highScore}'),
    ];
    return Container(
      padding: const EdgeInsets.fromLTRB(22, 22, 22, 22),
      decoration: BoxDecoration(
        color: ink.soft,
        borderRadius: BorderRadius.circular(28),
        border: Border.all(color: ink.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            _relative(r.rank, myRank),
            style: TextStyle(color: ink.muted, fontSize: 13),
          ),
          const SizedBox(height: 6),
          Text(
            candidate.number,
            style: TextStyle(
              color: ink.ink,
              fontSize: 46,
              fontWeight: FontWeight.w500,
              letterSpacing: -1.4,
              height: 1.05,
            ),
          ),
          if (candidate.name.isNotEmpty)
            Text(
              candidate.name,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(color: ink.sub, fontSize: 15),
            ),
          const SizedBox(height: 20),
          Expanded(
            child: GridView(
              gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                crossAxisCount: 2,
                mainAxisExtent: MediaQuery.textScalerOf(context).scale(58),
              ),
              physics: const NeverScrollableScrollPhysics(),
              padding: EdgeInsets.zero,
              children: <Widget>[
                for (final (label, value) in stats)
                  SolarStat(value: value, label: label, valueSize: 20),
              ],
            ),
          ),
          _SharedLines(candidate: candidate),
          if (note.isNotEmpty) ...<Widget>[
            const SizedBox(height: 10),
            Text('Your note', style: TextStyle(color: ink.muted, fontSize: 12)),
            const SizedBox(height: 2),
            Text(
              note,
              maxLines: 3,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(color: ink.ink, fontSize: 14, height: 1.35),
            ),
          ],
        ],
      ),
    );
  }
}

/// "With you" and "Against you": your record alongside and against this team
/// this season, or a quiet line when you've never met.
class _SharedLines extends StatelessWidget {
  const _SharedLines({required this.candidate});

  final _Candidate candidate;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final rows = <(String, _Shared)>[
      if (candidate.together.count > 0) ('With you', candidate.together),
      if (candidate.against.count > 0) ('Against you', candidate.against),
    ];
    if (rows.isEmpty) {
      return Padding(
        padding: const EdgeInsets.only(top: 4),
        child: Text(
          'You haven’t played with or against them yet',
          style: TextStyle(color: ink.muted, fontSize: 13),
        ),
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        for (final (label, shared) in rows)
          Container(
            padding: const EdgeInsets.symmetric(vertical: 9),
            decoration: BoxDecoration(
              border: Border(top: BorderSide(color: ink.line)),
            ),
            child: Row(
              children: <Widget>[
                Expanded(
                  child: Text(
                    label,
                    style: TextStyle(color: ink.muted, fontSize: 13),
                  ),
                ),
                Text(
                  '${shared.count} match${shared.count == 1 ? '' : 'es'} · '
                  '${shared.wins > shared.losses
                      ? 'you won'
                      : shared.wins < shared.losses
                      ? 'you lost'
                      : 'even'} ${shared.record}'
                  '${shared.last == null ? '' : ' · last ${shared.last}'}',
                  style: TextStyle(
                    color: ink.ink,
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }
}

/// Drag a card sideways: past a third of the width it flies off and counts
/// as yes (right) or no (left); otherwise it springs back.
class _SwipeCard extends StatefulWidget {
  const _SwipeCard({required this.child, required this.onSwipe, super.key});

  final Widget child;
  final ValueChanged<bool> onSwipe;

  @override
  State<_SwipeCard> createState() => _SwipeCardState();
}

class _SwipeCardState extends State<_SwipeCard>
    with SingleTickerProviderStateMixin {
  late final AnimationController _fly = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 220),
  );
  double _dx = 0;
  double _from = 0;
  double _to = 0;
  bool _passed = false;

  @override
  void initState() {
    super.initState();
    _fly.addListener(() {
      setState(
        () =>
            _dx = _from + (_to - _from) * Curves.easeOut.transform(_fly.value),
      );
    });
  }

  @override
  void dispose() {
    _fly.dispose();
    super.dispose();
  }

  /// True while the card is flying off; drags are ignored until the next
  /// card takes its place.
  bool _flying = false;

  void _animateTo(double to, {VoidCallback? then}) {
    _from = _dx;
    _to = to;
    _flying = then != null;
    _fly.forward(from: 0).whenComplete(() => then?.call());
  }

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return LayoutBuilder(
      builder: (context, box) {
        final width = box.maxWidth;
        final threshold = width / 3;
        final t = (_dx / threshold).clamp(-1.0, 1.0);
        return GestureDetector(
          onHorizontalDragUpdate: (d) {
            if (_flying) return;
            setState(() => _dx += d.delta.dx);
            final passed = _dx.abs() > threshold;
            if (passed != _passed) {
              _passed = passed;
              if (passed) HapticFeedback.selectionClick();
            }
          },
          onHorizontalDragEnd: (d) {
            if (_flying) return;
            final fling = d.primaryVelocity ?? 0;
            if (_dx.abs() > threshold || fling.abs() > 900) {
              final right = (_dx.abs() > threshold ? _dx : fling) > 0;
              _animateTo(
                (right ? 1 : -1) * width * 1.4,
                then: () => widget.onSwipe(right),
              );
            } else {
              _animateTo(0);
            }
          },
          child: Transform.translate(
            offset: Offset(_dx, 0),
            child: Transform.rotate(
              angle: t * math.pi / 40,
              child: Stack(
                fit: StackFit.expand,
                children: <Widget>[
                  widget.child,
                  // The card's edge picks up blue (yes) or red (no) as it
                  // leans.
                  IgnorePointer(
                    child: DecoratedBox(
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(28),
                        border: Border.all(
                          color: (t >= 0 ? ink.blue : ink.red).withValues(
                            alpha: t.abs(),
                          ),
                          width: 2,
                        ),
                      ),
                    ),
                  ),
                  // A quiet word in the corner as the card leans.
                  Positioned(
                    top: 20,
                    right: 22,
                    child: Opacity(
                      opacity: t > 0 ? t : 0,
                      child: _Stamp('Yes', ink.blue),
                    ),
                  ),
                  Positioned(
                    top: 20,
                    right: 22,
                    child: Opacity(
                      opacity: t < 0 ? -t : 0,
                      child: _Stamp('No', ink.red),
                    ),
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}

class _Stamp extends StatelessWidget {
  const _Stamp(this.text, this.color);

  final String text;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: color, width: 1.5),
      ),
      child: Text(
        text,
        style: TextStyle(
          color: color,
          fontSize: 14,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }
}

class _DeckButton extends StatelessWidget {
  const _DeckButton({
    required this.icon,
    required this.label,
    required this.onTap,
    this.solid = false,
    this.small = false,
    super.key,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final bool solid;
  final bool small;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final size = small ? 52.0 : 64.0;
    return Semantics(
      button: true,
      label: label,
      child: SolarPressable(
        onTap: onTap,
        child: Container(
          width: size,
          height: size,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: solid ? ink.blue : ink.bg,
            border: Border.all(color: solid ? ink.blue : ink.line, width: 1.2),
          ),
          child: Icon(
            icon,
            size: small ? 22 : 26,
            color: solid ? Colors.white : ink.ink,
          ),
        ),
      ),
    );
  }
}

class _ListRow extends StatelessWidget {
  const _ListRow({
    required this.candidate,
    required this.mine,
    required this.mark,
    required this.onTap,
  });

  final _Candidate candidate;
  final bool mine;
  final PickMark? mark;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final r = candidate.ranking;
    final faded = mark == PickMark.no;
    final opr = candidate.opr?.opr;
    // Your team and the teams you want stand out as soft blue cards.
    final yes = mark == PickMark.yes;
    final card = mine || yes;
    final row = Container(
      margin: EdgeInsets.fromLTRB(20, card ? 4 : 0, 20, card ? 4 : 0),
      padding: EdgeInsets.symmetric(horizontal: card ? 14 : 0, vertical: 12),
      decoration: BoxDecoration(
        color: mine
            ? ink.card
            : yes
            ? ink.blue.withValues(alpha: ink.dark ? 0.22 : 0.10)
            : null,
        borderRadius: card ? BorderRadius.circular(18) : null,
        border: card ? null : Border(bottom: BorderSide(color: ink.line)),
      ),
      child: Opacity(
        opacity: faded ? 0.4 : 1,
        child: Row(
          children: <Widget>[
            SizedBox(
              width: 40,
              child: Text(
                mine ? 'You' : '${r.rank}',
                style: TextStyle(
                  color: mine ? ink.blue : ink.ink,
                  fontSize: mine ? 12 : 18,
                  fontWeight: mine ? FontWeight.w700 : FontWeight.w500,
                ),
              ),
            ),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    candidate.number,
                    style: TextStyle(
                      color: ink.ink,
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  Text(
                    <String>[
                      '${r.wins}–${r.losses}–${r.ties}',
                      if (opr != null) 'OPR ${opr.toStringAsFixed(1)}',
                      if (candidate.name.isNotEmpty) candidate.name,
                    ].join(' · '),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(color: ink.muted, fontSize: 12.5),
                  ),
                ],
              ),
            ),
            if (!mine)
              Text(
                switch (mark) {
                  PickMark.yes => 'Yes',
                  PickMark.unsure => 'Unsure',
                  PickMark.no => 'No',
                  null => '',
                },
                style: TextStyle(
                  color: mark == PickMark.yes ? ink.blue : ink.muted,
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                ),
              ),
          ],
        ),
      ),
    );
    return onTap == null ? row : SolarPressable(onTap: onTap, child: row);
  }
}
