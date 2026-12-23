import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../theme/solar_ink.dart';
import '../widgets/solar_field_art.dart';
import '../widgets/solar_kit.dart';

/// Override points: 5 for a red or blue pin half you can see, 10 for a yellow
/// one, 8 for a robot that ends in the midfield, 12 for winning auton.
const int _pinPoints = 5;
const int _yellowPoints = 10;
const int _parkPoints = 8;
const int _autonBonus = 12;
const int _maxPins = 10;

enum _Side { red, blue }

/// The four walls, each with a toggle that owns the yellow pins in the part
/// of the field in front of it.
enum _Wall {
  far(0, -71.5, 13.2, 30, 7),
  right(71.5, 0, 13.2, 7, 24),
  near(0, 71.5, 13.2, 30, 7),
  left(-71.5, 0, 13.2, 7, 24);

  const _Wall(this.x, this.z, this.y, this.width, this.height);

  final double x;
  final double z;
  final double y;

  /// The toggle's picture, in inches.
  final double width;
  final double height;
}

class _Goal {
  _Goal(this.name, this.kind, this.x, this.z, this.wall);

  final String name;
  final SolarGoalKind kind;

  /// Inches from the middle of the field.
  final double x;
  final double z;

  /// Null for the midfield goal, which goes to whoever parks more robots.
  final _Wall? wall;

  /// Bottom to top.
  final List<SolarPinColor> pins = <SolarPinColor>[];

  int count(SolarPinColor color) => pins.where((p) => p == color).length;
}

List<_Goal> _newGoals() => <_Goal>[
  _Goal('Far left goal', SolarGoalKind.neutral, -23.5, -47.1, _Wall.far),
  _Goal('Far blue goal', SolarGoalKind.blue, 23.5, -47.1, _Wall.far),
  _Goal('Left goal', SolarGoalKind.neutral, -47.1, -23.5, _Wall.left),
  _Goal('Right blue goal', SolarGoalKind.blue, 47.1, -23.5, _Wall.right),
  _Goal('Midfield goal', SolarGoalKind.midfield, 0, 0, null),
  _Goal('Left red goal', SolarGoalKind.red, -47.1, 23.5, _Wall.left),
  _Goal('Right goal', SolarGoalKind.neutral, 47.1, 23.5, _Wall.right),
  _Goal('Near red goal', SolarGoalKind.red, -23.5, 47.1, _Wall.near),
  _Goal('Near right goal', SolarGoalKind.neutral, 23.5, 47.1, _Wall.near),
];

/// Scores an Override match on the real field: tap a goal, stack the pins,
/// flip the toggles.
class ScoreCalculator extends StatefulWidget {
  const ScoreCalculator({super.key});

  @override
  State<ScoreCalculator> createState() => _ScoreCalculatorState();
}

class _ScoreCalculatorState extends State<ScoreCalculator> {
  List<_Goal> _goals = _newGoals();
  int _selected = 4;
  final Map<_Wall, _Side?> _toggles = <_Wall, _Side?>{};
  _Side? _auton;
  final Map<_Side, int> _parked = <_Side, int>{_Side.red: 0, _Side.blue: 0};

  _Side? _ownerOf(_Goal goal) {
    if (goal.wall != null) return _toggles[goal.wall];
    final red = _parked[_Side.red]!, blue = _parked[_Side.blue]!;
    return red == blue ? null : (red > blue ? _Side.red : _Side.blue);
  }

  int _total(_Side side) {
    final color = side == _Side.red ? SolarPinColor.red : SolarPinColor.blue;
    var total =
        _parked[side]! * _parkPoints + (_auton == side ? _autonBonus : 0);
    for (final goal in _goals) {
      total += goal.count(color) * _pinPoints;
      if (_ownerOf(goal) == side) {
        total += goal.count(SolarPinColor.yellow) * _yellowPoints;
      }
    }
    return total;
  }

