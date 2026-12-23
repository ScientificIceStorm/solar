import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/cupertino.dart' show CupertinoIcons;
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';

import '../services/solar_field_photo.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_navigation.dart';

enum _Tool {
  pen('Pen', CupertinoIcons.scribble),
  line('Line', CupertinoIcons.minus),
  arrow('Arrow', CupertinoIcons.arrow_up_right),
  circle('Circle', CupertinoIcons.circle),
  box('Box', CupertinoIcons.square),
  mark('X', CupertinoIcons.xmark);

  const _Tool(this.label, this.icon);

  final String label;
  final IconData icon;
}

/// One thing drawn on the field.
class _Drawing {
  _Drawing(this.tool, this.color, Offset start) : points = <Offset>[start];

  final _Tool tool;
  final Color color;

  /// Fractions of the field's width and height. A pen stroke keeps every
  /// point; anything else is where the finger went down and where it is.
  final List<Offset> points;

  void moveTo(Offset point) {
    if (tool == _Tool.pen || points.length == 1) {
      points.add(point);
    } else {
      points.last = point;
    }
  }

  /// A shape too small to be meant. A pen dot and an X are fine as a tap.
  bool get stray =>
      tool != _Tool.pen &&
      tool != _Tool.mark &&
      (points.last - points.first).distance < .02;
}

/// Plan on the field: draw, point, circle, and write it down underneath.
class FieldNotes extends StatefulWidget {
  const FieldNotes({super.key});

  @override
  State<FieldNotes> createState() => _FieldNotesState();
}

/// What is on the field, in the order it was drawn.
@visibleForTesting
List<String> fieldNoteShapes() => <String>[
  for (final drawing in _FieldNotesState._drawings) drawing.tool.name,
];

/// Forgets the plan, for tests and for "Delete my data".
void clearFieldNotes() {
  _FieldNotesState._drawings.clear();
  _FieldNotesState._text = '';
}

class _FieldNotesState extends State<FieldNotes> {
  static const List<(Color, String)> _pens = <(Color, String)>[
    (Color(0xFFE5484D), 'Red'),
    (Color(0xFF3B82F6), 'Blue'),
    (Color(0xFFF5C400), 'Yellow'),
    (Color(0xFFFFFFFF), 'White'),
  ];

  // Kept while the app is open, so a look at the timer doesn't lose the plan.
  static final List<_Drawing> _drawings = <_Drawing>[];
  static String _text = '';
  static _Tool _tool = _Tool.pen;
  static Color _color = _pens.first.$1;

  late final TextEditingController _notes = TextEditingController(text: _text)
    ..addListener(() => _text = _notes.text);
  ui.Image? _photo = SolarFieldPhoto.ready;

  /// The finger drawing now.
  int? _finger;

  @override
  void initState() {
    super.initState();
    if (_photo == null) {
      SolarFieldPhoto.image().then((image) {
        if (mounted && image != null) setState(() => _photo = image);
      });
    }
  }

  @override
  void dispose() {
    _notes.dispose();
    super.dispose();
  }

  void _down(PointerDownEvent event, Offset at) {
    if (_finger != null) return;
    _finger = event.pointer;
    FocusScope.of(context).unfocus();
    setState(() => _drawings.add(_Drawing(_tool, _color, at)));
  }

  void _move(PointerMoveEvent event, Offset at) {
    if (event.pointer != _finger || _drawings.isEmpty) return;
    setState(() => _drawings.last.moveTo(at));
  }

  void _up(PointerEvent event) {
    if (event.pointer != _finger) return;
    _finger = null;
    if (_drawings.isNotEmpty && _drawings.last.stray) {
      setState(_drawings.removeLast);
    }
  }

