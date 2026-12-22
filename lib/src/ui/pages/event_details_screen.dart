import 'package:flutter/material.dart';

import '../../app/solar_app_scope.dart';
import '../../models/robot_events_models.dart';
import '../services/skyloft_ratings.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_kit.dart';
import '../widgets/solar_refresh_indicator.dart';
import '../widgets/solar_match_row.dart';
import 'event_team_screen.dart';
import 'match_details_screen.dart';

/// One event: its matches, standings, skills, awards and teams. Events with
/// several divisions get a division picker.
class EventDetailsScreen extends StatefulWidget {
  const EventDetailsScreen({
    required this.event,
    this.initialTab = 'Matches',
    this.initialDivisionId,
    this.highlightTeamNumber,
    super.key,
  });

  static const routeName = '/event-details';

  final EventSummary event;
  final String initialTab;
  final int? initialDivisionId;
  final String? highlightTeamNumber;

  @override
  State<EventDetailsScreen> createState() => _EventDetailsScreenState();
}

class _EventDetailsScreenState extends State<EventDetailsScreen> {
  static const List<String> _tabs = <String>[
    'Matches',
    'Standings',
    'Skills',
    'Awards',
    'Teams',
  ];

  late String _tab = _tabs.contains(widget.initialTab)
      ? widget.initialTab
      : 'Matches';
  late int _division = _startDivision();
  bool _advanced = false;
  final _reloadIndicator = GlobalKey<RefreshIndicatorState>();
  final _tabGuide = GlobalKey();

  final Map<int, Future<List<MatchSummary>>> _matches =
      <int, Future<List<MatchSummary>>>{};
  final Map<int, Future<List<RankingRecord>>> _rankings =
      <int, Future<List<RankingRecord>>>{};
  final Map<int, Future<Map<String, SkyloftRating>>> _ratings =
      <int, Future<Map<String, SkyloftRating>>>{};
  Future<List<SkillAttempt>>? _skills;
  Future<List<AwardSummary>>? _awards;
  Future<List<TeamSummary>>? _teams;

  int _startDivision() {
    final divisions = widget.event.divisions;
    if (widget.initialDivisionId != null) return widget.initialDivisionId!;
    return divisions.isEmpty ? 1 : divisions.first.id;
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (widget.initialDivisionId == null) {
      final mine = SolarAppScope.of(
        context,
      ).currentTeamDivisionForEvent(widget.event.id);
      if (mine != null && mine.id != _division) {
        _division = mine.id;
      }
    }
  }

  bool _guideIsBehindHeader() {
    final guide = _tabGuide.currentContext?.findRenderObject();
    return guide is RenderBox &&
        guide.attached &&
        guide.localToGlobal(Offset.zero).dy + guide.size.height <=
            MediaQuery.paddingOf(context).top + 54;
  }

  Widget _guide({Key? key}) => SolarSegments(
    key: key,
    labels: _tabs,
    selected: _tab,
    onSelected: (tab) => setState(() => _tab = tab),
  );

  Future<void> _reloadTab() {
    final controller = SolarAppScope.of(context);
    final eventId = widget.event.id;
    final division = _division;
    late Future<Object> request;

    setState(() {
      switch (_tab) {
        case 'Standings':
          final rows = controller.fetchDivisionRankings(
            eventId: eventId,
            divisionId: division,
            force: true,
          );
          _rankings[division] = rows;
          final ratings = rows.then(
            (rows) => SkyloftRatings.instance.forTeams(
              controller,
              rows.map((r) => r.team.number),
            ),
          );
          _ratings[division] = ratings;
          request = Future.wait<Object>([rows, ratings]);
        case 'Skills':
          request = _skills = controller.fetchEventSkills(eventId, force: true);
        case 'Awards':
          request = _awards = controller.fetchEventAwards(eventId, force: true);
        case 'Teams':
          request = _teams = controller.fetchEventTeams(eventId, force: true);
        default:
          request = _matches[division] = controller.fetchDivisionMatches(
            eventId: eventId,
            divisionId: division,
            force: true,
          );
      }
    });

    return solarRefresh(() async {
      await request;
    });
  }