  void _add(SolarPinColor color) {
    final pins = _goals[_selected].pins;
    if (pins.length >= _maxPins) return;
    HapticFeedback.lightImpact();
    setState(() => pins.add(color));
  }

  void _remove(SolarPinColor color) {
    final pins = _goals[_selected].pins;
    final at = pins.lastIndexOf(color);
    if (at < 0) return;
    HapticFeedback.selectionClick();
    setState(() => pins.removeAt(at));
  }

  void _flip(_Wall wall) {
    HapticFeedback.selectionClick();
    setState(
      () => _toggles[wall] = switch (_toggles[wall]) {
        null => _Side.red,
        _Side.red => _Side.blue,
        _Side.blue => null,
      },
    );
  }

  void _clear() => setState(() {
    _goals = _newGoals();
    _toggles.clear();
    _auton = null;
    _parked[_Side.red] = 0;
    _parked[_Side.blue] = 0;
  });

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final goal = _goals[_selected];
    final owner = _ownerOf(goal);
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 16, 20, 140),
      children: <Widget>[
        Row(
          children: <Widget>[
            Expanded(
              child: Semantics(
                label: 'Red ${_total(_Side.red)}, blue ${_total(_Side.blue)}',
                excludeSemantics: true,
                child: Text.rich(
                  key: const ValueKey<String>('score-total'),
                  TextSpan(
                    children: <InlineSpan>[
                      TextSpan(
                        text: '${_total(_Side.red)}',
                        style: TextStyle(color: ink.red),
                      ),
                      TextSpan(
                        text: '  –  ',
                        style: TextStyle(color: ink.muted, fontSize: 22),
                      ),
                      TextSpan(
                        text: '${_total(_Side.blue)}',
                        style: TextStyle(color: ink.blue),
                      ),
                    ],
                  ),
                  style: solarTitleStyle(ink),
                ),
              ),
            ),
            SolarChip(label: 'Clear', selected: false, onTap: _clear),
          ],
        ),
        const SizedBox(height: 20),
        // Leaves room for the pins under it, and is limited by width so a wide
        // screen never squashes it.
        Center(
          child: ConstrainedBox(
            constraints: BoxConstraints(
              // About 620 goes to the tabs, the score and the pins.
              maxWidth:
                  ((MediaQuery.sizeOf(context).height - 620) *
                          solarFieldFrame.width /
                          solarFieldFrame.height)
                      .clamp(362, 834),
            ),
            child: AspectRatio(
              aspectRatio: solarFieldFrame.width / solarFieldFrame.height,
              child: _Field(
                goals: _goals,
                selected: _selected,
                toggles: _toggles,
                onGoal: (i) => setState(() => _selected = i),
                onToggle: _flip,
              ),
            ),
          ),
        ),
        const SizedBox(height: 18),
        Text(goal.name, style: solarSectionStyle(ink)),
        const SizedBox(height: 2),
        Text(switch ((goal.wall, owner)) {
          (null, null) => 'Yellow goes to whoever parks more robots',
          (_, null) => 'Tap the toggle on the wall to claim yellow',
          (_, _Side.red) => 'Yellow counts for red',
          (_, _Side.blue) => 'Yellow counts for blue',
        }, style: TextStyle(color: ink.muted, fontSize: 13)),
        const SizedBox(height: 10),
        SizedBox(
          height: 186,
          child: Row(
            children: <Widget>[
              SizedBox(
                width: 104,
                child: Semantics(
                  label: '${goal.pins.length} pins in the ${goal.name}',
                  child: SolarGoalView(
                    key: ValueKey<int>(_selected),
                    goal: goal.kind,
                    pins: goal.pins,
                  ),
                ),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  children: <Widget>[
                    for (final color in SolarPinColor.values)
                      Expanded(
                        child: _PinRow(
                          color: color,
                          count: goal.count(color),
                          full: goal.pins.length >= _maxPins,
                          onAdd: () => _add(color),
                          onRemove: () => _remove(color),
                        ),
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 22),
        _Choice(
          label: 'Won auton',
          children: <Widget>[
            for (final side in _Side.values)
              _SideChip(
                key: ValueKey<String>('auton-${side.name}'),
                side: side,
                text: side == _Side.red ? 'Red' : 'Blue',
                on: _auton == side,
                onTap: () =>
                    setState(() => _auton = _auton == side ? null : side),
              ),
          ],
        ),
        const SizedBox(height: 10),
        _Choice(
          label: 'In midfield',
          children: <Widget>[
            for (final side in _Side.values)
              _SideChip(
                key: ValueKey<String>('parked-${side.name}'),
                side: side,
                text:
                    '${side == _Side.red ? 'Red' : 'Blue'} '
                    '${_parked[side]}',
                on: _parked[side]! > 0,
                onTap: () =>
                    setState(() => _parked[side] = (_parked[side]! + 1) % 3),
              ),
          ],
        ),
      ],
    );
  }
}

class _Field extends StatelessWidget {
  const _Field({
    required this.goals,
    required this.selected,
    required this.toggles,
    required this.onGoal,
    required this.onToggle,
  });

  final List<_Goal> goals;
  final int selected;
  final Map<_Wall, _Side?> toggles;
  final ValueChanged<int> onGoal;
  final ValueChanged<_Wall> onToggle;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) {
      final scale = box.maxWidth / solarFieldFrame.width;
      final chosen = goals[selected];
      final ring = solarFieldPoint(chosen.x, chosen.z) * scale;
      return Stack(
        clipBehavior: Clip.none,
        children: <Widget>[
          Positioned.fill(
            child: Image.asset(
              'assets/field/field.webp',
              fit: BoxFit.fill,
              filterQuality: FilterQuality.medium,
              semanticLabel: 'Override field',
            ),
          ),
          // Toggles first: their pictures bring a little floor with them.
          for (final wall in _Wall.values)
            if (toggles[wall] != null) _toggle(wall, scale),
          for (final wall in _Wall.values)
            Positioned.fill(
              child: IgnorePointer(
                child: TweenAnimationBuilder<Color?>(
                  key: ValueKey<String>('region-${wall.name}'),
                  tween: ColorTween(end: _tint(toggles[wall])),
                  duration: MediaQuery.disableAnimationsOf(context)
                      ? Duration.zero
                      : const Duration(milliseconds: 240),
                  curve: Curves.easeOutCubic,
                  builder: (context, color, _) => CustomPaint(
                    painter: _Region(wall: wall, color: color!, scale: scale),
                  ),
                ),
              ),
            ),
          _nearBar(toggles[_Wall.near], scale),
          for (final goal in goals)
            if (toggles[goal.wall] != null)
              solarGoalOnField(
                goal: goal.kind,
                x: goal.x,
                z: goal.z,
                scale: scale,
              ),
          AnimatedPositioned(
            duration: MediaQuery.disableAnimationsOf(context)
                ? Duration.zero
                : const Duration(milliseconds: 240),
            curve: Curves.easeOutCubic,
            left: ring.dx - 7.5 * scale,
            top: ring.dy - 5 * scale,
            width: 15 * scale,
            height: 10 * scale,
            child: const IgnorePointer(child: CustomPaint(painter: _Ring())),
          ),
          for (final goal in goals)
            ...solarPinStack(
              goal: goal.kind,
              pins: goal.pins,
              x: goal.x,
              z: goal.z,
              origin: (left: solarFieldFrame.left, up: solarFieldFrame.up),
              scale: scale,
            ),
          for (final wall in _Wall.values)
            _target(
              key: 'toggle-${wall.name}',
              at: solarFieldPoint(wall.x, wall.z, y: wall.y) * scale,
              width: wall.width * scale,
              height: wall.height * scale,
              label:
                  '${wall.name} toggle, '
                  '${toggles[wall]?.name ?? 'yellow'}',
              onTap: () => onToggle(wall),
            ),
          for (var i = 0; i < goals.length; i++)
            _target(
              key: 'goal-$i',
              at: solarFieldPoint(goals[i].x, goals[i].z, y: 4) * scale,
              width: 44,
              height: 44,
              label: '${goals[i].name}, ${goals[i].pins.length} pins',
              selected: i == selected,
              onTap: () => onGoal(i),
            ),
        ],
      );
    },
  );

  Widget _toggle(_Wall wall, double scale) {
    final at = solarFieldPoint(wall.x, wall.z, y: wall.y);
    // The renderer snaps each picture to an eighth of an inch.
    double snap(double v) => (v * 8).roundToDouble() / 8;
    return Positioned(
      left: snap(at.dx - wall.width / 2) * scale,
      top: snap(at.dy - wall.height / 2) * scale,
      width: wall.width * scale,
      height: wall.height * scale,
      child: Image.asset(
        'assets/field/toggle_${wall.name}_${toggles[wall]!.name}.webp',
        fit: BoxFit.fill,
        filterQuality: FilterQuality.medium,
        gaplessPlayback: true,
        excludeFromSemantics: true,
      ),
    );
  }

  /// The near toggle again, all in its owner's colour. From this side the
  /// real one mostly shows the face below, which is somebody else's.
  Widget _nearBar(_Side? owner, double scale) {
    final (top, front) = switch (owner) {
      _Side.red => (const Color(0xFFC03A4B), const Color(0xFFA32B3B)),
      _Side.blue => (const Color(0xFF3A8FC2), const Color(0xFF2874A6)),
      null => (const Color(0xFFE8E63A), const Color(0xFFC9C72C)),
    };
    return Positioned(
      left: 61.125 * scale,
      top: 97 * scale,
      width: 25.75 * scale,
      height: 2.75 * scale,
      child: IgnorePointer(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Expanded(flex: 1, child: ColoredBox(color: top)),
            Expanded(flex: 3, child: ColoredBox(color: front)),
          ],
        ),
      ),
    );
  }

  /// A tap area, never smaller than a fingertip.
  Widget _target({
    required String key,
    required Offset at,
    required double width,
    required double height,
    required String label,
    required VoidCallback onTap,
    bool selected = false,
  }) {
    final w = width < 44 ? 44.0 : width, h = height < 44 ? 44.0 : height;
    return Positioned(
      left: at.dx - w / 2,
      top: at.dy - h / 2,
      width: w,
      height: h,
      child: Semantics(
        button: true,
        selected: selected,
        label: label,
        child: GestureDetector(
          key: ValueKey<String>(key),
          behavior: HitTestBehavior.opaque,
          onTap: onTap,
        ),
      ),
    );
  }
}

