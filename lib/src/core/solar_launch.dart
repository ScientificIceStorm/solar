import 'dart:async';

import 'package:flutter/scheduler.dart';

/// Holds the launch screen until the app behind it is worth showing: Home has
/// its numbers, the other tabs are built, and frames come out on time.
abstract final class SolarLaunch {
  /// However slow the phone or the connection, the app shows by then.
  static const Duration longest = Duration(seconds: 6);

  static Completer<void>? _hold;
  static Completer<void>? _drawn;
  static Timer? _limit;

  static bool get holding => _hold != null;

  /// The launch screen is up. Completes when it can go.
  static Future<void> hold() {
    if (_hold case final hold?) return hold.future;
    final hold = _hold = Completer<void>();
    _drawn = Completer<void>();
    _limit = Timer(longest, release);
    return hold.future;
  }

  /// The logo has finished drawing, so heavy work can't make it stutter.
  static void logoDrawn() {
    if (_drawn?.isCompleted == false) _drawn!.complete();
  }

  static Future<void> get whenReleased => _hold?.future ?? Future<void>.value();

  static Future<void> get whenDrawn => _drawn?.future ?? Future<void>.value();

  static void release() {
    _limit?.cancel();
    final hold = _hold;
    _hold = null;
    logoDrawn();
    hold?.complete();
  }

  static Future<void> frame() {
    SchedulerBinding.instance.scheduleFrame();
    return SchedulerBinding.instance.endOfFrame;
  }

  /// Waits for five frames in a row on time, or gives up after a second.
  static Future<void> steady() async {
    final all = Stopwatch()..start();
    final last = Stopwatch()..start();
    var good = 0;
    await frame();
    last.reset();
    while (good < 5 && all.elapsedMilliseconds < 1000 && holding) {
      await frame();
      good = last.elapsedMilliseconds <= 24 ? good + 1 : 0;
      last.reset();
    }
  }
}
