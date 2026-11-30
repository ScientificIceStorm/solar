import 'package:flutter/material.dart';

import '../../models/robot_events_models.dart';
import '../services/solar_scouting.dart';
import '../theme/solar_ink.dart';
import 'solar_kit.dart';

/// Scouting notes on one team: the note for [event] (editable), and the
/// notes taken at other events below it.
class ScoutNotesView extends StatefulWidget {
  const ScoutNotesView({required this.team, required this.event, super.key});

  final String team;

  /// The event the note is for; null when there's none to attach it to.
  final EventSummary? event;

  @override
  State<ScoutNotesView> createState() => _ScoutNotesViewState();
}

class _ScoutNotesViewState extends State<ScoutNotesView> {
  final SolarScouting _scouting = SolarScouting.instance;
  TextEditingController? _text;
  ScoutNote? _note;

  @override
  void initState() {
    super.initState();
    _scouting.load().then((_) {
      if (!mounted) return;
      final event = widget.event;
      if (event != null) {
        final note = _scouting.noteFor(
          widget.team,
          event.id,
          eventName: event.name,
          eventDate: event.start,
        );
        setState(() {
          _note = note;
          _text = TextEditingController(text: note.text);
        });
      } else {
        setState(() {});
      }
    });
  }

  @override
  void dispose() {
    _text?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final note = _note;
    return ListenableBuilder(
      listenable: _scouting,
      builder: (context, _) {
        final others = _scouting
            .notesFor(widget.team)
            .where((n) => n.eventId != widget.event?.id)
            .toList();
        return Padding(
          padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              if (note != null && _text != null) ...<Widget>[
                Text(
                  widget.event!.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: ink.muted, fontSize: 12.5),
                ),
                const SizedBox(height: 10),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: <Widget>[
                    for (final tag in SolarScouting.tagOptions)
                      SolarChip(
                        label: tag,
                        selected: note.tags.contains(tag),
                        onTap: () => _scouting.toggleTag(note, tag),
                      ),
                  ],
                ),
                const SizedBox(height: 12),
                TextField(
                  key: const ValueKey<String>('scout-note'),
                  controller: _text,
                  minLines: 3,
                  maxLines: 8,
                  textCapitalization: TextCapitalization.sentences,
                  onChanged: (value) => _scouting.setText(note, value),
                  style: TextStyle(color: ink.ink, fontSize: 15, height: 1.4),
                  decoration: InputDecoration(
                    hintText: 'What you saw: drivetrain, auton, strategy…',
                    hintStyle: TextStyle(color: ink.muted),
                    filled: true,
                    fillColor: ink.soft,
                    contentPadding: const EdgeInsets.all(14),
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(16),
                      borderSide: BorderSide.none,
                    ),
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  'Saved on this phone only.',
                  style: TextStyle(color: ink.muted, fontSize: 12),
                ),
              ] else if (widget.event == null && others.isEmpty)
                const SolarNote(
                  'Open this team from an event to take notes on it there.',
                  padding: EdgeInsets.only(top: 8),
                ),
              if (others.isNotEmpty) ...<Widget>[
                const SizedBox(height: 22),
                Text(
                  'Earlier notes',
                  style: TextStyle(
                    color: ink.ink,
                    fontSize: 15,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                for (final other in others)
                  Container(
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    decoration: BoxDecoration(
                      border: Border(bottom: BorderSide(color: ink.line)),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          other.eventName,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(color: ink.muted, fontSize: 12.5),
                        ),
                        if (other.tags.isNotEmpty) ...<Widget>[
                          const SizedBox(height: 4),
                          Text(
                            other.tags.join(' · '),
                            style: TextStyle(
                              color: ink.ink,
                              fontSize: 13,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ],
                        if (other.text.trim().isNotEmpty) ...<Widget>[
                          const SizedBox(height: 4),
                          Text(
                            other.text.trim(),
                            style: TextStyle(
                              color: ink.sub,
                              fontSize: 14,
                              height: 1.4,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
              ],
            ],
          ),
        );
      },
    );
  }
}

/// A one-line summary of a note (tags, then the start of the text), for
/// cards and rows; empty when there's nothing.
String scoutNoteSummary(ScoutNote? note) {
  if (note == null || note.isEmpty) return '';
  final text = note.text.trim().replaceAll(RegExp(r'\s+'), ' ');
  return <String>[
    if (note.tags.isNotEmpty) note.tags.join(' · '),
    if (text.isNotEmpty) text,
  ].join(' — ');
}