/// What a claimed part of the floor is multiplied by; white changes nothing.
Color _tint(_Side? owner) => switch (owner) {
  _Side.red => const Color(0xFFFF9AA0),
  _Side.blue => const Color(0xFF92C2FF),
  null => const Color(0xFFFFFFFF),
};

/// The part of the floor a wall's toggle owns, from the wall to the midfield.
/// Multiplied in, so lines stay light and rails stay dark.
class _Region extends CustomPainter {
  const _Region({required this.wall, required this.color, required this.scale});

  final _Wall wall;
  final Color color;
  final double scale;

  @override
  void paint(Canvas canvas, Size size) {
    if (color == const Color(0xFFFFFFFF)) return;
    const edge = 70.3, tip = 23.5, side = tip / 2;
    // Out towards the wall, then along it.
    final nx = wall.x.sign, nz = wall.z.sign;
    Offset at(double out, double along) =>
        solarFieldPoint(nx * out - nz * along, nz * out + nx * along) * scale;
    canvas.drawPath(
      Path()..addPolygon(<Offset>[
        at(edge, -edge),
        at(edge, edge),
        at(side, side),
        at(tip, 0),
        at(side, -side),
      ], true),
      Paint()
        ..color = color
        ..blendMode = BlendMode.multiply,
    );
  }

