import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../app/solar_app_scope.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_kit.dart';
import '../widgets/solar_video.dart';
import '../widgets/solar_navigation.dart';

/// Tools tab: a skills timer, a match score calculator on the Override field,
/// field notes you can draw on, and the game manual.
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
                  'Score' => const _ScoreCalculator(),
                  'Notes' => const _FieldNotes(),
                  'Manual' => const _Manual(),
                  _ => const _SkillsTimer(),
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
class _Manual extends StatelessWidget {
  const _Manual();

  static const String _manual = 'https://manuals.vex.com/';
  static const String _qa = 'https://events.vex.com/V5RC/2026-2027/QA';
  static const String _allManuals = 'https://www.vexrobotics.com/26-27-manuals';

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
                    const SizedBox(height: 2),
                    Text(
                      subtitle,
                      style: TextStyle(color: ink.muted, fontSize: 13),
                    ),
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
        const SizedBox(height: 6),
        Text(
          'VEX V5 Robotics Competition 2026–2027: Override. The official '
          'rules, straight from VEX, so it’s always the current version.',
          style: TextStyle(color: ink.muted, fontSize: 14, height: 1.45),
        ),
        const SizedBox(height: 18),
        SolarPressable(
          // VEX's manual hub always lists the current version; jump straight
          // to the V5 Override game manual on it.
          onTap: () => openSolarWebPage(
            context,
            url: _manual,
            title: 'Override game manual',
            followLink: r'/v5/override/v[0-9.]+/game/?$',
            until: '/v5/override/',
            fallback: 'https://manuals.vex.com/v5/override/v2.1/game/',
          ),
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
          'Rulings from the Game Design Committee',
          () => openSolarWebPage(context, url: _qa, title: 'Official Q&A'),
        ),
        row(
          Icons.folder_open_outlined,
          'All 2026–27 manuals',
          'Past versions and the update schedule',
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
// Skills timer

class _SkillsTimer extends StatefulWidget {
  const _SkillsTimer();

  @override
  State<_SkillsTimer> createState() => _SkillsTimerState();
}

class _SkillsTimerState extends State<_SkillsTimer> {
  static const Duration _runLength = Duration(seconds: 60);

  String _mode = 'Driver skills';
  Duration _left = _runLength;
  DateTime? _endsAt;
  Timer? _ticker;

  bool get _running => _ticker != null;

  @override
  void dispose() {
    _ticker?.cancel();
    super.dispose();
  }

  void _stop() {
    _ticker?.cancel();
    _ticker = null;
  }

  void _toggle() {
    if (_running) {
      setState(_stop);
      return;
    }
    if (_left == Duration.zero) {
      return;
    }
    _endsAt = DateTime.now().add(_left);
    _ticker = Timer.periodic(const Duration(milliseconds: 100), (_) {
      final left = _endsAt!.difference(DateTime.now());
      setState(() {
        if (left <= Duration.zero) {
          _left = Duration.zero;
          _stop();
          HapticFeedback.heavyImpact();
        } else {
          _left = left;
        }
      });
    });
    HapticFeedback.mediumImpact();
    setState(() {});
  }

  void _reset() => setState(() {
    _stop();
    _left = _runLength;
  });

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final tenthsLeft = (_left.inMilliseconds / 100).ceil();
    final seconds = tenthsLeft ~/ 10;
    final clock =
        '${seconds ~/ 60}:${(seconds % 60).toString().padLeft(2, '0')}';
    final tenths = '${tenthsLeft % 10}';
    final fraction = _left.inMilliseconds / _runLength.inMilliseconds;
    final action = _running
        ? 'Pause'
        : _left == _runLength
        ? 'Start'
        : _left == Duration.zero
        ? 'Done'
        : 'Resume';
    final status = _left == Duration.zero
        ? 'Time. Enter your score.'
        : _running
        ? '$_mode running'
        : _left == _runLength
        ? '60 second run'
        : 'Paused';

    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 24, 20, 140),
      children: <Widget>[
        Text('Skills timer', style: solarTitleStyle(ink)),
        const SizedBox(height: 16),
        SolarChipRow(
          padding: EdgeInsets.zero,
          labels: const <String>['Driver skills', 'Auton skills'],
          selected: _mode,
          onSelected: (mode) => setState(() {
            _stop();
            _mode = mode;
            _left = _runLength;
          }),
        ),
        const SizedBox(height: 44),
        Semantics(
          liveRegion: false,
          label: '$clock left',
          child: Text.rich(
            TextSpan(
              text: clock,
              children: <InlineSpan>[
                TextSpan(
                  text: '.$tenths',
                  style: TextStyle(fontSize: 40, color: ink.muted),
                ),
              ],
            ),
            textAlign: TextAlign.center,
            style: TextStyle(
              color: ink.ink,
              fontSize: 112,
              height: 1,
              fontWeight: FontWeight.w500,
              letterSpacing: -5.6,
              fontFeatures: const <FontFeature>[FontFeature.tabularFigures()],
            ),
          ),
        ),
        const SizedBox(height: 10),
        Text(
          status,
          textAlign: TextAlign.center,
          style: TextStyle(color: ink.muted, fontSize: 13),
        ),
        const SizedBox(height: 34),
        ClipRRect(
          borderRadius: BorderRadius.circular(2),
          child: LinearProgressIndicator(
            value: fraction,
            minHeight: 4,
            backgroundColor: ink.line,
            color: ink.ink,
          ),
        ),
        const SizedBox(height: 28),
        Row(
          children: <Widget>[
            Expanded(
              child: _PillButton(label: action, onTap: _toggle, primary: true),
            ),
            const SizedBox(width: 10),
            SizedBox(
              width: 120,
              child: _PillButton(label: 'Reset', onTap: _reset),
            ),
          ],
        ),
      ],
    );
  }
}

