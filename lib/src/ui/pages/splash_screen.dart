import 'dart:async';

import 'package:flutter/material.dart';

import '../../app/solar_app_scope.dart';
import '../../core/solar_launch.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_skeleton.dart';
import 'home_screen.dart';
import 'onboarding_screen.dart';
import 'reset_password_screen.dart';

/// The home page's outline while the app starts, then on to the right page.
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
      // Home has more to get ready, and says when.
      if (next != HomeScreen.routeName) {
        SolarLaunch.whenDrawn
            .then((_) => SolarLaunch.steady())
            .whenComplete(SolarLaunch.release);
      }
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    // Before the app's own theme exists, follow the phone's light or dark.
    final theme = widget.isBootstrapping
        ? ThemeData(brightness: MediaQuery.platformBrightnessOf(context))
        : Theme.of(context);
    return Theme(
      data: theme,
      child: Builder(
        builder: (context) => Scaffold(
          backgroundColor: SolarInk.of(context).bg,
          body: SafeArea(
            bottom: false,
            child: SingleChildScrollView(
              physics: const NeverScrollableScrollPhysics(),
              child: const SolarHomeSkeleton(),
            ),
          ),
        ),
      ),
    );
  }
}
