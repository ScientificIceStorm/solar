import 'package:flutter/animation.dart';
import 'package:flutter/scheduler.dart';

/// Knows when a page is moving, so work that would make it stutter can wait
/// the fraction of a second until it has landed.
abstract final class SolarMotion {
  static final Set<Object> _moving = <Object>{};
  static final Map<Object, VoidCallback> _waiting = <Object, VoidCallback>{};

  static bool get moving => _moving.isNotEmpty;

  static void start(Object mover) => _moving.add(mover);

  static void stop(Object mover) {
    if (!_moving.remove(mover) || moving || _waiting.isEmpty) return;
    final jobs = _waiting.values.toList();
    _waiting.clear();
    // After this frame's work, never in the middle of building it.
    SchedulerBinding.instance.addPostFrameCallback((_) {
      for (final job in jobs) {
        job();
      }
    });
    SchedulerBinding.instance.ensureVisualUpdate();
  }

  /// Runs [job] once nothing moves. Asked again by the same [owner] before
  /// then, only the last one runs.
  static void whenStill(Object owner, VoidCallback job) =>
      moving ? _waiting[owner] = job : job();

  static void forget(Object owner) => _waiting.remove(owner);

  /// Follows [controller] for [mover].
  static void follow(Object mover, AnimationController controller) =>
      controller.addStatusListener(
        (status) => status.isAnimating ? start(mover) : stop(mover),
      );
}

/// A clock for animations that never jumps. When a frame takes too long (a
/// page being built on a slow phone), the animation waits for it and goes on
/// from where it was, instead of skipping ahead.
class SolarSteadyClock implements TickerProvider {
  const SolarSteadyClock(this._provider);

  final TickerProvider _provider;

  /// The most one frame can move an animation on: two frames at 60 a second.
  static Duration longestStep = const Duration(milliseconds: 34);

  @override
  Ticker createTicker(TickerCallback onTick) {
    var last = Duration.zero;
    var steady = Duration.zero;
    return _provider.createTicker((elapsed) {
      // A ticker counts from zero every time it's started.
      if (elapsed == Duration.zero || elapsed < last) {
        last = steady = Duration.zero;
      }
      final step = elapsed - last;
      last = elapsed;
      steady += step > longestStep ? longestStep : step;
      onTick(steady);
    });
  }
}