  /// The page's height with no keyboard up.
  double? _height;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) {
      final typing = View.of(context).viewInsets.bottom > 0;
      if (_height == null || !typing) _height = box.maxHeight;
      return SingleChildScrollView(
        // Still while you draw; only typing needs room to move.
        physics: typing
            ? const ClampingScrollPhysics()
            : const NeverScrollableScrollPhysics(),
        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
        child: SizedBox(height: math.max(440, _height!), child: _page(context)),
      );
    },
  );

  /// The field takes whatever room the rest leaves.
  Widget _page(BuildContext context) {
    final ink = SolarInk.of(context);
    return Padding(
      // The page runs on under the tab bar.
      padding: EdgeInsets.fromLTRB(20, 16, 20, solarNavBarHeight(context) + 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Expanded(
            child: Center(child: AspectRatio(aspectRatio: 1, child: _field())),
          ),

          const SizedBox(height: 12),
          _ToolPicker(
            selected: _tool,
            onSelected: (tool) => setState(() => _tool = tool),
          ),
          const SizedBox(height: 8),
          Row(
            children: <Widget>[
              for (final (color, label) in _pens) _swatch(ink, color, label),
              const Spacer(),
              SolarChip(
                label: 'Undo',
                selected: false,
                onTap: () => setState(() {
                  if (_drawings.isNotEmpty) _drawings.removeLast();
                }),
              ),
              const SizedBox(width: 6),
              SolarChip(
                label: 'Clear',
                selected: false,
                onTap: () => setState(_drawings.clear),
              ),
            ],
          ),

          const SizedBox(height: 10),
          TextField(
            controller: _notes,
            minLines: 2,
            maxLines: 5,
            textCapitalization: TextCapitalization.sentences,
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
      ),
    );
  }

  Widget _field() => LayoutBuilder(
    builder: (context, box) {
      Offset at(PointerEvent event) => Offset(
        event.localPosition.dx / box.maxWidth,
        event.localPosition.dy / box.maxHeight,
      );
      // The field keeps every finger that lands on it, so a stroke up or down
      // draws instead of moving the page.
      return RawGestureDetector(
        gestures: <Type, GestureRecognizerFactory>{
          EagerGestureRecognizer:
              GestureRecognizerFactoryWithHandlers<EagerGestureRecognizer>(
                EagerGestureRecognizer.new,
                (_) {},
              ),
        },
        child: Listener(
          key: const ValueKey<String>('field-notes-canvas'),
          behavior: HitTestBehavior.opaque,
          onPointerDown: (event) => _down(event, at(event)),
          onPointerMove: (event) => _move(event, at(event)),
          onPointerUp: _up,
          onPointerCancel: _up,
          child: Semantics(
            image: true,
            label: 'Override field from above',
            child: Stack(
              fit: StackFit.expand,
              children: <Widget>[
                AnimatedSwitcher(
                  duration: const Duration(milliseconds: 240),
                  child: _photo == null
                      ? ClipRRect(
                          borderRadius: BorderRadius.circular(12),
                          child: Image.asset(
                            'assets/images/override_field_top.jpg',
                            fit: BoxFit.cover,
                          ),
                        )
                      : SizedBox.expand(
                          child: RepaintBoundary(
                            child: CustomPaint(painter: _PhotoPainter(_photo!)),
                          ),
                        ),
                ),
                ClipRect(
                  child: CustomPaint(painter: _DrawingPainter(_drawings)),
                ),
              ],
            ),
          ),
        ),
      );
    },
  );

  Widget _swatch(SolarInk ink, Color color, String label) => Semantics(
    button: true,
    selected: _color == color,
    label: label,
    child: InkResponse(
      key: ValueKey<String>('pen-${label.toLowerCase()}'),
      onTap: solarHaptic(() => setState(() => _color = color)),
      radius: 24,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 180),
        width: 40,
        height: 40,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: _color == color ? ink.chip : ink.chip.withValues(alpha: 0),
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
  );
}

/// What a finger draws, with one highlight that glides to the chosen one.
class _ToolPicker extends StatelessWidget {
  const _ToolPicker({required this.selected, required this.onSelected});

