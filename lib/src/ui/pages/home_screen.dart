import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/cupertino.dart' show CupertinoIcons;
import 'package:flutter/foundation.dart' show listEquals;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../app/app_session_controller.dart';
import '../../app/solar_app_scope.dart';
import '../../core/solar_event_freshness.dart';
import '../../models/robot_events_models.dart';
import '../models/app_account.dart';
import '../models/solar_match_prediction.dart';
import '../services/skyloft_event_info.dart';
import '../services/skyloft_forecasts.dart';
import '../services/skyloft_ratings.dart';
import '../services/solar_running_late.dart';
import '../models/solar_notification_center_snapshot.dart';
import '../models/team_stats_snapshot.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_kit.dart';
import '../widgets/solar_refresh_indicator.dart';
import '../widgets/solar_match_row.dart';
import '../widgets/solar_navigation.dart';
import '../widgets/solar_scaffold_metrics.dart';
import '../widgets/solar_search_route.dart';
import '../widgets/solar_team_link.dart';
import '../widgets/solar_video.dart';
import 'event_details_screen.dart';
import 'match_details_screen.dart';
import 'profile_screen.dart' show editSolarFavorites;

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  static const routeName = '/home';

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

/// Your team and the teams you follow, side by side. Swipe either way to go
/// from one to the next; it wraps around. Teams at the event you are at come
/// right after yours.
class _HomeScreenState extends State<HomeScreen> {
  /// Where a wrapping pager starts, so there is room to swipe both ways.
  static const int _laps = 500;

  AppSessionController? _sessionController;
  bool _didRequestLaunchWarmup = false;
  Timer? _competitionRefresh;
  int? _displayedCompetitionId;
  Timer? _searchWarmup;

  PageController _pager = PageController();
  List<String> _order = const <String>[];
  int _page = 0;

  /// The event whose team list is in [_alsoHere].
  int? _alsoHereEventId;
  Set<String> _alsoHere = const <String>{};

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final controller = SolarAppScope.of(context);
    if (!identical(_sessionController, controller)) {
      _sessionController = controller;
      _didRequestLaunchWarmup = false;
    }