  SolarRoundButton _reloadButton({double size = 44}) => SolarRoundButton(
    icon: Icons.refresh_rounded,
    tooltip: 'Reload event results',
    size: size,
    onTap: () => _reloadIndicator.currentState?.show(),
  );

  @override
  Widget build(BuildContext context) {
    final controller = SolarAppScope.of(context);
    final ink = SolarInk.of(context);
    final event = widget.event;
    final mine =
        widget.highlightTeamNumber ?? controller.currentAccount?.team.number;
    final reducedMotion = MediaQuery.disableAnimationsOf(context);

    return AnimatedBuilder(
      animation: controller,
      builder: (context, _) {
        final bookmarked = controller.isBookmarkedEvent(event.id);
        final children = <Widget>[
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 20),
            child: SolarBackHeader(
              caption: event.eventType.trim().isEmpty
                  ? ''
                  : _titleCase(event.eventType),
              actions: <Widget>[
                _reloadButton(),
                SolarRoundButton(
                  key: const ValueKey<String>('event-bookmark'),
                  icon: bookmarked
                      ? Icons.star_rounded
                      : Icons.star_outline_rounded,
                  tooltip: bookmarked ? 'Remove from saved' : 'Save event',
                  onTap: () => controller.toggleBookmarkedEvent(event),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 20, 20, 0),
            child: Text(
              event.name,
              maxLines: 4,
              overflow: TextOverflow.ellipsis,
              style: solarTitleStyle(
                ink,
                size: event.name.length > 40 ? 28 : 34,
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 6, 20, 0),
            child: Text(
              <String>[
                solarDateRange(event.start, event.end),
                if (event.location.venue.trim().isNotEmpty)
                  event.location.venue.trim(),
                solarPlace(event.location),
              ].where((p) => p.isNotEmpty).join(' · '),
              style: TextStyle(color: ink.muted, fontSize: 13, height: 1.4),
            ),
          ),
          SolarMatchJumpMark(
            sku: event.sku,
            label: 'Match jumps',
            padding: const EdgeInsets.fromLTRB(20, 4, 20, 0),
          ),
          if (event.divisions.length > 1) ...<Widget>[
            const SizedBox(height: 14),
            SolarChipRow(
              labels: <String>[for (final d in event.divisions) d.name],
              selected: event.divisions
                  .firstWhere(
                    (d) => d.id == _division,
                    orElse: () => event.divisions.first,
                  )
                  .name,
              onSelected: (name) => setState(
                () => _division = event.divisions
                    .firstWhere((d) => d.name == name)
                    .id,
              ),
            ),
          ],
          const SizedBox(height: 14),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 20),
            child: _guide(key: _tabGuide),
          ),
          if (_tab == 'Standings')
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 10, 20, 0),
              child: Align(
                alignment: Alignment.centerLeft,
                child: SolarChip(
                  key: const ValueKey<String>('event-advanced-stats'),
                  label: 'More stats',
                  selected: _advanced,
                  onTap: () => setState(() => _advanced = !_advanced),
                ),
              ),
            ),
          AnimatedSwitcher(
            duration: reducedMotion
                ? Duration.zero
                : const Duration(milliseconds: 215),
            reverseDuration: reducedMotion
                ? Duration.zero
                : const Duration(milliseconds: 140),
            switchInCurve: Curves.easeOutCubic,
            switchOutCurve: Curves.easeInCubic,
            layoutBuilder: (current, previous) => Stack(
              children: [
                for (final child in previous)
                  Positioned(
                    top: 0,
                    left: 0,
                    right: 0,
                    child: ExcludeSemantics(child: IgnorePointer(child: child)),
                  ),
                ?current,
              ],
            ),
            transitionBuilder: (child, animation) => FadeTransition(
              opacity: animation,
              child: SlideTransition(
                position: Tween<Offset>(
                  begin: const Offset(0, 0.008),
                  end: Offset.zero,
                ).animate(animation),
                child: child,
              ),
            ),
            child: KeyedSubtree(
              key: ValueKey<String>('$_tab-$_division-$_advanced'),
              child: switch (_tab) {
                'Standings' => _standings(context, mine),
                'Skills' => _skillsTab(context, mine),
                'Awards' => _awardsTab(context),
                'Teams' => _teamsTab(context, mine),
                _ => _matchesTab(context, mine),
              },
            ),
          ),
        ];
        return SolarPage(
          collapsedTitle: event.name,
          collapsedPinned: _guide(),
          showCollapsedPinned: _guideIsBehindHeader,
          collapsedActions: <Widget>[
            _reloadButton(size: 36),
            SolarRoundButton(
              icon: bookmarked
                  ? Icons.star_rounded
                  : Icons.star_outline_rounded,
              tooltip: bookmarked ? 'Remove from saved' : 'Save event',
              size: 36,
              onTap: () => controller.toggleBookmarkedEvent(event),
            ),
          ],
          child: SolarRefreshIndicator(
            indicatorKey: _reloadIndicator,
            top: 96,
            onRefresh: _reloadTab,
            child: ListView(
              physics: const BouncingScrollPhysics(
                parent: AlwaysScrollableScrollPhysics(),
              ),
              padding: const EdgeInsets.only(bottom: 48),
              children: children,
            ),
          ),
        );
      },
    );
  }

  Widget _matchesTab(BuildContext context, String? mine) {
    final controller = SolarAppScope.of(context);
    final future = _matches.putIfAbsent(
      _division,
      () => controller.fetchDivisionMatches(
        eventId: widget.event.id,
        divisionId: _division,
      ),
    );
    return FutureBuilder<List<MatchSummary>>(
      future: future,
      builder: (context, snapshot) {
        final matches = snapshot.data;
        if (matches == null) {
          return SolarNote(
            snapshot.hasError
                ? "Matches didn't load. Pull down to retry."
                : 'Loading matches',
            loading: !snapshot.hasError,
            skeleton: SolarSkeletonShape.matches,
            skeletonCount: 9,
          );
        }
        if (matches.isEmpty) {
          return const SolarNote('No matches up yet.');
        }
        final groups = <String, List<MatchSummary>>{};
        for (final match in matches) {
          groups
              .putIfAbsent(_roundGroup(match.round), () => <MatchSummary>[])
              .add(match);
        }
        final order = <String>[
          'Finals',
          'Semifinals',
          'Quarterfinals',
          'Round of 16',
          'Eliminations',
          'Qualifications',
          'Practice',
        ];
        final mineKey = mine?.trim().toUpperCase();
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            for (final name in order)
              if (groups[name] != null)
                SolarCollapsible(
                  title: name,
                  subtitle: '${groups[name]!.length} matches',
                  initiallyOpen:
                      name == order.firstWhere((n) => groups[n] != null) ||
                      (mineKey != null &&
                          groups[name]!.any(
                            (m) => m.alliances.any(
                              (a) => a.teams.any(
                                (t) => t.number.trim().toUpperCase() == mineKey,
                              ),
                            ),
                          ) &&
                          name == 'Qualifications'),
                  children: <Widget>[
                    for (final match
                        in (groups[name]!..sort(
                          (a, b) => _matchOrder(b).compareTo(_matchOrder(a)),
                        )))
                      Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 20),
                        child: SolarMatchRow(
                          match: match,
                          highlightTeamNumber: mine,
                          onTap: () => Navigator.of(context).pushNamed(
                            MatchDetailsScreen.routeName,
                            arguments: MatchDetailsScreenArgs(
                              match: match,
                              event: widget.event,
                              highlightTeamNumber: mine,
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
          ],
        );
      },
    );
  }

  Widget _standings(BuildContext context, String? mine) {
    final controller = SolarAppScope.of(context);
    final ink = SolarInk.of(context);
    _teams ??= controller.fetchEventTeams(widget.event.id);
    final future = _rankings.putIfAbsent(
      _division,
      () => controller.fetchDivisionRankings(
        eventId: widget.event.id,
        divisionId: _division,
      ),
    );
    final ratings = _ratings.putIfAbsent(
      _division,
      () => future.then(
        (rows) => SkyloftRatings.instance.forTeams(
          controller,
          rows.map((r) => r.team.number),
        ),
      ),
    );
    return FutureBuilder<List<Object>>(
      future: Future.wait<Object>(<Future<Object>>[future, _teams!, ratings]),
      builder: (context, snapshot) {
        if (!snapshot.hasData) {
          return SolarNote(
            snapshot.hasError
                ? "Standings didn't load. Pull down to retry."
                : 'Loading standings',
            loading: !snapshot.hasError,
          );
        }
        final rankings = (snapshot.data![0] as List<RankingRecord>).toList()
          ..sort((a, b) => a.rank.compareTo(b.rank));
        final teams = <String, TeamSummary>{
          for (final t in snapshot.data![1] as List<TeamSummary>)
            t.number.trim().toUpperCase(): t,
        };
        final rated = snapshot.data![2] as Map<String, SkyloftRating>;
        if (rankings.isEmpty) {
          return const SolarNote('No standings yet.');
        }
        final mineKey = mine?.trim().toUpperCase();
        return Column(
          children: <Widget>[
            const SizedBox(height: 6),
            for (final r in rankings)
              _StandingRow(
                ranking: r,
                name:
                    teams[r.team.number.trim().toUpperCase()]?.teamName ??
                    r.team.name,
                mine: r.team.number.trim().toUpperCase() == mineKey,
                advanced: _advanced,
                opr: rated[r.team.number.trim().toUpperCase()]?.opr,
                dpr: rated[r.team.number.trim().toUpperCase()]?.dpr,
                ccwm: rated[r.team.number.trim().toUpperCase()]?.ccwm,
                onTap: () => _openTeam(context, r.team, teams),
              ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
              child: Text(
                _advanced
                    ? 'OPR, DPR and CCWM cover the whole season.'
                    : 'WP: win points. AP: auton points. SP: strength of schedule.',
                style: TextStyle(color: ink.muted, fontSize: 12),
              ),
            ),
          ],
        );
      },
    );
  }

  Widget _skillsTab(BuildContext context, String? mine) {
    _skills ??= SolarAppScope.of(context).fetchEventSkills(widget.event.id);
    return FutureBuilder<List<SkillAttempt>>(
      future: _skills,
      builder: (context, snapshot) {
        final attempts = snapshot.data;
        if (attempts == null) {
          return SolarNote(
            snapshot.hasError
                ? "Skills didn't load. Pull down to retry."
                : 'Loading skills',
            loading: !snapshot.hasError,
          );
        }
        final best = <String, (TeamReference, int, int)>{};
        for (final a in attempts) {
          final key = a.team.number.trim().toUpperCase();
          final current = best[key] ?? (a.team, 0, 0);
          final driver = a.type.toLowerCase().contains('driver');
          best[key] = (
            a.team,
            driver ? (a.score > current.$2 ? a.score : current.$2) : current.$2,
            driver ? current.$3 : (a.score > current.$3 ? a.score : current.$3),
          );
        }
        final rows = best.values.toList()
          ..sort((a, b) => (b.$2 + b.$3).compareTo(a.$2 + a.$3));
        if (rows.isEmpty) {
          return const SolarNote('Nobody has run skills yet.');
        }
        final mineKey = mine?.trim().toUpperCase();
        final ink = SolarInk.of(context);
        return Column(
          children: <Widget>[
            const SizedBox(height: 6),
            for (var i = 0; i < rows.length; i++)
              SolarRow(
                leading: SizedBox(
                  width: 36,
                  child: Text(
                    '${i + 1}',
                    style: TextStyle(
                      color: ink.ink,
                      fontSize: 22,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ),
                title: rows[i].$1.number,
                subtitle: rows[i].$1.number.trim().toUpperCase() == mineKey
                    ? 'You'
                    : null,
                trailing: Column(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: <Widget>[
                    Text(
                      '${rows[i].$2 + rows[i].$3}',
                      style: TextStyle(
                        color: ink.ink,
                        fontSize: 20,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                    Text(
                      '${rows[i].$2} driver · ${rows[i].$3} auto',
                      style: TextStyle(color: ink.muted, fontSize: 11.5),
                    ),
                  ],
                ),
                onTap: () => _openTeam(context, rows[i].$1, const {}),
              ),
          ],
        );
      },
    );
  }

  Widget _awardsTab(BuildContext context) {
    _awards ??= SolarAppScope.of(context).fetchEventAwards(widget.event.id);
    return FutureBuilder<List<AwardSummary>>(
      future: _awards,
      builder: (context, snapshot) {
        final awards = snapshot.data;
        if (awards == null) {
          return SolarNote(
            snapshot.hasError
                ? "Awards didn't load. Pull down to retry."
                : 'Loading awards',
            loading: !snapshot.hasError,
            skeleton: SolarSkeletonShape.line,
          );
        }
        if (awards.isEmpty) {
          return const SolarNote('No awards yet.');
        }
        final sorted = List<AwardSummary>.of(awards)
          ..sort((a, b) => a.order.compareTo(b.order));
        return Column(
          children: <Widget>[
            const SizedBox(height: 6),
            for (final award in sorted)
              SolarRow(
                title: award.title.replaceAll(RegExp(r'\s*\(.*\)$'), ''),
                subtitle: award.recipients.isEmpty
                    ? 'Not given yet'
                    : award.recipients.join(', '),
              ),
          ],
        );
      },
    );
  }

  Widget _teamsTab(BuildContext context, String? mine) {
    _teams ??= SolarAppScope.of(context).fetchEventTeams(widget.event.id);
    final ink = SolarInk.of(context);
    return FutureBuilder<List<TeamSummary>>(
      future: _teams,
      builder: (context, snapshot) {
        final teams = snapshot.data;
        if (teams == null) {
          return SolarNote(
            snapshot.hasError
                ? "Teams didn't load. Pull down to retry."
                : 'Loading teams',
            loading: !snapshot.hasError,
          );
        }
        if (teams.isEmpty) {
          return const SolarNote('Nobody has signed up yet.');
        }
        final sorted = List<TeamSummary>.of(teams)
          ..sort((a, b) => _teamSortKey(a).compareTo(_teamSortKey(b)));
        final mineKey = mine?.trim().toUpperCase();
        return Column(
          children: <Widget>[
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 14, 20, 4),
              child: Align(
                alignment: Alignment.centerLeft,
                child: Text(
                  '${teams.length} teams',
                  style: solarLabelStyle(ink),
                ),
              ),
            ),
            for (final team in sorted)
              SolarRow(
                title: team.number,
                subtitle: <String>[
                  team.teamName,
                  solarPlace(team.location),
                ].where((p) => p.trim().isNotEmpty).join(' · '),
                trailing: team.number.trim().toUpperCase() == mineKey
                    ? Text(
                        'You',
                        style: TextStyle(
                          color: ink.blue,
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                        ),
                      )
                    : Icon(
                        Icons.chevron_right_rounded,
                        color: ink.muted,
                        size: 18,
                      ),
                onTap: () => openSolarEventTeamScreen(
                  context,
                  event: widget.event,
                  team: team,
                  highlightTeamNumber: team.number,
                ),
              ),
          ],
        );
      },
    );
  }

  void _openTeam(
    BuildContext context,
    TeamReference team,
    Map<String, TeamSummary> teams,
  ) {
    final summary =
        teams[team.number.trim().toUpperCase()] ??
        SolarAppScope.of(context).resolveKnownTeamSummary(
          teamNumber: team.number,
          teamId: team.id,
          teamName: team.name,
        );
    openSolarEventTeamScreen(
      context,
      event: widget.event,
      team: summary,
      highlightTeamNumber: team.number,
    );
  }
}

String _titleCase(String value) => value
    .split(RegExp(r'[\s_]+'))
    .where((w) => w.isNotEmpty)
    .map((w) => w[0].toUpperCase() + w.substring(1).toLowerCase())
    .join(' ');

String _teamSortKey(TeamSummary team) {
  final digits = RegExp(r'^\d+').firstMatch(team.number)?.group(0) ?? '';
  return '${digits.padLeft(8, '0')}${team.number}';
}

int _matchOrder(MatchSummary match) =>
    (match.scheduled ?? match.started)?.millisecondsSinceEpoch ??
    match.matchNumber * 1000 + match.instance;

String _roundGroup(MatchRound round) => switch (round) {
  MatchRound.finals => 'Finals',
  MatchRound.semifinals => 'Semifinals',
  MatchRound.quarterfinals => 'Quarterfinals',
  MatchRound.round16 => 'Round of 16',
  MatchRound.round32 ||
  MatchRound.round64 ||
  MatchRound.round128 => 'Eliminations',
  MatchRound.practice => 'Practice',
  _ => 'Qualifications',
};

class _StandingRow extends StatelessWidget {
  const _StandingRow({
    required this.ranking,
    required this.name,
    required this.mine,
    required this.advanced,
    required this.opr,
    required this.dpr,
    required this.ccwm,
    required this.onTap,
  });

  final RankingRecord ranking;
  final String name;
  final bool mine;
  final bool advanced;
  final double? opr;
  final double? dpr;
  final double? ccwm;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    String fixed(double? v) => v == null ? '–' : v.toStringAsFixed(1);
    final stats = <(String, String)>[
      ('WP', '${ranking.wp}'),
      ('AP', '${ranking.ap}'),
      ('SP', '${ranking.sp}'),
      if (advanced) ...<(String, String)>[
        ('OPR', fixed(opr)),
        ('DPR', fixed(dpr)),
        ('CCWM', fixed(ccwm)),
      ],
    ];
    final body = Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        SizedBox(
          width: 40,
          child: Text(
            mine ? 'You' : '${ranking.rank}',
            style: mine
                ? TextStyle(
                    color: ink.blue,
                    fontSize: 12,
                    height: 2,
                    fontWeight: FontWeight.w700,
                  )
                : TextStyle(
                    color: ink.ink,
                    fontSize: 22,
                    fontWeight: FontWeight.w500,
                    letterSpacing: -0.6,
                  ),
          ),
        ),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Row(
                children: <Widget>[
                  Expanded(
                    child: Text.rich(
                      TextSpan(
                        children: <InlineSpan>[
                          TextSpan(
                            text: ranking.team.number,
                            style: TextStyle(
                              color: ink.ink,
                              fontSize: 15,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          if (name.trim().isNotEmpty &&
                              name.trim() != ranking.team.number)
                            TextSpan(
                              text: '  $name',
                              style: TextStyle(
                                color: mine ? ink.sub : ink.muted,
                                fontSize: 12.5,
                              ),
                            ),
                        ],
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  Text(
                    mine
                        ? '#${ranking.rank} · ${ranking.wins}–${ranking.losses}–${ranking.ties}'
                        : '${ranking.wins}–${ranking.losses}–${ranking.ties}',
                    style: TextStyle(
                      color: ink.ink,
                      fontSize: 14,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              Row(
                children: <Widget>[
                  for (final (label, value) in stats)
                    Expanded(
                      child: SolarStat(
                        value: value,
                        label: label,
                        valueSize: 13,
                      ),
                    ),
                  for (var i = stats.length; i < 6; i++)
                    const Expanded(child: SizedBox()),
                ],
              ),
            ],
          ),
        ),
      ],
    );
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 20),
      child: SolarPressable(
        onTap: onTap,
        child: mine
            ? Container(
                margin: const EdgeInsets.symmetric(vertical: 6),
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: ink.card,
                  borderRadius: BorderRadius.circular(22),
                ),
                child: body,
              )
            : Container(
                padding: const EdgeInsets.symmetric(vertical: 11),
                decoration: BoxDecoration(
                  border: Border(bottom: BorderSide(color: ink.line)),
                ),
                child: body,
              ),
      ),
    );
  }
}
