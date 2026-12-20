import 'dart:async';

import 'package:flutter/cupertino.dart' show CupertinoIcons;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../app/app_session_controller.dart';
import '../../app/solar_app_scope.dart';
import '../../core/solar_event_freshness.dart';
import '../../models/robot_events_models.dart';
import '../models/app_account.dart';
import '../models/solar_match_prediction.dart';
import '../services/skyloft_forecasts.dart';
import '../models/solar_notification_center_snapshot.dart';
import '../models/team_stats_snapshot.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_kit.dart';
import '../widgets/solar_refresh_indicator.dart';
import '../widgets/solar_match_row.dart';
import '../widgets/solar_navigation.dart';
import '../widgets/solar_scaffold_metrics.dart';
import '../widgets/solar_team_link.dart';
import 'event_details_screen.dart';
import 'match_details_screen.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  static const routeName = '/home';

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  final _reloadIndicator = GlobalKey<RefreshIndicatorState>();
  AppSessionController? _sessionController;
  bool _didRequestLaunchWarmup = false;
  Timer? _competitionRefresh;
  int? _displayedCompetitionId;
  String _chip = 'All';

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
      unawaited(controller.preloadSearchEvents());
      unawaited(controller.preloadSearchTeams());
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
    super.dispose();
  }

  Future<void> _openNotificationHub(AppSessionController controller) async {
    await Navigator.of(context).pushNamed('/notifications');
    if (mounted) {
      setState(() {});
    }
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
        final topInset = MediaQuery.paddingOf(context).top;
        final teamStats =
            controller.teamStats ?? TeamStatsSnapshot(team: account.team);
        final competition = teamStats.competitionEvent(DateTime.now());
        _displayedCompetitionId = competition?.id;

        return AnnotatedRegion<SystemUiOverlayStyle>(
          value: ink.dark
              ? SystemUiOverlayStyle.light
              : SystemUiOverlayStyle.dark,
          child: Scaffold(
            extendBody: true,
            backgroundColor: ink.bg,
            body: SolarCollapsingHeader(
              title: account.team.teamName.trim().isEmpty
                  ? account.team.number
                  : '${account.team.number} · ${account.team.teamName}',
              actions: <Widget>[
                _HomeActions(
                  compact: true,
                  onReload: () => _reloadIndicator.currentState?.show(),
                  onNotifications: () => _openNotificationHub(controller),
                ),
              ],
              child: SolarRefreshIndicator(
                indicatorKey: _reloadIndicator,
                top: topInset + 60,
                onRefresh: () => solarRefresh(() async {
                  if (competition != null) {
                    await controller.refreshMatchDay();
                    return;
                  }
                  await controller.refreshTeamStats();
                  await controller.fetchNotificationCenterSnapshot();
                }),
                child: FutureBuilder<SolarNotificationCenterSnapshot>(
                  future: controller.fetchNotificationCenterSnapshot(),
                  builder: (context, snapshot) {
                    final notifications = snapshot.data;
                    return ListView(
                      physics: const AlwaysScrollableScrollPhysics(
                        parent: BouncingScrollPhysics(),
                      ),
                      padding: EdgeInsets.fromLTRB(
                        0,
                        topInset + 14,
                        0,
                        solarBottomNavBarClearance,
                      ),
                      children: <Widget>[
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 20),
                          child: _HomeHeader(
                            account: account,
                            event: competition,
                            unread: notifications == null
                                ? 0
                                : notifications.unreadCount(
                                    controller.notificationCenterSeenAtMillis,
                                  ),
                            onReload: () =>
                                _reloadIndicator.currentState?.show(),
                            onNotifications: () =>
                                _openNotificationHub(controller),
                          ),
                        ),
                        const SizedBox(height: 26),
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 20),
                          child: Text(
                            '${_greeting(DateTime.now())},${competition == null ? '\n' : ' '}${_firstName(account)}',
                            style: solarTitleStyle(
                              ink,
                              size: competition == null ? 34 : 30,
                            ),
                          ),
                        ),
                        if (controller.isRefreshingTeamStats)
                          Padding(
                            padding: const EdgeInsets.fromLTRB(20, 8, 20, 0),
                            child: Text(
                              'Updating your team…',
                              style: TextStyle(color: ink.muted, fontSize: 12),
                            ),
                          ),
                        if (competition != null)
                          FutureBuilder<SolarQuickviewSnapshot?>(
                            future: controller.fetchQuickviewSnapshot(),
                            builder: (context, schedule) => _competitionSection(
                              context,
                              event: competition,
                              teamStats: teamStats,
                              schedule: schedule.data,
                              notifications: notifications,
                            ),
                          )
                        else ...<Widget>[
                          const SizedBox(height: 18),
                          SolarChipRow(
                            labels: const <String>[
                              'All',
                              'Upcoming',
                              'Results',
                              'Favorites',
                            ],
                            selected: _chip,
                            onSelected: (chip) => setState(() => _chip = chip),
                          ),
                          if (_chip == 'All' || _chip == 'Upcoming')
                            ..._upcomingSection(
                              context,
                              account: account,
                              teamStats: teamStats,
                              notifications: notifications,
                            ),
                          if (_chip == 'All' || _chip == 'Results')
                            ..._resultsSection(
                              context,
                              account: account,
                              teamStats: teamStats,
                            ),
                          if (_chip == 'Favorites')
                            ..._favoritesSection(context, controller),
                        ],
                      ],
                    );
                  },
                ),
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

  Widget _competitionSection(
    BuildContext context, {
    required EventSummary event,
    required TeamStatsSnapshot teamStats,
    required SolarQuickviewSnapshot? schedule,
    required SolarNotificationCenterSnapshot? notifications,
  }) {
    final teamNumber = teamStats.team.number;
    final current = schedule?.event.id == event.id ? schedule : null;
    final matches =
        current?.competitionMatches ??
        teamStats.matchHistory.where((match) => match.event.id == event.id);
    final next = current == null
        ? solarPendingCompetitionMatches(matches, DateTime.now()).firstOrNull
        : current.nextQualifyingMatch;
    final standing = notifications?.focusRanking?.event.id == event.id
        ? notifications!.focusRanking
        : _standingAt(teamStats, event.id);
    void openMatch(MatchSummary match) => Navigator.of(context).pushNamed(
      MatchDetailsScreen.routeName,
      arguments: MatchDetailsScreenArgs(
        match: match,
        event: event,
        highlightTeamNumber: teamNumber,
      ),
    );
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          if (next != null) ...<Widget>[
            const SizedBox(height: 18),
            _NextMatchCard(
              match: next,
              teamNumber: teamNumber,
              forecast: notifications?.upcomingMatch?.id == next.id
                  ? notifications?.upcomingForecast
                  : null,
              onTap: () => openMatch(next),
            ),
          ],
          if (standing != null) ...<Widget>[
            const SizedBox(height: 14),
            _StandingBox(
              standing: standing,
              onTap: () => Navigator.of(
                context,
              ).pushNamed(EventDetailsScreen.routeName, arguments: event),
            ),
          ],
          const SizedBox(height: 20),
          Text(
            'Your matches',
            style: solarTitleStyle(SolarInk.of(context), size: 22),
          ),
          if (matches.isEmpty)
            const SolarNote('Your schedule will appear once VEX posts it.'),
          for (final match in matches)
            if (match.id != next?.id)
              SolarMatchRow(
                match: match,
                highlightTeamNumber: teamNumber,
                onTap: () => openMatch(match),
              ),
        ],
      ),
    );
  }

  List<Widget> _upcomingSection(
    BuildContext context, {
    required AppAccount account,
    required TeamStatsSnapshot teamStats,
    required SolarNotificationCenterSnapshot? notifications,
  }) {
    final ink = SolarInk.of(context);
    final teamNumber = account.team.number;
    final match = notifications?.upcomingMatch;
    final children = <Widget>[];

    if (match != null) {
      final event = notifications?.upcomingEvent;
      children.add(
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 18, 20, 0),
          child: FutureBuilder<SkyloftForecast?>(
            future: SkyloftForecasts.instance.forMatchOrEstimate(
              SolarAppScope.of(context),
              match,
            ),
            builder: (context, forecast) => _NextMatchCard(
              match: match,
              teamNumber: teamNumber,
              forecast: forecast.data,
              onTap: () => Navigator.of(context).pushNamed(
                MatchDetailsScreen.routeName,
                arguments: MatchDetailsScreenArgs(
                  match: match,
                  event: event,
                  highlightTeamNumber: teamNumber,
                ),
              ),
            ),
          ),
        ),
      );
      final standing = _standingAt(teamStats, match.event.id);
      if (standing != null) {
        children.add(
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 14, 20, 0),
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

    final events = teamStats.upcomingEvents;
    if (match == null && events.isNotEmpty) {
      children.add(
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 18, 20, 0),
          child: _NextEventCard(event: events.first),
        ),
      );
    }
    final later = match == null ? events.skip(1) : events;
    if (later.isNotEmpty && _chip == 'Upcoming') {
      children.add(const SolarSectionTitle(title: 'Later'));
      for (final event in later.take(6)) {
        children.add(_EventRow(event: event));
      }
    }
    if (children.isEmpty && _chip == 'Upcoming') {
      children.add(
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 24, 20, 0),
          child: Text(
            'No upcoming events yet. Find one on the Events tab.',
            style: TextStyle(color: ink.muted, fontSize: 14),
          ),
        ),
      );
    }
    return children;
  }

  List<Widget> _resultsSection(
    BuildContext context, {
    required AppAccount account,
    required TeamStatsSnapshot teamStats,
  }) {
    final played = teamStats.matchHistory
        .where(
          (m) => m.alliances.length > 1 && m.alliances.any((a) => a.score > 0),
        )
        .toList();
    if (played.isEmpty) {
      return <Widget>[
        if (_chip == 'Results')
          const SolarNote('No match results this season yet.'),
      ];
    }
    return <Widget>[
      const SolarSectionTitle(title: 'Results'),
      SolarMatchesByEvent(
        matches: played,
        highlightTeamNumber: account.team.number,
        eventsById: <int, EventSummary>{
          for (final e in teamStats.allEvents) e.id: e,
        },
        standingsByEvent: <int, RankingRecord>{
          for (final r in teamStats.rankings) r.event.id: r,
        },
        onTapMatch: (match) => Navigator.of(context).pushNamed(
          MatchDetailsScreen.routeName,
          arguments: MatchDetailsScreenArgs(
            match: match,
            event: _eventFor(teamStats, match),
            highlightTeamNumber: account.team.number,
          ),
        ),
      ),
    ];
  }

  List<Widget> _favoritesSection(
    BuildContext context,
    AppSessionController controller,
  ) {
    final ink = SolarInk.of(context);
    final teams = controller.followedTeams;
    if (teams.isEmpty) {
      return <Widget>[
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 24, 20, 0),
          child: Text(
            'Star a team on its page to keep it here.',
            style: TextStyle(color: ink.muted, fontSize: 14),
          ),
        ),
      ];
    }
    return <Widget>[
      const SizedBox(height: 10),
      for (final team in teams)
        InkWell(
          onTap: () => openSolarTeamProfileForSummary(context, team),
          child: Container(
            margin: const EdgeInsets.symmetric(horizontal: 20),
            padding: const EdgeInsets.symmetric(vertical: 14),
            decoration: BoxDecoration(
              border: Border(bottom: BorderSide(color: ink.line)),
            ),
            child: Row(
              children: <Widget>[
                Text(
                  team.number,
                  style: TextStyle(
                    color: ink.ink,
                    fontSize: 16,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    team.teamName,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(color: ink.muted, fontSize: 13),
                  ),
                ),
                Icon(Icons.chevron_right_rounded, color: ink.muted, size: 20),
              ],
            ),
          ),
        ),
    ];
  }
}

