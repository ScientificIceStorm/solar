import 'package:flutter/material.dart';

import '../../models/robot_events_models.dart';
import 'event_details_screen.dart';

class EventDivisionScreenArgs {
  const EventDivisionScreenArgs({
    required this.event,
    required this.division,
    this.highlightTeamNumber,
  });

  final EventSummary event;
  final DivisionSummary division;
  final String? highlightTeamNumber;
}

/// A division opens the event page on that division's standings.
class EventDivisionScreen extends StatelessWidget {
  const EventDivisionScreen({required this.args, super.key});

  static const routeName = '/event-division';

  final EventDivisionScreenArgs args;

  @override
  Widget build(BuildContext context) => EventDetailsScreen(
    event: args.event,
    initialTab: 'Standings',
    initialDivisionId: args.division.id,
    highlightTeamNumber: args.highlightTeamNumber,
  );
}