  final _Tool selected;
  final ValueChanged<_Tool> onSelected;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Container(
      height: 48,
      padding: const EdgeInsets.all(4),
      decoration: ShapeDecoration(
        color: ink.chip,
        shape: const StadiumBorder(),
      ),
      child: Stack(
        children: <Widget>[
          AnimatedAlign(
            duration: MediaQuery.disableAnimationsOf(context)
                ? Duration.zero
                : const Duration(milliseconds: 260),
            curve: Curves.easeOutCubic,
            alignment: AlignmentDirectional(
              selected.index / (_Tool.values.length - 1) * 2 - 1,
              0,
            ),
            child: FractionallySizedBox(
              widthFactor: 1 / _Tool.values.length,
              heightFactor: 1,
              child: DecoratedBox(
                decoration: ShapeDecoration(
                  color: ink.raised,
                  shape: const StadiumBorder(),
                ),
              ),
            ),
          ),
          Row(
            children: <Widget>[
              for (final tool in _Tool.values)
                Expanded(
                  child: Semantics(
                    button: true,
                    selected: tool == selected,
                    label: tool.label,
                    child: GestureDetector(
                      key: ValueKey<String>('tool-${tool.name}'),
                      behavior: HitTestBehavior.opaque,
                      onTap: solarHaptic(() => onSelected(tool)),
                      child: SizedBox.expand(
                        child: Transform.rotate(
                          angle: tool == _Tool.line ? -math.pi / 4 : 0,
                          child: Icon(
                            tool.icon,
                            size: 20,
                            color: tool == selected ? ink.ink : ink.muted,
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }
}

/// The field and its toggles cut out of figure FO-3, without the white page,
/// referees and stations around them.
class _PhotoPainter extends CustomPainter {
  const _PhotoPainter(this.image);

  final ui.Image image;

  // Places in the figure at the size it was measured, 1015 across.
  static const double _measured = 1015;
  static const Rect _view = Rect.fromLTRB(136.5, 149, 876.5, 889);
  static const Rect _walls = Rect.fromLTRB(153, 166, 860, 873);
  static const List<Rect> _toggles = <Rect>[
    Rect.fromLTRB(441, 153, 573, 167),
    Rect.fromLTRB(441, 872, 573, 886),
    Rect.fromLTRB(140, 453, 154, 587),
    Rect.fromLTRB(859, 453, 873, 587),
  ];

  @override
  void paint(Canvas canvas, Size size) {
    final from = image.width / _measured, to = size.width / _view.width;
    final paint = Paint()..filterQuality = FilterQuality.high;
    for (final part in <Rect>[..._toggles, _walls]) {
      final target = part.shift(-_view.topLeft);
      canvas.drawImageRect(
        image,
        Rect.fromLTRB(
          part.left * from,
          part.top * from,
          part.right * from,
          part.bottom * from,
        ),
        Rect.fromLTRB(
          target.left * to,
          target.top * to,
          target.right * to,
          target.bottom * to,
        ),
        paint,
      );
    }
  }

  @override
  bool shouldRepaint(_PhotoPainter old) => old.image != image;
}

class _DrawingPainter extends CustomPainter {
  const _DrawingPainter(this.drawings);

  final List<_Drawing> drawings;

  @override
  void paint(Canvas canvas, Size size) {
    final width = (size.width * .011).clamp(3.0, 7.0);
    for (final drawing in drawings) {
      final line = Paint()
        ..color = drawing.color
        ..strokeWidth = width
        ..strokeCap = StrokeCap.round
        ..strokeJoin = StrokeJoin.round
        ..style = PaintingStyle.stroke;
      final points = <Offset>[
        for (final p in drawing.points)
          Offset(p.dx * size.width, p.dy * size.height),
      ];
      final start = points.first, end = points.last;
      switch (drawing.tool) {
        case _Tool.pen when points.length == 1:
          canvas.drawCircle(
            start,
            width * .75,
            line..style = PaintingStyle.fill,
          );
        case _Tool.pen:
          final path = Path()..moveTo(start.dx, start.dy);
          // Through the middles, so the corners between samples round off.
          for (var i = 1; i < points.length - 1; i++) {
            final middle = (points[i] + points[i + 1]) / 2;
            path.quadraticBezierTo(
              points[i].dx,
              points[i].dy,
              middle.dx,
              middle.dy,
            );
          }
          path.lineTo(end.dx, end.dy);
          canvas.drawPath(path, line);
        case _Tool.line:
          canvas.drawLine(start, end, line);
        case _Tool.arrow:
          canvas.drawLine(start, end, line);
          final along = end - start;
          if (along.distance < 1) break;
          final head = math.min(along.distance * .5, width * 4.5);
          for (final turn in const <double>[2.5, -2.5]) {
            canvas.drawLine(
              end,
              end + Offset.fromDirection(along.direction + turn, head),
              line,
            );
          }
        case _Tool.circle:
          // Out from where the finger went down.
          canvas.drawCircle(start, (end - start).distance, line);
        case _Tool.box:
          canvas.drawRect(Rect.fromPoints(start, end), line);
        case _Tool.mark:
          final arm = size.width * .024;
          canvas
            ..drawLine(end - Offset(arm, arm), end + Offset(arm, arm), line)
            ..drawLine(end - Offset(arm, -arm), end + Offset(arm, -arm), line);
      }
    }
  }

  // Drawings are edited in place, so always repaint after a setState.
  @override
  bool shouldRepaint(_DrawingPainter old) => true;
}
