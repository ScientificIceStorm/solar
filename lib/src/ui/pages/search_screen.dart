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
  AppSessionController? _controller;
  Timer? _debounce;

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
      child: AnimatedBuilder(
        animation: controller,
        builder: (context, _) {
          final query = _query.text.trim();
          final searching = query.length >= 2;
          final teams = searching && _scope != 'Events'
              ? controller.searchCachedTeams(query, limit: 30)
              : const <TeamSummary>[];
          final events = searching && _scope != 'Teams'
              ? controller.searchCachedEvents(query, limit: 30)
              : const <EventSummary>[];
          final upcoming = _upcoming(controller.preloadedSearchEvents);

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
                hint: 'Teams, events or places',
                controller: _query,
                onChanged: _changed,
                autofocus: widget.args.initialQuery.isEmpty,
              ),
            ),
            const SizedBox(height: 14),
            SolarChipRow(
              labels: const <String>['All', 'Teams', 'Events'],
              selected: _scope,
              onSelected: (scope) => setState(() => _scope = scope),
            ),
          ];

          if (!searching) {
            children.add(const SolarSectionTitle(title: 'Coming up'));
            if (upcoming.isEmpty) {
              children.add(
                SolarNote(
                  controller.isPreloadingSearchEvents
                      ? 'Loading events…'
                      : 'Type a team number, a team name or an event.',
                  loading: controller.isPreloadingSearchEvents,
                ),
              );
            }
            for (final event in upcoming.take(12)) {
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
                        ? 'Searching teams…'
                        : 'No teams match "$query".',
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
                children.add(SolarNote('No events match "$query".'));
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
        solarDateRange(event.start, event.end),
        solarPlace(event.location),
      ].where((p) => p.isNotEmpty).join(' · '),
      onTap: () => Navigator.of(
        context,
      ).pushNamed(EventDetailsScreen.routeName, arguments: event),
    );
  }
}

List<EventSummary> _upcoming(List<EventSummary> all) {
  final today = DateTime.now();
  final start = DateTime(today.year, today.month, today.day);
  return all
      .where(
        (e) => !(e.end ?? e.start ?? DateTime(0)).toLocal().isBefore(start),
      )
      .toList()
    ..sort(
      (a, b) =>
          (a.start ?? DateTime(2100)).compareTo(b.start ?? DateTime(2100)),
    );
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
