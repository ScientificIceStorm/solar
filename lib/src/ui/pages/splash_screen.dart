import 'dart:async';

import 'package:flutter/material.dart';

import '../../app/solar_app_scope.dart';
import '../theme/solar_ink.dart';
import 'home_screen.dart';
import 'onboarding_screen.dart';
import 'reset_password_screen.dart';

/// A quiet mark while the app starts, then on to the right first page.
class SplashScreen extends StatefulWidget {
  const SplashScreen({super.key, this.isBootstrapping = false});

  static const routeName = '/';

  final bool isBootstrapping;

  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen> {
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    if (widget.isBootstrapping) {
      return;
    }
    _timer = Timer(Duration.zero, () {
      if (!mounted) return;
      final controller = SolarAppScope.of(context);
      final next = controller.isPasswordRecoveryActive
          ? ResetPasswordScreen.routeName
          : controller.isSignedIn
          ? HomeScreen.routeName
          : OnboardingScreen.routeName;
      Navigator.of(context).pushReplacementNamed(next);
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final brightness = MediaQuery.platformBrightnessOf(context);
    final ink = brightness == Brightness.dark
        ? SolarInk.darkInk
        : SolarInk.light;
    return Scaffold(
      backgroundColor: ink.bg,
      body: Center(
        child: Container(
          width: 72,
          height: 72,
          decoration: BoxDecoration(color: ink.chip, shape: BoxShape.circle),
          child: Icon(Icons.wb_sunny_outlined, color: ink.ink, size: 32),
        ),
      ),
    );
  }
}
