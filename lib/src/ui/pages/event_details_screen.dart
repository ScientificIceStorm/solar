import 'dart:async';

import 'package:flutter/cupertino.dart' show CupertinoIcons;
import 'package:flutter/material.dart';

import '../../app/app_session_controller.dart';
import '../../app/solar_app_scope.dart';
import '../../core/solar_event_freshness.dart';
import '../../models/robot_events_models.dart';
import '../../services/solar_public_event_page.dart';
import '../services/skyloft_event_info.dart';
import '../services/skyloft_ratings.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_bracket.dart';
import '../widgets/solar_kit.dart';
import '../widgets/solar_refresh_indicator.dart';
import '../widgets/solar_match_row.dart';
import '../widgets/solar_video.dart';
import 'alliance_selection_screen.dart';
import 'event_team_screen.dart';
import 'match_details_screen.dart';

/// One event: its matches, standings, skills, awards, teams and the
/// organizer's info (stream, agenda). Events with several divisions get a
/// division picker, and every list can be narrowed to a team.
class EventDetailsScreen extends StatefulWidget {
  const EventDetailsScreen({
    required this.event,
    this.initialTab,
    this.initialDivisionId,
    this.highlightTeamNumber,
    super.key,
  });

  static const routeName = '/event-details';

  final EventSummary event;

  /// The tab to open on; by default the first one.
  final String? initialTab;
  final int? initialDivisionId;
  final String? highlightTeamNumber;

  @override
  State<EventDetailsScreen> createState() => _EventDetailsScreenState();
}

class _EventDetailsScreenState extends State<EventDetailsScreen> {
  /// What the tabs follow: has the division posted standings, and have
  /// eliminations started? Learned from the loaded data, guessed from the
  /// event's dates until then.
  final Map<int, bool> _hasStandings = <int, bool>{};
  final Map<int, bool> _hasElims = <int, bool>{};
  final Set<int> _learning = <int>{};

  /// Before the event (no standings yet) the teams and the organizer's info
  /// come first. The bracket only appears once eliminations start. Skills
  /// and awards are last.
  List<String> get _tabs {
    final started =
        _hasStandings[_division] ??
        (widget.event.start != null &&
            !widget.event.start!.isAfter(DateTime.now()));
    final elims = _hasElims[_division] ?? false;
    return <String>[
      if (started) ...<String>['Matches', 'Standings'],
      if (elims) 'Bracket',
      'Teams',
      'Info',
      if (!started) 'Matches',
      'Skills',
      'Awards',
    ];
  }

  late String? _picked = widget.initialTab;

  /// The open tab: the one picked if it's showing, else the first.
  String get _tab {
    final tabs = _tabs;
    final picked = _picked;
    return picked != null && tabs.contains(picked) ? picked : tabs.first;
  }

  /// Loads the division's matches and standings once, so the tabs can
  /// settle (and the Matches and Standings tabs open instantly).
  void _learnDivision(AppSessionController controller) {
    final division = _division;
    if (!_learning.add(division)) return;
    final matches = _matches.putIfAbsent(
      division,
      () => controller.fetchDivisionMatches(
        eventId: widget.event.id,
        divisionId: division,
      ),
    );
    final rankings = _rankings.putIfAbsent(
      division,
      () => controller.fetchDivisionRankings(
        eventId: widget.event.id,
        divisionId: division,
      ),
    );
    matches.then((list) {
      final elims = bracketRounds(list).isNotEmpty;
      if (mounted && _hasElims[division] != elims) {
        setState(() => _hasElims[division] = elims);
      }
    }, onError: (_) {});
    rankings.then((rows) {
      final has = rows.isNotEmpty;
      if (mounted && _hasStandings[division] != has) {
        setState(() => _hasStandings[division] = has);
      }
    }, onError: (_) {});
  }

  late int _division = _startDivision();
  bool _advanced = false;
  final _matchGroupOpen = <(int, String), bool>{};
  final _reloadIndicator = GlobalKey<RefreshIndicatorState>();
  final _tabGuide = GlobalKey();
  final _pinnedTabGuide = GlobalKey();
  final _showStandingSummary = ValueNotifier(false);
  GlobalKey? _ownStandingRow;

  /// Narrows matches, standings, skills, awards and teams to matching teams.
  final TextEditingController _search = TextEditingController();
  String _query = '';

  /// Teams tab order: by number, or by Solar score (best first).
  bool _teamsBySolar = false;
  Future<Map<String, SkyloftRating>>? _teamRatings;
  Future<SkyloftEventInfo>? _info;
  Timer? _webcastRefresh;

  final Map<int, Future<List<MatchSummary>>> _matches =
      <int, Future<List<MatchSummary>>>{};
  final Map<int, Future<List<RankingRecord>>> _rankings =
      <int, Future<List<RankingRecord>>>{};
  final Map<int, Future<Map<String, SkyloftRating>>> _ratings =
      <int, Future<Map<String, SkyloftRating>>>{};
  Future<List<SkillAttempt>>? _skills;
  Future<List<AwardSummary>>? _awards;
  Future<List<TeamSummary>>? _teams;