class _PillButton extends StatelessWidget {
  const _PillButton({
    required this.label,
    required this.onTap,
    this.primary = false,
  });

  final String label;
  final VoidCallback onTap;
  final bool primary;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Material(
      color: primary ? ink.on : Colors.transparent,
      shape: StadiumBorder(
        side: primary ? BorderSide.none : BorderSide(color: ink.line),
      ),
      child: InkWell(
        customBorder: const StadiumBorder(),
        onTap: onTap,
        child: SizedBox(
          height: 56,
          child: Center(
            child: Text(
              label,
              style: TextStyle(
                color: primary ? ink.onInk : ink.ink,
                fontSize: 16,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Score calculator

class _Goal {
  _Goal(this.name, this.x, this.y);

  final String name;

  /// Centre on the field image, as a fraction of its width and height.
  final double x;
  final double y;
  int red = 0;
  int blue = 0;
  int yellow = 0;
  String yellowOwner = 'red';

  int get pins => red + blue + yellow;
}

/// Point values as the vexvision replay scores Override: an alliance pin is
/// worth 5, a yellow pin 10 to the goal's owner, a robot parked in the
/// midfield 8, and the autonomous bonus 12. Check them against the game
/// manual before relying on the totals.
const int _pinPoints = 5;
const int _yellowPoints = 10;
const int _parkPoints = 8;
const int _autonBonus = 12;

class _ScoreCalculator extends StatefulWidget {
  const _ScoreCalculator();

  @override
  State<_ScoreCalculator> createState() => _ScoreCalculatorState();
}

class _ScoreCalculatorState extends State<_ScoreCalculator> {
  late List<_Goal> _goals = _newGoals();
  int _selected = 4;
  String _bonus = 'none';
  final Map<String, int> _parked = <String, int>{'red': 0, 'blue': 0};

  static List<_Goal> _newGoals() => <_Goal>[
    _Goal('Far left goal', .337, .174),
    _Goal('Far right blue goal', .663, .174),
    _Goal('Left goal', .174, .337),
    _Goal('Right blue goal', .825, .337),
    _Goal('Midfield goal', .5, .5),
    _Goal('Left red goal', .174, .663),
    _Goal('Right goal', .825, .663),
    _Goal('Near left red goal', .337, .825),
    _Goal('Near right goal', .663, .825),
  ];

  (int, int) get _totals {
    var red = 0;
    var blue = 0;
    for (final goal in _goals) {
      red += goal.red * _pinPoints;
      blue += goal.blue * _pinPoints;
      if (goal.yellowOwner == 'red') {
        red += goal.yellow * _yellowPoints;
      } else {
        blue += goal.yellow * _yellowPoints;
      }
    }
    red += _parked['red']! * _parkPoints + (_bonus == 'red' ? _autonBonus : 0);
    blue +=
        _parked['blue']! * _parkPoints + (_bonus == 'blue' ? _autonBonus : 0);
    return (red, blue);
  }

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final (red, blue) = _totals;
    final goal = _goals[_selected];

    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 16, 20, 140),
      children: <Widget>[
        Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: <Widget>[
            Expanded(
              child: Text.rich(
                TextSpan(
                  children: <InlineSpan>[
                    TextSpan(
                      text: '$red',
                      style: TextStyle(color: ink.red),
                    ),
                    TextSpan(
                      text: '  –  ',
                      style: TextStyle(color: ink.muted, fontSize: 22),
                    ),
                    TextSpan(
                      text: '$blue',
                      style: TextStyle(color: ink.blue),
                    ),
                  ],
                ),
                style: solarTitleStyle(ink),
              ),
            ),
            SolarChip(
              label: 'Clear',
              selected: false,
              outlined: true,
              onTap: () => setState(() {
                _goals = _newGoals();
                _bonus = 'none';
                _parked['red'] = 0;
                _parked['blue'] = 0;
              }),
            ),
          ],
        ),
        const SizedBox(height: 12),
        AspectRatio(
          aspectRatio: 1,
          child: LayoutBuilder(
            builder: (context, box) {
              final size = box.maxWidth;
              return Stack(
                children: <Widget>[
                  Positioned.fill(
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(16),
                      child: Image.asset(
                        _fieldAsset,
                        fit: BoxFit.cover,
                        semanticLabel: 'Override field from above',
                      ),
                    ),
                  ),
                  for (var i = 0; i < _goals.length; i++)
                    Positioned(
                      left: _goals[i].x * size - 22,
                      top: _goals[i].y * size - 22,
                      child: _GoalMarker(
                        goal: _goals[i],
                        selected: i == _selected,
                        onTap: () => setState(() => _selected = i),
                      ),
                    ),
                ],
              );
            },
          ),
        ),
        const SizedBox(height: 14),
        Row(
          children: <Widget>[
            Expanded(
              child: Text(
                goal.name,
                style: TextStyle(
                  color: ink.ink,
                  fontSize: 15,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            Text(
              'Tap a goal on the field',
              style: TextStyle(color: ink.muted, fontSize: 12),
            ),
          ],
        ),
        const SizedBox(height: 8),
        Row(
          children: <Widget>[
            Expanded(
              child: _Stepper(
                label: 'Red pins',
                color: ink.red,
                value: goal.red,
                onChanged: (v) => setState(() => goal.red = v),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: _Stepper(
                label: 'Blue pins',
                color: ink.blue,
                value: goal.blue,
                onChanged: (v) => setState(() => goal.blue = v),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: _Stepper(
                label: 'Yellow pins',
                color: ink.ink,
                value: goal.yellow,
                onChanged: (v) => setState(() => goal.yellow = v),
              ),
            ),
          ],
        ),
        const SizedBox(height: 12),
        _OptionRow(
          label: 'Yellow owner',
          options: const <String>['Red', 'Blue'],
          selected: goal.yellowOwner == 'red' ? 'Red' : 'Blue',
          onSelected: (v) => setState(() => goal.yellowOwner = v.toLowerCase()),
        ),
        _OptionRow(
          label: 'Auton bonus',
          options: const <String>['Red', 'Blue', 'None'],
          selected: switch (_bonus) {
            'red' => 'Red',
            'blue' => 'Blue',
            _ => 'None',
          },
          onSelected: (v) => setState(() => _bonus = v.toLowerCase()),
        ),
        _OptionRow(
          label: 'Parked',
          options: <String>['Red ${_parked['red']}', 'Blue ${_parked['blue']}'],
          selected: '',
          onSelected: (v) => setState(() {
            final side = v.startsWith('Red') ? 'red' : 'blue';
            _parked[side] = (_parked[side]! + 1) % 3;
          }),
        ),
      ],
    );
  }
}

class _GoalMarker extends StatelessWidget {
  const _GoalMarker({
    required this.goal,
    required this.selected,
    required this.onTap,
  });

  final _Goal goal;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      selected: selected,
      label: '${goal.name}, ${goal.pins} pins',
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: onTap,
        child: SizedBox(
          width: 44,
          height: 44,
          child: Center(
            child: Container(
              constraints: const BoxConstraints(minWidth: 26),
              height: 26,
              padding: const EdgeInsets.symmetric(horizontal: 6),
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: selected ? Colors.white : const Color(0xC7111827),
                borderRadius: BorderRadius.circular(13),
                border: Border.all(color: Colors.white, width: 2),
              ),
              child: Text(
                '${goal.pins}',
                style: TextStyle(
                  color: selected ? const Color(0xFF111827) : Colors.white,
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Stepper extends StatelessWidget {
  const _Stepper({
    required this.label,
    required this.color,
    required this.value,
    required this.onChanged,
  });

  final String label;
  final Color color;
  final int value;
  final ValueChanged<int> onChanged;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Container(
      padding: const EdgeInsets.fromLTRB(4, 8, 4, 4),
      decoration: BoxDecoration(
        color: ink.soft,
        borderRadius: BorderRadius.circular(16),
      ),
      child: Column(
        children: <Widget>[
          Text(
            label,
            style: TextStyle(
              color: color,
              fontSize: 11,
              fontWeight: FontWeight.w600,
            ),
          ),
          Row(
            children: <Widget>[
              IconButton(
                tooltip: 'Remove one',
                visualDensity: VisualDensity.compact,
                onPressed: value > 0 ? () => onChanged(value - 1) : null,
                icon: Icon(Icons.remove_rounded, color: ink.ink, size: 20),
              ),
              Expanded(
                child: Text(
                  '$value',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    color: ink.ink,
                    fontSize: 20,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              IconButton(
                tooltip: 'Add one',
                visualDensity: VisualDensity.compact,
                onPressed: () => onChanged(value + 1),
                icon: Icon(Icons.add_rounded, color: ink.ink, size: 20),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _OptionRow extends StatelessWidget {
  const _OptionRow({
    required this.label,
    required this.options,
    required this.selected,
    required this.onSelected,
  });

  final String label;
  final List<String> options;
  final String selected;
  final ValueChanged<String> onSelected;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Row(
        children: <Widget>[
          SizedBox(
            width: 100,
            child: Text(
              label,
              style: TextStyle(color: ink.muted, fontSize: 13),
            ),
          ),
          for (final option in options) ...<Widget>[
            _ColorChip(
              label: option,
              selected: option == selected,
              color: option.startsWith('Red')
                  ? ink.red
                  : option.startsWith('Blue')
                  ? ink.blue
                  : ink.muted,
              onTap: () => onSelected(option),
            ),
            const SizedBox(width: 6),
          ],
        ],
      ),
    );
  }
}

class _ColorChip extends StatelessWidget {
  const _ColorChip({
    required this.label,
    required this.selected,
    required this.color,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final Color color;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Material(
      color: selected ? color : ink.chip,
      shape: const StadiumBorder(),
      child: InkWell(
        customBorder: const StadiumBorder(),
        onTap: onTap,
        child: Container(
          height: 36,
          padding: const EdgeInsets.symmetric(horizontal: 14),
          alignment: Alignment.center,
          child: Text(
            label,
            style: TextStyle(
              color: selected
                  ? Colors.white
                  : (label.startsWith('Red') || label.startsWith('Blue'))
                  ? color
                  : ink.chipInk,
              fontSize: 13,
              fontWeight: FontWeight.w600,
            ),
          ),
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
                      border: Border.all(
                        color: _pen == color ? ink.ink : ink.line,
                        width: _pen == color ? 2 : 1,
                      ),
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
              outlined: true,
              onTap: () => setState(() {
                if (_strokes.isNotEmpty) _strokes.removeLast();
              }),
            ),
            const SizedBox(width: 6),
            SolarChip(
              label: 'Clear',
              selected: false,
              outlined: true,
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
          decoration: const InputDecoration(
            hintText: 'Auton plan, who defends, what to watch for',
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
