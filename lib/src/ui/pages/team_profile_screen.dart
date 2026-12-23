import 'package:flutter/cupertino.dart' show CupertinoIcons;
import 'package:flutter/material.dart';

import '../../app/solar_app_scope.dart';
import '../../models/robot_events_models.dart';
import '../models/team_stats_snapshot.dart';
import '../services/skyloft_ratings.dart';
import '../services/solar_opr.dart';
import '../theme/solar_ink.dart';
import '../widgets/scout_notes_view.dart';
import '../widgets/solar_kit.dart';
import '../widgets/solar_save.dart';
import 'event_details_screen.dart';
import 'match_details_screen.dart';

/// A team: its season at a glance, its matches grouped by event, and the
/// events it went to. Opened from anywhere a team number shows up; when
/// [event] is set, that event's matches come first.
class TeamProfileScreen extends StatefulWidget {
  const TeamProfileScreen({required this.team, this.event, super.key});

  static const routeName = '/team-profile';

  final TeamSummary team;
  final EventSummary? event;

  @override
  State<TeamProfileScreen> createState() => _TeamProfileScreenState();
}

class _TeamProfileScreenState extends State<TeamProfileScreen> {
  Future<TeamStatsSnapshot>? _stats;
  String _tab = 'Matches';
  bool _advanced = false;
  SkyloftRating? _rating;
  bool _ratingLoaded = false;

  /// Awards the team won, by event id, and which events they were looked
  /// up for.
  Map<int, List<String>> _awards = const <int, List<String>>{};
  String _awardsKey = '';