    if (!_didRequestLaunchWarmup) {
      _didRequestLaunchWarmup = true;
      // What's on this screen loads first; the season-wide lists for search
      // wait a few seconds so they don't compete with it.
      _searchWarmup?.cancel();
      _searchWarmup = Timer(const Duration(seconds: 4), () {
        if (!mounted) return;
        unawaited(controller.preloadSearchEvents());
        unawaited(controller.preloadSearchTeams());
      });
      unawaited(controller.fetchQuickviewSnapshot());
      unawaited(controller.fetchNotificationCenterSnapshot());
      if (!controller.isRefreshingTeamStats &&
          !(controller.teamStats?.hasLiveSignal ?? false)) {
        unawaited(controller.refreshTeamStats());
      }
      unawaited(controller.syncIosCompanion());
    }
    _competitionRefresh ??= Timer.periodic(const Duration(seconds: 30), (_) {
      final lifecycle = WidgetsBinding.instance.lifecycleState;
      if (lifecycle != null && lifecycle != AppLifecycleState.resumed) return;
      final session = _sessionController;
      if (session == null) return;
      final event = session.teamStats?.competitionEvent(DateTime.now());
      if (event?.id != _displayedCompetitionId) setState(() {});
      if (event != null) unawaited(session.refreshMatchDay());
    });
  }

  @override
  void dispose() {
    _competitionRefresh?.cancel();
    _searchWarmup?.cancel();
    _pager.dispose();
    super.dispose();
  }

  Future<void> _openNotificationHub() async {
    await Navigator.of(context).pushNamed('/notifications');
    if (mounted) {
      setState(() {});
    }
  }

  /// Your team, then followed teams at the same event, then the rest.
  List<TeamSummary> _teams(AppSessionController controller, TeamSummary mine) {
    String key(TeamSummary team) => team.number.trim().toUpperCase();
    final others = controller.favoriteTeams
        .where((t) => key(t).isNotEmpty && key(t) != key(mine))
        .toList();
    return <TeamSummary>[
      mine,
      ...others.where((t) => _alsoHere.contains(key(t))),
      ...others.where((t) => !_alsoHere.contains(key(t))),
    ];
  }

  void _loadAlsoHere(AppSessionController controller, EventSummary? event) {
    if (event?.id == _alsoHereEventId) return;
    _alsoHereEventId = event?.id;
    _alsoHere = const <String>{};
    if (event == null || controller.favoriteTeamNumbers.isEmpty) return;
    controller
        .fetchEventTeams(event.id)
        .then((teams) {
          if (!mounted || _alsoHereEventId != event.id) return;
          setState(
            () => _alsoHere = <String>{
              for (final team in teams) team.number.trim().toUpperCase(),
            },
          );
        })
        .catchError((Object _) {
          // The order is a nicety; every team is still there.
        });
  }

  /// Keeps the same team in view when the list or its order changes.
  void _syncPager(List<TeamSummary> teams) {
    final order = <String>[for (final t in teams) t.number];
    if (listEquals(order, _order)) return;
    final current = _order.isEmpty ? null : _order[_page % _order.length];
    final at = current == null ? 0 : math.max(0, order.indexOf(current));
    _order = order;
    _page = order.length < 2 ? 0 : order.length * _laps + at;
    final old = _pager;
    _pager = PageController(initialPage: _page);
    WidgetsBinding.instance.addPostFrameCallback((_) => old.dispose());
  }

  void _showPage(int page) {
    if (MediaQuery.disableAnimationsOf(context)) {
      _pager.jumpToPage(page);
      return;
    }
    unawaited(
      _pager.animateToPage(
        page,
        duration: const Duration(milliseconds: 420),
        curve: Curves.easeOutCubic,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final controller = SolarAppScope.of(context);

    return AnimatedBuilder(
      animation: controller,
      builder: (context, _) {
        final account = controller.currentAccount;
        if (account == null) {
          return const Scaffold(body: SizedBox.shrink());
        }
        final ink = SolarInk.of(context);
        final competition = controller.teamStats?.competitionEvent(
          DateTime.now(),
        );
        _displayedCompetitionId = competition?.id;
        _loadAlsoHere(controller, competition);
        final teams = _teams(controller, account.team);
        _syncPager(teams);

        return AnnotatedRegion<SystemUiOverlayStyle>(
          value: ink.dark
              ? SystemUiOverlayStyle.light
              : SystemUiOverlayStyle.dark,
          child: Scaffold(
            extendBody: true,
            backgroundColor: ink.bg,
            body: SafeArea(
              bottom: false,
              child: Column(
                children: <Widget>[
                  Padding(
                    padding: const EdgeInsets.fromLTRB(20, 10, 10, 6),
                    child: Row(
                      children: <Widget>[
                        Expanded(
                          child: _TeamStrip(
                            pager: _pager,
                            page: _page,
                            numbers: _order,
                            onPage: _showPage,
                            onAdd: () => editSolarFavorites(context),
                          ),
                        ),
                        FutureBuilder<SolarNotificationCenterSnapshot>(
                          future: controller.fetchNotificationCenterSnapshot(),
                          builder: (context, snapshot) => _HomeActions(
                            onNotifications: _openNotificationHub,
                            hasUnread:
                                (snapshot.data?.unreadCount(
                                      controller.notificationCenterSeenAtMillis,
                                    ) ??
                                    0) >
                                0,
                          ),
                        ),
                      ],
                    ),
                  ),
                  Expanded(
                    child: PageView.builder(
                      // A new pager per team list; it opens on the same team.
                      key: ObjectKey(_pager),
                      controller: _pager,
                      physics: teams.length < 2
                          ? const NeverScrollableScrollPhysics()
                          : const BouncingScrollPhysics(
                              parent: PageScrollPhysics(),
                            ),
                      itemCount: teams.length < 2 ? 1 : null,
                      onPageChanged: (page) {
                        HapticFeedback.selectionClick();
                        setState(() => _page = page);
                      },
                      itemBuilder: (context, page) {
                        final team = teams[page % teams.length];
                        return _TeamPage(
                          key: ValueKey<String>('home-${team.number}-$page'),
                          account: account,
                          team: team,
                          mine: page % teams.length == 0,
                          myEventId: competition?.id,
                        );
                      },
                    ),
                  ),
                ],
              ),
            ),
            bottomNavigationBar: SolarBottomNavBar(
              current: SolarNavDestination.home,
              onSelected: (destination) {
                navigateToSolarDestination(context, destination);
              },
            ),
          ),
        );
      },
    );
  }
}

/// The team numbers across the top. The one on screen is dark and the next
/// ones wait beside it; they slide along with the pages under your finger.
class _TeamStrip extends StatelessWidget {
  const _TeamStrip({
    required this.pager,
    required this.page,
    required this.numbers,
    required this.onPage,
    required this.onAdd,
  });

  final PageController pager;
  final int page;
  final List<String> numbers;
  final ValueChanged<int> onPage;
  final VoidCallback onAdd;

  static const double _gap = 16;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final style = solarTitleStyle(
      ink,
      size: 26,
    ).copyWith(fontFamily: DefaultTextStyle.of(context).style.fontFamily);
    final scaler = MediaQuery.textScalerOf(context);
    double measure(String text) {
      final painter = TextPainter(
        text: TextSpan(text: text, style: style),
        textDirection: TextDirection.ltr,
        textScaler: scaler,
        maxLines: 1,
      )..layout();
      final width = painter.width;
      painter.dispose();
      return width;
    }

    final widths = <double>[for (final n in numbers) measure(n) + _gap];
    final count = numbers.length;
    return SizedBox(
      height: scaler.scale(26) + 18,
      child: ShaderMask(
        blendMode: BlendMode.dstIn,
        shaderCallback: (bounds) => const LinearGradient(
          colors: <Color>[Colors.black, Colors.black, Colors.transparent],
          stops: <double>[0, 0.8, 1],
        ).createShader(bounds),
        child: ClipRect(
          child: LayoutBuilder(
            builder: (context, box) => AnimatedBuilder(
              animation: pager,
              builder: (context, _) {
                final at = pager.hasClients && pager.position.haveDimensions
                    ? (pager.page ?? page.toDouble())
                    : page.toDouble();
                final base = at.floor();
                final t = count < 2 ? 0.0 : at - base;
                final children = <Widget>[];
                var x = -t * widths[base % count];
                // One extra on the end: the team coming round again.
                final shown = count < 2 ? 1 : count + (t > 0 ? 1 : 0);
                for (var i = 0; i < shown; i++) {
                  final index = (base + i) % count;
                  final on = switch (i) {
                    0 => 1 - t,
                    1 => t,
                    _ => 0.0,
                  };
                  final target = base + i;
                  children.add(
                    Positioned(
                      left: x,
                      top: 0,
                      bottom: 0,
                      child: Opacity(
                        opacity: i == 0
                            ? 1 - t
                            : i == count
                            ? t
                            : 1,
                        child: Semantics(
                          button: count > 1,
                          selected: i == 0 && t < 0.5,
                          child: GestureDetector(
                            behavior: HitTestBehavior.opaque,
                            onTap: count < 2 ? null : () => onPage(target),
                            child: Center(
                              child: Text(
                                numbers[index],
                                key: i == 0
                                    ? const ValueKey<String>('home-team')
                                    : null,
                                maxLines: 1,
                                softWrap: false,
                                style: style.copyWith(
                                  color: Color.lerp(
                                    ink.muted.withValues(alpha: 0.45),
                                    ink.ink,
                                    on,
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  );
                  x += widths[index];
                }
                // Only when there is room; the list also lives in Profile.
                if (x + 36 < box.maxWidth * 0.86) {
                  children.add(
                    Positioned(
                      left: x - 8,
                      top: 0,
                      bottom: 0,
                      width: 44,
                      child: IconButton(
                        key: const ValueKey<String>('home-follow'),
                        tooltip: 'Follow another team',
                        onPressed: onAdd,
                        padding: EdgeInsets.zero,
                        icon: Icon(
                          Icons.add_rounded,
                          size: 24,
                          color: ink.muted.withValues(alpha: 0.7),
                        ),
                      ),
                    ),
                  );
                }
                return Stack(clipBehavior: Clip.none, children: children);
              },
            ),
          ),
        ),
      ),
    );
  }
}

/// One team's home: where it is, what it plays next, how it has done.
class _TeamPage extends StatefulWidget {
  const _TeamPage({
    required this.account,
    required this.team,
    required this.mine,
    required this.myEventId,
    super.key,
  });

  final AppAccount account;
  final TeamSummary team;
  final bool mine;

  /// The event your own team is at now, if any.
  final int? myEventId;

  @override
  State<_TeamPage> createState() => _TeamPageState();
}

class _TeamPageState extends State<_TeamPage>
    with AutomaticKeepAliveClientMixin {
  Future<TeamStatsSnapshot>? _stats;
  Timer? _live;
  String _chip = 'All';

  /// Awards won at each event, for the results list.
  Future<Map<int, List<String>>>? _awards;
  String _awardsKey = '';

  /// The team's Solar rank, from the same scores as the Rankings page.
  Future<SkyloftRating?>? _solar;

  @override
  bool get wantKeepAlive => true;

  AppSessionController get _controller => SolarAppScope.of(context);

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (widget.mine) return;
    _stats ??= _controller.fetchTeamStatsSnapshot(widget.team);
    // Your own team's timer lives on the home page.
    _live ??= Timer.periodic(const Duration(seconds: 30), (_) {
      if (mounted && TickerMode.valuesOf(context).enabled) setState(() {});
    });
  }

  @override
  void dispose() {
    _live?.cancel();
    super.dispose();
  }

  Future<void> _reload(EventSummary? competition) async {
    final controller = _controller;
    _solar = null;
    if (widget.mine) {
      if (competition != null) {
        await controller.refreshMatchDay();
        return;
      }
      await controller.refreshTeamStats();
      await controller.fetchNotificationCenterSnapshot();
      return;
    }
    final next = controller.fetchTeamStatsSnapshot(widget.team, force: true);
    setState(() => _stats = next);
    await next;
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final controller = _controller;
    if (widget.mine) {
      final stats = controller.teamStats;
      return FutureBuilder<SolarNotificationCenterSnapshot>(
        future: controller.fetchNotificationCenterSnapshot(),
        builder: (context, snapshot) => _page(
          context,
          stats: stats ?? TeamStatsSnapshot(team: widget.team),
          loading:
              controller.isRefreshingTeamStats && !(stats?._hasPages ?? false),
          failed: false,
          notifications: snapshot.data,
        ),
      );
    }
    return FutureBuilder<TeamStatsSnapshot>(
      future: _stats,
      initialData: controller.previewTeamStatsSnapshot(widget.team),
      builder: (context, snapshot) {
        final stats = snapshot.data ?? TeamStatsSnapshot(team: widget.team);
        return _page(
          context,
          stats: stats,
          loading:
              snapshot.connectionState != ConnectionState.done &&
              !stats._hasPages,
          failed: snapshot.hasError,
          notifications: null,
        );
      },
    );
  }

  Widget _page(
    BuildContext context, {
    required TeamStatsSnapshot stats,
    required bool loading,
    required bool failed,
    required SolarNotificationCenterSnapshot? notifications,
  }) {
    final competition = stats.competitionEvent(DateTime.now());
    return SolarRefreshIndicator(
      indicatorKey: _indicator,
      top: 8,
      onRefresh: () => solarRefresh(() => _reload(competition)),
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(
          parent: BouncingScrollPhysics(),
        ),
        padding: const EdgeInsets.only(
          top: 14,
          bottom: solarBottomNavBarClearance,
        ),
        children: <Widget>[
          _intro(context, competition, stats.team),
          AnimatedSwitcher(
            duration: MediaQuery.disableAnimationsOf(context)
                ? Duration.zero
                : const Duration(milliseconds: 280),
            layoutBuilder: (current, previous) => Stack(
              alignment: Alignment.topCenter,
              children: <Widget>[...previous, ?current],
            ),
            child: loading
                ? const SolarHomeSkeleton(
                    key: ValueKey<String>('home-loading'),
                    header: false,
                  )
                : Column(
                    key: const ValueKey<String>('home-loaded'),
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: failed
                        ? <Widget>[
                            SolarNote(
                              "${widget.team.number} didn't load. Pull down "
                              'to try again.',
                            ),
                          ]
                        : competition != null
                        ? <Widget>[
                            _atEvent(
                              context,
                              event: competition,
                              stats: stats,
                              notifications: notifications,
                            ),
                          ]
                        : <Widget>[
                            const SizedBox(height: 18),
                            SolarChipRow(
                              labels: const <String>[
                                'All',
                                'Upcoming',
                                'Results',
                              ],
                              selected: _chip,
                              onSelected: (chip) =>
                                  setState(() => _chip = chip),
                            ),
                            if (_chip != 'Results')
                              ..._upcoming(context, stats, notifications),
                            if (_chip != 'Upcoming')
                              ..._results(context, stats),
                          ],
                  ),
          ),
        ],
      ),
    );
  }

  final _indicator = GlobalKey<RefreshIndicatorState>();

  /// Hello on your own page, the team's name on the others. Tap for the
  /// team page.
  Widget _intro(
    BuildContext context,
    EventSummary? competition,
    TeamSummary known,
  ) {
    final ink = SolarInk.of(context);
    // A followed team starts as just a number; its stats bring the name.
    final team = widget.mine ? widget.team : known;
    final name = team.teamName.trim();
    final place = solarPlace(team.location);
    final hello = <String>[
      competition != null ? 'Match day' : _greeting(DateTime.now()),
      ?_firstName(widget.account),
    ].join(', ');
    final title = widget.mine ? hello : (name.isEmpty ? team.number : name);
    final under = <String>[
      if (widget.mine) name,
      place,
    ].where((p) => p.isNotEmpty).join(', ');
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          SolarPressable(
            scale: 0.99,
            onTap: () => openSolarTeamProfileForSummary(context, team),
            child: SizedBox(
              width: double.infinity,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    title,
                    key: widget.mine
                        ? const ValueKey<String>('home-greeting')
                        : null,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: solarTitleStyle(ink, size: 30),
                  ),
                  if (under.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Text(
                        under,
                        style: TextStyle(color: ink.muted, fontSize: 14),
                      ),
                    ),
                ],
              ),
            ),
          ),
          if (competition != null)
            SolarPressable(
              key: const ValueKey<String>('home-event'),
              scale: 0.99,
              onTap: () => Navigator.of(
                context,
              ).pushNamed(EventDetailsScreen.routeName, arguments: competition),
              child: Padding(
                padding: const EdgeInsets.only(top: 14),
                child: Row(
                  children: <Widget>[
                    Icon(Icons.location_on_outlined, size: 18, color: ink.ink),
                    const SizedBox(width: 6),
                    Flexible(
                      child: Text(
                        competition.name,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: ink.ink,
                          fontSize: 15,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                    if (!widget.mine && competition.id == widget.myEventId)
                      Text(
                        '  same as you',
                        style: TextStyle(color: ink.muted, fontSize: 13),
                      ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }

  void _openMatch(MatchSummary match, EventSummary? event) =>
      Navigator.of(context).pushNamed(
        MatchDetailsScreen.routeName,
        arguments: MatchDetailsScreenArgs(
          match: match,
          event: event,
          highlightTeamNumber: widget.team.number,
        ),
      );

  Widget _atEvent(
    BuildContext context, {
    required EventSummary event,
    required TeamStatsSnapshot stats,
    required SolarNotificationCenterSnapshot? notifications,
  }) {
    final saved = stats.matchHistory
        .where((match) => match.event.id == event.id)
        .toList();
    if (widget.mine) {
      return FutureBuilder<SolarQuickviewSnapshot?>(
        future: _controller.fetchQuickviewSnapshot(),
        builder: (context, snapshot) {
          final current = snapshot.data?.event.id == event.id
              ? snapshot.data
              : null;
          return _eventDay(
            context,
            event: event,
            matches: current?.competitionMatches ?? saved,
            next: current == null
                ? solarPendingCompetitionMatches(
                    saved,
                    DateTime.now(),
                  ).firstOrNull
                : current.nextQualifyingMatch,
            standing: notifications?.focusRanking?.event.id == event.id
                ? notifications!.focusRanking
                : _standingAt(stats, event.id),
            teamCount: notifications?.focusRanking?.event.id == event.id
                ? notifications!.focusRankingTeamCount
                : null,
          );
        },
      );
    }
    return FutureBuilder<List<MatchSummary>>(
      future: _controller.fetchTeamMatchesForReference(
        TeamReference(
          id: stats.team.id,
          number: stats.team.number,
          name: stats.team.teamName,
        ),
        eventId: event.id,
      ),
      builder: (context, snapshot) {
        final fetched = (snapshot.data ?? const <MatchSummary>[])
            .where(
              (m) =>
                  m.round != MatchRound.none && m.round != MatchRound.practice,
            )
            .toList();
        final matches = fetched.isEmpty ? saved : fetched;
        return _eventDay(
          context,
          event: event,
          matches: matches,
          next: solarPendingCompetitionMatches(
            matches,
            DateTime.now(),
          ).firstOrNull,
          standing: _standingAt(stats, event.id),
        );
      },
    );
  }

  Widget _eventDay(
    BuildContext context, {
    required EventSummary event,
    required List<MatchSummary> matches,
    required MatchSummary? next,
    required RankingRecord? standing,
    int? teamCount,
  }) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 20),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        if (next != null) ...<Widget>[
          const SizedBox(height: 18),
          _nextMatch(next, event),
        ],
        if (standing != null) ...<Widget>[
          const SizedBox(height: 12),
          _StandingBox(
            standing: standing,
            teamCount: teamCount,
            onTap: () => Navigator.of(
              context,
            ).pushNamed(EventDetailsScreen.routeName, arguments: event),
          ),
        ],
        const SizedBox(height: 26),
        Row(
          children: <Widget>[
            Expanded(
              child: Text(
                'Matches',
                style: solarSectionStyle(SolarInk.of(context)),
              ),
            ),
            _WatchLive(event: event),
          ],
        ),
        if (matches.isEmpty)
          const SolarNote(
            'The schedule goes up once the event posts it.',
            padding: EdgeInsets.only(top: 10),
          ),
        for (final match in matches)
          if (match.id != next?.id)
            SolarMatchRow(
              match: match,
              highlightTeamNumber: widget.team.number,
              onTap: () => _openMatch(match, event),
            ),
      ],
    ),
  );

  Widget _nextMatch(MatchSummary match, EventSummary? event) =>
      FutureBuilder<SkyloftForecast?>(
        future: SkyloftForecasts.instance.forMatchOrEstimate(
          _controller,
          match,
        ),
        builder: (context, forecast) => _NextMatchCard(
          match: match,
          teamNumber: widget.team.number,
          mine: widget.mine,
          forecast: forecast.data,
          onTap: () => _openMatch(match, event),
        ),
      );

  List<Widget> _upcoming(
    BuildContext context,
    TeamStatsSnapshot stats,
    SolarNotificationCenterSnapshot? notifications,
  ) {
    final match = notifications?.upcomingMatch;
    final children = <Widget>[];
    if (match != null) {
      final event = notifications?.upcomingEvent;
      children.add(
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 18, 20, 0),
          child: _nextMatch(match, event),
        ),
      );
      final standing = _standingAt(stats, match.event.id);
      if (standing != null) {
        children.add(
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
            child: _StandingBox(
              standing: standing,
              onTap: event == null
                  ? null
                  : () => Navigator.of(
                      context,
                    ).pushNamed(EventDetailsScreen.routeName, arguments: event),
            ),
          ),
        );
      }
    }

    final events = stats.upcomingEvents;
    if (match == null && events.isNotEmpty) {
      children.add(
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 18, 20, 0),
          child: _NextEventCard(event: events.first),
        ),
      );
    }
    // Away from events: where the team stands this season.
    if (match == null && stats.totalMatches > 0) {
      _solar ??= SkyloftRatings.instance.forTeam(
        _controller,
        stats.team.number,
        grade: stats.team.grade,
      );
      children.add(
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
          child: FutureBuilder<SkyloftRating?>(
            future: _solar,
            builder: (context, solar) {
              final rank = solar.data?.rank ?? 0;
              return _SeasonBox(
                solarRank: rank <= 0 ? '–' : '#$rank',
                skillsRank: stats.skillsRankLabel == '--'
                    ? '–'
                    : stats.skillsRankLabel,
                record: stats.recordLabel.replaceAll('-', '–'),
                onTap: () =>
                    openSolarTeamProfileForSummary(context, stats.team),
              );
            },
          ),
        ),
      );
    }
    final later = match == null ? events.skip(1) : events;
    if (later.isNotEmpty && _chip == 'Upcoming') {
      children.add(const SolarSectionTitle(title: 'After that'));
      for (final event in later.take(6)) {
        children.add(_EventRow(event: event));
      }
    }
    if (children.isEmpty && stats.missing.contains(TeamStatsPart.events)) {
      children.add(
        const SolarNote("Events didn't load. Pull down to try again."),
      );
    } else if (children.isEmpty && _chip == 'Upcoming') {
      children.add(
        SolarNote(
          widget.mine
              ? "You aren't signed up for anything yet."
              : "${widget.team.number} isn't signed up for anything yet.",
        ),
      );
    }
    return children;
  }

  List<Widget> _results(BuildContext context, TeamStatsSnapshot stats) {
    final played = stats.matchHistory
        .where(
          (m) => m.alliances.length > 1 && m.alliances.any((a) => a.score > 0),
        )
        .toList();
    final missing = stats.missing.contains(TeamStatsPart.matches);
    if (played.isEmpty) {
      return <Widget>[
        if (missing)
          const SolarNote("Results didn't load. Pull down to try again.")
        else if (_chip == 'Results' || stats.upcomingEvents.isEmpty)
          const SolarNote('No matches this season yet.'),
      ];
    }
    final eventIds = <int>{for (final m in played) m.event.id}.toList()..sort();
    final awardsKey = '${widget.team.number}:${eventIds.join(',')}';
    if (_awards == null || awardsKey != _awardsKey) {
      _awardsKey = awardsKey;
      _awards = _controller.fetchTeamAwardsByEvent(
        widget.team.number,
        eventIds,
      );
    }
    return <Widget>[
      const SolarSectionTitle(title: 'Results'),
      if (missing)
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 4),
          child: Text(
            "Saved results. New ones didn't load yet.",
            style: TextStyle(color: SolarInk.of(context).muted, fontSize: 12.5),
          ),
        ),
      FutureBuilder<Map<int, List<String>>>(
        future: _awards,
        builder: (context, awards) => SolarMatchesByEvent(
          awardsByEvent: awards.data ?? const <int, List<String>>{},
          matches: played,
          highlightTeamNumber: widget.team.number,
          eventsById: <int, EventSummary>{
            for (final e in stats.allEvents) e.id: e,
          },
          standingsByEvent: <int, RankingRecord>{
            for (final r in stats.rankings) r.event.id: r,
          },
          onTapMatch: (match) => _openMatch(match, _eventFor(stats, match)),
        ),
      ),
    ];
  }
}

