import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:solar_v6/src/ui/services/solar_scouting.dart';
import 'package:solar_v6/src/ui/services/solar_sounds.dart';

/// Stands in for the phone: calls to the native side answer at once, and the
/// timer's sounds stay quiet.
Future<void> testExecutable(FutureOr<void> Function() testMain) async {
  setUp(() {
    SolarSounds.debugOnPlay = (_) {};
    SolarScouting.instance.folder = () async => null;
    TestWidgetsFlutterBinding.ensureInitialized();
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(
          const MethodChannel('solar/ios_companion'),
          (_) async => null,
        );
  });
  await testMain();
}
