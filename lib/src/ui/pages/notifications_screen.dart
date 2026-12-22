import 'dart:async';

import 'package:flutter/cupertino.dart' show CupertinoIcons;
import 'package:flutter/material.dart';

import '../../app/solar_app_scope.dart';
import '../../models/robot_events_models.dart';
import '../models/solar_notification_center_snapshot.dart';
import '../services/skyloft_forecasts.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_kit.dart';
import '../widgets/solar_match_row.dart';
import 'match_details_screen.dart';

/// Your next match and your latest results, newest first.
class NotificationsScreen extends StatefulWidget {
  const NotificationsScreen({super.key});

  static const routeName = '/notifications';

  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  Future<SolarNotificationCenterSnapshot>? _snapshot;
  SkyloftForecast? _nextForecast;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_snapshot == null) {
      final controller = SolarAppScope.of(context);
      _snapshot = controller.fetchNotificationCenterSnapshot();
      unawaited(
        _snapshot!.then((snapshot) async {
          await controller.markNotificationCenterSeen(snapshot: snapshot);
          final next = snapshot.upcomingMatch;
          if (next == null) return;
          final forecast = await SkyloftForecasts.instance.forMatchOrEstimate(
            controller,
            next,
          );
          if (mounted) setState(() => _nextForecast = forecast);
        }),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final controller = SolarAppScope.of(context);
    final mine = controller.currentAccount?.team.number;
    return SolarPage(
      collapsedTitle: 'Notifications',
      child: FutureBuilder<SolarNotificationCenterSnapshot>(
        future: _snapshot,
        builder: (context, snap) {
          final data = snap.data;
          final children = <Widget>[
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20),
              child: SolarBackHeader(
                actions: <Widget>[
                  SolarHeaderButton(
                    icon: CupertinoIcons.slider_horizontal_3,
                    tooltip: 'Notification settings',
                    onTap: () => Navigator.of(context).pushNamed('/profile'),
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 22, 20, 0),
              child: Text('Notifications', style: solarTitleStyle(ink)),
            ),
          ];
          if (data == null) {
            children.add(const SolarNote('Loading…', loading: true));
          } else if (!data.hasItems) {
            children.add(
              const SolarNote(
                'Nothing yet. Your next match and results show up here once '
                'your event posts its schedule.',
              ),
            );
          } else {
            final upcoming = data.upcomingMatch;
            if (upcoming != null) {
              children.add(
                const SolarSectionTitle(
                  title: 'Up next',
                  padding: EdgeInsets.fromLTRB(20, 22, 20, 2),
                ),
              );
              final side = _sideOf(upcoming, mine);
              final percent = side == null || _nextForecast == null
                  ? null
                  : (_nextForecast!.chanceFor(side) * 100).round();
              children.add(
                _NoticeRow(
                  title:
                      '${solarMatchScreenLabel(upcoming)} at ${solarMatchTimeLabel(upcoming)}',
                  body: <String>[
                    if (upcoming.field.trim().isNotEmpty)
                      'Field ${upcoming.field.trim()}',
                    if (side != null) "you're $side",
                    if (percent != null) '$percent% win chance',
                  ].join(' · '),
                  when: data.upcomingEvent?.name ?? upcoming.event.name,
                  strong: true,
                  onTap: () => _open(upcoming, data.upcomingEvent, mine),
                ),
              );
            }
            if (data.recentResults.isNotEmpty) {
              children.add(
                const SolarSectionTitle(
                  title: 'Results',
                  padding: EdgeInsets.fromLTRB(20, 22, 20, 2),
                ),
              );
              for (final result in data.recentResults) {
                final match = result.match;
                final outcome = _outcome(match, mine);
                final score = _score(match);
                children.add(
                  _NoticeRow(
                    title:
                        '${solarMatchScreenLabel(match)}: ${outcome ?? 'final'} $score',
                    body: result.event?.name ?? match.event.name,
                    when: solarShortDate(match.started ?? match.scheduled),
                    strong: false,
                    onTap: () => _open(match, result.event, mine),
                  ),
                );
              }
            }
          }
          return ListView(
            physics: const BouncingScrollPhysics(
              parent: AlwaysScrollableScrollPhysics(),
            ),
            padding: const EdgeInsets.only(bottom: 40),
            children: children,
          );
        },
      ),
    );
  }

  void _open(MatchSummary match, EventSummary? event, String? mine) {
    Navigator.of(context).pushNamed(
      MatchDetailsScreen.routeName,
      arguments: MatchDetailsScreenArgs(
        match: match,
        event: event,
        highlightTeamNumber: mine,
      ),
    );
  }
}

String? _sideOf(MatchSummary match, String? team) {
  if (team == null) return null;
  final key = team.trim().toUpperCase();
  for (final a in match.alliances) {
    if (a.teams.any((t) => t.number.trim().toUpperCase() == key)) {
      return a.color.toLowerCase().contains('blue') ? 'blue' : 'red';
    }
  }
  return null;
}

String? _outcome(MatchSummary match, String? team) {
  final side = _sideOf(match, team);
  if (side == null) return null;
  MatchAlliance? ours;
  MatchAlliance? theirs;
  for (final a in match.alliances) {
    if (a.color.toLowerCase().contains(side)) {
      ours = a;
    } else {
      theirs = a;
    }
  }
  if (ours == null || theirs == null) return null;
  if (ours.score > theirs.score) return 'you won';
  if (ours.score < theirs.score) return 'you lost';
  return 'you tied';
}

String _score(MatchSummary match) {
  final red = match.alliances
      .where((a) => a.color.toLowerCase().contains('red'))
      .firstOrNull;
  final blue = match.alliances
      .where((a) => a.color.toLowerCase().contains('blue'))
      .firstOrNull;
  if (red == null || blue == null) return '';
  return '${red.score}–${blue.score}';
}

class _NoticeRow extends StatelessWidget {
  const _NoticeRow({
    required this.title,
    required this.body,
    required this.when,
    required this.strong,
    required this.onTap,
  });

  final String title;
  final String body;
  final String when;
  final bool strong;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 20),
      child: SolarPressable(
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 14),
          decoration: BoxDecoration(
            border: Border(bottom: BorderSide(color: ink.line)),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      title,
                      style: TextStyle(
                        color: ink.ink,
                        fontSize: 15,
                        height: 1.35,
                        fontWeight: strong ? FontWeight.w700 : FontWeight.w500,
                      ),
                    ),
                    if (body.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 3),
                        child: Text(
                          body,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            color: ink.muted,
                            fontSize: 13,
                            height: 1.4,
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(width: 12),
              SizedBox(
                width: 90,
                child: Text(
                  when,
                  textAlign: TextAlign.right,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: ink.muted, fontSize: 12),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