extension on TeamStatsSnapshot {
  /// Whether there is anything to put on the page yet.
  bool get _hasPages =>
      allEvents.isNotEmpty ||
      upcomingEvents.isNotEmpty ||
      matchHistory.isNotEmpty ||
      rankings.isNotEmpty;
}

String _greeting(DateTime now) => now.hour < 5
    ? 'Up late'
    : now.hour < 12
    ? 'Morning'
    : now.hour < 18
    ? 'Afternoon'
    : 'Evening';

/// Your first name, or null when you never gave one (the account then
/// carries the team's name).
String? _firstName(AppAccount account) {
  final name = account.fullName.trim();
  if (name.isEmpty ||
      name == account.team.teamName.trim() ||
      name == 'Team ${account.team.number}' ||
      name == 'Solar Guest') {
    return null;
  }
  return name.split(RegExp(r'\s+')).first;
}

const List<String> _months = <String>[
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

EventSummary? _eventFor(TeamStatsSnapshot stats, MatchSummary match) {
  for (final event in stats.allEvents) {
    if (event.id == match.event.id) {
      return event;
    }
  }
  return null;
}

RankingRecord? _standingAt(TeamStatsSnapshot stats, int eventId) {
  for (final ranking in stats.rankings) {
    if (ranking.event.id == eventId) {
      return ranking;
    }
  }
  return null;
}

class _HomeActions extends StatelessWidget {
  const _HomeActions({required this.onNotifications, this.hasUnread = false});

  final VoidCallback onNotifications;
  final bool hasUnread;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    const size = 44.0;
    const iconSize = 20.0;
    final style = IconButton.styleFrom(
      foregroundColor: ink.sub,
      overlayColor: ink.ink.withValues(alpha: 0.12),
      minimumSize: const Size.square(size),
      maximumSize: const Size.square(size),
      padding: EdgeInsets.zero,
      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
      splashFactory: MediaQuery.disableAnimationsOf(context)
          ? NoSplash.splashFactory
          : InkRipple.splashFactory,
      shape: const CircleBorder(),
    );

    return Material(
      type: MaterialType.transparency,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Builder(
            builder: (button) => IconButton(
              key: const ValueKey<String>('home-search'),
              tooltip: 'Search',
              onPressed: () => openSolarSearch(button),
              style: style,
              icon: const Icon(CupertinoIcons.search, size: iconSize),
            ),
          ),
          IconButton(
            key: const ValueKey<String>('home-notifications'),
            tooltip: 'Notifications',
            onPressed: onNotifications,
            style: style,
            icon: Badge(
              isLabelVisible: hasUnread,
              backgroundColor: ink.blue,
              smallSize: 6,
              alignment: AlignmentDirectional.topEnd,
              offset: const Offset(2, -2),
              child: const Icon(CupertinoIcons.bell, size: iconSize),
            ),
          ),
          IconButton(
            key: const ValueKey<String>('home-menu-button'),
            tooltip: 'Profile',
            onPressed: () => Navigator.of(context).pushNamed('/profile'),
            style: style,
            icon: const Icon(CupertinoIcons.person, size: iconSize),
          ),
        ],
      ),
    );
  }
}

