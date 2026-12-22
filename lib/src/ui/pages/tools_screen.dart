
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../app/solar_app_scope.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_navigation.dart';
import 'match_timer.dart';
import 'score_calculator.dart';

/// Tools tab: a match and skills timer, a scorer on the Override field, and
/// field notes you can draw on.
class ToolsScreen extends StatefulWidget {
  const ToolsScreen({super.key});

  static const String routeName = '/tools';

  @override
  State<ToolsScreen> createState() => _ToolsScreenState();
}

const String _fieldAsset = 'assets/images/override_field_top.jpg';

class _ToolsScreenState extends State<ToolsScreen> {
  String _tool = 'Timer';

  @override
  Widget build(BuildContext context) {
    final controller = SolarAppScope.of(context);
    if (controller.currentAccount == null) {
      return const Scaffold(body: SizedBox.shrink());
    }
    final ink = SolarInk.of(context);
    final topInset = MediaQuery.paddingOf(context).top;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: ink.dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark,
      child: Scaffold(
        backgroundColor: ink.bg,
        extendBody: true,
        body: Padding(
          padding: EdgeInsets.only(top: topInset + 14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 20),
                child: SolarSegments(
                  labels: const <String>['Timer', 'Score', 'Field notes'],
                  selected: _tool,
                  onSelected: (tool) => setState(() => _tool = tool),
                ),
              ),
              Expanded(
                child: switch (_tool) {
                  'Score' => const ScoreCalculator(),
                  'Field notes' => const _FieldNotes(),
                  _ => const MatchTimer(),
                },
              ),
            ],
          ),
        ),
        bottomNavigationBar: SolarBottomNavBar(
          current: SolarNavDestination.tools,
          onSelected: (destination) =>
              navigateToSolarDestination(context, destination),
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Field notes

class _Stroke {
  _Stroke(this.color, this.points);

  final Color color;

  /// Points as fractions of the field's width and height.
  final List<Offset> points;
}

class _FieldNotes extends StatefulWidget {
  const _FieldNotes();

  @override
  State<_FieldNotes> createState() => _FieldNotesState();
}

class _FieldNotesState extends State<_FieldNotes> {
  static const List<(Color, String)> _pens = <(Color, String)>[
    (Color(0xFFE5484D), 'Red pen'),
    (Color(0xFF3B82F6), 'Blue pen'),
    (Color(0xFFF5C400), 'Yellow pen'),
    (Color(0xFFFFFFFF), 'White pen'),
  ];

  final List<_Stroke> _strokes = <_Stroke>[];
  Color _pen = _pens.first.$1;
  final TextEditingController _notes = TextEditingController();

  @override
  void dispose() {
    _notes.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 20, 20, 140),
      children: <Widget>[
        Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: <Widget>[
            Expanded(
              child: Text('Field notes', style: solarTitleStyle(ink, size: 28)),
            ),
            Text(
              'Draw with your finger',
              style: TextStyle(color: ink.muted, fontSize: 12),
            ),
          ],
        ),
        const SizedBox(height: 14),
        AspectRatio(
          aspectRatio: 1,
          child: LayoutBuilder(
            builder: (context, box) {
              final size = box.biggest;
              Offset toField(Offset local) =>
                  Offset(local.dx / size.width, local.dy / size.height);
              return GestureDetector(
                onPanStart: (d) => setState(
                  () => _strokes.add(
                    _Stroke(_pen, <Offset>[toField(d.localPosition)]),
                  ),
                ),
                onPanUpdate: (d) => setState(
                  () => _strokes.last.points.add(toField(d.localPosition)),
                ),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(18),
                  child: Stack(
                    fit: StackFit.expand,
                    children: <Widget>[
                      Image.asset(
                        _fieldAsset,
                        fit: BoxFit.cover,
                        semanticLabel: 'Override field from above',
                      ),
                      CustomPaint(painter: _StrokePainter(_strokes)),
                    ],
                  ),
                ),
              );
            },
          ),
        ),
        const SizedBox(height: 14),
        Row(
          children: <Widget>[
            for (final (color, label) in _pens)
              Tooltip(
                message: label,
                child: InkResponse(
                  onTap: () => setState(() => _pen = color),
                  radius: 24,
                  child: Container(
                    width: 44,
                    height: 44,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: _pen == color ? ink.chip : Colors.transparent,
                    ),
                    child: Container(
                      width: 22,
                      height: 22,
                      decoration: BoxDecoration(
                        color: color,
                        shape: BoxShape.circle,
                        border: Border.all(color: const Color(0x1F000000)),
                      ),
                    ),
                  ),
                ),
              ),
            const Spacer(),
            SolarChip(
              label: 'Undo',
              selected: false,
              onTap: () => setState(() {
                if (_strokes.isNotEmpty) _strokes.removeLast();
              }),
            ),
            const SizedBox(width: 6),
            SolarChip(
              label: 'Clear',
              selected: false,
              onTap: () => setState(_strokes.clear),
            ),
          ],
        ),
        const SizedBox(height: 14),
        Text(
          'Notes',
          style: TextStyle(
            color: ink.sub,
            fontSize: 13,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 6),
        TextField(
          controller: _notes,
          minLines: 3,
          maxLines: 6,
          decoration: InputDecoration(
            hintText: 'Auton plan, who plays defense, what to watch for',
            filled: true,
            fillColor: ink.soft,
            contentPadding: const EdgeInsets.all(16),
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(18),
              borderSide: BorderSide.none,
            ),
          ),
        ),
      ],
    );
  }
}

class _StrokePainter extends CustomPainter {
  _StrokePainter(this.strokes);

  final List<_Stroke> strokes;

  @override
  void paint(Canvas canvas, Size size) {
    for (final stroke in strokes) {
      final paint = Paint()
        ..color = stroke.color
        ..strokeWidth = 3
        ..strokeCap = StrokeCap.round
        ..strokeJoin = StrokeJoin.round
        ..style = PaintingStyle.stroke;
      final points = stroke.points
          .map((p) => Offset(p.dx * size.width, p.dy * size.height))
          .toList(growable: false);
      if (points.length == 1) {
        canvas.drawCircle(points.first, 1.5, paint..style = PaintingStyle.fill);
        continue;
      }
      final path = Path()..moveTo(points.first.dx, points.first.dy);
      for (final point in points.skip(1)) {
        path.lineTo(point.dx, point.dy);
      }
      canvas.drawPath(path, paint);
    }
  }

  // Strokes are edited in place, so always repaint after a setState.
  @override
  bool shouldRepaint(_StrokePainter oldDelegate) => true;
}
