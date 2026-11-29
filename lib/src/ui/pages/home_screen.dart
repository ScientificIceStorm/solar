import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../app/app_session_controller.dart';
import '../../app/solar_app_scope.dart';
import '../../models/robot_events_models.dart';
import '../models/app_account.dart';
import '../models/solar_match_prediction.dart';
import '../models/solar_notification_center_snapshot.dart';
import '../models/team_stats_snapshot.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_match_row.dart';
import '../widgets/solar_navigation.dart';
import '../widgets/solar_scaffold_metrics.dart';
import '../widgets/solar_team_link.dart';
import 'event_details_screen.dart';
import 'match_details_screen.dart';
import 'onboarding_screen.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  static const routeName = '/home';

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  AppSessionController? _sessionController;
  bool _didRequestLaunchWarmup = false;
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
  }

  Future<void> _openNotificationHub(AppSessionController controller) async {
    final snapshot = await controller.fetchNotificationCenterSnapshot();
    await controller.markNotificationCenterSeen(snapshot: snapshot);
    if (!mounted) {
      return;
    }

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      backgroundColor: SolarInk.of(context).bg,
      builder: (context) {
        return SafeArea(
          top: false,
          child: _NotificationHubSheet(snapshot: snapshot),
        );
      },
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
        final topInset = MediaQuery.paddingOf(context).top;
        final teamStats =
            controller.teamStats ?? TeamStatsSnapshot(team: account.team);

        return AnnotatedRegion<SystemUiOverlayStyle>(
          value: ink.dark
              ? SystemUiOverlayStyle.light
              : SystemUiOverlayStyle.dark,
          child: Scaffold(
            extendBody: true,
            backgroundColor: ink.bg,
            drawer: SolarAppDrawer(
              account: account,
              onActionSelected: (action) {
                Navigator.of(context).pop();
                openSolarDrawerAction(context, action);
              },
              onSignOut: () async {
                await controller.signOut();
                if (!context.mounted) {
                  return;
                }
                Navigator.of(context).pushNamedAndRemoveUntil(
                  OnboardingScreen.routeName,
                  (route) => false,
                );
              },
            ),
            body: RefreshIndicator(
              color: ink.ink,
              onRefresh: () async {
                await controller.refreshTeamStats();
                await controller.fetchNotificationCenterSnapshot();
              },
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
                          unread: notifications == null
                              ? 0
                              : notifications.unreadCount(
                                  controller.notificationCenterSeenAtMillis,
                                ),
                          onNotifications: () =>
                              _openNotificationHub(controller),
                        ),
                      ),
                      const SizedBox(height: 26),
                      Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 20),
                        child: Text(
                          '${_greeting(DateTime.now())},\n${_firstName(account)}',
                          style: solarTitleStyle(ink),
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
                  );
                },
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
          child: _NextMatchCard(
            match: match,
            teamNumber: teamNumber,
            prediction: notifications?.upcomingPrediction,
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
      children.add(const _SectionTitle(title: 'Later'));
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
    final ink = SolarInk.of(context);
    final played =
        teamStats.matchHistory
            .where(
              (m) =>
                  m.alliances.length > 1 && m.alliances.any((a) => a.score > 0),
            )
            .toList()
          ..sort((a, b) {
            final at = a.started ?? a.scheduled ?? DateTime(0);
            final bt = b.started ?? b.scheduled ?? DateTime(0);
            return bt.compareTo(at);
          });
    final shown = played.take(_chip == 'Results' ? 20 : 4).toList();
    final children = <Widget>[];
    if (shown.isEmpty) {
      if (_chip == 'Results') {
        children.add(
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 24, 20, 0),
            child: Text(
              'No match results this season yet.',
              style: TextStyle(color: ink.muted, fontSize: 14),
            ),
          ),
        );
      }
      return children;
    }
    final latestEvent = _eventFor(teamStats, shown.first);
    children.add(
      _SectionTitle(
        title: 'Results',
        trailing: latestEvent == null
            ? null
            : '${latestEvent.name} · ${_shortDate(latestEvent.start)}',
      ),
    );
    for (final match in shown) {
      children.add(
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20),
          child: SolarMatchRow(
            match: match,
            highlightTeamNumber: account.team.number,
            onTap: () => Navigator.of(context).pushNamed(
              MatchDetailsScreen.routeName,
              arguments: MatchDetailsScreenArgs(
                match: match,
                event: _eventFor(teamStats, match),
                highlightTeamNumber: account.team.number,
              ),
            ),
          ),
        ),
      );
    }
    return children;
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
  });

  final AppAccount account;
  final int unread;
  final VoidCallback onNotifications;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final team = account.team;
    return Row(
      children: <Widget>[
        Expanded(
          child: InkWell(
            borderRadius: BorderRadius.circular(22),
            onTap: () => openSolarTeamProfileForSummary(context, team),
            child: Row(
              children: <Widget>[
                Container(
                  width: 44,
                  height: 44,
                  decoration: BoxDecoration(
                    color: ink.chip,
                    shape: BoxShape.circle,
                  ),
                  child: Icon(Icons.shield_outlined, size: 20, color: ink.ink),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text(
                        'Your team',
                        style: TextStyle(color: ink.muted, fontSize: 12),
                      ),
                      Text(
                        team.teamName.trim().isEmpty
                            ? team.number
                            : '${team.number} · ${team.teamName}',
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
        SolarRoundButton(
          key: const ValueKey<String>('home-search'),
          icon: Icons.search_rounded,
          tooltip: 'Search',
          onTap: () => Navigator.of(context).pushNamed('/search'),
        ),
        const SizedBox(width: 10),
        SolarRoundButton(
          key: const ValueKey<String>('home-notifications'),
          icon: Icons.notifications_none_rounded,
          tooltip: 'Notifications',
          badge: unread > 0,
          onTap: onNotifications,
        ),
        const SizedBox(width: 10),
        // The account menu (profile, settings, sign out) sits behind the
        // profile button.
        Builder(
          builder: (context) => SolarRoundButton(
            key: const ValueKey<String>('home-menu-button'),
            icon: Icons.person_outline_rounded,
            tooltip: 'Account',
            style: SolarRoundButtonStyle.solid,
            onTap: () => Scaffold.of(context).openDrawer(),
          ),
        ),
      ],
    );
  }
}

class _SectionTitle extends StatelessWidget {
  const _SectionTitle({required this.title, this.trailing});

  final String title;
  final String? trailing;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 24, 20, 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.baseline,
        textBaseline: TextBaseline.alphabetic,
        children: <Widget>[
          Text(title, style: solarSectionStyle(ink)),
          const SizedBox(width: 12),
          if (trailing != null)
            Expanded(
              child: Text(
                trailing!,
                textAlign: TextAlign.right,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(color: ink.muted, fontSize: 12),
              ),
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
    required this.prediction,
    required this.onTap,
  });

  final MatchSummary match;
  final String teamNumber;
  final SolarMatchPrediction? prediction;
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
    final chance = prediction == null
        ? null
        : (ours == 'red'
              ? prediction!.redWinProbability
              : prediction!.blueWinProbability);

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
          ],
        ),
      ),
    );
  }
}

