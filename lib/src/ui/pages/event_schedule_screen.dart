import 'package:flutter/material.dart';

import '../../models/robot_events_models.dart';
import 'event_details_screen.dart';

/// Opens the event page on its Matches tab.
class EventScheduleScreen extends StatelessWidget {
  const EventScheduleScreen({required this.event, super.key});

  static const routeName = '/event-schedule';

  final EventSummary event;

  @override
  Widget build(BuildContext context) =>
      EventDetailsScreen(event: event, initialTab: 'Matches');
}
