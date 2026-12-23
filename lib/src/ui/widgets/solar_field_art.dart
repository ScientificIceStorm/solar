import 'dart:math' as math;

import 'package:flutter/widgets.dart';

/// The pictures in assets/field are renders of VEX's own CAD, all taken from
/// the same angle without perspective, so a pin can be put anywhere on the
/// field by moving its picture. Numbers match tools/field_art/scene.js.
const double _tilt = 42 * math.pi / 180;

/// Pins and the cups between them stack this far apart, in inches.
const double _pitch = 6.476;

/// Part of the picture plane, in inches: [left] and [up] are where its top
/// left corner is from the point it is pinned to.
class SolarArtFrame {
  const SolarArtFrame(this.left, this.up, this.width, this.height);

  final double left;
  final double up;
  final double width;
  final double height;
}

const SolarArtFrame solarFieldFrame = SolarArtFrame(-74, 60, 148, 110);
const SolarArtFrame _pinFrame = SolarArtFrame(-2.5, 4.5, 5, 9);
const SolarArtFrame _stackFrame = SolarArtFrame(-2.5, 4.5, 5, 11);
const SolarArtFrame _goalFrame = SolarArtFrame(-4, 9, 8, 13);

/// How far up the picture a point on the field lands.
double _lift(double y, double z) => y * math.cos(_tilt) - z * math.sin(_tilt);

enum SolarPinColor { red, blue, yellow }

enum SolarGoalKind {
  neutral(5.769),
  red(3.249),
  blue(3.249),
  midfield(8.769);

  const SolarGoalKind(this.height);

  final double height;
}

String solarPinAsset(SolarPinColor color) =>
    'assets/field/pin_${color.name}.webp';

/// Where a picture goes, given inches from the field's middle.
class SolarFieldPicture extends StatelessWidget {
  const SolarFieldPicture({
    required this.asset,
    required this.frame,
    required this.scale,
    super.key,
  });

  final String asset;
  final SolarArtFrame frame;
  final double scale;

  @override
  Widget build(BuildContext context) => Image.asset(
    asset,
    width: frame.width * scale,
    height: frame.height * scale,
    fit: BoxFit.fill,
    filterQuality: FilterQuality.medium,
    gaplessPlayback: true,
    excludeFromSemantics: true,
  );
}

/// A pin that drops into place when it is added.
class _Drop extends StatelessWidget {
  const _Drop({required this.child, super.key});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    if (MediaQuery.disableAnimationsOf(context)) return child;
    return TweenAnimationBuilder<double>(
      tween: Tween<double>(begin: 0, end: 1),
      duration: const Duration(milliseconds: 240),
      curve: Curves.easeOutCubic,
      builder: (context, t, child) => Transform.translate(
        offset: Offset(0, (t - 1) * 22),
        child: Opacity(opacity: t, child: child),
      ),
      child: child,
    );
  }
}

/// The pins standing in a goal, as positioned children of a [Stack] whose
/// top left corner is [origin] in picture inches.
List<Widget> solarPinStack({
  required SolarGoalKind goal,
  required List<SolarPinColor> pins,
  required double x,
  required double z,
  required ({double left, double up}) origin,
  required double scale,
}) => <Widget>[
  for (var i = 0; i < pins.length; i++)
    () {
      // The first pin sits in the goal; the rest ride on cups.
      final frame = i == 0 ? _pinFrame : _stackFrame;
      final up = _lift(goal.height + 0.08 + i * _pitch, z);
      return Positioned(
        left: (x + frame.left - origin.left) * scale,
        top: (origin.up - up - frame.up) * scale,
        child: IgnorePointer(
          child: _Drop(
            key: ValueKey<String>('$x-$z-$i'),
            child: SolarFieldPicture(
              asset:
                  'assets/field/${i == 0 ? 'seat' : 'stack'}'
                  '_${pins[i].name}.webp',
              frame: frame,
              scale: scale,
            ),
          ),
        ),
      );
    }(),
];

/// A goal where it stands on the field, to go over anything painted on the
/// floor around it.
Widget solarGoalOnField({
  required SolarGoalKind goal,
  required double x,
  required double z,
  required double scale,
}) {
  final at = solarFieldPoint(x, z);
  return Positioned(
    left: (at.dx + _goalFrame.left) * scale,
    top: (at.dy - _goalFrame.up) * scale,
    child: IgnorePointer(
      child: SolarFieldPicture(
        asset: 'assets/field/goal_${goal.name}.webp',
        frame: _goalFrame,
        scale: scale,
      ),
    ),
  );
}

/// Where a spot on the field lands in the field picture, in picture inches
/// from its top left corner.
Offset solarFieldPoint(double x, double z, {double y = 0}) =>
    Offset(x - solarFieldFrame.left, solarFieldFrame.up - _lift(y, z));

/// One goal up close with its pins, shrinking as the stack gets tall.
class SolarGoalView extends StatelessWidget {
  const SolarGoalView({required this.goal, required this.pins, super.key});

  final SolarGoalKind goal;
  final List<SolarPinColor> pins;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) {
      final up = math.max(
        _goalFrame.up,
        pins.isEmpty
            ? 0.0
            : _lift(goal.height + (pins.length - 1) * _pitch, 0) + _pinFrame.up,
      );
      final tall = up + _goalFrame.height - _goalFrame.up;
      final scale = math.min(
        math.min(box.maxHeight / tall, box.maxWidth / _goalFrame.width),
        10.0,
      );
      final width = _goalFrame.width * scale;
      return Align(
        alignment: Alignment.bottomCenter,
        child: SizedBox(
          width: width,
          height: tall * scale,
          child: Stack(
            clipBehavior: Clip.none,
            children: <Widget>[
              Positioned(
                left: 0,
                top: (up - _goalFrame.up) * scale,
                child: SolarFieldPicture(
                  asset: 'assets/field/goal_${goal.name}.webp',
                  frame: _goalFrame,
                  scale: scale,
                ),
              ),
              ...solarPinStack(
                goal: goal,
                pins: pins,
                x: 0,
                z: 0,
                origin: (left: _goalFrame.left, up: up),
                scale: scale,
              ),
            ],
          ),
        ),
      );
    },
  );
}