String _greeting(DateTime now) {
  if (now.hour < 12) {
    return 'Good morning';
  }
  if (now.hour < 18) {
    return 'Good afternoon';
  }
  return 'Good evening';
}

String _firstName(AppAccount account) {
  final name = account.fullName.trim();
  if (name.isEmpty) {
    return account.team.number;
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

String _shortDate(DateTime? date) {
  if (date == null) {
    return 'Date TBD';
  }
  final local = date.toLocal();
  return '${_months[local.month - 1]} ${local.day}';
}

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

class _HomeHeader extends StatelessWidget {
  const _HomeHeader({
    required this.account,
    required this.unread,
    required this.onNotifications,
    required this.onReload,
    this.event,
  });

  final AppAccount account;
  final EventSummary? event;
  final int unread;
  final VoidCallback onNotifications;
  final VoidCallback onReload;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final team = account.team;
    final activeEvent = event;
    return Row(
      children: <Widget>[
        Expanded(
          child: InkWell(
            borderRadius: BorderRadius.circular(22),
            onTap: () {
              if (activeEvent == null) {
                openSolarTeamProfileForSummary(context, team);
              } else {
                Navigator.of(context).pushNamed(
                  EventDetailsScreen.routeName,
                  arguments: activeEvent,
                );
              }
            },
            child: Row(
              children: <Widget>[
                Container(
                  width: 44,
                  height: 44,
                  decoration: BoxDecoration(
                    color: ink.chip,
                    shape: BoxShape.circle,
                  ),
                  child: Icon(
                    activeEvent == null
                        ? Icons.shield_outlined
                        : Icons.location_on_outlined,
                    size: 20,
                    color: ink.ink,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text(
                        activeEvent == null ? 'Your team' : 'At the event',
                        style: TextStyle(color: ink.muted, fontSize: 12),
                      ),
                      Text(
                        activeEvent?.name ??
                            (team.teamName.trim().isEmpty
                                ? team.number
                                : '${team.number} · ${team.teamName}'),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: ink.ink,
                          fontSize: 15,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(width: 10),
        _HomeActions(
          onReload: onReload,
          onNotifications: onNotifications,
          hasUnread: unread > 0,
        ),
      ],
    );
  }
}

class _HomeActions extends StatelessWidget {
  const _HomeActions({
    required this.onReload,
    required this.onNotifications,
    this.hasUnread = false,
    this.compact = false,
  });

  final VoidCallback onReload;
  final VoidCallback onNotifications;
  final bool hasUnread;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final size = compact ? 36.0 : 44.0;
    final iconSize = compact ? 17.0 : 19.0;
    final style = IconButton.styleFrom(
      foregroundColor: ink.sub,
      overlayColor: ink.ink.withValues(alpha: 0.12),
      minimumSize: Size.square(size),
      maximumSize: Size.square(size),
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
          IconButton(
            tooltip: 'Reload home',
            onPressed: onReload,
            style: style,
            icon: Icon(CupertinoIcons.arrow_clockwise, size: iconSize),
          ),
          IconButton(
            key: compact ? null : const ValueKey<String>('home-search'),
            tooltip: 'Search',
            onPressed: () => Navigator.of(context).pushNamed('/search'),
            style: style,
            icon: Icon(CupertinoIcons.search, size: iconSize),
          ),
          IconButton(
            key: compact ? null : const ValueKey<String>('home-notifications'),
            tooltip: 'Notifications',
            onPressed: onNotifications,
            style: style,
            icon: Badge(
              isLabelVisible: hasUnread,
              backgroundColor: ink.blue,
              smallSize: 6,
              alignment: AlignmentDirectional.topEnd,
              offset: const Offset(2, -2),
              child: Icon(CupertinoIcons.bell, size: iconSize),
            ),
          ),
          IconButton(
            key: compact ? null : const ValueKey<String>('home-menu-button'),
            tooltip: 'Profile',
            onPressed: () => Navigator.of(context).pushNamed('/profile'),
            style: style,
            icon: Icon(CupertinoIcons.person, size: iconSize),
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
    final start = event.start?.toLocal();
    final today = DateTime.now();
    final days = start == null
        ? null
        : DateTime(
            start.year,
            start.month,
            start.day,
          ).difference(DateTime(today.year, today.month, today.day)).inDays;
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
        onTap: () => Navigator.of(
          context,
        ).pushNamed(EventDetailsScreen.routeName, arguments: event),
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
                          _shortDate(event.start),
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
                      place.isEmpty ? 'Location TBD' : place,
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
    required this.forecast,
    required this.onTap,
  });

  final MatchSummary match;
  final String teamNumber;

  /// skyloft.tech's forecast for this match (null when it has none).
  final SkyloftForecast? forecast;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final mine = teamNumber.trim().toUpperCase();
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
        blue?.teams.any((t) => t.number.trim().toUpperCase() == mine) ?? false;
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
                fontWeight: team.number.trim().toUpperCase() == mine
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
        onTap: onTap,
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
                        Text(
                          "Next match · you're $ours",
                          style: TextStyle(color: ink.sub, fontSize: 13),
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
                      label: 'Scheduled',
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
  const _StandingBox({required this.standing, required this.onTap});

  final RankingRecord standing;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Material(
      color: ink.soft,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(22),
        side: BorderSide(color: ink.line),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(22),
        onTap: onTap,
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
                      'your standing',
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
    final start = event.start?.toLocal();
    return InkWell(
      onTap: () => Navigator.of(
        context,
      ).pushNamed(EventDetailsScreen.routeName, arguments: event),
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
