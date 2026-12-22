import 'dart:async';

import 'package:flutter/material.dart';

import '../../app/app_session_controller.dart';
import '../../app/solar_app_scope.dart';
import '../../models/robot_events_models.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_kit.dart';
import '../widgets/solar_team_link.dart';
import 'event_details_screen.dart';

enum SearchResultScope { all, teams, events, matches }

class SearchScreenArgs {
  const SearchScreenArgs({
    this.initialQuery = '',
    this.initialScope = SearchResultScope.all,
  });

  final String initialQuery;
  final SearchResultScope initialScope;
}

/// Find any team or event. With nothing typed it shows events coming up.
class SearchScreen extends StatefulWidget {
  const SearchScreen({super.key, this.args = const SearchScreenArgs()});

  static const routeName = '/search';

  final SearchScreenArgs args;

  @override
  State<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends State<SearchScreen> {
  late final TextEditingController _query = TextEditingController(
    text: widget.args.initialQuery,
  );
  late String _scope = switch (widget.args.initialScope) {
    SearchResultScope.teams => 'Teams',
    SearchResultScope.events => 'Events',
    _ => 'All',
  };
  final _searchFocus = FocusNode();
  Animation<double>? _entryAnimation;
  AppSessionController? _controller;
  Timer? _debounce;

  /// Event status filter: All, Upcoming, Ongoing or Finished.
  String _status = 'All';

  @override
  void initState() {
    super.initState();
    if (widget.args.initialQuery.isNotEmpty) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final route = ModalRoute.of(context);
      final animation = route?.animation;
      if (animation == null || animation.isCompleted) {
        _focusOnEntry(AnimationStatus.completed);
      } else {
        _entryAnimation = animation;
        animation.addStatusListener(_focusOnEntry);
      }
    });
  }

  void _focusOnEntry(AnimationStatus status) {
    if (status != AnimationStatus.completed) return;
    _entryAnimation?.removeStatusListener(_focusOnEntry);
    _entryAnimation = null;
    if (ModalRoute.isCurrentOf(context) != false) _searchFocus.requestFocus();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final controller = SolarAppScope.of(context);
    if (!identical(_controller, controller)) {
      _controller = controller;
      unawaited(controller.preloadSearchEvents());
      unawaited(controller.preloadSearchTeams());
      if (_query.text.trim().length >= 2) {
        unawaited(controller.preloadLiveSearchTeams(_query.text.trim()));
      }
    }
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _entryAnimation?.removeStatusListener(_focusOnEntry);
    _searchFocus.dispose();
    _query.dispose();
    super.dispose();
  }

  void _changed(String value) {
    _debounce?.cancel();
    final query = value.trim();
    final controller = _controller;
    if (controller != null && query.length >= 2) {
      _debounce = Timer(const Duration(milliseconds: 350), () {
        unawaited(controller.preloadLiveSearchTeams(query));
      });
    }
    setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final controller = SolarAppScope.of(context);
    final ink = SolarInk.of(context);
    return SolarPage(
      collapsedTitle: 'Search',
      child: AnimatedBuilder(
        animation: controller,
        builder: (context, _) {
          final query = _query.text.trim();
          final searching = query.length >= 2;
          final teams = searching && _scope != 'Events'
              ? controller.searchCachedTeams(query, limit: 30)
              : const <TeamSummary>[];
          final events = searching && _scope != 'Teams'
              ? controller
                    .searchCachedEvents(query, limit: 60)
                    .where((e) => solarEventMatchesStatus(e, _status))
                    .take(30)
                    .toList()
              : const <EventSummary>[];
          final children = <Widget>[
            const Padding(
              padding: EdgeInsets.symmetric(horizontal: 20),
              child: SolarBackHeader(),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 20, 20, 0),
              child: Text('Search', style: solarTitleStyle(ink)),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 16, 20, 0),
              child: SolarSearchPill(
                key: const ValueKey<String>('search-field'),
                hint: 'Team, event or city',
                controller: _query,
                onChanged: _changed,
                focusNode: _searchFocus,
              ),
            ),
            const SizedBox(height: 14),
            SolarChipRow(
              labels: const <String>['All', 'Teams', 'Events'],
              selected: _scope,
              onSelected: (scope) => setState(() => _scope = scope),
            ),
            // Event status filter (hidden when only teams are shown).
            AnimatedSize(
              duration: const Duration(milliseconds: 240),
              curve: Curves.easeOutCubic,
              alignment: Alignment.topCenter,
              child: _scope == 'Teams' && searching
                  ? const SizedBox(width: double.infinity)
                  : Padding(
                      padding: const EdgeInsets.only(top: 10),
                      child: SolarChipRow(
                        key: const ValueKey<String>('search-status'),
                        labels: solarEventStatusLabels,
                        selected: _status,
                        onSelected: (status) =>
                            setState(() => _status = status),
                      ),
                    ),
            ),
          ];

          if (!searching) {
            final browse = _browse(controller.preloadedSearchEvents, _status);
            children.add(
              SolarSectionTitle(
                title: switch (_status) {
                  'Upcoming' => 'Upcoming',
                  'Ongoing' => 'Happening now',
                  'Finished' => 'Finished',
                  _ => 'Coming up',
                },
              ),
            );
            if (browse.isEmpty) {
              children.add(
                SolarNote(
                  controller.isPreloadingSearchEvents
                      ? 'Loading events'
                      : 'Nothing right now.',
                  loading: controller.isPreloadingSearchEvents,
                  skeleton: SolarSkeletonShape.cards,
                ),
              );
            }
            for (final event in browse.take(20)) {
              children.add(_eventCard(context, event));
            }
          } else {
            if (_scope != 'Events') {
              children.add(
                SolarSectionTitle(
                  title: 'Teams',
                  trailing: teams.isEmpty ? null : '${teams.length}',
                ),
              );
              if (teams.isEmpty) {
                children.add(
                  SolarNote(
                    controller.isPreloadingSearchTeams
                        ? 'Searching teams'
                        : 'No team called "$query".',
                    loading: controller.isPreloadingSearchTeams,
                  ),
                );
              }
              for (final team in teams) {
                children.add(
                  SolarRow(
                    title: team.number,
                    subtitle: <String>[
                      team.teamName,
                      solarPlace(team.location),
                    ].where((p) => p.trim().isNotEmpty).join(' · '),
                    leading: _RoundIcon(icon: Icons.shield_outlined),
                    trailing: Icon(
                      Icons.chevron_right_rounded,
                      color: ink.muted,
                      size: 18,
                    ),
                    onTap: () => openSolarTeamProfileForSummary(context, team),
                  ),
                );
              }
            }
            if (_scope != 'Teams') {
              children.add(
                SolarSectionTitle(
                  title: 'Events',
                  trailing: events.isEmpty ? null : '${events.length}',
                ),
              );
              if (events.isEmpty) {
                children.add(SolarNote('No event called "$query".'));
              }
              for (final event in events) {
                children.add(_eventCard(context, event));
              }
            }
          }

          return ListView(
            keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
            physics: const BouncingScrollPhysics(
              parent: AlwaysScrollableScrollPhysics(),
            ),
            padding: const EdgeInsets.only(bottom: 48),
            children: children,
          );
        },
      ),
    );
  }

  Widget _eventCard(BuildContext context, EventSummary event) {
    return SolarEventCard(
      event: event,
      detail: <String>[
        solarEventStatus(event) == SolarEventStatus.upcoming
            ? solarDateRange(event.start, event.end)
            : solarEventStatusNote(event),
        solarPlace(event.location),
      ].where((p) => p.isNotEmpty).join(' · '),
      onTap: () => Navigator.of(
        context,
      ).pushNamed(EventDetailsScreen.routeName, arguments: event),
    );
  }
}

