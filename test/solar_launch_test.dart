import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:solar_v6/src/core/solar_launch.dart';
import 'package:solar_v6/src/ui/widgets/solar_startup_animation.dart';

void main() {
  tearDown(SolarLaunch.release);

  testWidgets('the launch screen waits for the app, then clears', (
    tester,
  ) async {
    await tester.pumpWidget(
      const SolarStartupAnimation(child: SizedBox.expand()),
    );
    await tester.pump(const Duration(seconds: 2));
    await tester.pump(const Duration(seconds: 1));
    expect(find.byType(SolarOrbitMark), findsOneWidget);
    SolarLaunch.release();
    await tester.pump();
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));
    await tester.pump();
    expect(find.byType(SolarOrbitMark), findsNothing);
  });

  testWidgets('it never waits longer than its limit', (tester) async {
    await tester.pumpWidget(
      const SolarStartupAnimation(child: SizedBox.expand()),
    );
    await tester.pump(const Duration(seconds: 2));
    await tester.pump(SolarLaunch.longest);
    await tester.pump(const Duration(seconds: 1));
    await tester.pump(const Duration(seconds: 1));
    expect(find.byType(SolarOrbitMark), findsNothing);
  });
}
