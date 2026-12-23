import 'dart:async';
import 'dart:ui' show PathMetric;

import 'package:flutter/widgets.dart';

import '../../core/solar_launch.dart';
import '../../core/solar_motion.dart';

/// The logo drawing itself over the app while it gets ready, then clearing.
class SolarStartupAnimation extends StatefulWidget {
  const SolarStartupAnimation({super.key, required this.child});

  final Widget child;

  static bool hasFinishedOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<_StartupStatus>()?.finished ??
      true;

  @override
  State<SolarStartupAnimation> createState() => _SolarStartupAnimationState();
}

class _SolarStartupAnimationState extends State<SolarStartupAnimation>
    with TickerProviderStateMixin {
  /// Where the logo is complete and the screen starts to clear.
  static const double _drawn = .81;

  late final AnimationController _animation = AnimationController(
    vsync: SolarSteadyClock(this),
    duration: const Duration(milliseconds: 1150),
  );

  /// A slow breath while the app still needs a moment.
  late final AnimationController _breath = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1100),
  );
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    unawaited(_run(still: MediaQuery.disableAnimationsOf(context)));
  }

  Future<void> _run({required bool still}) async {
    final ready = SolarLaunch.hold();
    if (still) {
      _animation.value = _drawn;
    } else {
      await _animation.animateTo(_drawn).orCancel.catchError((Object _) {});
      if (!mounted) return;
      if (SolarLaunch.holding) unawaited(_breath.repeat(reverse: true));
    }
    SolarLaunch.logoDrawn();
    await ready;
    if (!mounted) return;
    _breath.stop();
    if (still) {
      _animation.value = 1;
    } else {
      unawaited(_animation.animateTo(1));
    }
  }

  @override
  void dispose() {
    _breath.dispose();
    _animation.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _animation,
      child: widget.child,
      builder: (context, child) {
        final progress = _animation.value;
        return Stack(
          textDirection: TextDirection.ltr,
          fit: StackFit.expand,
          children: [
            _StartupStatus(finished: progress >= 1, child: child!),
            if (progress < 1)
              Positioned.fill(
                child: AbsorbPointer(
                  child: Opacity(
                    opacity: 1 - const Interval(0.81, 1).transform(progress),
                    child: ColoredBox(
                      color: SolarOrbitMark.paper,
                      child: Center(
                        child: ScaleTransition(
                          scale: _breath.drive(
                            Tween<double>(
                              begin: 1,
                              end: .94,
                            ).chain(CurveTween(curve: Curves.easeInOut)),
                          ),
                          child: SolarOrbitMark(progress: progress),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
          ],
        );
      },
    );
  }
}

class _StartupStatus extends InheritedWidget {
  const _StartupStatus({required this.finished, required super.child});

  final bool finished;

  @override
  bool updateShouldNotify(_StartupStatus oldWidget) =>
      finished != oldWidget.finished;
}

class SolarOrbitMark extends StatelessWidget {
  const SolarOrbitMark({
    super.key,
    this.size = 138,
    this.progress = 1,
    this.silhouetteColor,
  });

  static const paper = Color(0xFFF3F0E7);

  final double size;
  final double progress;
  final Color? silhouetteColor;

  @override
  Widget build(BuildContext context) => CustomPaint(
    size: Size.square(size),
    painter: _LogoTracePainter(progress, silhouetteColor),
  );
}

class _LogoTracePainter extends CustomPainter {
  const _LogoTracePainter(this.progress, this.silhouetteColor);

  static const _navy = Color(0xFF141D32);
  static const _sun = Color(0xFFFFA043);
  static final _upperPlanet = Path()
    ..moveTo(16, 92)
    ..cubicTo(22, 97, 97, 53, 106, 35)
    ..cubicTo(95, 21, 78, 14, 64, 14)
    ..cubicTo(38, 13, 17, 31, 12, 56)
    ..cubicTo(9, 69, 11, 81, 16, 92)
    ..close();
  static final _lowerPlanet = Path()
    ..moveTo(10, 87)
    ..cubicTo(0, 105, 12, 106, 30, 99)
    ..cubicTo(58, 90, 106, 62, 113, 47)
    ..cubicTo(126, 79, 112, 109, 87, 119)
    ..cubicTo(67, 128, 46, 124, 28, 110)
    ..cubicTo(6, 117, -9, 111, 10, 87)
    ..close();
  static final _sunOutline = Path()
    ..moveTo(63, 14)
    ..cubicTo(70, 1, 87, -2, 98, 7)
    ..cubicTo(107, 14, 110, 25, 106, 35);
  static final _sunFill = Path.from(_sunOutline)
    ..lineTo(63, 35)
    ..close();
  static final _silhouette = Path.combine(
    PathOperation.union,
    _sunFill,
    _upperPlanet,
  )..addPath(_lowerPlanet, Offset.zero);
  static final _upperTrace = _upperPlanet.computeMetrics().single;
  static final _lowerTrace = _lowerPlanet.computeMetrics().single;
  static final _sunTrace = _sunOutline.computeMetrics().single;

  final double progress;
  final Color? silhouetteColor;

  @override
  void paint(Canvas canvas, Size size) {
    final scale = size.shortestSide / 145;

    canvas.save();
    canvas.translate(size.width / 2, size.height / 2);
    canvas.scale(scale);
    canvas.translate(-58, -62);

    final silhouette = silhouetteColor;
    if (silhouette != null) {
      canvas.drawPath(_silhouette, Paint()..color = silhouette);
      canvas.restore();
      return;
    }

    final fill = const Interval(
      0.68,
      0.81,
      curve: Curves.easeOut,
    ).transform(progress);
    final paint = Paint()..color = _sun.withValues(alpha: fill);
    canvas.drawPath(_sunFill, paint);
    paint.color = _navy.withValues(alpha: fill);
    canvas.drawPath(_upperPlanet, paint);
    canvas.drawPath(_lowerPlanet, paint);

    paint
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..strokeWidth = 1.8
      ..color = _navy.withValues(alpha: 1 - fill);
    _trace(canvas, _upperTrace, const Interval(0, 0.54), paint);
    _trace(canvas, _lowerTrace, const Interval(0.14, 0.67), paint);
    paint.color = _sun.withValues(alpha: 1 - fill);
    _trace(canvas, _sunTrace, const Interval(0.45, 0.68), paint);
    canvas.restore();
  }

  void _trace(Canvas canvas, PathMetric path, Interval timing, Paint paint) {
    final length = path.length * timing.transform(progress);
    if (length > 0) canvas.drawPath(path.extractPath(0, length), paint);
  }

  @override
  bool shouldRepaint(covariant _LogoTracePainter oldDelegate) =>
      progress != oldDelegate.progress ||
      silhouetteColor != oldDelegate.silhouetteColor;
}
