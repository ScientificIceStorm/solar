import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:solar_v6/src/core/solar_motion.dart';
import 'package:solar_v6/src/ui/services/solar_field_photo.dart';
import 'package:solar_v6/src/ui/services/solar_scouting.dart';

/// Stands in for the phone: calls to the native side answer at once.
Future<void> testExecutable(FutureOr<void> Function() testMain) async {
  setUp(() {
    // Tests move time in big steps.
    SolarSteadyClock.longestStep = const Duration(days: 1);
    SolarScouting.instance.folder = () async => null;
    SolarFieldPhoto.loader = () async => null;
    TestWidgetsFlutterBinding.ensureInitialized();
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(
          const MethodChannel('solar/ios_companion'),
          (_) async => null,
        );
  });
  await testMain();
}
