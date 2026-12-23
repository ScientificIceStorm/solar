import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:solar_v6/src/core/solar_motion.dart';

void main() {
  testWidgets('a slow frame holds an animation instead of skipping it', (
    tester,
  ) async {
    SolarSteadyClock.longestStep = const Duration(milliseconds: 34);
    final controller = AnimationController(
      vsync: SolarSteadyClock(tester),
      duration: const Duration(milliseconds: 340),
    );
    addTearDown(controller.dispose);
    for (var run = 0; run < 2; run++) {
      controller.forward(from: 0);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 16));
      final before = controller.value;
      await tester.pump(const Duration(milliseconds: 250));
      expect(controller.value - before, closeTo(.1, .001));
      await tester.pumpAndSettle();
      expect(controller.value, 1);
    }
  });

  testWidgets('work waits for the page to land, once', (tester) async {
    await tester.pumpWidget(const SizedBox());
    final page = Object();
    final data = Object();
    final done = <int>[];
    SolarMotion.whenStill(data, () => done.add(0));
    expect(done, <int>[0]);
    SolarMotion.start(page);
    SolarMotion.whenStill(data, () => done.add(1));
    SolarMotion.whenStill(data, () => done.add(2));
    await tester.pump();
    expect(done, <int>[0]);
    SolarMotion.stop(page);
    await tester.pump();
    expect(done, <int>[0, 2]);
  });
}