  @override
  void initState() {
    super.initState();
    if (widget.event.start != null) {
      _webcastRefresh = Timer.periodic(const Duration(minutes: 2), (_) {
        if (ModalRoute.of(context)?.isCurrent != true ||
            WidgetsBinding.instance.lifecycleState !=
                AppLifecycleState.resumed ||
            !solarEventIsUnderway(widget.event, DateTime.now()))
          return;
        setState(
          () => _info = SkyloftEvents.instance.info(
            widget.event.sku,
            force: true,
          ),
        );
      });
    }
  }

  @override
  void dispose() {
    _webcastRefresh?.cancel();
    _search.dispose();
    _showStandingSummary.dispose();
    super.dispose();
  }

  /// Whether a team matches the search box (number or name, any part).
  bool _hit(String number, [String name = '']) {
    final q = _query.trim();
    if (q.isEmpty) return true;
    return number.toUpperCase().contains(q.toUpperCase()) ||
        name.toLowerCase().contains(q.toLowerCase());
  }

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
    // Scrolled so far past that the list has let go of it.
    if (guide == null) return true;
    return guide is RenderBox &&
        guide.attached &&
        guide.localToGlobal(Offset.zero).dy + guide.size.height <=
            MediaQuery.paddingOf(context).top + 54;
  }

  Widget _guide({Key? key}) => SolarSegments(
    key: key,
    labels: _tabs,
    selected: _tab,
    onSelected: (tab) => setState(() => _picked = tab),
  );

  void _updateStandingSummary() {
    if (!mounted) return;
    final row = _ownStandingRow?.currentContext?.findRenderObject();
    if (_tab != 'Standings' ||
        row is! RenderBox ||
        !row.attached ||
        !row.hasSize) {
      _showStandingSummary.value = false;
      return;
    }
    var cutoff = MediaQuery.paddingOf(context).top + 54;
    final guide = _pinnedTabGuide.currentContext?.findRenderObject();
    if (_guideIsBehindHeader() &&
        guide is RenderBox &&
        guide.attached &&
        guide.hasSize) {
      cutoff = guide.localToGlobal(Offset(0, guide.size.height)).dy + 8;
    }
    _showStandingSummary.value =
        row.localToGlobal(Offset(0, row.size.height)).dy <= cutoff;
  }

  void _returnToStanding() {
    final row = _ownStandingRow?.currentContext;
    if (row == null) return;
    Scrollable.ensureVisible(
      row,
      alignment: 0.36,
      duration: MediaQuery.disableAnimationsOf(context)
          ? Duration.zero
          : const Duration(milliseconds: 300),
      curve: Curves.easeOutCubic,
    );
  }

  Future<void> _reloadTab() {
    final controller = SolarAppScope.of(context);
    final eventId = widget.event.id;
    final division = _division;
    late Future<Object> request;
    // Standings may have been posted, or eliminations started, since.
    _learning.remove(division);
    final info = SkyloftEvents.instance.info(widget.event.sku, force: true);

    setState(() {
      _info = info;
      switch (_tab) {
        case 'Standings':
          final rows = controller.fetchDivisionRankings(
            eventId: eventId,
            divisionId: division,
            force: true,
          );
          _rankings[division] = rows;
          _ratings.remove(division);
          request = rows;
          if (_advanced) {
            request = Future.wait<Object>([
              rows,
              _standingRatings(controller, rows),
            ]);
          }
        case 'Skills':
          request = _skills = controller.fetchEventSkills(eventId, force: true);
        case 'Awards':
          request = _awards = controller.fetchEventAwards(eventId, force: true);
        case 'Teams':
          request = _teams = controller.fetchEventTeams(eventId, force: true);
        case 'Info':
          request = info;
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

  SolarHeaderButton _reloadButton({bool compact = false}) => SolarHeaderButton(
    icon: CupertinoIcons.arrow_clockwise,
    tooltip: 'Reload event results',
    compact: compact,
    onTap: () => _reloadIndicator.currentState?.show(),
  );

  @override
  Widget build(BuildContext context) {
    final controller = SolarAppScope.of(context);
    final ink = SolarInk.of(context);
    final event = widget.event;
    final mine =
        widget.highlightTeamNumber ?? controller.currentAccount?.team.number;
    _learnDivision(controller);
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
                SolarHeaderButton(
                  key: const ValueKey<String>('event-bookmark'),
                  icon: bookmarked
                      ? CupertinoIcons.star_fill
                      : CupertinoIcons.star,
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
          _EventWatchButton(
            event: event,
            info: _info ??= SkyloftEvents.instance.info(event.sku),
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
          if (_tab != 'Info')
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
              child: SizedBox(
                height: 46,
                child: SolarSearchPill(
                  key: const ValueKey<String>('event-team-search'),
                  hint: 'Find a team',
                  controller: _search,
                  onChanged: (value) => setState(() {
                    _query = value;
                    _matchGroupOpen.clear();
                  }),
                ),
              ),
            ),
          if (_tab == 'Teams')
            SolarChipRow(
              key: const ValueKey<String>('event-teams-order'),
              padding: const EdgeInsets.fromLTRB(20, 10, 20, 0),
              labels: const <String>['By number', 'By Solar score'],
              selected: _teamsBySolar ? 'By Solar score' : 'By number',
              onSelected: (label) =>
                  setState(() => _teamsBySolar = label == 'By Solar score'),
            ),
          if (_tab == 'Standings')
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 10, 20, 0),
              child: Row(
                children: <Widget>[
                  SolarChip(
                    key: const ValueKey<String>('event-advanced-stats'),
                    label: 'More stats',
                    selected: _advanced,
                    onTap: () => setState(() => _advanced = !_advanced),
                  ),
                  const SizedBox(width: 8),
                  SolarChip(
                    key: const ValueKey<String>('event-pick-list'),
                    label: 'Pick list',
                    selected: false,
                    onTap: () => AllianceSelectionScreen.open(
                      context,
                      event: event,
                      divisionId: _division,
                    ),
                  ),
                ],
              ),
            ),
        ];
        return SolarPage(
          collapsedTitle: event.name,
          collapsedPinned: _guide(key: _pinnedTabGuide),
          showCollapsedPinned: _guideIsBehindHeader,
          collapsedActions: <Widget>[
            _reloadButton(compact: true),
            SolarHeaderButton(
              icon: bookmarked ? CupertinoIcons.star_fill : CupertinoIcons.star,
              tooltip: bookmarked ? 'Remove from saved' : 'Save event',
              compact: true,
              onTap: () => controller.toggleBookmarkedEvent(event),
            ),
          ],
          child: Stack(
            fit: StackFit.expand,
            children: [
              NotificationListener<ScrollNotification>(
                onNotification: (notification) {
                  if (notification.depth == 0 &&
                      notification.metrics.axis == Axis.vertical) {
                    _updateStandingSummary();
                  }
                  return false;
                },
                child: SolarRefreshIndicator(
                  indicatorKey: _reloadIndicator,
                  top: 96,
                  onRefresh: _reloadTab,
                  child: CustomScrollView(
                    physics: const BouncingScrollPhysics(
                      parent: AlwaysScrollableScrollPhysics(),
                    ),
                    slivers: [
                      SliverList.list(children: children),
                      // A new tab (or order) fades in.
                      TweenAnimationBuilder<double>(
                        key: ValueKey<String>(
                          '$_tab-$_division-$_advanced-$_teamsBySolar-${_query.trim().isNotEmpty}',
                        ),
                        tween: Tween<double>(begin: 0, end: 1),
                        duration: reducedMotion
                            ? Duration.zero
                            : const Duration(milliseconds: 215),
                        curve: Curves.easeOutCubic,
                        builder: (context, opacity, sliver) =>
                            SliverOpacity(opacity: opacity, sliver: sliver),
                        child: switch (_tab) {
                          'Matches' => _matchesTab(context, mine),
                          'Standings' => _standings(context, mine),
                          _ => SliverToBoxAdapter(
                            child: switch (_tab) {
                              'Bracket' => _bracketTab(context, mine),
                              'Skills' => _skillsTab(context, mine),
                              'Awards' => _awardsTab(context),
                              'Teams' => _teamsTab(context, mine),
                              _ => _infoTab(context),
                            },
                          ),
                        },
                      ),
                      SliverToBoxAdapter(
                        child: SizedBox(
                          height: _tab == 'Standings'
                              ? MediaQuery.paddingOf(context).bottom + 78
                              : 48,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              if (_tab == 'Standings' && mine != null)
                Positioned(
                  left: 20,
                  right: 20,
                  bottom: 0,
                  child: SafeArea(
                    top: false,
                    minimum: const EdgeInsets.only(bottom: 10),
                    child: ValueListenableBuilder<bool>(
                      valueListenable: _showStandingSummary,
                      child: FutureBuilder<List<RankingRecord>>(
                        future: _rankings[_division],
                        builder: (context, snapshot) {
                          final ranking = snapshot.data
                              ?.where(
                                (r) =>
                                    r.team.number.trim().toUpperCase() ==
                                    mine.trim().toUpperCase(),
                              )
                              .firstOrNull;
                          if (ranking == null) return const SizedBox.shrink();
                          return _StandingSummary(
                            ranking: ranking,
                            onTap: _returnToStanding,
                          );
                        },
                      ),
                      builder: (context, visible, summary) =>
                          visible ? summary! : const SizedBox.shrink(),
                    ),
                  ),
                ),
            ],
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
          return SliverToBoxAdapter(
            child: SolarNote(
              snapshot.hasError
                  ? "Matches didn't load. Pull down to retry."
                  : 'Loading matches',
              loading: !snapshot.hasError,
              skeleton: SolarSkeletonShape.matches,
              skeletonCount: 9,
            ),
          );
        }
        if (matches.isEmpty) {
          return const SliverToBoxAdapter(
            child: SolarNote('No matches up yet.'),
          );
        }
        final filtering = _query.trim().isNotEmpty;
        final shown = filtering
            ? matches
                  .where(
                    (m) => m.alliances.any(
                      (a) => a.teams.any((t) => _hit(t.number, t.name)),
                    ),
                  )
                  .toList()
            : matches;
        if (shown.isEmpty) {
          return SliverToBoxAdapter(
            child: SolarNote('No matches for “${_query.trim()}”.'),
          );
        }
        final groups = <String, List<MatchSummary>>{};
        for (final match in shown) {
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
        final names = order.where(groups.containsKey);
        return SliverMainAxisGroup(
          slivers: [
            for (final name in names)
              _matchGroup(
                name,
                groups[name]!,
                mine,
                initiallyOpen:
                    filtering ||
                    name == names.first ||
                    (name == 'Qualifications' &&
                        mineKey != null &&
                        groups[name]!.any(
                          (m) => m.alliances.any(
                            (a) => a.teams.any(
                              (t) => t.number.trim().toUpperCase() == mineKey,
                            ),
                          ),
                        )),
              ),
          ],
        );
      },
    );
  }

  Widget _matchGroup(
    String title,
    List<MatchSummary> matches,
    String? mine, {
    required bool initiallyOpen,
  }) {
    final key = (_division, title);
    final open = _matchGroupOpen[key] ?? initiallyOpen;
    final ink = SolarInk.of(context);
    if (open) matches.sort((a, b) => _matchOrder(b).compareTo(_matchOrder(a)));
    return SliverMainAxisGroup(
      key: ValueKey(key),
      slivers: [
        SliverToBoxAdapter(
          child: SolarPressable(
            scale: 0.99,
            onTap: () => setState(() => _matchGroupOpen[key] = !open),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(20, 18, 20, 8),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          title,
                          style: solarLabelStyle(
                            ink,
                          ).copyWith(color: ink.ink, fontSize: 16),
                        ),
                        Text(
                          '${matches.length} ${matches.length == 1 ? 'match' : 'matches'}',
                          style: TextStyle(color: ink.muted, fontSize: 12.5),
                        ),
                      ],
                    ),
                  ),
                  Icon(
                    open
                        ? Icons.keyboard_arrow_up_rounded
                        : Icons.keyboard_arrow_down_rounded,
                    color: ink.muted,
                  ),
                ],
              ),
            ),
          ),
        ),
        if (open)
          SliverPadding(
            padding: const EdgeInsets.symmetric(horizontal: 20),
            sliver: SliverList.builder(
              itemCount: matches.length,
              itemBuilder: (context, index) {
                final match = matches[index];
                return SolarMatchRow(
                  key: ValueKey(match.id),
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
                );
              },
            ),
          ),
      ],
    );
  }

  Widget _bracketTab(BuildContext context, String? mine) {
    final future = _matches.putIfAbsent(
      _division,
      () => SolarAppScope.of(
        context,
      ).fetchDivisionMatches(eventId: widget.event.id, divisionId: _division),
    );
    return FutureBuilder<List<MatchSummary>>(
      future: future,
      builder: (context, snapshot) {
        final matches = snapshot.data;
        if (matches == null) {
          return SolarNote(
            snapshot.hasError
                ? "The bracket didn't load. Pull down to retry."
                : 'Loading the bracket',
            loading: !snapshot.hasError,
          );
        }
        final rounds = bracketRounds(matches);
        if (rounds.isEmpty) {
          return const SolarNote('Eliminations haven’t started yet.');
        }
        return Padding(
          padding: const EdgeInsets.only(top: 14),
          child: SolarBracket(
            rounds: rounds,
            highlightTeamNumber: mine,
            filter: _query,
            onTap: (series) => Navigator.of(context).pushNamed(
              MatchDetailsScreen.routeName,
              arguments: MatchDetailsScreenArgs(
                match: series.games.last,
                event: widget.event,
                highlightTeamNumber: mine,
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _standings(BuildContext context, String? mine) {
    final ownRow = GlobalKey();
    _ownStandingRow = ownRow;
    final controller = SolarAppScope.of(context);
    _teams ??= controller.fetchEventTeams(widget.event.id);
    final future = _rankings.putIfAbsent(
      _division,
      () => controller.fetchDivisionRankings(
        eventId: widget.event.id,
        divisionId: _division,
      ),
    );
    return FutureBuilder<List<RankingRecord>>(
      future: future,
      builder: (context, snapshot) {
        final rows = snapshot.data;
        if (rows == null) {
          return SliverToBoxAdapter(
            child: SolarNote(
              snapshot.hasError
                  ? "Standings didn't load. Pull down to retry."
                  : 'Loading standings',
              loading: !snapshot.hasError,
            ),
          );
        }
        if (rows.isEmpty) {
          return const SliverToBoxAdapter(
            child: SolarNote('No standings yet.'),
          );
        }
        return FutureBuilder<List<TeamSummary>>(
          future: _teams,
          builder: (context, roster) {
            final teams = <String, TeamSummary>{
              for (final team in roster.data ?? const <TeamSummary>[])
                team.number.trim().toUpperCase(): team,
            };
            if (!_advanced) {
              return _standingRows(
                context,
                mine,
                ownRow,
                rows,
                teams,
                const {},
              );
            }
            return FutureBuilder<Map<String, SkyloftRating>>(
              future: _standingRatings(controller, future),
              builder: (context, ratings) => _standingRows(
                context,
                mine,
                ownRow,
                rows,
                teams,
                ratings.data ?? const {},
              ),
            );
          },
        );
      },
    );
  }

  Future<Map<String, SkyloftRating>> _standingRatings(
    AppSessionController controller,
    Future<List<RankingRecord>> standings,
  ) => _ratings.putIfAbsent(
    _division,
    () => standings.then(
      (rows) => SkyloftRatings.instance.forTeams(
        controller,
        rows.map((row) => row.team.number),
      ),
    ),
  );

  Widget _standingRows(
    BuildContext context,
    String? mine,
    GlobalKey ownRow,
    List<RankingRecord> rows,
    Map<String, TeamSummary> teams,
    Map<String, SkyloftRating> rated,
  ) {
    final ink = SolarInk.of(context);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (identical(_ownStandingRow, ownRow)) _updateStandingSummary();
    });
    final rankings = rows.toList()..sort((a, b) => a.rank.compareTo(b.rank));
    final mineKey = mine?.trim().toUpperCase();
    final shown = rankings
        .where(
          (r) => _hit(
            r.team.number,
            teams[r.team.number.trim().toUpperCase()]?.teamName ?? r.team.name,
          ),
        )
        .toList();
    if (shown.isEmpty) {
      return SliverToBoxAdapter(
        child: SolarNote('No teams match “${_query.trim()}”.'),
      );
    }

    final myIndex = shown.indexWhere(
      (ranking) => ranking.team.number.trim().toUpperCase() == mineKey,
    );
    Widget row(int index) {
      final ranking = shown[index];
      final number = ranking.team.number.trim().toUpperCase();
      return _StandingRow(
        key: index == myIndex ? ownRow : ValueKey(number),
        ranking: ranking,
        name: teams[number]?.teamName ?? ranking.team.name,
        mine: index == myIndex,
        advanced: _advanced,
        opr: rated[number]?.opr,
        dpr: rated[number]?.dpr,
        ccwm: rated[number]?.ccwm,
        onTap: () => _openTeam(context, ranking.team, teams),
      );
    }

    return SliverMainAxisGroup(
      slivers: [
        const SliverToBoxAdapter(child: SizedBox(height: 6)),
        SliverList.builder(
          itemCount: myIndex < 0 ? shown.length : myIndex,
          itemBuilder: (_, index) => row(index),
        ),
        if (myIndex >= 0) ...[
          // Give the user's row its own sliver so its jump target remains
          // available even when the surrounding lazy lists are offscreen.
          SliverToBoxAdapter(child: row(myIndex)),
          SliverList.builder(
            itemCount: shown.length - myIndex - 1,
            itemBuilder: (_, index) => row(myIndex + 1 + index),
          ),
        ],
        SliverToBoxAdapter(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
            child: Text(
              _advanced
                  ? 'OPR, DPR and CCWM cover the whole season.'
                  : 'WP: win points. AP: auton points. SP: strength of schedule.',
              style: TextStyle(color: ink.muted, fontSize: 12),
            ),
          ),
        ),
      ],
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
        final places = <int>[
          for (var i = 0; i < rows.length; i++)
            if (_hit(rows[i].$1.number, rows[i].$1.name)) i,
        ];
        if (places.isEmpty) {
          return SolarNote('No skills runs for “${_query.trim()}”.');
        }
        return Column(
          children: <Widget>[
            const SizedBox(height: 6),
            for (final i in places)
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
        final sorted =
            List<AwardSummary>.of(
                awards,
              ).where((a) => a.recipients.any((r) => _hit(r, r))).toList()
              ..sort((a, b) => a.order.compareTo(b.order));
        if (sorted.isEmpty) {
          return SolarNote('No awards for “${_query.trim()}”.');
        }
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
        _teamRatings ??= SkyloftRatings.instance.forTeams(
          SolarAppScope.of(context),
          teams.map((t) => t.number),
        );
        return FutureBuilder<Map<String, SkyloftRating>>(
          future: _teamRatings,
          builder: (context, rated) {
            final ratings = rated.data ?? const <String, SkyloftRating>{};
            double? score(TeamSummary t) =>
                ratings[t.number.trim().toUpperCase()]?.score;
            final sorted =
                teams.where((t) => _hit(t.number, t.teamName)).toList()..sort((
                  a,
                  b,
                ) {
                  if (_teamsBySolar) {
                    final byScore = (score(b) ?? -1).compareTo(score(a) ?? -1);
                    if (byScore != 0) return byScore;
                  }
                  return _teamSortKey(a).compareTo(_teamSortKey(b));
                });
            return _teamList(
              context,
              teams: sorted,
              total: teams.length,
              mine: mine,
              score: _teamsBySolar ? score : null,
              loadingScores:
                  _teamsBySolar &&
                  rated.connectionState != ConnectionState.done,
            );
          },
        );
      },
    );
  }

  Widget _teamList(
    BuildContext context, {
    required List<TeamSummary> teams,
    required int total,
    required String? mine,
    required double? Function(TeamSummary)? score,
    required bool loadingScores,
  }) {
    final ink = SolarInk.of(context);
    final mineKey = mine?.trim().toUpperCase();
    final filtering = _query.trim().isNotEmpty;
    if (teams.isEmpty) {
      return SolarNote('No teams match “${_query.trim()}”.');
    }
    return Column(
      children: <Widget>[
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 14, 20, 4),
          child: Align(
            alignment: Alignment.centerLeft,
            child: Text(
              loadingScores
                  ? 'Loading Solar scores…'
                  : filtering
                  ? '${teams.length} of $total teams'
                  : '$total teams',
              style: solarLabelStyle(ink),
            ),
          ),
        ),
        for (final team in teams)
          SolarRow(
            title: team.number,
            subtitle: <String>[
              team.teamName,
              solarPlace(team.location),
            ].where((p) => p.trim().isNotEmpty).join(' · '),
            trailing: score != null
                ? Text(
                    score(team)?.toStringAsFixed(1) ?? '–',
                    style: TextStyle(
                      color: team.number.trim().toUpperCase() == mineKey
                          ? ink.blue
                          : ink.ink,
                      fontSize: 17,
                      fontWeight: FontWeight.w600,
                      fontFeatures: const <FontFeature>[
                        FontFeature.tabularFigures(),
                      ],
                    ),
                  )
                : team.number.trim().toUpperCase() == mineKey
                ? Text(
                    'You',
                    style: TextStyle(
                      color: ink.blue,
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                    ),
                  )
                : Icon(Icons.chevron_right_rounded, color: ink.muted, size: 18),
            onTap: () => openSolarEventTeamScreen(
              context,
              event: widget.event,
              team: team,
              highlightTeamNumber: team.number,
            ),
          ),
      ],
    );
  }

  // ---- Info: the stream, the agenda and the organizer's notes -------------

  Widget _infoTab(BuildContext context) {
    final event = widget.event;
    _info ??= SkyloftEvents.instance.info(event.sku);
    return FutureBuilder<SkyloftEventInfo>(
      future: _info,
      builder: (context, snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          return const SolarNote('Loading event info…', loading: true);
        }
        final info = snapshot.data ?? const SkyloftEventInfo();
        final ink = SolarInk.of(context);
        final streams = eventStreams(info, event);
        final live = _isOngoing(event);
        final main = live
            ? (info.streamFor(eventStart: event.start, at: DateTime.now()) ??
                  (streams.isEmpty ? null : streams.first))
            : (streams.isEmpty ? null : streams.first);
        final agenda = info.agenda;
        final agendaLines = agenda == null
            ? const <AgendaLine>[]
            : parseAgenda(agenda.text);
        final others = info.sections
            .where(
              (s) =>
                  !s.isAgenda &&
                  !(streams.isNotEmpty &&
                      s.title.toLowerCase().contains('webcast')),
            )
            .toList();
        final official = solarOfficialEventUrl(event.sku).toString();
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            const SizedBox(height: 14),
            // One main stream (today's during the event); any others, such
            // as the other days, as quiet rows underneath.
            if (main != null)
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 20),
                child: _StreamCard(
                  url: main.url,
                  label: main.label,
                  live: live,
                  onTap: () => openSolarVideo(
                    context,
                    url: main.url,
                    title: main.label.isNotEmpty
                        ? main.label
                        : (live ? 'Live stream' : 'Event stream'),
                    subtitle: event.name,
                  ),
                ),
              ),
            for (final stream in streams)
              if (stream != main)
                SolarRow(
                  title: stream.label.isNotEmpty
                      ? stream.label
                      : _streamLabel(stream.url),
                  subtitle: stream.playable
                      ? 'Plays here'
                      : 'Opens the webcast link',
                  trailing: Icon(
                    stream.playable
                        ? Icons.play_arrow_rounded
                        : Icons.north_east_rounded,
                    color: ink.muted,
                    size: 18,
                  ),
                  onTap: () => openSolarVideo(
                    context,
                    url: stream.url,
                    title: stream.label.isNotEmpty
                        ? stream.label
                        : 'Event stream',
                    subtitle: event.name,
                  ),
                ),
            if (agendaLines.isNotEmpty) ...<Widget>[
              const SolarSectionTitle(title: 'Agenda'),
              for (final line in agendaLines)
                Padding(
                  padding: EdgeInsets.fromLTRB(
                    20,
                    line.heading ? 14 : 0,
                    20,
                    0,
                  ),
                  child: line.heading
                      ? Text(
                          line.text,
                          style: TextStyle(
                            color: ink.sub,
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                          ),
                        )
                      : Container(
                          padding: const EdgeInsets.symmetric(vertical: 10),
                          decoration: BoxDecoration(
                            border: Border(bottom: BorderSide(color: ink.line)),
                          ),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: <Widget>[
                              SizedBox(
                                width: 84,
                                child: Text(
                                  line.time ?? '',
                                  style: TextStyle(
                                    color: ink.ink,
                                    fontSize: 14,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                              Expanded(
                                child: Text(
                                  line.text,
                                  style: TextStyle(
                                    color: ink.sub,
                                    fontSize: 14,
                                    height: 1.35,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                ),
            ],
            if (others.isNotEmpty) ...<Widget>[
              const SizedBox(height: 18),
              for (final section in others)
                SolarCollapsible(
                  title: section.title.isEmpty ? 'Details' : section.title,
                  children: <Widget>[
                    if (section.text.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
                        child: SelectableText(
                          section.text,
                          style: TextStyle(
                            color: ink.sub,
                            fontSize: 14,
                            height: 1.5,
                          ),
                        ),
                      ),
                    for (final link in section.links)
                      if (!streams.any(
                        (st) =>
                            st.url == link.url ||
                            (youTubeId(link.url) != null &&
                                youTubeId(link.url) == youTubeId(st.url)),
                      ))
                        SolarRow(
                          title: link.label.startsWith('http')
                              ? (Uri.tryParse(link.url)?.host ?? link.label)
                              : link.label,
                          trailing: Icon(
                            Icons.north_east_rounded,
                            color: ink.muted,
                            size: 16,
                          ),
                          onTap: () => openSolarLink(link.url),
                        ),
                  ],
                ),
            ],
            if (streams.isEmpty && agendaLines.isEmpty && others.isEmpty)
              SolarNote(
                info.unavailable
                    ? 'Event info could not be loaded. Try reloading or open VEX Events.'
                    : 'The organizer hasn’t posted a stream or agenda yet.',
                padding: const EdgeInsets.fromLTRB(20, 6, 20, 0),
              ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 18, 20, 0),
              child: SolarPillButton(
                label: 'Open on VEX Events',
                primary: false,
                height: 46,
                onTap: () => openSolarLink(official),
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

class _StandingSummary extends StatelessWidget {
  const _StandingSummary({required this.ranking, required this.onTap});

  final RankingRecord ranking;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final shape = RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(22),
    );
    return Material(
      color: ink.card,
      elevation: 2,
      shape: shape,
      child: Semantics(
        button: true,
        hint: 'Jump to your team in the standings',
        child: InkWell(
          customBorder: shape,
          onTap: solarHaptic(onTap),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    'You · ${ranking.team.number}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: ink.ink,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Text(
                  '#${ranking.rank} · ${ranking.wins}–${ranking.losses}–${ranking.ties}',
                  maxLines: 1,
                  style: TextStyle(color: ink.ink, fontWeight: FontWeight.w600),
                ),
                const SizedBox(width: 6),
                Icon(CupertinoIcons.chevron_up, size: 14, color: ink.blue),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _StandingRow extends StatelessWidget {
  const _StandingRow({
    super.key,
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

bool _isOngoing(EventSummary event) =>
    solarEventIsUnderway(event, DateTime.now());

/// "Watch the stream": a quiet card with a play button, marked Live during
/// the event.
class _StreamCard extends StatelessWidget {
  const _StreamCard({
    required this.url,
    required this.live,
    required this.onTap,
    this.label = '',
  });

  final String url;
  final String label;
  final bool live;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final host = (Uri.tryParse(url)?.host ?? '').replaceFirst('www.', '');
    final youtube = youTubeId(url) != null;
    final channel = !youtube && host.contains('youtube');
    return SolarCard(
      onTap: onTap,
      child: Row(
        children: <Widget>[
          Container(
            width: 44,
            height: 44,
            decoration: BoxDecoration(color: ink.on, shape: BoxShape.circle),
            child: Icon(Icons.play_arrow_rounded, color: ink.onInk, size: 26),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    Text(
                      'Watch the stream',
                      style: TextStyle(
                        color: ink.ink,
                        fontSize: 16,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    if (live) ...<Widget>[
                      const SizedBox(width: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 7,
                          vertical: 2,
                        ),
                        decoration: BoxDecoration(
                          color: ink.redCard,
                          borderRadius: BorderRadius.circular(99),
                        ),
                        child: Text(
                          'LIVE',
                          style: TextStyle(
                            color: ink.red,
                            fontSize: 10.5,
                            fontWeight: FontWeight.w800,
                            letterSpacing: .6,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
                const SizedBox(height: 2),
                Text(
                  label.isNotEmpty
                      ? '$label · ${youtube ? 'plays here' : 'opens YouTube'}'
                      : youtube
                      ? 'Plays here · YouTube'
                      : channel
                      ? 'Opens the organizer’s YouTube channel'
                      : 'Opens $host',
                  style: TextStyle(color: ink.muted, fontSize: 12.5),
                ),
              ],
            ),
          ),
          Icon(
            youtube ? Icons.chevron_right_rounded : Icons.north_east_rounded,
            color: ink.muted,
            size: 18,
          ),
        ],
      ),
    );
  }
}

/// "@AlchemyGlobalSTEM" for a channel, "youtube.com/live" for a video.
String _streamLabel(String url) {
  final uri = Uri.tryParse(url);
  if (uri == null) return url;
  final handle = uri.pathSegments.where((p) => p.startsWith('@')).firstOrNull;
  if (handle != null) return handle;
  return '${uri.host.replaceFirst('www.', '')}${uri.path}';
}

/// "Watch live" under the event's date while it's on and has a stream;
/// "Watch the stream" before or after. Nothing when there's no stream.
class _EventWatchButton extends StatelessWidget {
  const _EventWatchButton({required this.event, required this.info});

  final EventSummary event;
  final Future<SkyloftEventInfo> info;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return FutureBuilder<SkyloftEventInfo>(
      future: info,
      builder: (context, snapshot) {
        final info = snapshot.data ?? const SkyloftEventInfo();
        final all = eventStreams(info, event);
        final live = _isOngoing(event);
        final pick = all.isEmpty
            ? null
            : live
            ? (info.streamFor(eventStart: event.start, at: DateTime.now()) ??
                  all.first)
            : all.first;
        final streams = <String>[?pick?.url];
        return AnimatedSize(
          duration: const Duration(milliseconds: 240),
          curve: Curves.easeOutCubic,
          alignment: Alignment.topLeft,
          child: streams.isEmpty
              ? const SizedBox(width: double.infinity)
              : Padding(
                  padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
                  child: Align(
                    alignment: Alignment.centerLeft,
                    child: SolarPressable(
                      onTap: () => openSolarVideo(
                        context,
                        url: streams.first,
                        title: live ? 'Live stream' : 'Event stream',
                        subtitle: event.name,
                      ),
                      child: Container(
                        padding: const EdgeInsets.fromLTRB(12, 9, 16, 9),
                        decoration: BoxDecoration(
                          color: ink.on,
                          borderRadius: BorderRadius.circular(99),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: <Widget>[
                            if (live)
                              Container(
                                width: 8,
                                height: 8,
                                margin: const EdgeInsets.only(right: 8),
                                decoration: BoxDecoration(
                                  color: ink.red,
                                  shape: BoxShape.circle,
                                ),
                              )
                            else
                              Padding(
                                padding: const EdgeInsets.only(right: 4),
                                child: Icon(
                                  Icons.play_arrow_rounded,
                                  color: ink.onInk,
                                  size: 18,
                                ),
                              ),
                            Text(
                              pick?.playable == false
                                  ? 'Open webcast'
                                  : live
                                  ? 'Watch live'
                                  : 'Watch the stream',
                              style: TextStyle(
                                color: ink.onInk,
                                fontSize: 14,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
        );
      },
    );
  }
}

/// An event's streams: what skyloft.tech and the organizer list, plus the
/// RobotEvents livestream link if it isn't already there.
List<SkyloftStream> eventStreams(SkyloftEventInfo info, EventSummary event) {
  final link = event.livestreamLink.trim();
  final streams = <SkyloftStream>[...info.streams];
  if (link.startsWith('http') &&
      !streams.any(
        (s) =>
            s.url == link ||
            (youTubeId(link) != null && youTubeId(link) == youTubeId(s.url)),
      )) {
    streams.add(SkyloftStream(link));
  }
  final knownChannel = solarVerifiedWebcastChannel(event.sku);
  if (streams.isEmpty && knownChannel != null) {
    streams.add(SkyloftStream(knownChannel));
  }
  return streams;
}