  @override
  bool shouldRepaint(_Region old) =>
      old.color != color || old.scale != scale || old.wall != wall;
}

/// A white ring on the floor around the chosen goal.
class _Ring extends CustomPainter {
  const _Ring();

  @override
  void paint(Canvas canvas, Size size) => canvas.drawOval(
    Offset.zero & size,
    Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2.5
      ..color = const Color(0xFFFFFFFF),
  );

  @override
  bool shouldRepaint(_Ring oldDelegate) => false;
}

/// A pin you tap to add one, how many there are, and a way to take one off.
class _PinRow extends StatelessWidget {
  const _PinRow({
    required this.color,
    required this.count,
    required this.full,
    required this.onAdd,
    required this.onRemove,
  });

  final SolarPinColor color;
  final int count;
  final bool full;
  final VoidCallback onAdd;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final name = '${color.name[0].toUpperCase()}${color.name.substring(1)}';
    return Row(
      children: <Widget>[
        Image.asset(
          solarPinAsset(color),
          height: 50,
          filterQuality: FilterQuality.medium,
          excludeFromSemantics: true,
        ),
        const SizedBox(width: 6),
        Expanded(
          child: Text(
            name,
            style: TextStyle(
              color: ink.ink,
              fontSize: 15,
              fontWeight: FontWeight.w600,
            ),
          ),
        ),
        IconButton(
          key: ValueKey<String>('less-${color.name}'),
          tooltip: 'Take off a ${color.name} pin',
          onPressed: count > 0 ? onRemove : null,
          icon: Icon(
            Icons.remove_rounded,
            size: 22,
            color: count > 0 ? ink.ink : ink.muted.withValues(alpha: 0.4),
          ),
        ),
        SizedBox(
          width: 26,
          child: Text(
            '$count',
            textAlign: TextAlign.center,
            style: TextStyle(
              color: ink.ink,
              fontSize: 20,
              fontWeight: FontWeight.w600,
              fontFeatures: const <FontFeature>[FontFeature.tabularFigures()],
            ),
          ),
        ),
        IconButton(
          key: ValueKey<String>('more-${color.name}'),
          tooltip: 'Add a ${color.name} pin',
          onPressed: full ? null : onAdd,
          icon: Icon(
            Icons.add_rounded,
            size: 22,
            color: full ? ink.muted.withValues(alpha: 0.4) : ink.ink,
          ),
        ),
      ],
    );
  }
}

class _Choice extends StatelessWidget {
  const _Choice({required this.label, required this.children});

  final String label;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Row(
    children: <Widget>[
      Expanded(
        child: Text(
          label,
          style: TextStyle(color: SolarInk.of(context).sub, fontSize: 15),
        ),
      ),
      for (final child in children) ...<Widget>[
        const SizedBox(width: 8),
        child,
      ],
    ],
  );
}

class _SideChip extends StatelessWidget {
  const _SideChip({
    required this.side,
    required this.text,
    required this.on,
    required this.onTap,
    super.key,
  });

  final _Side side;
  final String text;
  final bool on;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final color = side == _Side.red ? ink.red : ink.blue;
    return Semantics(
      button: true,
      selected: on,
      child: SolarPressable(
        onTap: onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 180),
          height: 44,
          width: 84,
          alignment: Alignment.center,
          decoration: ShapeDecoration(
            color: on ? color : ink.chip,
            shape: const StadiumBorder(),
          ),
          child: Text(
            text,
            style: TextStyle(
              color: on ? (ink.dark ? ink.bg : Colors.white) : color,
              fontSize: 14,
              fontWeight: FontWeight.w600,
            ),
          ),
        ),
      ),
    );
  }
}
