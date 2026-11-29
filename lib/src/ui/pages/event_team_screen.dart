import 'package:flutter/material.dart';

import '../../models/robot_events_models.dart';
import 'team_profile_screen.dart';

class EventTeamScreenArgs {
  const EventTeamScreenArgs({
    required this.event,
    required this.team,
    this.highlightTeamNumber,
  });

  final EventSummary event;
  final TeamSummary team;
  final String? highlightTeamNumber;
}

Future<void> openSolarEventTeamScreen(
  BuildContext context, {
  required EventSummary event,
  required TeamSummary team,
  String? highlightTeamNumber,
}) {
  return Navigator.of(context).pushNamed(
    EventTeamScreen.routeName,
    arguments: EventTeamScreenArgs(
      event: event,
      team: team,
      highlightTeamNumber: highlightTeamNumber,
    ),
  );
}

/// A team seen from an event: the team page with that event's matches first.
class EventTeamScreen extends StatelessWidget {
  const EventTeamScreen({required this.args, super.key});

  static const routeName = '/event-team';

  final EventTeamScreenArgs args;

  @override
  Widget build(BuildContext context) =>
      TeamProfileScreen(team: args.team, event: args.event);
}
