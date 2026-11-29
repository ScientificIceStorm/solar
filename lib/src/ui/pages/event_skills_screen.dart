import 'package:flutter/material.dart';

import '../../models/robot_events_models.dart';
import 'event_details_screen.dart';

/// Opens the event page on its Skills tab.
class EventSkillsScreen extends StatelessWidget {
  const EventSkillsScreen({required this.event, super.key});

  static const routeName = '/event-skills';

  final EventSummary event;

  @override
  Widget build(BuildContext context) =>
      EventDetailsScreen(event: event, initialTab: 'Skills');
}
