import 'dart:async';

import 'package:flutter/cupertino.dart' show CupertinoIcons;
import 'package:flutter/material.dart';

import '../../app/app_session_controller.dart';
import '../../app/solar_app_scope.dart';
import '../../core/solar_event_freshness.dart';
import '../../models/robot_events_models.dart';
import '../models/team_stats_snapshot.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_kit.dart';
import '../widgets/solar_refresh_indicator.dart';
import '../widgets/solar_search_route.dart';
import '../widgets/solar_navigation.dart';
import '../widgets/solar_page_scaffold.dart';
import 'event_details_screen.dart';

/// The Events tab: a search bar, then your events, this week's events,
/// the events you're registered for, and signature events.
class CalendarScreen extends StatefulWidget {
  const CalendarScreen({super.key});

  static const routeName = '/calendar';

  @override
  State<CalendarScreen> createState() => _CalendarScreenState();
}

class _CalendarScreenState extends State<CalendarScreen> {
  static const List<String> _chips = <String>[
    'Yours',
    'This week',
    'Registered',
    'Signature',
  ];

  final _reloadIndicator = GlobalKey<RefreshIndicatorState>();
  AppSessionController? _controller;
  String _chip = 'Yours';
  String _status = 'All';

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final controller = SolarAppScope.of(context);
    if (!identical(_controller, controller)) {
      _controller = controller;
      unawaited(controller.preloadSearchEvents());
    }
  }

  @override
  Widget build(BuildContext context) {
    final controller = SolarAppScope.of(context);
    final ink = SolarInk.of(context);

    final topInset = MediaQuery.paddingOf(context).top;
    return Scaffold(
      backgroundColor: ink.bg,
      extendBody: true,
      bottomNavigationBar: SolarBottomNavBar(
        current: SolarNavDestination.calendar,
        onSelected: (destination) =>
            navigateToSolarDestination(context, destination),
      ),
      body: AnimatedBuilder(
        animation: controller,
        builder: (context, _) {
          final account = controller.currentAccount;
          if (account == null) {
            return const SizedBox.shrink();
          }
          final stats =
              controller.teamStats ?? TeamStatsSnapshot(team: account.team);
          final all = controller.preloadedSearchEvents;
          final loadingAll = controller.isPreloadingSearchEvents && all.isEmpty;
          // "This week" and "Signature" cover every event in the season, so
          // they wait for the full list instead of showing only yours.
          final needsAll = _chip == 'This week' || _chip == 'Signature';
          final waitingForAll = needsAll && !controller.hasSeasonEvents;
          final events = waitingForAll
              ? const <EventSummary>[]
              : _eventsFor(
                  _chip,
                  stats,
                  all,
                ).where((e) => solarEventMatchesStatus(e, _status)).toList();
          final registered = <int>{for (final e in stats.upcomingEvents) e.id};
          final finishes = <int, String>{
            for (final r in stats.rankings) r.event.id: '#${r.rank}',
          };

          return SolarCollapsingHeader(
            title: 'Find events',
            actions: <Widget>[
              SolarHeaderButton(
                icon: CupertinoIcons.arrow_clockwise,
                tooltip: 'Reload events',
                compact: true,
                onTap: () => _reloadIndicator.currentState?.show(),
              ),
              Builder(
                builder: (button) => SolarHeaderButton(
                  icon: CupertinoIcons.search,
                  tooltip: 'Search',
                  compact: true,
                  onTap: () => openSolarSearch(button),
                ),
              ),
              SolarHeaderButton(
                icon: CupertinoIcons.person,
                tooltip: 'Profile',
                compact: true,
                onTap: () => Navigator.of(context).pushNamed('/profile'),
              ),
            ],
            child: SolarRefreshIndicator(
              indicatorKey: _reloadIndicator,
              top: topInset + 60,
              onRefresh: () => solarRefresh(
                () => Future.wait<void>(<Future<void>>[
                  controller.refreshTeamStats(),
                  controller.preloadSearchEvents(force: true),
                ]),
              ),
              child: ListView(
                physics: const BouncingScrollPhysics(
                  parent: AlwaysScrollableScrollPhysics(),
                ),
                padding: EdgeInsets.only(top: topInset + 14, bottom: 128),
                children: <Widget>[
                  Padding(
                    padding: const EdgeInsets.fromLTRB(20, 0, 20, 18),
                    child: SolarHeaderRow(
                      // The search bar is right below.
                      showSearch: false,
                      title: Text('Find events', style: solarTitleStyle(ink)),
                      trailing: SolarHeaderButton(
                        icon: CupertinoIcons.arrow_clockwise,
                        tooltip: 'Reload events',
                        onTap: () => _reloadIndicator.currentState?.show(),
                      ),
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 20),
                    child: Builder(
                      builder: (bar) => SolarSearchPill(
                        key: const ValueKey<String>('events-search'),
                        hint: 'Event name, city or code',
                        onTap: () => openSolarSearch(bar),
                      ),
                    ),
                  ),
                  const SizedBox(height: 14),
                  SolarChipRow(
                    labels: _chips,
                    selected: _chip,
                    onSelected: (chip) => setState(() => _chip = chip),
                  ),
                  const SizedBox(height: 10),
                  SolarChipRow(
                    key: const ValueKey<String>('events-status'),
                    labels: solarEventStatusLabels,
                    selected: _status,
                    onSelected: (status) => setState(() => _status = status),
                  ),
                  const SizedBox(height: 6),
                  AnimatedSwitcher(
                    duration: const Duration(milliseconds: 240),
                    switchInCurve: Curves.easeOutCubic,
                    transitionBuilder: (child, animation) => FadeTransition(
                      opacity: animation,
                      child: SlideTransition(
                        position: Tween<Offset>(
                          begin: const Offset(0, 0.02),
                          end: Offset.zero,
                        ).animate(animation),
                        child: child,
                      ),
                    ),
                    child: Column(
                      key: ValueKey<String>('$_chip-$_status'),
                      children: <Widget>[
                        if (waitingForAll &&
                            controller.seasonEventsFailed &&
                            !controller.isPreloadingSearchEvents) ...<Widget>[
                          const SolarNote(
                            'Every event this season couldn’t load.',
                          ),
                          Padding(
                            padding: const EdgeInsets.fromLTRB(20, 14, 20, 0),
                            child: SolarPillButton(
                              label: 'Try again',
                              primary: false,
                              height: 46,
                              onTap: () =>
                                  controller.preloadSearchEvents(force: true),
                            ),
                          ),
                        ] else if (waitingForAll)
                          const SolarNote(
                            'Loading every event this season…',
                            loading: true,
                          )
                        else if (events.isEmpty)
                          SolarNote(
                            loadingAll &&
                                    (_chip == 'This week' ||
                                        _chip == 'Signature')
                                ? 'Loading events…'
                                : _status == 'All'
                                ? _emptyMessage(_chip)
                                : 'No ${_status.toLowerCase()} events here.',
                            loading: loadingAll,
                            skeleton: SolarSkeletonShape.cards,
                          ),
                        for (final event in events)
                          SolarEventCard(
                            event: event,
                            highlighted: registered.contains(event.id),
                            detail: <String>[
                              solarPlace(event.location),
                              solarEventStatusNote(event),
                              if (registered.contains(event.id)) 'Registered',
                            ].where((p) => p.isNotEmpty).join(' · '),
                            trailing: finishes[event.id],
                            onTap: () => Navigator.of(context).pushNamed(
                              EventDetailsScreen.routeName,
                              arguments: event,
                            ),
                          ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}

String _emptyMessage(String chip) => switch (chip) {
  'Yours' => "You haven't been to an event this season.",
  'This week' => 'Nothing this week.',
  'Registered' => "You aren't signed up for anything yet.",
  _ => 'No signature events this season.',
};

DateTime _startOf(EventSummary e) => solarEventDay(e.start ?? DateTime(2100));

DateTime _today() {
  final now = DateTime.now();
  return DateTime(now.year, now.month, now.day);
}

List<EventSummary> _upcomingThenPast(Iterable<EventSummary> events) {
  final today = _today();
  final upcoming = events.where((e) => !_startOf(e).isBefore(today)).toList()
    ..sort((a, b) => _startOf(a).compareTo(_startOf(b)));
  final past = events.where((e) => _startOf(e).isBefore(today)).toList()
    ..sort((a, b) => _startOf(b).compareTo(_startOf(a)));
  return <EventSummary>[...upcoming, ...past];
}

List<EventSummary> _eventsFor(
  String chip,
  TeamStatsSnapshot stats,
  List<EventSummary> all,
) {
  final today = _today();
  switch (chip) {
    case 'Registered':
      return List<EventSummary>.of(stats.upcomingEvents)
        ..sort((a, b) => _startOf(a).compareTo(_startOf(b)));
    case 'This week':
      final weekStart = DateTime(
        today.year,
        today.month,
        today.day - today.weekday + 1,
      );
      final weekEnd = DateTime(
        weekStart.year,
        weekStart.month,
        weekStart.day + 7,
      );
      final week = all.where((e) {
        final start = e.start;
        if (start == null) return false;
        return !solarEventDay(e.end ?? start).isBefore(weekStart) &&
            solarEventDay(start).isBefore(weekEnd);
      });
      // Tournaments that start this week first, by day; season-long leagues
      // that are merely still running go after them.
      bool startsThisWeek(EventSummary e) => !_startOf(e).isBefore(weekStart);
      return week.toList()..sort((a, b) {
        final first = (startsThisWeek(a) ? 0 : 1).compareTo(
          startsThisWeek(b) ? 0 : 1,
        );
        return first != 0 ? first : _startOf(a).compareTo(_startOf(b));
      });
    case 'Signature':
      return _upcomingThenPast(
        all.where(
          (e) =>
              e.level.toLowerCase() == 'signature' ||
              '${e.name} ${e.eventType}'.toLowerCase().contains('signature'),
        ),
      );
    default:
      return _upcomingThenPast(
        <int, EventSummary>{
          for (final e in stats.allEvents) e.id: e,
          for (final e in stats.upcomingEvents) e.id: e,
        }.values,
      );
  }
}