  void _loadAwards(String teamNumber, TeamStatsSnapshot stats) {
    final ids = <int>{
      for (final m in stats.matchHistory) m.event.id,
      for (final e in stats.allEvents)
        if (e.start != null && e.start!.isBefore(DateTime.now())) e.id,
    }.toList()..sort();
    final key = '$teamNumber:${ids.join(',')}';
    if (ids.isEmpty || key == _awardsKey) return;
    _awardsKey = key;
    SolarAppScope.of(context).fetchTeamAwardsByEvent(teamNumber, ids).then((
      awards,
    ) {
      if (mounted && _awardsKey == key) setState(() => _awards = awards);
    }, onError: (_) {});
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_stats == null) {
      final controller = SolarAppScope.of(context);
      _stats = controller.fetchTeamStatsSnapshot(widget.team);
      final stats = _stats!;
      SkyloftRatings.instance
          .forTeam(controller, widget.team.number, grade: widget.team.grade)
          .then((rating) async {
            // skyloft.tech only rates teams on its skills leaderboard. For
            // anyone else, work OPR/DPR out from their events' matches so a
            // single event is enough.
            if (rating?.opr == null) {
              final own = await _oprFromMatches(
                stats,
                (eventId, divisionId) => controller.fetchDivisionMatches(
                  eventId: eventId,
                  divisionId: divisionId,
                ),
              );
              if (own != null) {
                rating = SkyloftRating(
                  teamNumber: widget.team.number,
                  teamName: rating?.teamName ?? '',
                  organization: rating?.organization ?? '',
                  rank: rating?.rank,
                  opr: own.opr,
                  dpr: own.dpr,
                  ccwm: own.ccwm,
                  score: rating?.score,
                );
              }
            }
            if (mounted) {
              setState(() {
                _rating = rating;
                _ratingLoaded = true;
              });
            }
          });
    }
  }

  Future<SolarOprRow?> _oprFromMatches(
    Future<TeamStatsSnapshot> statsFuture,
    Future<List<MatchSummary>> Function(int eventId, int divisionId) load,
  ) async {
    try {
      final stats = await statsFuture;
      final key = widget.team.number.trim().toUpperCase();
      final divisions = <(int, int)>{
        for (final match in stats.matchHistory)
          if (match.round == MatchRound.qualification)
            (match.event.id, match.division.id),
      };
      final perEvent = await Future.wait(
        divisions.map((d) async {
          try {
            return computeOpr(await load(d.$1, d.$2))[key];
          } catch (_) {
            return null;
          }
        }),
      );
      return combineOpr(perEvent.whereType<SolarOprRow>());
    } catch (_) {
      return null;
    }
  }

  /// Without an event to go on, notes go on the team's event that's on now,
  /// else its latest one.
  EventSummary? _noteEvent(TeamStatsSnapshot stats) {
    final now = DateTime.now();
    final started =
        stats.allEvents
            .where((e) => e.start != null && !e.start!.isAfter(now))
            .toList()
          ..sort((a, b) => b.start!.compareTo(a.start!));
    return started.isEmpty ? null : started.first;
  }

  @override
  Widget build(BuildContext context) {
    final controller = SolarAppScope.of(context);
    final ink = SolarInk.of(context);
    final team = widget.team;
    return AnimatedBuilder(
      animation: controller,
      builder: (context, _) {
        final favorite = controller.isFavoriteTeam(team.number);
        final mine =
            controller.currentAccount?.team.number.trim().toUpperCase() ==
            team.number.trim().toUpperCase();
        return SolarPage(
          collapsedTitle:
              team.teamName.trim().isEmpty ||
                  team.teamName.trim().toUpperCase() ==
                      team.number.trim().toUpperCase()
              ? team.number
              : '${team.number} · ${team.teamName}',
          collapsedActions: <Widget>[
            SolarHeaderButton(
              icon: favorite ? CupertinoIcons.star_fill : CupertinoIcons.star,
              tooltip: favorite ? 'Remove from favorites' : 'Add to favorites',
              compact: true,
              onTap: () => controller.toggleFavoriteTeam(team),
            ),
          ],
          child: FutureBuilder<TeamStatsSnapshot>(
            future: _stats,
            initialData: controller.previewTeamStatsSnapshot(team),
            builder: (context, snapshot) {
              final stats = snapshot.data ?? TeamStatsSnapshot(team: team);
              final loading = snapshot.connectionState != ConnectionState.done;
              // Opened from a match or standings row the team may only carry
              // its number; use the loaded team (or skyloft.tech) for the
              // rest.
              bool real(String value) =>
                  value.trim().isNotEmpty &&
                  value.trim().toUpperCase() !=
                      team.number.trim().toUpperCase();
              final teamName = <String>[
                team.teamName,
                stats.team.teamName,
                _rating?.teamName ?? '',
              ].firstWhere(real, orElse: () => '');
              final organization = <String>[
                team.organization,
                stats.team.organization,
                _rating?.organization ?? '',
              ].firstWhere(real, orElse: () => '');
              final place = solarPlace(team.location).isNotEmpty
                  ? solarPlace(team.location)
                  : solarPlace(stats.team.location);
              final numbers = <(String, String)>[
                ('Solar rank', _rank(_rating?.rank, !_ratingLoaded)),
                ('Skills rank', _rank(stats.worldSkillsEntry?.rank, loading)),
                (
                  'Record',
                  stats.totalMatches == 0 ? _dash(loading) : _record(stats),
                ),
                ('OPR', _fixed(_rating?.opr, !_ratingLoaded)),
                if (_advanced) ...<(String, String)>[
                  ('DPR', _fixed(_rating?.dpr, !_ratingLoaded)),
                  ('CCWM', _fixed(_rating?.ccwm, !_ratingLoaded, signed: true)),
                  (
                    'Skills score',
                    stats.skillsScoreLabel == '--'
                        ? _dash(loading)
                        : stats.skillsScoreLabel,
                  ),
                  (
                    'Win rate',
                    stats.winRate == null
                        ? _dash(loading)
                        : '${stats.winRate!.toStringAsFixed(0)}%',
                  ),
                ],
              ];
              final children = <Widget>[
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 20),
                  child: SolarBackHeader(
                    caption: widget.event?.name ?? '',
                    actions: <Widget>[
                      if (mine)
                        Builder(
                          builder: (button) => SolarHeaderButton(
                            key: const ValueKey<String>('save-team-card'),
                            icon: SolarSave.icon,
                            tooltip: 'Save your team card as an image',
                            compact: true,
                            onTap: () => SolarSave.card(
                              button,
                              name: '${team.number} card',
                              child: SolarTeamCard(
                                number: team.number,
                                name: teamName,
                                place: <String>[
                                  organization,
                                  place,
                                ].where((p) => p.trim().isNotEmpty).join(' · '),
                                stats: numbers,
                              ),
                            ),
                          ),
                        ),
                      SolarHeaderButton(
                        key: const ValueKey<String>('team-favorite'),
                        icon: favorite
                            ? CupertinoIcons.star_fill
                            : CupertinoIcons.star,
                        tooltip: favorite
                            ? 'Remove from favorites'
                            : 'Add to favorites',
                        onTap: () => controller.toggleFavoriteTeam(team),
                      ),
                    ],
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 20, 20, 0),
                  child: Text(
                    team.number,
                    style: solarTitleStyle(ink, size: 40),
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 6, 20, 0),
                  child: Text.rich(
                    TextSpan(
                      children: <InlineSpan>[
                        if (teamName.isNotEmpty)
                          TextSpan(
                            text: '$teamName\n',
                            style: TextStyle(
                              color: ink.ink,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        TextSpan(
                          text: <String>[
                            organization,
                            place,
                          ].where((p) => p.trim().isNotEmpty).join(' · '),
                        ),
                      ],
                    ),
                    style: TextStyle(
                      color: ink.muted,
                      fontSize: 14,
                      height: 1.45,
                    ),
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 20, 20, 0),
                  child: _StatGrid(stats: numbers),
                ),
                const SizedBox(height: 16),
                SolarChipRow(
                  labels: const <String>['Matches', 'Events', 'Notes'],
                  selected: _tab,
                  onSelected: (tab) => setState(() => _tab = tab),
                  trailing: SolarChip(
                    key: const ValueKey<String>('team-advanced-stats'),
                    label: 'More stats',
                    selected: _advanced,
                    onTap: () => setState(() => _advanced = !_advanced),
                  ),
                ),
                const SizedBox(height: 4),
              ];

              _loadAwards(team.number, stats);
              final eventsById = <int, EventSummary>{
                for (final e in stats.allEvents) e.id: e,
                if (widget.event != null) widget.event!.id: widget.event!,
              };
              final standings = <int, RankingRecord>{
                for (final r in stats.rankings) r.event.id: r,
              };
              if (_tab == 'Notes') {
                children.add(
                  ScoutNotesView(
                    key: ValueKey<String>('notes-${team.number}'),
                    team: team.number,
                    event: widget.event ?? _noteEvent(stats),
                  ),
                );
              } else if (_tab == 'Matches') {
                var matches = stats.matchHistory;
                if (widget.event != null) {
                  // The event this page was opened from comes first.
                  matches = <MatchSummary>[
                    ...matches.where((m) => m.event.id == widget.event!.id),
                    ...matches.where((m) => m.event.id != widget.event!.id),
                  ];
                }
                if (matches.isEmpty) {
                  children.add(
                    SolarNote(
                      loading
                          ? 'Loading matches'
                          : 'No matches this season yet.',
                      loading: loading,
                      skeleton: SolarSkeletonShape.matches,
                    ),
                  );
                } else {
                  children.add(
                    SolarMatchesByEvent(
                      matches: matches,
                      playedOnly: false,
                      highlightTeamNumber: team.number,
                      eventsById: eventsById,
                      standingsByEvent: standings,
                      awardsByEvent: _awards,
                      onTapMatch: (match) => Navigator.of(context).pushNamed(
                        MatchDetailsScreen.routeName,
                        arguments: MatchDetailsScreenArgs(
                          match: match,
                          event: eventsById[match.event.id],
                          highlightTeamNumber: team.number,
                        ),
                      ),
                    ),
                  );
                }
              } else {
                final events = List<EventSummary>.of(stats.allEvents)
                  ..sort(
                    (a, b) => (b.start ?? DateTime(0)).compareTo(
                      a.start ?? DateTime(0),
                    ),
                  );
                final upcomingIds = <int>{
                  for (final e in stats.upcomingEvents) e.id,
                };
                if (events.isEmpty) {
                  children.add(
                    SolarNote(
                      loading ? 'Loading events' : 'No events this season yet.',
                      loading: loading,
                      skeleton: SolarSkeletonShape.cards,
                    ),
                  );
                }
                for (final event in events) {
                  final standing = standings[event.id];
                  children.add(
                    SolarEventCard(
                      event: event,
                      highlighted: upcomingIds.contains(event.id),
                      detail: <String>[
                        solarPlace(event.location),
                        if (standing != null)
                          '${standing.wins}–${standing.losses}–${standing.ties}',
                        if (upcomingIds.contains(event.id)) 'Registered',
                        ...?_awards[event.id]?.map(solarAwardName),
                      ].where((p) => p.isNotEmpty).join(' · '),
                      trailing: standing == null ? null : '#${standing.rank}',
                      onTap: () => Navigator.of(context).pushNamed(
                        EventDetailsScreen.routeName,
                        arguments: event,
                      ),
                    ),
                  );
                }
              }

              return ListView(
                physics: const BouncingScrollPhysics(
                  parent: AlwaysScrollableScrollPhysics(),
                ),
                padding: const EdgeInsets.only(bottom: 48),
                children: children,
              );
            },
          ),
        );
      },
    );
  }
}

