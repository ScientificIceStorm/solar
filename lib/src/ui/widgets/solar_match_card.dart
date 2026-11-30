import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';

import '../../app/solar_app_scope.dart';
import '../../models/robot_events_models.dart';
import '../services/skyloft_forecasts.dart';
import '../services/solar_running_late.dart';
import '../theme/solar_ink.dart';
import 'solar_kit.dart';
import 'solar_match_row.dart';

/// Shows a clean card for one match (time and field before it's played, the
/// score after) and shares it as an image, for team chats.
Future<void> openSolarMatchCard(
  BuildContext context, {
  required MatchSummary match,
  EventSummary? event,
  String? highlightTeamNumber,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    showDragHandle: true,
    backgroundColor: SolarInk.of(context).bg,
    builder: (_) => _CardSheet(
      match: match,
      event: event,
      highlightTeamNumber: highlightTeamNumber,
    ),
  );
}

class _CardSheet extends StatefulWidget {
  const _CardSheet({
    required this.match,
    required this.event,
    required this.highlightTeamNumber,
  });

  final MatchSummary match;
  final EventSummary? event;
  final String? highlightTeamNumber;

  @override
  State<_CardSheet> createState() => _CardSheetState();
}

class _CardSheetState extends State<_CardSheet> {
  final GlobalKey _card = GlobalKey();
  Future<SkyloftForecast?>? _forecast;
  bool _sharing = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _forecast ??= SkyloftForecasts.instance
        .forMatchOrEstimate(SolarAppScope.of(context), widget.match)
        .catchError((Object _) => null);
  }

  Future<void> _share() async {
    if (_sharing) return;
    setState(() => _sharing = true);
    try {
      final boundary =
          _card.currentContext!.findRenderObject()! as RenderRepaintBoundary;
      final image = await boundary.toImage(pixelRatio: 3);
      final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
      if (bytes == null) return;
      final dir = await getTemporaryDirectory();
      final label = solarMatchScreenLabel(widget.match).replaceAll(' ', '');
      final file = File('${dir.path}/SolarScout-$label.png');
      await file.writeAsBytes(bytes.buffer.asUint8List());
      if (!mounted) return;
      final box = context.findRenderObject() as RenderBox?;
      await SharePlus.instance.share(
        ShareParams(
          files: <XFile>[XFile(file.path, mimeType: 'image/png')],
          sharePositionOrigin: box == null
              ? null
              : box.localToGlobal(Offset.zero) & box.size,
        ),
      );
    } catch (_) {
      if (mounted) solarToast(context, 'Couldn’t make the image.');
    } finally {
      if (mounted) setState(() => _sharing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          FutureBuilder<SkyloftForecast?>(
            future: _forecast,
            builder: (context, snapshot) => RepaintBoundary(
              key: _card,
              child: SolarMatchCard(
                match: widget.match,
                eventName: widget.event?.name ?? widget.match.event.name,
                highlightTeamNumber: widget.highlightTeamNumber,
                forecast: snapshot.data,
              ),
            ),
          ),
          const SizedBox(height: 16),
          SolarPillButton(
            key: const ValueKey<String>('match-card-share'),
            label: 'Share',
            loading: _sharing,
            onTap: _share,
          ),
        ],
      ),
    );
  }
}

/// The card itself: event, match, time and field or the final score, both
/// alliances, and the win chance going in.
class SolarMatchCard extends StatelessWidget {
  const SolarMatchCard({
    required this.match,
    required this.eventName,
    this.highlightTeamNumber,
    this.forecast,
    super.key,
  });

  final MatchSummary match;
  final String eventName;
  final String? highlightTeamNumber;
  final SkyloftForecast? forecast;

  MatchAlliance? _alliance(String color) => match.alliances
      .where((a) => a.color.toLowerCase().contains(color))
      .firstOrNull;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final red = _alliance('red');
    final blue = _alliance('blue');
    final played =
        red != null &&
        blue != null &&
        (match.started != null || red.score + blue.score > 0);
    final mine = highlightTeamNumber?.trim().toUpperCase();
    final when = SolarRunningLate.instance.displayTime(match);
    final line = played
        ? (red.score == blue.score
              ? 'Tie'
              : red.score > blue.score
              ? 'Red wins'
              : 'Blue wins')
        : <String>[
            if (match.field.trim().isNotEmpty) match.field.trim(),
            if (when != null)
              TimeOfDay.fromDateTime(when.toLocal()).format(context),
          ].join(' · ');
    final chance = forecast == null || played
        ? null
        : (forecast!.red * 100).round();

    Widget side(MatchAlliance? a, String color, CrossAxisAlignment align) {
      final teams = a?.teams ?? const <TeamReference>[];
      return Expanded(
        child: Column(
          crossAxisAlignment: align,
          children: <Widget>[
            if (played)
              Text(
                '${a!.score}',
                style: TextStyle(
                  color: ink.allianceColor(color),
                  fontSize: 40,
                  fontWeight: FontWeight.w500,
                  letterSpacing: -1.2,
                  height: 1.1,
                ),
              ),
            for (final t in teams)
              Text(
                t.number,
                style: TextStyle(
                  color: ink.allianceColor(color),
                  fontSize: 17,
                  fontWeight: t.number.trim().toUpperCase() == mine
                      ? FontWeight.w700
                      : FontWeight.w500,
                ),
              ),
          ],
        ),
      );
    }

    return Container(
      padding: const EdgeInsets.fromLTRB(22, 20, 22, 18),
      decoration: BoxDecoration(
        color: ink.soft,
        borderRadius: BorderRadius.circular(28),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            eventName,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(color: ink.muted, fontSize: 13, height: 1.35),
          ),
          const SizedBox(height: 10),
          Text(
            solarMatchScreenLabel(match),
            style: TextStyle(
              color: ink.ink,
              fontSize: 44,
              fontWeight: FontWeight.w500,
              letterSpacing: -1.4,
              height: 1.05,
            ),
          ),
          if (line.isNotEmpty)
            Text(line, style: TextStyle(color: ink.sub, fontSize: 15)),
          const SizedBox(height: 18),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              side(red, 'red', CrossAxisAlignment.start),
              side(blue, 'blue', CrossAxisAlignment.end),
            ],
          ),
          const SizedBox(height: 18),
          Divider(height: 1, color: ink.line),
          const SizedBox(height: 12),
          Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  chance == null
                      ? ''
                      : 'Red $chance% · Blue ${100 - chance}% to win',
                  style: TextStyle(color: ink.muted, fontSize: 12.5),
                ),
              ),
              Text(
                'SolarScout',
                style: TextStyle(
                  color: ink.ink,
                  fontSize: 12.5,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
