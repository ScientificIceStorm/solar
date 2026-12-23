import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:path_provider/path_provider.dart';

/// VEX's own overhead picture of the Override field, from the game manual
/// (figure FO-3). It is VEX's artwork, so it isn't shipped with the app: the
/// phone gets it from VEX once and keeps it, as it does with the manual.
class SolarFieldPhoto {
  SolarFieldPhoto._();

  static final Uri _source = Uri.https(
    'content.vexrobotics.com',
    '/docs/2026-2027/override/online-manual/assets/image/FO-3.png',
  );

  /// Replaced in tests, which have no network or files.
  @visibleForTesting
  static Future<ui.Image?> Function() loader = _load;

  static ui.Image? _image;
  static Future<ui.Image?>? _loading;

  /// The picture if it has been loaded since the app opened.
  static ui.Image? get ready => _image;

  /// The whole figure, or null when it can't be had yet (no connection).
  static Future<ui.Image?> image() async {
    if (_image != null) return _image;
    final loading = _loading ??= loader();
    try {
      return _image = await loading;
    } finally {
      _loading = null; // a failure is tried again next time
    }
  }

  static Future<ui.Image?> _load() async {
    try {
      final folder = await getApplicationSupportDirectory();
      final file = File('${folder.path}/override-field-fo3.png');
      if (await file.exists()) {
        final saved = await _decode(await file.readAsBytes());
        if (saved != null) return saved;
      }
      final response = await http
          .get(_source)
          .timeout(const Duration(seconds: 20));
      if (response.statusCode != 200) return null;
      final image = await _decode(response.bodyBytes);
      if (image != null) await file.writeAsBytes(response.bodyBytes);
      return image;
    } catch (_) {
      return null; // The drawn field stands in for it.
    }
  }

  static Future<ui.Image?> _decode(Uint8List bytes) async {
    try {
      final codec = await ui.instantiateImageCodec(bytes);
      final image = (await codec.getNextFrame()).image;
      // The field is cut out of it by position, so a figure of another shape
      // is no use.
      return image.width == image.height && image.width >= 600 ? image : null;
    } catch (_) {
      return null;
    }
  }
}
