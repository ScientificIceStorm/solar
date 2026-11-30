import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

/// The game manual saved on the phone as a PDF, for reading offline.
class SavedManual {
  const SavedManual({
    required this.path,
    required this.version,
    required this.savedAt,
  });

  final String path;

  /// e.g. "v2.1"; empty if unknown.
  final String version;
  final DateTime savedAt;

  static SavedManual? fromMap(Object? value) {
    if (value is! Map) return null;
    final path = value['path'];
    if (path is! String || path.isEmpty) return null;
    return SavedManual(
      path: path,
      version: (value['version'] as String?) ?? '',
      savedAt: DateTime.fromMillisecondsSinceEpoch(
        (value['savedAt'] as num?)?.toInt() ?? 0,
      ),
    );
  }
}

/// Saves and finds the offline copy of the Override game manual (iOS).
class SolarManualStore {
  SolarManualStore._();

  static const MethodChannel _channel = MethodChannel('solar/manual');

  static bool get supported =>
      !kIsWeb && defaultTargetPlatform == TargetPlatform.iOS;

  static Future<SavedManual?> saved() async {
    if (!supported) return null;
    try {
      return SavedManual.fromMap(await _channel.invokeMethod<Object?>('saved'));
    } on MissingPluginException {
      return null;
    } on PlatformException {
      return null;
    }
  }

  /// Downloads the current manual and saves it; null if that failed (no
  /// connection, or the site changed).
  static Future<SavedManual?> save() async {
    if (!supported) return null;
    try {
      return SavedManual.fromMap(await _channel.invokeMethod<Object?>('save'));
    } on MissingPluginException {
      return null;
    } on PlatformException {
      return null;
    }
  }
}