/// Events to show with nothing typed, for the chosen status. "All" means
/// what's on now plus what's coming, soonest first.
List<EventSummary> _browse(List<EventSummary> all, String status) {
  DateTime start(EventSummary e) => (e.start ?? DateTime(2100)).toLocal();
  DateTime end(EventSummary e) => (e.end ?? e.start ?? DateTime(0)).toLocal();
  switch (status) {
    case 'Finished':
      return all
          .where((e) => solarEventStatus(e) == SolarEventStatus.finished)
          .toList()
        ..sort((a, b) => end(b).compareTo(end(a)));
    case 'Ongoing':
      return all
          .where((e) => solarEventStatus(e) == SolarEventStatus.ongoing)
          .toList()
        ..sort((a, b) => end(a).compareTo(end(b)));
    case 'Upcoming':
      return all
          .where((e) => solarEventStatus(e) == SolarEventStatus.upcoming)
          .toList()
        ..sort((a, b) => start(a).compareTo(start(b)));
    default:
      final ongoing = _browse(all, 'Ongoing');
      final upcoming = _browse(all, 'Upcoming');
      return <EventSummary>[...ongoing, ...upcoming];
  }
}

class _RoundIcon extends StatelessWidget {
  const _RoundIcon({required this.icon});

  final IconData icon;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Container(
      width: 40,
      height: 40,
      decoration: BoxDecoration(color: ink.chip, shape: BoxShape.circle),
      child: Icon(icon, size: 18, color: ink.ink),
    );
  }
}
