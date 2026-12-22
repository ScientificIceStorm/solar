import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:path_provider/path_provider.dart';

/// A scouting note on one team at one event.
class ScoutNote {
  ScoutNote({
    required this.team,
    required this.eventId,
    required this.eventName,
    this.eventDate,
    this.text = '',
    Set<String>? tags,
    DateTime? updatedAt,
  }) : tags = tags ?? <String>{},
       updatedAt = updatedAt ?? DateTime.now();

  final String team;
  final int eventId;
  final String eventName;
  final DateTime? eventDate;
  String text;
  final Set<String> tags;
  DateTime updatedAt;

  bool get isEmpty => text.trim().isEmpty && tags.isEmpty;

  Map<String, Object?> toJson() => <String, Object?>{
    'team': team,
    'eventId': eventId,
    'eventName': eventName,
    'eventDate': eventDate?.toIso8601String(),
    'text': text,
    'tags': tags.toList(),
    'updatedAt': updatedAt.toIso8601String(),
  };

  static ScoutNote? fromJson(Object? json) {
    if (json is! Map) return null;
    final team = json['team'];
    final eventId = json['eventId'];
    if (team is! String || eventId is! int) return null;
    return ScoutNote(
      team: team,
      eventId: eventId,
      eventName: (json['eventName'] as String?) ?? '',
      eventDate: DateTime.tryParse((json['eventDate'] as String?) ?? ''),
      text: (json['text'] as String?) ?? '',
      tags: <String>{
        for (final t in (json['tags'] as List?) ?? const <Object?>[])
          if (t is String) t,
      },
      updatedAt: DateTime.tryParse((json['updatedAt'] as String?) ?? ''),
    );
  }
}

/// How a team was marked in alliance selection.
enum PickMark { yes, unsure, no }

/// Scouting notes (per team, per event) and alliance-selection pick lists
/// (per event), kept in one small file on the phone. Nothing is uploaded.
class SolarScouting extends ChangeNotifier {
  SolarScouting._();

  static final SolarScouting instance = SolarScouting._();

  /// Quick tags for a note: one tap each.
  static const List<String> tagOptions = <String>[
    'Fast',
    'Strong auton',
    'Good driver',
    'Defense',
    'Consistent',
    'Breaks down',
  ];

  final Map<String, ScoutNote> _notes = <String, ScoutNote>{};
  final Map<int, Map<String, PickMark>> _picks = <int, Map<String, PickMark>>{};
  Future<void>? _loading;
  Timer? _saveTimer;

  static String _key(String team, int eventId) =>
      '${team.trim().toUpperCase()}|$eventId';

  /// Where the file lives; tests keep everything in memory with null.
  @visibleForTesting
  Future<Directory?> Function() folder = getApplicationSupportDirectory;

  Future<File?> _file() async {
    try {
      final dir = await folder();
      return dir == null ? null : File('${dir.path}/solar_scouting.json');
    } catch (_) {
      return null; // Platforms without a support folder.
    }
  }

  /// Reads the saved file once; later calls return the same future.
  Future<void> load() => _loading ??= _read();

  Future<void> _read() async {
    try {
      final file = await _file();
      if (file == null || !await file.exists()) return;
      final json = jsonDecode(await file.readAsString());
      if (json is! Map) return;
      // Anything changed while reading wins over what was saved.
      for (final raw in (json['notes'] as List?) ?? const <Object?>[]) {
        final note = ScoutNote.fromJson(raw);
        if (note != null)
          _notes.putIfAbsent(_key(note.team, note.eventId), () => note);
      }
      final picks = json['picks'];
      if (picks is Map) {
        picks.forEach((eventId, marks) {
          final id = int.tryParse('$eventId');
          if (id == null || marks is! Map) return;
          final current = _picks[id];
          _picks[id] = <String, PickMark>{
            for (final entry in marks.entries)
              if (entry.key is String &&
                  PickMark.values.any((m) => m.name == entry.value))
                entry.key as String: PickMark.values.firstWhere(
                  (m) => m.name == entry.value,
                ),
            ...?current,
          };
        });
      }
      notifyListeners();
    } catch (_) {
      // A damaged file shouldn't stop the app; start fresh.
    }
  }

  void _save() {
    notifyListeners();
    _saveTimer?.cancel();
    _saveTimer = Timer(const Duration(milliseconds: 400), () async {
      // Never write before the saved file has been read, or it'd be lost.
      await load();
      final file = await _file();
      if (file == null) return;
      final json = <String, Object?>{
        'notes': <Object?>[
          for (final note in _notes.values)
            if (!note.isEmpty) note.toJson(),
        ],
        'picks': <String, Object?>{
          for (final entry in _picks.entries)
            '${entry.key}': <String, String>{
              for (final mark in entry.value.entries) mark.key: mark.value.name,
            },
        },
      };
      try {
        await file.writeAsString(jsonEncode(json));
      } catch (_) {}
    });
  }

  // Notes -------------------------------------------------------------------

  ScoutNote? note(String team, int eventId) => _notes[_key(team, eventId)];

  /// Every note on a team, newest event first.
  List<ScoutNote> notesFor(String team) {
    final t = team.trim().toUpperCase();
    return _notes.values
        .where((n) => n.team.trim().toUpperCase() == t && !n.isEmpty)
        .toList()
      ..sort(
        (a, b) =>
            (b.eventDate ?? b.updatedAt).compareTo(a.eventDate ?? a.updatedAt),
      );
  }

  /// The note for this team at this event, created if missing.
  ScoutNote noteFor(
    String team,
    int eventId, {
    required String eventName,
    DateTime? eventDate,
  }) {
    return _notes.putIfAbsent(
      _key(team, eventId),
      () => ScoutNote(
        team: team.trim().toUpperCase(),
        eventId: eventId,
        eventName: eventName,
        eventDate: eventDate,
      ),
    );
  }

  void setText(ScoutNote note, String text) {
    note
      ..text = text
      ..updatedAt = DateTime.now();
    _save();
  }

  void toggleTag(ScoutNote note, String tag) {
    if (!note.tags.remove(tag)) note.tags.add(tag);
    note.updatedAt = DateTime.now();
    _save();
  }

  // Pick lists --------------------------------------------------------------

  Map<String, PickMark> picks(int eventId) =>
      Map<String, PickMark>.unmodifiable(_picks[eventId] ?? const {});

  PickMark? pick(int eventId, String team) =>
      _picks[eventId]?[team.trim().toUpperCase()];

  void setPick(int eventId, String team, PickMark? mark) {
    final marks = _picks.putIfAbsent(eventId, () => <String, PickMark>{});
    final key = team.trim().toUpperCase();
    if (mark == null) {
      marks.remove(key);
    } else {
      marks[key] = mark;
    }
    _save();
  }

  void clearPicks(int eventId) {
    _picks.remove(eventId);
    _save();
  }

  /// Deleting your data clears everything saved on the phone.
  Future<void> clearAll() async {
    _notes.clear();
    _picks.clear();
    _saveTimer?.cancel();
    notifyListeners();
    final file = await _file();
    try {
      if (file != null && file.existsSync()) file.deleteSync();
    } catch (_) {}
  }
}
