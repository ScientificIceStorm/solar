import 'dart:async';

import 'package:flutter/cupertino.dart' show CupertinoIcons;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../app/app_session_controller.dart';
import '../../app/solar_app_scope.dart';
import '../../core/solar_event_freshness.dart';
import '../../models/robot_events_models.dart';
import '../models/app_account.dart';
import '../services/skyloft_event_info.dart';
import '../models/solar_match_prediction.dart';
import '../services/skyloft_forecasts.dart';
import '../services/solar_running_late.dart';
import '../models/solar_notification_center_snapshot.dart';
import '../models/team_stats_snapshot.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_kit.dart';
import '../widgets/solar_refresh_indicator.dart';
import '../widgets/solar_match_row.dart';
import '../widgets/solar_navigation.dart';
import '../widgets/solar_scaffold_metrics.dart';
import '../widgets/solar_startup_animation.dart';
import '../widgets/solar_team_link.dart';
import '../widgets/solar_video.dart';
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

  Future<Map<int, List<String>>>? _awards;
  String _awardsKey = '';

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
                    final matchDay = _matchDayEvent(notifications);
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
                            event: competition ?? matchDay,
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
                            child: Align(
                              alignment: AlignmentDirectional.centerStart,
                              child: Semantics(
                                label: 'Refreshing team data',
                                child: SolarOrbitMark(
                                  size: 24,
                                  silhouetteColor: ink.muted,
                                ),
                              ),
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

    final controller = SolarAppScope.of(context);
    final own = teamNumber.trim().toUpperCase();
    final favorites = controller.followedTeams
        .where((t) => t.number.trim().toUpperCase() != own)
        .toList(growable: false);
    if (match != null || favorites.isNotEmpty) {
      final event = notifications?.upcomingEvent;
      children.add(
        _NextMatchPager(
          key: ValueKey<String>(
            'next-${match?.id}-${favorites.map((t) => t.number).join(',')}',
          ),
          own: match == null
              ? null
              : _PagerEntry(
                  team: account.team,
                  mine: true,
                  event: event,
                  matches: <MatchSummary>[
                    match,
                    for (final m
                        in notifications?.upcomingSchedule ??
                            const <MatchSummary>[])
                      if (m.id != match.id) m,
                  ],
                ),
          favorites: favorites,
        ),
      );
    }
    if (match != null) {
      final event = notifications?.upcomingEvent;
      final standing = _standingAt(teamStats, match.event.id);
      if (standing != null) {
        children.add(
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 14, 20, 0),
            child: _StandingBox(
              standing: standing,
              teamCount: notifications?.focusRanking?.event.id == match.event.id
                  ? notifications?.focusRankingTeamCount
                  : null,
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
    // Away from events: where the team stands this season.
    if (match == null && teamStats.totalMatches > 0) {
      final solar = teamStats.openSkillEntry?.ranking;
      children.add(
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 14, 20, 0),
          child: _SeasonBox(
            solarRank: solar == null || solar <= 0 ? '--' : '#$solar',
            skillsRank: teamStats.skillsRankLabel,
            record: teamStats.recordLabel.replaceAll('-', '–'),
            onTap: () => openSolarTeamProfileForSummary(context, account.team),
          ),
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
    final eventIds = <int>{for (final m in played) m.event.id}.toList()..sort();
    final awardsKey = '${account.team.number}:${eventIds.join(',')}';
    if (_awards == null || awardsKey != _awardsKey) {
      _awardsKey = awardsKey;
      _awards = SolarAppScope.of(
        context,
      ).fetchTeamAwardsByEvent(account.team.number, eventIds);
    }
    return <Widget>[
      const SolarSectionTitle(title: 'Results'),
      FutureBuilder<Map<int, List<String>>>(
        future: _awards,
        builder: (context, snapshot) => SolarMatchesByEvent(
          awardsByEvent: snapshot.data ?? const <int, List<String>>{},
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
          onTap: solarHaptic(
            () => openSolarTeamProfileForSummary(context, team),
          ),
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

EventSummary? _eventFor(TeamStatsSnapshot stats, MatchSummary match) {
  for (final event in stats.allEvents) {
    if (event.id == match.event.id) {
      return event;
    }
  }
  return null;
}

/// The event when today is match day: the team has a match coming up at an
/// event that's on now (or the match is today).
EventSummary? _matchDayEvent(SolarNotificationCenterSnapshot? notifications) {
  final match = notifications?.upcomingMatch;
  final event = notifications?.upcomingEvent;
  if (match == null || event == null) return null;
  final now = DateTime.now();
  final today = DateTime(now.year, now.month, now.day);
  DateTime day(DateTime d) {
    final l = d.toLocal();
    return DateTime(l.year, l.month, l.day);
  }

  final start = event.start == null ? null : solarEventDay(event.start!);
  final end = event.end == null ? start : solarEventDay(event.end!);
  final ongoing =
      start != null && !today.isBefore(start) && !today.isAfter(end!);
  final when = match.scheduled ?? match.started;
  final matchToday = when != null && day(when) == today;
  return ongoing || matchToday ? event : null;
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
            key: ValueKey<String>(
              activeEvent == null ? 'home-team' : 'home-at-event',
            ),
            borderRadius: BorderRadius.circular(22),
            onTap: solarHaptic(
              () => activeEvent == null
                  ? openSolarTeamProfileForSummary(context, team)
                  : Navigator.of(context).pushNamed(
                      EventDetailsScreen.routeName,
                      arguments: activeEvent,
                    ),
            ),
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
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        SolarHeaderButton(
          tooltip: 'Reload home',
          icon: CupertinoIcons.arrow_clockwise,
          compact: compact,
          onTap: onReload,
        ),
        SolarHeaderButton(
          key: compact ? null : const ValueKey<String>('home-search'),
          tooltip: 'Search',
          icon: CupertinoIcons.search,
          compact: compact,
          onTap: () => Navigator.of(context).pushNamed('/search'),
        ),
        SolarHeaderButton(
          key: compact ? null : const ValueKey<String>('home-notifications'),
          tooltip: 'Notifications',
          icon: CupertinoIcons.bell,
          compact: compact,
          badge: hasUnread,
          onTap: onNotifications,
        ),
        SolarHeaderButton(
          key: compact ? null : const ValueKey<String>('home-menu-button'),
          tooltip: 'Profile',
          icon: CupertinoIcons.person,
          compact: compact,
          onTap: () => Navigator.of(context).pushNamed('/profile'),
        ),
      ],
    );
  }
}

class _NextEventCard extends StatelessWidget {
  const _NextEventCard({required this.event});

  final EventSummary event;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final start = event.start == null ? null : solarEventDay(event.start!);
    final today = DateTime.now();
    final days = start == null
        ? null
        : DateTime.utc(
            start.year,
            start.month,
            start.day,
          ).difference(DateTime.utc(today.year, today.month, today.day)).inDays;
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
    this.isOwn = true,
  });

  final MatchSummary match;
  final String teamNumber;

  /// Your own team's card ("you're red"); a favorite's card names the team.
  final bool isOwn;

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
                        Text.rich(
                          TextSpan(
                            children: <InlineSpan>[
                              TextSpan(
                                text: isOwn
                                    ? "Next match · you're $ours"
                                    : '$teamNumber · $ours',
                              ),
                              const TextSpan(text: ' · '),
                              WidgetSpan(
                                alignment: PlaceholderAlignment.baseline,
                                baseline: TextBaseline.alphabetic,
                                child: _Countdown(match: match),
                              ),
                            ],
                          ),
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
      borderRadius: BorderRadius.circular(20),
      child: InkWell(
        borderRadius: BorderRadius.circular(20),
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
                      teamCount != null && teamCount! > 0
                          ? 'of $teamCount · your standing'
                          : 'your standing',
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
              const SizedBox(height: 12),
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
                  Expanded(
                    child: SolarStat(
                      value: standing.averagePoints.toStringAsFixed(1),
                      label: 'Avg',
                    ),
                  ),
                  Expanded(
                    child: SolarStat(
                      value: '${standing.highScore}',
                      label: 'High',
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
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(22),
        side: BorderSide(color: ink.line),
      ),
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
          ],
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Next match: your team first, then each favorite with a match coming up.
// Swipe left and right between them; the matches after it sit underneath.

class _PagerEntry {
  const _PagerEntry({
    required this.team,
    required this.matches,
    required this.mine,
    this.event,
  });

  final TeamSummary team;

  /// The next match first, then the rest still to play.
  final List<MatchSummary> matches;
  final bool mine;
  final EventSummary? event;
}

class _NextMatchPager extends StatefulWidget {
  const _NextMatchPager({
    required this.own,
    required this.favorites,
    super.key,
  });

  final _PagerEntry? own;
  final List<TeamSummary> favorites;

  @override
  State<_NextMatchPager> createState() => _NextMatchPagerState();
}

class _NextMatchPagerState extends State<_NextMatchPager> {
  Future<List<_PagerEntry>>? _favorites;
  int _index = 0;
  int _direction = 1;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_favorites != null || widget.favorites.isEmpty) return;
    final controller = SolarAppScope.of(context);
    _favorites = Future.wait(
      widget.favorites.map(
        (team) => controller
            .upcomingMatchesForTeam(team)
            .then(
              (matches) => _PagerEntry(
                team: team,
                matches: matches,
                mine: false,
                event: matches.isEmpty
                    ? null
                    : controller.resolveKnownEvent(matches.first.event.id),
              ),
            )
            .catchError(
              (Object _) => _PagerEntry(
                team: team,
                matches: const <MatchSummary>[],
                mine: false,
              ),
            ),
      ),
    ).then((all) => all.where((e) => e.matches.isNotEmpty).toList());
  }

  void _go(int to, int count) {
    if (to < 0 || to >= count || to == _index) return;
    HapticFeedback.selectionClick();
    setState(() {
      _direction = to > _index ? 1 : -1;
      _index = to;
    });
  }

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return FutureBuilder<List<_PagerEntry>>(
      future: _favorites,
      builder: (context, snapshot) {
        final pages = <_PagerEntry>[
          if (widget.own != null) widget.own!,
          ...?snapshot.data,
        ];
        if (pages.isEmpty) return const SizedBox.shrink();
        final index = _index.clamp(0, pages.length - 1);
        final page = pages[index];
        final match = page.matches.first;
        final rest = page.matches.skip(1).take(4).toList();
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            GestureDetector(
              behavior: HitTestBehavior.translucent,
              onHorizontalDragEnd: (details) {
                final v = details.primaryVelocity ?? 0;
                if (v < -200) _go(index + 1, pages.length);
                if (v > 200) _go(index - 1, pages.length);
              },
              child: Padding(
                padding: const EdgeInsets.fromLTRB(20, 18, 20, 0),
                child: AnimatedSwitcher(
                  duration: const Duration(milliseconds: 320),
                  switchInCurve: Curves.easeOutCubic,
                  switchOutCurve: Curves.easeInCubic,
                  transitionBuilder: (child, animation) {
                    final incoming =
                        child.key == ValueKey<String>(page.team.number);
                    final dx = (incoming ? 0.18 : -0.18) * _direction;
                    return FadeTransition(
                      opacity: animation,
                      child: SlideTransition(
                        position: Tween<Offset>(
                          begin: Offset(dx, 0),
                          end: Offset.zero,
                        ).animate(animation),
                        child: child,
                      ),
                    );
                  },
                  layoutBuilder: (current, previous) => Stack(
                    alignment: Alignment.topCenter,
                    children: <Widget>[...previous, ?current],
                  ),
                  child: KeyedSubtree(
                    key: ValueKey<String>(page.team.number),
                    child: FutureBuilder<SkyloftForecast?>(
                      future: SkyloftForecasts.instance.forMatchOrEstimate(
                        SolarAppScope.of(context),
                        match,
                      ),
                      builder: (context, forecast) => _NextMatchCard(
                        match: match,
                        teamNumber: page.team.number,
                        isOwn: page.mine,
                        forecast: forecast.data,
                        onTap: () => Navigator.of(context).pushNamed(
                          MatchDetailsScreen.routeName,
                          arguments: MatchDetailsScreenArgs(
                            match: match,
                            event: page.event,
                            highlightTeamNumber: page.team.number,
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
            if (pages.length > 1)
              Padding(
                padding: const EdgeInsets.only(top: 10),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: <Widget>[
                    for (var i = 0; i < pages.length; i++)
                      GestureDetector(
                        onTap: () => _go(i, pages.length),
                        child: AnimatedContainer(
                          duration: const Duration(milliseconds: 250),
                          margin: const EdgeInsets.symmetric(horizontal: 3),
                          width: i == index ? 18 : 6,
                          height: 6,
                          decoration: BoxDecoration(
                            color: i == index ? ink.ink : ink.line,
                            borderRadius: BorderRadius.circular(3),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 18, 20, 2),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: <Widget>[
                  Expanded(
                    child: Text(
                      rest.isEmpty ? '' : 'Up next',
                      style: solarSectionStyle(ink),
                    ),
                  ),
                  _WatchLive(match: match, event: page.event),
                ],
              ),
            ),
            for (final next in rest)
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 20),
                child: SolarMatchRow(
                  match: next,
                  highlightTeamNumber: page.team.number,
                  onTap: () => Navigator.of(context).pushNamed(
                    MatchDetailsScreen.routeName,
                    arguments: MatchDetailsScreenArgs(
                      match: next,
                      event: page.event,
                      highlightTeamNumber: page.team.number,
                    ),
                  ),
                ),
              ),
          ],
        );
      },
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

/// A quiet "Watch live" pill while the match's event is on and has a stream.
class _WatchLive extends StatelessWidget {
  const _WatchLive({required this.match, required this.event});

  final MatchSummary match;
  final EventSummary? event;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final when = (match.scheduled ?? match.started)?.toLocal();
    final now = DateTime.now();
    final today =
        when != null &&
        when.year == now.year &&
        when.month == now.month &&
        when.day == now.day;
    final sku = (event?.sku ?? match.event.sku).trim();
    if (!today || sku.isEmpty) return const SizedBox.shrink();
    return FutureBuilder<SkyloftEventInfo>(
      future: SkyloftEvents.instance.info(sku),
      builder: (context, snapshot) {
        final link = event?.livestreamLink.trim() ?? '';
        final pick = snapshot.data?.streamFor(
          eventStart: event?.start,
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
            subtitle: event?.name ?? match.event.name,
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
