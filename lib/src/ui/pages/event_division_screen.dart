import 'dart:async';

import 'package:flutter/material.dart';

<<<<<<< HEAD
import '../../app/app_session_controller.dart';
import '../../app/solar_app_scope.dart';
import '../../core/solar_event_freshness.dart';
import '../../models/open_skill_models.dart';
=======
>>>>>>> efac47fd121a855e1c5cacf64aacaa8ecb7763e0
import '../../models/robot_events_models.dart';
import 'event_details_screen.dart';

class EventDivisionScreenArgs {
  const EventDivisionScreenArgs({
    required this.event,
    required this.division,
    this.highlightTeamNumber,
  });

  final EventSummary event;
  final DivisionSummary division;
  final String? highlightTeamNumber;
}

/// A division opens the event page on that division's standings.
class EventDivisionScreen extends StatelessWidget {
  const EventDivisionScreen({required this.args, super.key});

  static const routeName = '/event-division';

  final EventDivisionScreenArgs args;

  @override
<<<<<<< HEAD
  State<EventDivisionScreen> createState() => _EventDivisionScreenState();
}

class _EventDivisionScreenState extends State<EventDivisionScreen>
    with SingleTickerProviderStateMixin {
  late final TabController _tabController;
  final TextEditingController _rankingsSearchController =
      TextEditingController();
  AppSessionController? _sessionController;
  Future<List<RankingRecord>>? _rankingsFuture;
  Future<List<MatchSummary>>? _matchesFuture;
  Future<List<TeamSummary>>? _eventTeamsFuture;
  Timer? _resultsTimer;

  @override
  void initState() {
    super.initState();
    if (solarEventResultsMayChange(widget.args.event, DateTime.now())) {
      _resultsTimer = Timer.periodic(
        const Duration(seconds: 30),
        (_) => _refreshResults(),
      );
    }
    _tabController = TabController(length: 4, vsync: this)
      ..addListener(() {
        if (mounted) {
          setState(() {});
        }
      });
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final controller = SolarAppScope.of(context);
    if (!identical(_sessionController, controller) ||
        _rankingsFuture == null ||
        _matchesFuture == null ||
        _eventTeamsFuture == null) {
      _sessionController = controller;
      _rankingsFuture = controller.fetchDivisionRankings(
        eventId: widget.args.event.id,
        divisionId: widget.args.division.id,
      );
      _matchesFuture = controller.fetchDivisionMatches(
        eventId: widget.args.event.id,
        divisionId: widget.args.division.id,
      );
      _eventTeamsFuture = controller.fetchEventTeams(widget.args.event.id);
    }
  }

  void _refreshResults() {
    final controller = _sessionController;
    // Only the screen in view asks for new scores.
    if (!mounted ||
        controller == null ||
        ModalRoute.of(context)?.isCurrent == false) {
      return;
    }
    setState(() {
      _rankingsFuture = controller.fetchDivisionRankings(
        eventId: widget.args.event.id,
        divisionId: widget.args.division.id,
      );
      _matchesFuture = controller.fetchDivisionMatches(
        eventId: widget.args.event.id,
        divisionId: widget.args.division.id,
      );
    });
  }

  @override
  void dispose() {
    _resultsTimer?.cancel();
    _tabController.dispose();
    _rankingsSearchController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final controller = _sessionController ?? SolarAppScope.of(context);
    final rankingsFuture = _rankingsFuture!;
    final matchesFuture = _matchesFuture!;
    final eventTeamsFuture = _eventTeamsFuture!;

    return SolarEventSubpageScaffold(
      title: widget.args.division.name,
      subtitle: widget.args.event.name,
      headerBottom: Column(
        children: <Widget>[
          _DivisionHeaderTabBar(controller: _tabController),
          AnimatedSwitcher(
            duration: const Duration(milliseconds: 180),
            switchInCurve: Curves.easeOutCubic,
            switchOutCurve: Curves.easeInCubic,
            child: _tabController.index == 0
                ? Padding(
                    key: const ValueKey<String>('division-rankings-search'),
                    padding: const EdgeInsets.only(top: 10),
                    child: _DivisionRankingSearchBar(
                      controller: _rankingsSearchController,
                      onChanged: (_) => setState(() {}),
                      tone: SolarSearchFieldTone.chrome,
                    ),
                  )
                : const SizedBox.shrink(),
          ),
        ],
      ),
      body: TabBarView(
        controller: _tabController,
        children: <Widget>[
          _DivisionRankingsTab(
            controller: controller,
            event: widget.args.event,
            highlightTeamNumber: widget.args.highlightTeamNumber,
            rankingsFuture: rankingsFuture,
            matchesFuture: matchesFuture,
            eventTeamsFuture: eventTeamsFuture,
            searchController: _rankingsSearchController,
          ),
          _DivisionMatchesTab(
            controller: controller,
            event: widget.args.event,
            highlightTeamNumber: widget.args.highlightTeamNumber,
            matchesFuture: matchesFuture,
            eventTeamsFuture: eventTeamsFuture,
          ),
          _DivisionTeamsTab(
            controller: controller,
            event: widget.args.event,
            highlightTeamNumber: widget.args.highlightTeamNumber,
            rankingsFuture: rankingsFuture,
            eventTeamsFuture: eventTeamsFuture,
          ),
          FutureBuilder<List<Object>>(
            future: Future.wait<Object>(<Future<Object>>[
              rankingsFuture.then<Object>((value) => value),
              matchesFuture.then<Object>((value) => value),
              eventTeamsFuture.then<Object>((value) => value),
            ]),
            builder: (context, snapshot) {
              if (!snapshot.hasData) {
                return const _CenteredLoader();
              }

              final values = snapshot.data!;
              final rankings = values[0] as List<RankingRecord>;
              final matches = values[1] as List<MatchSummary>;
              final eventTeams = values[2] as List<TeamSummary>;
              if (rankings.isEmpty) {
                return const _EmptyEventState(
                  title: 'No ranking data yet',
                  body:
                      'Alliance forecasts open up once the division publishes rankings.',
                );
              }

              final teamsByKey = _eventTeamsByKey(
                controller: controller,
                rankings: rankings,
                eventTeams: eventTeams,
              );
              final performanceTable = _DivisionPerformanceTable.fromMatches(
                matches,
              );
              final predictions = _PredictedAllianceSelection.build(
                rankings: rankings,
                teamsByKey: teamsByKey,
                performanceTable: performanceTable,
                openSkillByTeam: <String, OpenSkillCacheEntry>{
                  for (final team in teamsByKey.values)
                    if (controller.openSkillEntryForTeam(team.number) != null)
                      team.number.trim().toUpperCase(): controller
                          .openSkillEntryForTeam(team.number)!,
                },
              );

              return _PredictionsTab(
                predictions: predictions,
                onOpenTeam: (team) {
                  openSolarEventTeamScreen(
                    context,
                    event: widget.args.event,
                    team: team,
                    highlightTeamNumber: widget.args.highlightTeamNumber,
                  );
                },
              );
            },
          ),
        ],
      ),
    );
  }
}