class _NextEventCard extends StatelessWidget {
  const _NextEventCard({required this.event});

  final EventSummary event;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final days = solarDaysUntilEvent(event, DateTime.now());
    final place = <String>[
      event.location.city,
      event.location.region,
    ].where((p) => p.trim().isNotEmpty).join(', ');
    final when = days == null
        ? 'Date TBD'
        : days <= 0
        ? 'Today'
        : days == 1
        ? 'Tomorrow'
        : 'In $days days';
    return Material(
      color: ink.card,
      borderRadius: BorderRadius.circular(28),
      child: InkWell(
        borderRadius: BorderRadius.circular(28),
        onTap: solarHaptic(
          () => Navigator.of(
            context,
          ).pushNamed(EventDetailsScreen.routeName, arguments: event),
        ),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(22, 20, 22, 18),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          solarEventShortDate(event.start),
                          style: TextStyle(
                            color: ink.ink,
                            fontSize: 44,
                            height: 1,
                            fontWeight: FontWeight.w500,
                            letterSpacing: -1.8,
                          ),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          'Next event',
                          style: TextStyle(color: ink.sub, fontSize: 13),
                        ),
                      ],
                    ),
                  ),
                  Icon(Icons.arrow_forward_rounded, color: ink.ink),
                ],
              ),
              const SizedBox(height: 16),
              Text(
                event.name,
                style: TextStyle(
                  color: ink.ink,
                  fontSize: 18,
                  height: 1.3,
                  fontWeight: FontWeight.w500,
                ),
              ),
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 12),
                child: Divider(height: 1, color: ink.rule),
              ),
              Row(
                children: <Widget>[
                  Expanded(
                    child: Text(
                      place.isEmpty ? 'Place TBD' : place,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: ink.ink,
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  Text(
                    when,
                    style: TextStyle(
                      color: ink.ink,
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _NextMatchCard extends StatelessWidget {
  const _NextMatchCard({
    required this.match,
    required this.teamNumber,
    required this.mine,
    required this.forecast,
    required this.onTap,
  });

  final MatchSummary match;
  final String teamNumber;
  final bool mine;

  /// skyloft.tech's forecast for this match (null when it has none).
  final SkyloftForecast? forecast;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final number = teamNumber.trim().toUpperCase();
    MatchAlliance? side(String color) {
      for (final alliance in match.alliances) {
        if (alliance.color.toLowerCase().contains(color)) {
          return alliance;
        }
      }
      return null;
    }

    final red = side('red');
    final blue = side('blue');
    final onBlue =
        blue?.teams.any((t) => t.number.trim().toUpperCase() == number) ??
        false;
    final ours = onBlue ? 'blue' : 'red';
    final chance = forecast?.chanceFor(ours);

    Widget teams(MatchAlliance? alliance, Color color, bool end) {
      final names = alliance?.teams ?? const <TeamReference>[];
      return Column(
        crossAxisAlignment: end
            ? CrossAxisAlignment.end
            : CrossAxisAlignment.start,
        children: <Widget>[
          for (final team in names.take(2))
            Text(
              team.number,
              style: TextStyle(
                color: color,
                fontSize: 17,
                height: 1.35,
                fontWeight: team.number.trim().toUpperCase() == number
                    ? FontWeight.w700
                    : FontWeight.w500,
              ),
            ),
        ],
      );
    }

    return Material(
      color: ours == 'red' ? ink.redCard : ink.blueCard,
      borderRadius: BorderRadius.circular(28),
      child: InkWell(
        borderRadius: BorderRadius.circular(28),
        onTap: solarHaptic(onTap),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(22, 20, 22, 18),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          solarMatchScreenLabel(match),
                          style: TextStyle(
                            color: ink.ink,
                            fontSize: 48,
                            height: 0.95,
                            fontWeight: FontWeight.w500,
                            letterSpacing: -2.4,
                          ),
                        ),
                        const SizedBox(height: 6),
                        Wrap(
                          spacing: 8,
                          children: <Widget>[
                            Text(
                              mine
                                  ? "Next match, you're $ours"
                                  : 'Next match, on $ours',
                              style: TextStyle(color: ink.sub, fontSize: 13),
                            ),
                            _Countdown(match: match),
                          ],
                        ),
                      ],
                    ),
                  ),
                  Icon(Icons.arrow_forward_rounded, color: ink.ink),
                ],
              ),
              const SizedBox(height: 14),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Expanded(child: teams(red, ink.redOnCard, false)),
                  Expanded(child: teams(blue, ink.blueOnCard, true)),
                ],
              ),
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 12),
                child: Divider(height: 1, color: ink.rule),
              ),
              Row(
                children: <Widget>[
                  Expanded(
                    child: _CardFact(
                      value: match.field.trim().isEmpty ? 'TBD' : match.field,
                      label: 'Field',
                    ),
                  ),
                  Expanded(
                    child: _CardFact(
                      value: solarMatchTimeLabel(match),
                      label:
                          SolarRunningLate.instance.expectedStart(match) == null
                          ? 'Scheduled'
                          : 'Expected',
                    ),
                  ),
                  if (chance != null)
                    _CardFact(
                      value: '${(chance * 100).round()}%',
                      label: 'Win chance',
                      end: true,
                    ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _CardFact extends StatelessWidget {
  const _CardFact({required this.value, required this.label, this.end = false});

  final String value;
  final String label;
  final bool end;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Column(
      crossAxisAlignment: end
          ? CrossAxisAlignment.end
          : CrossAxisAlignment.start,
      children: <Widget>[
        Text(
          value,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            color: ink.ink,
            fontSize: 13,
            fontWeight: FontWeight.w600,
          ),
        ),
        Text(label, style: TextStyle(color: ink.sub, fontSize: 13)),
      ],
    );
  }
}

class _StandingBox extends StatelessWidget {
  const _StandingBox({
    required this.standing,
    required this.onTap,
    this.teamCount,
  });

  final RankingRecord standing;

  /// Teams in the division, for "of 36".
  final int? teamCount;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Material(
      color: ink.soft,
      borderRadius: BorderRadius.circular(22),
      child: InkWell(
        borderRadius: BorderRadius.circular(22),
        onTap: solarHaptic(onTap),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
          child: Column(
            children: <Widget>[
              Row(
                crossAxisAlignment: CrossAxisAlignment.baseline,
                textBaseline: TextBaseline.alphabetic,
                children: <Widget>[
                  Text(
                    '#${standing.rank}',
                    style: TextStyle(
                      color: ink.ink,
                      fontSize: 28,
                      fontWeight: FontWeight.w500,
                      letterSpacing: -0.8,
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      <String>[
                        if ((teamCount ?? 0) > 0) 'of $teamCount',
                        if (standing.division.name.trim().isNotEmpty)
                          'in ${standing.division.name.trim()}'
                        else if ((teamCount ?? 0) == 0)
                          'so far',
                      ].join(' '),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(color: ink.muted, fontSize: 13),
                    ),
                  ),
                  Text(
                    '${standing.wins}–${standing.losses}–${standing.ties}',
                    style: TextStyle(
                      color: ink.ink,
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
              ),
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 10),
                child: Divider(height: 1, color: ink.line),
              ),
              Row(
                children: <Widget>[
                  Expanded(
                    child: SolarStat(value: '${standing.wp}', label: 'WP'),
                  ),
                  Expanded(
                    child: SolarStat(value: '${standing.ap}', label: 'AP'),
                  ),
                  Expanded(
                    child: SolarStat(value: '${standing.sp}', label: 'SP'),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _EventRow extends StatelessWidget {
  const _EventRow({required this.event});

  final EventSummary event;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final start = event.start == null ? null : solarEventDay(event.start!);
    return InkWell(
      onTap: solarHaptic(
        () => Navigator.of(
          context,
        ).pushNamed(EventDetailsScreen.routeName, arguments: event),
      ),
      child: Container(
        margin: const EdgeInsets.symmetric(horizontal: 20),
        padding: const EdgeInsets.symmetric(vertical: 12),
        decoration: BoxDecoration(
          border: Border(bottom: BorderSide(color: ink.line)),
        ),
        child: Row(
          children: <Widget>[
            SizedBox(
              width: 52,
              child: Column(
                children: <Widget>[
                  Text(
                    start == null ? '' : _months[start.month - 1].toUpperCase(),
                    style: TextStyle(
                      color: ink.muted,
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      letterSpacing: 0.9,
                    ),
                  ),
                  Text(
                    start == null ? '–' : '${start.day}',
                    style: TextStyle(
                      color: ink.ink,
                      fontSize: 24,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                event.name,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  color: ink.ink,
                  fontSize: 15,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            SolarMatchJumpMark(
              sku: event.sku,
              padding: const EdgeInsetsDirectional.only(start: 10),
            ),
          ],
        ),
      ),
    );
  }
}

/// The season at a glance on the home screen: Solar rank, skills rank and
/// record, opening the team page.
class _SeasonBox extends StatelessWidget {
  const _SeasonBox({
    required this.solarRank,
    required this.skillsRank,
    required this.record,
    required this.onTap,
  });

  final String solarRank;
  final String skillsRank;
  final String record;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Material(
      color: ink.soft,
      borderRadius: BorderRadius.circular(22),
      child: InkWell(
        key: const ValueKey<String>('home-season'),
        borderRadius: BorderRadius.circular(22),
        onTap: solarHaptic(onTap),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Text(
                'This season',
                style: TextStyle(color: ink.muted, fontSize: 13),
              ),
              const SizedBox(height: 10),
              Row(
                children: <Widget>[
                  Expanded(
                    child: SolarStat(
                      value: solarRank,
                      label: 'Solar rank',
                      valueSize: 22,
                    ),
                  ),
                  Expanded(
                    child: SolarStat(
                      value: skillsRank,
                      label: 'Skills rank',
                      valueSize: 22,
                    ),
                  ),
                  Expanded(
                    child: SolarStat(
                      value: record,
                      label: 'Record',
                      valueSize: 22,
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// "in 24 min" or "3 matches away", following the user's choice, kept
/// current while the card is on screen.
class _Countdown extends StatefulWidget {
  const _Countdown({required this.match});

  final MatchSummary match;

  @override
  State<_Countdown> createState() => _CountdownState();
}

class _CountdownState extends State<_Countdown> {
  Timer? _tick;
  Future<int?>? _away;

  @override
  void initState() {
    super.initState();
    _tick = Timer.periodic(const Duration(seconds: 30), (_) {
      if (mounted) setState(() => _away = null);
    });
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final style = TextStyle(
      color: ink.ink,
      fontSize: 13,
      fontWeight: FontWeight.w600,
    );
    final controller = SolarAppScope.of(context);
    if (controller.countMatchesUntilNext) {
      _away ??= controller.matchesUntil(widget.match);
      return FutureBuilder<int?>(
        future: _away,
        builder: (context, snapshot) {
          final away = snapshot.data;
          if (away == null) return Text(_timeUntil(widget.match), style: style);
          return Text(
            away == 0
                ? 'you\'re up next'
                : away == 1
                ? '1 match away'
                : '$away matches away',
            style: style,
          );
        },
      );
    }
    return Text(_timeUntil(widget.match), style: style);
  }
}

String _timeUntil(MatchSummary match) {
  final at = SolarRunningLate.instance.displayTime(match);
  if (at == null) return 'time TBD';
  final left = at.difference(DateTime.now());
  if (left.inMinutes <= 0) return 'now';
  if (left.inMinutes < 60) return 'in ${left.inMinutes} min';
  if (left.inHours < 24) {
    final minutes = left.inMinutes % 60;
    return minutes == 0
        ? 'in ${left.inHours} h'
        : 'in ${left.inHours} h ${minutes} min';
  }
  final days = (left.inHours / 24).ceil();
  return days == 1 ? 'tomorrow' : 'in $days days';
}

/// A quiet "Watch live" pill while the event is on and has a stream.
class _WatchLive extends StatelessWidget {
  const _WatchLive({required this.event});

  final EventSummary event;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final sku = event.sku.trim();
    if (sku.isEmpty) return const SizedBox.shrink();
    return FutureBuilder<SkyloftEventInfo>(
      future: SkyloftEvents.instance.info(sku),
      builder: (context, snapshot) {
        final link = event.livestreamLink.trim();
        final pick = snapshot.data?.streamFor(
          eventStart: event.start,
          at: DateTime.now(),
        );
        final streams = <String>[
          if (pick != null) pick.url else if (link.startsWith('http')) link,
        ];
        if (streams.isEmpty) return const SizedBox.shrink();
        return SolarPressable(
          onTap: () => openSolarVideo(
            context,
            url: streams.first,
            title: 'Live stream',
            event: event,
          ),
          child: Container(
            padding: const EdgeInsets.fromLTRB(10, 7, 14, 7),
            decoration: BoxDecoration(
              color: ink.chip,
              borderRadius: BorderRadius.circular(99),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Container(
                  width: 7,
                  height: 7,
                  decoration: BoxDecoration(
                    color: ink.red,
                    shape: BoxShape.circle,
                  ),
                ),
                const SizedBox(width: 7),
                Text(
                  'Watch live',
                  style: TextStyle(
                    color: ink.ink,
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}
