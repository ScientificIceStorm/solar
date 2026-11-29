import 'package:flutter_test/flutter_test.dart';
import 'package:solar_v6/src/core/solar_competition_scope.dart';

void main() {
  test('V5 program matcher excludes AI and VEX U labels', () {
    expect(isSolarPrimaryProgramText('VEX V5 Robotics Competition'), isTrue);
    expect(isSolarPrimaryProgramText('V5RC'), isTrue);
    expect(isSolarPrimaryProgramText('VRC 2023-2024: Over Under'), isTrue);

    expect(isSolarPrimaryProgramText('VEX AI Robotics Competition'), isFalse);
    expect(isSolarPrimaryProgramText('VEX U Robotics Competition'), isFalse);
    expect(isSolarPrimaryProgramText('VEX IQ Robotics Competition'), isFalse);
  });

  test('Override is the current season, ahead of older and newer seasons', () {
    expect(
      compareSolarSeasonPriority(
        leftName: 'VEX V5 Robotics Competition 2026-2027: Override',
        leftId: 205,
        rightName: 'VEX V5 Robotics Competition 2025-2026: Push Back',
        rightId: 197,
      ),
      lessThan(0),
    );
    expect(
      compareSolarSeasonPriority(
        leftName: 'VEX V5 Robotics Competition 2026-2027: Override',
        leftId: 205,
        rightName: 'VEX V5 Robotics Competition 2027-2028: New Game',
        rightId: 212,
      ),
      lessThan(0),
    );
  });
}
