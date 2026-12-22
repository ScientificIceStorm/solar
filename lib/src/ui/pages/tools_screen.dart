import 'dart:math' as math;

import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../app/solar_app_scope.dart';
import '../services/solar_manual_store.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_kit.dart';
import '../widgets/solar_navigation.dart';
import '../widgets/solar_video.dart';
import 'match_timer.dart';
import 'score_calculator.dart';

/// Tools tab: a match and skills timer, a scorer on the Override field, field
/// notes you can draw on, and the game manual.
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
                  labels: const <String>['Timer', 'Score', 'Notes', 'Manual'],
                  selected: _tool,
                  onSelected: (tool) => setState(() => _tool = tool),
                ),
              ),
              Expanded(
                child: switch (_tool) {
                  'Score' => const ScoreCalculator(),
                  'Notes' => const _FieldNotes(),
                  'Manual' => const _Manual(),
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
// Game manual

/// The official Override manual and Q&A. The links are VEX's own pages, so
/// they always show the current version.
class _Manual extends StatefulWidget {
  const _Manual();

  @override
  State<_Manual> createState() => _ManualState();
}

class _ManualState extends State<_Manual> {
  static const String _manual = 'https://manuals.vex.com/';
  static const String _qa = 'https://events.vex.com/V5RC/2026-2027/QA';
  static const String _allManuals = 'https://www.vexrobotics.com/26-27-manuals';

  /// The copy saved on the phone, so the manual opens with no connection.
  SavedManual? _saved;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    SolarManualStore.saved().then((saved) {
      if (!mounted) return;
      setState(() {
        _saved = saved;
      });
      // Keep a copy for offline without being asked, and refresh it once
      // it's a week old (VEX updates the manual through the season).
      final stale =
          saved == null ||
          DateTime.now().difference(saved.savedAt) > const Duration(days: 7);
      if (stale) _save(quiet: true);
    });
  }

  Future<void> _save({bool quiet = false}) async {
    if (_saving || !SolarManualStore.supported) return;
    setState(() => _saving = true);
    final saved = await SolarManualStore.save();
    if (!mounted) return;
    setState(() {
      _saving = false;
      if (saved != null) _saved = saved;
    });
    if (saved == null && !quiet) {
      solarToast(context, 'Couldn’t save the manual. Check your connection.');
    }
  }

  /// Online (current, with VEX's search) when there's a connection; the
  /// saved copy when there isn't.
  void _read() {
    // VEX's manual hub always lists the current version; jump straight to
    // the V5 Override game manual on it.
    openSolarWebPage(
      context,
      url: _manual,
      title: 'Override game manual',
      followLink: r'/v5/override/v[0-9.]+/game/?$',
      until: '/v5/override/',
      fallback: 'https://manuals.vex.com/v5/override/v2.1/game/',
      offlineFile: _saved?.path,
    );
  }

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    Widget row(
      IconData icon,
      String title,
      String subtitle,
      VoidCallback onTap,
    ) {
      return SolarPressable(
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 14),
          decoration: BoxDecoration(
            border: Border(bottom: BorderSide(color: ink.line)),
          ),
          child: Row(
            children: <Widget>[
              Icon(icon, color: ink.sub, size: 20),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      title,
                      style: TextStyle(
                        color: ink.ink,
                        fontSize: 15.5,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    if (subtitle.isNotEmpty) ...<Widget>[
                      const SizedBox(height: 2),
                      Text(
                        subtitle,
                        style: TextStyle(color: ink.muted, fontSize: 13),
                      ),
                    ],
                  ],
                ),
              ),
              Icon(Icons.chevron_right_rounded, color: ink.muted, size: 18),
            ],
          ),
        ),
      );
    }

    return ListView(
      physics: const BouncingScrollPhysics(
        parent: AlwaysScrollableScrollPhysics(),
      ),
      padding: const EdgeInsets.fromLTRB(20, 24, 20, 128),
      children: <Widget>[
        Text('Game manual', style: solarTitleStyle(ink, size: 28)),
        const SizedBox(height: 18),
        SolarPressable(
          key: const ValueKey<String>('read-manual'),
          onTap: _read,
          child: Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              color: ink.soft,
              borderRadius: BorderRadius.circular(22),
            ),
            child: Row(
              children: <Widget>[
                Container(
                  width: 46,
                  height: 46,
                  decoration: BoxDecoration(
                    color: ink.on,
                    borderRadius: BorderRadius.circular(14),
                  ),
                  child: Icon(
                    Icons.menu_book_rounded,
                    color: ink.onInk,
                    size: 24,
                  ),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text(
                        'Read manual',
                        style: TextStyle(
                          color: ink.ink,
                          fontSize: 17,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ],
                  ),
                ),
                Icon(Icons.chevron_right_rounded, color: ink.muted, size: 20),
              ],
            ),
          ),
        ),
        const SizedBox(height: 8),
        row(
          Icons.forum_outlined,
          'Official Q&A',
          '',
          () => openSolarWebPage(context, url: _qa, title: 'Official Q&A'),
        ),
        row(
          Icons.folder_open_outlined,
          'All 2026–27 manuals',
          '',
          () => openSolarWebPage(
            context,
            url: _allManuals,
            title: '2026–27 manuals',
          ),
        ),
      ],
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

  /// The finger drawing now.
  int? _drawing;

  @override
  void dispose() {
    _notes.dispose();
    super.dispose();
  }

  /// The field's side, sized so the page fits without scrolling.
  double? _side;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) {
      final typing = View.of(context).viewInsets.bottom > 0;
      final below = MediaQuery.paddingOf(context).bottom;
      if (_side == null || !typing) {
        // Everything else on the page takes about this much.
        const rest = 292.0;
        _side = (box.maxHeight - below - rest).clamp(
          200.0,
          math.max(200.0, box.maxWidth - 40),
        );
      }
      return _page(context, typing: typing, below: below);
    },
  );

  Widget _page(
    BuildContext context, {
    required bool typing,
    required double below,
  }) {
    final ink = SolarInk.of(context);
    return ListView(
      // Still while you draw; only typing needs room to move.
      physics: typing
          ? const ClampingScrollPhysics()
          : const NeverScrollableScrollPhysics(),
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      padding: EdgeInsets.fromLTRB(20, 20, 20, below + 12),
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
        Center(
          child: SizedBox.square(
            dimension: _side,
            child: LayoutBuilder(
              builder: (context, box) {
                final size = box.biggest;
                Offset toField(Offset local) =>
                    Offset(local.dx / size.width, local.dy / size.height);
                // The field keeps every finger that lands on it, so a stroke
                // up or down draws instead of moving the page.
                return RawGestureDetector(
                  gestures: <Type, GestureRecognizerFactory>{
                    EagerGestureRecognizer:
                        GestureRecognizerFactoryWithHandlers<
                          EagerGestureRecognizer
                        >(EagerGestureRecognizer.new, (_) {}),
                  },
                  child: Listener(
                    key: const ValueKey<String>('field-notes-canvas'),
                    onPointerDown: (event) {
                      if (_drawing != null) return;
                      _drawing = event.pointer;
                      FocusScope.of(context).unfocus();
                      setState(
                        () => _strokes.add(
                          _Stroke(_pen, <Offset>[toField(event.localPosition)]),
                        ),
                      );
                    },
                    onPointerMove: (event) {
                      if (event.pointer != _drawing || _strokes.isEmpty) return;
                      setState(
                        () => _strokes.last.points.add(
                          toField(event.localPosition),
                        ),
                      );
                    },
                    onPointerUp: (event) {
                      if (event.pointer == _drawing) _drawing = null;
                    },
                    onPointerCancel: (event) {
                      if (event.pointer == _drawing) _drawing = null;
                    },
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
                  ),
                );
              },
            ),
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