class _DivisionHeaderTabBar extends StatelessWidget {
  const _DivisionHeaderTabBar({required this.controller});

  final TabController controller;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        color: Colors.white.withValues(alpha: 0.10),
        borderRadius: BorderRadius.circular(24),
      ),
      child: TabBar(
        controller: controller,
        dividerColor: Colors.transparent,
        indicatorSize: TabBarIndicatorSize.tab,
        indicator: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(20),
        ),
        labelColor: const Color(0xFF16182C),
        unselectedLabelColor: const Color(0xFFD9DDF5),
        labelPadding: EdgeInsets.zero,
        tabs: const <Widget>[
          Tab(text: 'Rankings'),
          Tab(text: 'Matches'),
          Tab(text: 'Teams'),
          Tab(text: 'Predictions'),
        ],
      ),
    );
  }
}

Map<String, TeamSummary> _eventTeamsByKey({
  required AppSessionController controller,
  required List<RankingRecord> rankings,
  required List<TeamSummary> eventTeams,
}) {
  final teamsByKey = <String, TeamSummary>{
    for (final team in eventTeams) team.number.trim().toUpperCase(): team,
  };
  for (final ranking in rankings) {
    final key = ranking.team.number.trim().toUpperCase();
    teamsByKey.putIfAbsent(key, () => _teamFromRanking(controller, ranking));
  }
  return teamsByKey;
}

TeamSummary _teamFromRanking(
  AppSessionController controller,
  RankingRecord ranking,
) {
  return controller.resolveKnownTeamSummary(
    teamNumber: ranking.team.number,
    teamId: ranking.team.id,
    teamName: ranking.team.name,
    grade: 'High School',
=======
  Widget build(BuildContext context) => EventDetailsScreen(
    event: args.event,
    initialTab: 'Standings',
    initialDivisionId: args.division.id,
    highlightTeamNumber: args.highlightTeamNumber,
>>>>>>> efac47fd121a855e1c5cacf64aacaa8ecb7763e0
  );
}
