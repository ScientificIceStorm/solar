import 'dart:io';
import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/cupertino.dart' show CupertinoIcons;
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';

import '../../models/robot_events_models.dart';
import '../theme/solar_ink.dart';
import 'solar_kit.dart';
import 'solar_match_row.dart';

/// Turns a schedule or a team card into a PNG and hands it to the share sheet, where
/// "Save Image" puts it in Photos.
abstract final class SolarSave {
  static const IconData icon = CupertinoIcons.square_arrow_down;

  /// Where a finished image goes; tests catch it here.
  static Future<void> Function(Uint8List png, String name, Rect? from) deliver =
      _share;

  static Future<void> _share(Uint8List png, String name, Rect? from) async {
    final dir = await getTemporaryDirectory();
    final file = File('${dir.path}/$name.png');
    await file.writeAsBytes(png);
    await SharePlus.instance.share(
      ShareParams(
        files: <XFile>[XFile(file.path, mimeType: 'image/png')],
        sharePositionOrigin: from,
      ),
    );
  }

  /// Draws [child] away from the screen and saves it.
  static Future<void> card(
    BuildContext context, {
    required String name,
    required Widget child,
    double width = 402,
  }) async {
    final from = _rectOf(context);
    final ink = SolarInk.of(context);
    final overlay = Overlay.of(context, rootOverlay: true);
    final themes = InheritedTheme.capture(from: context, to: overlay.context);
    final key = GlobalKey();
    final entry = OverlayEntry(
      builder: (context) => Positioned(
        left: -width * 4,
        top: 0,
        width: width,
        child: ExcludeSemantics(
          child: IgnorePointer(
            child: RepaintBoundary(
              key: key,
              child: themes.wrap(
                Material(
                  color: ink.bg,
                  child: Padding(
                    padding: const EdgeInsets.all(20),
                    child: child,
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
    overlay.insert(entry);
    try {
      await WidgetsBinding.instance.endOfFrame;
      await WidgetsBinding.instance.endOfFrame;
      final boundary =
          key.currentContext!.findRenderObject()! as RenderRepaintBoundary;
      final ratio = _ratio(boundary.size.height);
      await _finish(
        await boundary.toImage(pixelRatio: ratio),
        ratio,
        ink,
        name,
        from,
      );
    } catch (_) {
      if (context.mounted) solarToast(context, 'Couldn’t make the image.');
    } finally {
      entry.remove();
    }
  }

  /// Three pixels per point, less for a long schedule: phones can't draw a
  /// picture over 8192 pixels tall.
  static double _ratio(double height) => math.min(3, 7900 / height);

  static Rect? _rectOf(BuildContext context) {
    final box = context.findRenderObject();
    return box is RenderBox && box.hasSize
        ? box.localToGlobal(Offset.zero) & box.size
        : null;
  }

  /// Cuts the empty rows off [image], signs it and sends it on.
  static Future<void> _finish(
    ui.Image image,
    double ratio,
    SolarInk ink,
    String name,
    Rect? from,
  ) async {
    final (top, bottom) = await _filled(image);
    final margin = (20 * ratio).roundToDouble();
    final foot = (44 * ratio).roundToDouble();
    final size = Size(image.width.toDouble(), margin + (bottom - top) + foot);
    final recorder = ui.PictureRecorder();
    final canvas = Canvas(recorder)
      ..drawRect(Offset.zero & size, Paint()..color = ink.bg)
      ..drawImageRect(
        image,
        Rect.fromLTRB(0, top.toDouble(), size.width, bottom.toDouble()),
        Rect.fromLTWH(0, margin, size.width, (bottom - top).toDouble()),
        Paint(),
      );
    final sign = TextPainter(
      text: TextSpan(
        text: 'SolarScout',
        style: TextStyle(
          fontFamily: 'Manrope',
          color: ink.muted,
          fontSize: 12 * ratio,
          fontWeight: FontWeight.w600,
        ),
      ),
      textDirection: TextDirection.ltr,
    )..layout();
    sign.paint(
      canvas,
      Offset(size.width - sign.width - margin, size.height - foot * .72),
    );
    sign.dispose();
    final picture = recorder.endRecording();
    final done = await picture.toImage(size.width.round(), size.height.round());
    picture.dispose();
    image.dispose();
    final png = await done.toByteData(format: ui.ImageByteFormat.png);
    done.dispose();
    final clean = name
        .replaceAll(RegExp(r'[^A-Za-z0-9]+'), '-')
        .replaceAll(RegExp(r'^-+|-+$'), '');
    await deliver(
      png!.buffer.asUint8List(),
      <String>[
        'SolarScout',
        if (clean.isNotEmpty)
          clean.length > 50 ? clean.substring(0, 50) : clean,
      ].join('-'),
      from,
    );
  }

  /// The first and last rows with anything on them.
  static Future<(int, int)> _filled(ui.Image image) async {
    final data = await image.toByteData();
    if (data == null) return (0, image.height);
    final pixels = data.buffer.asUint32List();
    final width = image.width;
    bool blank(int row) {
      final first = pixels[row * width];
      for (var i = row * width, end = i + width; i < end; i++) {
        if (pixels[i] != first) return false;
      }
      return true;
    }

    var top = 0;
    var bottom = image.height;
    while (top < bottom - 1 && blank(top)) {
      top++;
    }
    while (bottom > top + 1 && blank(bottom - 1)) {
      bottom--;
    }
    return (top, bottom);
  }
}

/// A team's matches at one event, in playing order.
class SolarScheduleCard extends StatelessWidget {
  const SolarScheduleCard({
    required this.eventName,
    required this.detail,
    required this.matches,
    this.team,
    this.rank,
    super.key,
  });

  final String? team;
  final String eventName;

  /// "Nov 15 · 8 matches · 4–4–0".
  final String detail;
  final String? rank;
  final List<MatchSummary> matches;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    DateTime when(MatchSummary m) => m.scheduled ?? m.started ?? DateTime(0);
    final ordered = matches.toList()
      ..sort((a, b) => when(a).compareTo(when(b)));
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        if (team != null)
          Row(
            crossAxisAlignment: CrossAxisAlignment.baseline,
            textBaseline: TextBaseline.alphabetic,
            children: <Widget>[
              Expanded(
                child: Text(team!, style: solarTitleStyle(ink, size: 40)),
              ),
              if (rank != null)
                Text(rank!, style: solarTitleStyle(ink, size: 26)),
            ],
          ),
        const SizedBox(height: 4),
        Text(
          eventName,
          style: TextStyle(
            color: ink.ink,
            fontSize: 15,
            fontWeight: FontWeight.w600,
            height: 1.35,
          ),
        ),
        const SizedBox(height: 2),
        Text(detail, style: TextStyle(color: ink.muted, fontSize: 13)),
        const SizedBox(height: 10),
        for (final match in ordered)
          SolarMatchRow(match: match, highlightTeamNumber: team),
      ],
    );
  }
}

/// A team at a glance: who they are and the numbers on their page.
class SolarTeamCard extends StatelessWidget {
  const SolarTeamCard({
    required this.number,
    required this.name,
    required this.place,
    required this.stats,
    super.key,
  });

  final String number;
  final String name;
  final String place;
  final List<(String, String)> stats;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Container(
      padding: const EdgeInsets.all(22),
      decoration: BoxDecoration(
        color: ink.soft,
        borderRadius: BorderRadius.circular(28),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Text(number, style: solarTitleStyle(ink, size: 46)),
          if (name.isNotEmpty)
            Text(
              name,
              style: TextStyle(
                color: ink.ink,
                fontSize: 16,
                fontWeight: FontWeight.w600,
              ),
            ),
          if (place.isNotEmpty)
            Text(
              place,
              style: TextStyle(color: ink.muted, fontSize: 13, height: 1.45),
            ),
          for (var i = 0; i < stats.length; i += 2) ...<Widget>[
            const SizedBox(height: 18),
            Row(
              children: <Widget>[
                for (var c = i; c < i + 2; c++)
                  Expanded(
                    child: c < stats.length
                        ? SolarStat(
                            value: stats[c].$2,
                            label: stats[c].$1,
                            valueSize: 24,
                          )
                        : const SizedBox.shrink(),
                  ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}
