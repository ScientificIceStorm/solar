import 'package:flutter/material.dart';

import '../../models/robot_events_models.dart';
import 'event_details_screen.dart';

/// Opens the event page on its Awards tab.
class EventAwardsScreen extends StatelessWidget {
  const EventAwardsScreen({required this.event, super.key});

  static const routeName = '/event-awards';

  final EventSummary event;

  @override
  Widget build(BuildContext context) =>
      EventDetailsScreen(event: event, initialTab: 'Awards');
}