class _NotificationHubSheet extends StatelessWidget {
  const _NotificationHubSheet({required this.snapshot});

  final SolarNotificationCenterSnapshot snapshot;

  @override
  Widget build(BuildContext context) {
    final maxHeight = MediaQuery.sizeOf(context).height * 0.82;
    return ConstrainedBox(
      constraints: BoxConstraints(maxHeight: maxHeight),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(22, 10, 22, 26),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            const Text(
              'Match Notifications',
              style: TextStyle(
                color: Color(0xFF24243A),
                fontSize: 24,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 8),
            const Text(
              'Your next published match and the latest completed results live here.',
              style: TextStyle(
                color: Color(0xFF8E92A7),
                fontSize: 14,
                fontWeight: FontWeight.w500,
                height: 1.45,
              ),
            ),
            const SizedBox(height: 18),
            Expanded(
              child: ListView(
                physics: const BouncingScrollPhysics(),
                children: <Widget>[
                  if (snapshot.upcomingMatch != null)
                    _NotificationCard.upcoming(
                      event: snapshot.upcomingEvent,
                      match: snapshot.upcomingMatch!,
                    )
                  else
                    const _NotificationEmptyCard(
                      label: 'No upcoming published match right now.',
                    ),
                  const SizedBox(height: 18),
                  const Text(
                    'Recent Results',
                    style: TextStyle(
                      color: Color(0xFF24243A),
                      fontSize: 18,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 10),
                  if (snapshot.recentResults.isEmpty)
                    const _NotificationEmptyCard(
                      label:
                          'Completed match results will show up here after they post.',
                    )
                  else
                    ...snapshot.recentResults.map<Widget>(
                      _NotificationCard.result,
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _NotificationCard extends StatelessWidget {
  const _NotificationCard._({
    required this.eyebrow,
    required this.headline,
    required this.icon,
    required this.subtitle,
    required this.meta,
    required this.accentColor,
  });

  factory _NotificationCard.upcoming({
    required EventSummary? event,
    required MatchSummary match,
  }) {
    return _NotificationCard._(
      eyebrow: 'Up next',
      headline: match.name,
      icon: Icons.schedule_rounded,
      subtitle: event?.name ?? match.event.name,
      meta: <String>[
        if (match.division.name.trim().isNotEmpty) match.division.name.trim(),
        if (match.field.trim().isNotEmpty) match.field.trim(),
        solarMatchTimeLabel(match),
      ].join('  •  '),
      accentColor: const Color(0xFF2930FF),
    );
  }

  factory _NotificationCard.result(SolarRecentMatchResult result) {
    final scoreLabel = '${result.allianceScore} - ${result.opponentScore}';
    return _NotificationCard._(
      eyebrow: result.tied
          ? 'Tie'
          : result.won
          ? 'Win'
          : 'Loss',
      headline: '${result.match.name}  •  $scoreLabel',
      icon: result.tied
          ? Icons.drag_handle_rounded
          : result.won
          ? Icons.arrow_upward_rounded
          : Icons.arrow_downward_rounded,
      subtitle: result.event?.name ?? result.match.event.name,
      meta: <String>[
        result.match.division.name,
        if (result.match.field.trim().isNotEmpty) result.match.field.trim(),
        _notificationResultTimeLabel(result.completedAt),
      ].where((value) => value.trim().isNotEmpty).join('  •  '),
      accentColor: result.tied
          ? const Color(0xFF7A7F92)
          : result.won
          ? const Color(0xFF1F9D61)
          : const Color(0xFFD24E4E),
    );
  }

  final String eyebrow;
  final String headline;
  final IconData icon;
  final String subtitle;
  final String meta;
  final Color accentColor;

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.symmetric(vertical: 12),
      decoration: const BoxDecoration(
        border: Border(bottom: BorderSide(color: Color(0xFFDADAE3))),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Container(
            width: 10,
            height: 54,
            decoration: BoxDecoration(
              color: accentColor,
              borderRadius: BorderRadius.circular(999),
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    Text(
                      eyebrow.toUpperCase(),
                      style: TextStyle(
                        color: accentColor,
                        fontSize: 11,
                        fontWeight: FontWeight.w800,
                        letterSpacing: 0.8,
                      ),
                    ),
                    const SizedBox(width: 8),
                    Icon(icon, color: accentColor, size: 16),
                  ],
                ),
                const SizedBox(height: 6),
                Text(
                  headline,
                  style: const TextStyle(
                    color: Color(0xFF24243A),
                    fontSize: 16,
                    fontWeight: FontWeight.w800,
                    height: 1.2,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  subtitle,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    color: Color(0xFF4E5368),
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    height: 1.3,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  meta,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    color: Color(0xFF8E92A7),
                    fontSize: 12,
                    fontWeight: FontWeight.w500,
                    height: 1.35,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _NotificationEmptyCard extends StatelessWidget {
  const _NotificationEmptyCard({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(vertical: 14),
      decoration: const BoxDecoration(
        border: Border(bottom: BorderSide(color: Color(0xFFDADAE3))),
      ),
      child: Text(
        label,
        style: const TextStyle(
          color: Color(0xFF8E92A7),
          fontSize: 14,
          fontWeight: FontWeight.w500,
          height: 1.45,
        ),
      ),
    );
  }
}

String _notificationResultTimeLabel(DateTime? dateTime) {
  if (dateTime == null) {
    return 'Posted recently';
  }
  final local = dateTime.toLocal();
  final time = TimeOfDay.fromDateTime(local);
  final hour = time.hourOfPeriod == 0 ? 12 : time.hourOfPeriod;
  final minute = local.minute.toString().padLeft(2, '0');
  final suffix = time.period == DayPeriod.am ? 'AM' : 'PM';
  return '${local.month}/${local.day}  $hour:$minute $suffix';
}