/// Stands for a stat still on its way; the grid draws it as a placeholder.
const String _pending = '…';

String _dash(bool loading) => loading ? _pending : '–';

String _rank(int? rank, bool loading) =>
    rank == null || rank <= 0 ? _dash(loading) : '#$rank';

String _fixed(double? value, bool loading, {bool signed = false}) {
  if (value == null) return _dash(loading);
  final text = value.toStringAsFixed(1);
  return signed && value > 0 ? '+$text' : text;
}

String _record(TeamStatsSnapshot stats) =>
    '${stats.totalWins}–${stats.totalLosses}–${stats.totalTies}';

/// Two columns of stats in one soft panel.
class _StatGrid extends StatelessWidget {
  const _StatGrid({required this.stats});

  final List<(String, String)> stats;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final rows = <List<(String, String)>>[];
    for (var i = 0; i < stats.length; i += 2) {
      rows.add(stats.sublist(i, (i + 2).clamp(0, stats.length)));
    }
    return AnimatedSize(
      duration: const Duration(milliseconds: 260),
      curve: Curves.easeOutCubic,
      alignment: Alignment.topCenter,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(22),
        child: ColoredBox(
          color: ink.soft,
          child: Column(
            children: <Widget>[
              for (var r = 0; r < rows.length; r++)
                Padding(
                  padding: EdgeInsets.only(top: r == 0 ? 0 : 1),
                  child: Row(
                    children: <Widget>[
                      for (var c = 0; c < 2; c++) ...<Widget>[
                        if (c == 1) const SizedBox(width: 1),
                        Expanded(
                          child: Container(
                            color: ink.soft,
                            padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
                            child: c < rows[r].length
                                ? Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: <Widget>[
                                      if (rows[r][c].$2 == _pending)
                                        const SolarShimmer(
                                          child: Padding(
                                            padding: EdgeInsets.symmetric(
                                              vertical: 5,
                                            ),
                                            child: SolarBone(
                                              width: 64,
                                              height: 23,
                                              radius: 7,
                                            ),
                                          ),
                                        )
                                      else
                                        Text(
                                          rows[r][c].$2,
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: TextStyle(
                                            color: ink.ink,
                                            fontSize: 24,
                                            fontWeight: FontWeight.w500,
                                            letterSpacing: -0.7,
                                          ),
                                        ),
                                      Text(
                                        rows[r][c].$1,
                                        style: TextStyle(
                                          color: ink.muted,
                                          fontSize: 12,
                                        ),
                                      ),
                                    ],
                                  )
                                : const SizedBox(height: 46),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
