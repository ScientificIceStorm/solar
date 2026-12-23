import 'dart:async';

import 'package:flutter/cupertino.dart' show CupertinoIcons;
import 'package:flutter/material.dart';

import '../../app/app_session_controller.dart';
import '../../app/solar_app_scope.dart';
import '../../models/robot_events_models.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_kit.dart';
import '../widgets/solar_team_link.dart';
import '../widgets/solar_team_picker.dart';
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
  final FocusNode _focus = FocusNode();
  Animation<double>? _opening;

  /// The list waits until the page has opened, so opening stays smooth.
  late bool _open = widget.args.initialQuery.isNotEmpty;
  AppSessionController? _controller;
  Timer? _debounce;
  List<EventSummary>? _browsedFrom;
  String? _browsedStatus;
  List<EventSummary> _browsed = const <EventSummary>[];

  /// Event status filter: All, Upcoming, Ongoing or Finished.
  String _status = 'All';

  @override
  void initState() {
    super.initState();
    if (widget.args.initialQuery.isNotEmpty) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final opening = ModalRoute.of(context)?.animation;
      if (opening == null || opening.isCompleted) {
        setState(() => _open = true);
        _focus.requestFocus();
      } else {
        _opening = opening..addListener(_whenOpen);
      }
    });
  }

  /// The keyboard follows the page in; both at once would stutter.
  void _whenOpen() {
    final opening = _opening;
    if (opening == null || !opening.isCompleted) return;
    opening.removeListener(_whenOpen);
    _opening = null;
    setState(() => _open = true);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && (ModalRoute.of(context)?.isCurrent ?? true)) {
        _focus.requestFocus();
      }
    });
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
    _opening?.removeListener(_whenOpen);
    _focus.dispose();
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
                    .where(
                      (e) =>
                          _scope != 'Events' ||
                          solarEventMatchesStatus(e, _status),
                    )
                    .take(30)
                    .toList()
              : const <EventSummary>[];
          final children = <Widget>[
            const Padding(
              padding: EdgeInsets.symmetric(horizontal: 20),
              child: SolarBackHeader(),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(24, 26, 24, 0),
              child: Text(
                'Find a team or event',
                style: TextStyle(
                  color: ink.sub,
                  fontSize: 20,
                  height: 1.3,
                  fontWeight: FontWeight.w500,
                  letterSpacing: -0.3,
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(24, 12, 14, 0),
              child: Row(
                children: <Widget>[
                  Expanded(
                    child: SolarBigField(
                      key: const ValueKey<String>('search-field'),
                      label: 'Team, event or city',
                      hint: 'Search',
                      controller: _query,
                      focusNode: _focus,
                      action: TextInputAction.search,
                      onChanged: _changed,
                      onSubmitted: () => FocusScope.of(context).unfocus(),
                    ),
                  ),
                  IgnorePointer(
                    ignoring: _query.text.isEmpty,
                    child: AnimatedScale(
                      scale: _query.text.isEmpty ? 0 : 1,
                      duration: const Duration(milliseconds: 220),
                      curve: Curves.easeOutCubic,
                      child: SolarHeaderButton(
                        icon: CupertinoIcons.xmark,
                        tooltip: 'Clear',
                        onTap: () {
                          _query.clear();
                          _changed('');
                        },
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 18),
            // What to look through once something is typed; which events to
            // show before that.
            AnimatedSize(
              duration: const Duration(milliseconds: 240),
              curve: Curves.easeOutCubic,
              alignment: Alignment.topCenter,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  if (searching)
                    SolarChipRow(
                      key: const ValueKey<String>('search-scope'),
                      labels: const <String>['All', 'Teams', 'Events'],
                      selected: _scope,
                      onSelected: (scope) => setState(() => _scope = scope),
                    ),
                  if (searching && _scope == 'Events')
                    const SizedBox(height: 10),
                  if (!searching || _scope == 'Events')
                    SolarChipRow(
                      key: const ValueKey<String>('search-status'),
                      labels: solarEventStatusLabels,
                      selected: _status,
                      onSelected: (status) => setState(() => _status = status),
                    ),
                ],
              ),
            ),
          ];

          final head = children.length;
          if (!_open) {
            // Nothing below the filters yet.
          } else if (!searching) {
            final all = controller.preloadedSearchEvents;
            // Thousands of events: sorted once, not on every rebuild.
            if (!identical(all, _browsedFrom) || _browsedStatus != _status) {
              _browsedFrom = all;
              _browsedStatus = _status;
              _browsed = _browse(all, _status).take(20).toList();
            }
            final browse = _browsed;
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
            for (final event in browse) {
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

          // Everything under the filters eases in when it changes kind.
          final shown = _open ? (searching ? 2 : 1) : 0;
          final results = children.sublist(head);
          children
            ..length = head
            ..addAll(<Widget>[
              for (final (i, child) in results.indexed)
                if (i > 7)
                  child
                else
                  TweenAnimationBuilder<double>(
                    key: ValueKey<String>('$shown-$i'),
                    tween: Tween<double>(begin: 0, end: 1),
                    duration: MediaQuery.disableAnimationsOf(context)
                        ? Duration.zero
                        : Duration(milliseconds: 240 + i * 35),
                    curve: Interval(
                      (i * 35) / (240 + i * 35),
                      1,
                      curve: Curves.easeOutCubic,
                    ),
                    builder: (context, t, child) => Opacity(
                      opacity: t,
                      child: Transform.translate(
                        offset: Offset(0, 14 * (1 - t)),
                        child: child,
                      ),
                    ),
                    child: child,
                  ),
            ]);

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
  final never = DateTime(2100), long = DateTime(0);
  DateTime start(EventSummary e) => e.start ?? never;
  DateTime end(EventSummary e) => e.end ?? e.start ?? long;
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
