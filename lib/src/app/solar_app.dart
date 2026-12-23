import 'dart:async';

import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../models/robot_events_models.dart';
import '../ui/models/app_account.dart';
import '../ui/pages/event_awards_screen.dart';
import '../ui/pages/event_division_screen.dart';
import '../ui/pages/calendar_screen.dart';
import '../ui/pages/event_details_screen.dart';
import '../ui/pages/event_schedule_screen.dart';
import '../ui/pages/event_skills_screen.dart';
import '../ui/pages/home_screen.dart';
import '../ui/pages/event_team_screen.dart';
import '../ui/pages/match_details_screen.dart';
import '../ui/pages/onboarding_screen.dart';
import '../ui/pages/profile_screen.dart';
import '../ui/pages/rankings_screen.dart';
import '../ui/pages/reset_password_screen.dart';
import '../ui/pages/search_screen.dart';
import '../ui/pages/sign_in_screen.dart';
import '../ui/pages/sign_up_screen.dart';
import '../ui/pages/splash_screen.dart';
import '../ui/pages/notifications_screen.dart';
import '../ui/shell/solar_shell.dart';
import '../ui/widgets/solar_navigation.dart';
import '../ui/widgets/solar_page_reveal.dart';
import '../ui/widgets/solar_search_route.dart';
import '../ui/pages/verification_screen.dart';
import '../ui/pages/team_profile_screen.dart';
import '../ui/pages/tools_screen.dart';
import 'app_session_controller.dart';
import 'solar_app_scope.dart';

class SolarApp extends StatefulWidget {
  const SolarApp({super.key, this.controller});

  final AppSessionController? controller;

  @override
  State<SolarApp> createState() => _SolarAppState();
}

class _SolarAppState extends State<SolarApp> with WidgetsBindingObserver {
  static const MethodChannel _iosCompanionChannel = MethodChannel(
    'solar/ios_companion',
  );

  late Future<AppSessionController> _controllerFuture;
  final GlobalKey<NavigatorState> _navigatorKey = GlobalKey<NavigatorState>();
  AppSessionController? _ownedController;
  bool _didAttachCompanionRouteHandler = false;
  bool _isHandlingCompanionRoute = false;
  String? _pendingCompanionRoute;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _controllerFuture = _loadController();
  }

  Future<AppSessionController> _loadController() async {
    if (widget.controller != null) {
      return widget.controller!;
    }

    final controller = await AppSessionController.bootstrap();
    _ownedController = controller;
    return controller;
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    if (_didAttachCompanionRouteHandler) {
      _iosCompanionChannel.setMethodCallHandler(null);
    }
    _ownedController?.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      unawaited((_ownedController ?? widget.controller)?.refreshInBackground());
    }
  }

  @override
  Widget build(BuildContext context) {
    const surface = Color(0xFFFFFFFF);
    const primary = Color(0xFF111827);
    const textPrimary = Color(0xFF111827);
    const accent = Color(0xFF2F5FD8);

    final colorScheme = ColorScheme.fromSeed(
      seedColor: primary,
      brightness: Brightness.light,
      surface: surface,
      primary: primary,
    );

    if (widget.controller != null) {
      return _buildApp(
        controller: widget.controller!,
        colorScheme: colorScheme,
        surface: surface,
        textPrimary: textPrimary,
        accent: accent,
      );
    }

    return FutureBuilder<AppSessionController>(
      future: _controllerFuture,
      builder: (context, snapshot) {
        if (snapshot.hasError) {
          return MaterialApp(
            debugShowCheckedModeBanner: false,
            home: _BootstrapErrorScreen(
              onRetry: () {
                setState(() {
                  _ownedController?.dispose();
                  _ownedController = null;
                  _controllerFuture = _loadController();
                });
              },
            ),
          );
        }

        if (!snapshot.hasData) {
          return MaterialApp(
            debugShowCheckedModeBanner: false,
            home: const SplashScreen(isBootstrapping: true),
          );
        }

        return _buildApp(
          controller: snapshot.data!,
          colorScheme: colorScheme,
          surface: surface,
          textPrimary: textPrimary,
          accent: accent,
        );
      },
    );
  }

  Widget _buildApp({
    required AppSessionController controller,
    required ColorScheme colorScheme,
    required Color surface,
    required Color textPrimary,
    required Color accent,
  }) {
    _attachCompanionRouteHandler(controller);
    if (_pendingCompanionRoute != null && !_isHandlingCompanionRoute) {
      final queuedRoute = _pendingCompanionRoute!;
      _pendingCompanionRoute = null;
      unawaited(
        _openCompanionRoute(controller: controller, route: queuedRoute),
      );
    }

    return SolarAppScope(
      controller: controller,
      child: AnimatedBuilder(
        animation: controller,
        builder: (context, _) {
          return MaterialApp(
            title: 'SolarScout',
            debugShowCheckedModeBanner: false,
            navigatorKey: _navigatorKey,
            navigatorObservers: <NavigatorObserver>[SolarOpenPages.instance],
            builder: (context, child) =>
                SolarTapTracker(child: child ?? const SizedBox.shrink()),
            themeMode: _themeModeForPreference(controller.themeModePreference),
            theme: _buildTheme(
              colorScheme: colorScheme,
              surface: surface,
              textPrimary: textPrimary,
              accent: accent,
              dark: false,
            ),
            darkTheme: _buildTheme(
              colorScheme: ColorScheme.fromSeed(
                seedColor: const Color(0xFF8AABFF),
                brightness: Brightness.dark,
                surface: const Color(0xFF0F1217),
                primary: const Color(0xFFEEF0F4),
              ),
              surface: const Color(0xFF0F1217),
              textPrimary: const Color(0xFFEEF0F4),
              accent: const Color(0xFF8AABFF),
              dark: true,
            ),
            home: const SplashScreen(),
            onGenerateRoute: (settings) {
              final builder = switch (settings.name) {
                SplashScreen.routeName => (_) => const SplashScreen(),
                OnboardingScreen.routeName => (_) => const OnboardingScreen(),
                SignInScreen.routeName => (_) => const SignInScreen(),
                SignUpScreen.routeName => (_) => const SignUpScreen(),
                VerificationScreen.routeName => (_) {
                  final details = settings.arguments is VerificationDetails
                      ? settings.arguments! as VerificationDetails
                      : VerificationDetails.signUp(email: '');
                  return VerificationScreen(details: details);
                },
                ResetPasswordScreen.routeName =>
                  (_) => const ResetPasswordScreen(),
                HomeScreen.routeName => (_) => const SolarShell(),
                CalendarScreen.routeName => (_) => const SolarShell(
                  initialTab: SolarNavDestination.calendar,
                ),
                ProfileScreen.routeName => (_) => const ProfileScreen(),
                SearchScreen.routeName => (_) {
                  final args = settings.arguments;
                  if (args is! SearchScreenArgs) {
                    return const SearchScreen();
                  }
                  return SearchScreen(args: args);
                },
                TeamProfileScreen.routeName => (_) {
                  final team = settings.arguments;
                  if (team is! TeamSummary) {
                    return const HomeScreen();
                  }
                  return TeamProfileScreen(team: team);
                },
                RankingsScreen.routeName => (_) => const SolarShell(
                  initialTab: SolarNavDestination.rankings,
                ),
                ToolsScreen.routeName => (_) => const SolarShell(
                  initialTab: SolarNavDestination.tools,
                ),
                NotificationsScreen.routeName =>
                  (_) => const NotificationsScreen(),
                '/settings' => (_) => const ProfileScreen(),
                EventDetailsScreen.routeName => (_) {
                  final event = settings.arguments;
                  if (event is! EventSummary) {
                    return const HomeScreen();
                  }
                  return EventDetailsScreen(event: event);
                },
                EventScheduleScreen.routeName => (_) {
                  final event = settings.arguments;
                  if (event is! EventSummary) {
                    return const HomeScreen();
                  }
                  return EventScheduleScreen(event: event);
                },
                EventTeamScreen.routeName => (_) {
                  final args = settings.arguments;
                  if (args is! EventTeamScreenArgs) {
                    return const HomeScreen();
                  }
                  return EventTeamScreen(args: args);
                },
                MatchDetailsScreen.routeName => (_) {
                  final args = settings.arguments;
                  if (args is! MatchDetailsScreenArgs) {
                    return const HomeScreen();
                  }
                  return MatchDetailsScreen(args: args);
                },
                EventSkillsScreen.routeName => (_) {
                  final event = settings.arguments;
                  if (event is! EventSummary) {
                    return const HomeScreen();
                  }
                  return EventSkillsScreen(event: event);
                },
                EventAwardsScreen.routeName => (_) {
                  final event = settings.arguments;
                  if (event is! EventSummary) {
                    return const HomeScreen();
                  }
                  return EventAwardsScreen(event: event);
                },
                EventDivisionScreen.routeName => (_) {
                  final args = settings.arguments;
                  if (args is! EventDivisionScreenArgs) {
                    return const HomeScreen();
                  }
                  return EventDivisionScreen(args: args);
                },
                _ => null,
              };

              if (builder == null) {
                return null;
              }

              return _buildPageRoute<void>(
                settings: settings,
                builder: builder,
                context: _navigatorKey.currentContext ?? context,
              );
            },
          );
        },
      ),
    );
  }

  void _attachCompanionRouteHandler(AppSessionController controller) {
    if (_didAttachCompanionRouteHandler) {
      return;
    }

    _didAttachCompanionRouteHandler = true;
    _iosCompanionChannel.setMethodCallHandler((call) async {
      if (call.method != 'openCompanionRoute') {
        return;
      }
      final route = _companionRouteFromArguments(call.arguments);
      if (route == null) {
        return;
      }
      await _openCompanionRoute(controller: controller, route: route);
    });

    unawaited(_consumePendingCompanionRoute(controller));
  }

  Future<void> _consumePendingCompanionRoute(
    AppSessionController controller,
  ) async {
    try {
      final route = await _iosCompanionChannel.invokeMethod<String>(
        'consumePendingCompanionRoute',
      );
      if (route == null || route.trim().isEmpty) {
        return;
      }
      await _openCompanionRoute(controller: controller, route: route);
    } on MissingPluginException {
      // Companion deep links are iOS-only.
    } on PlatformException {
      // Ignore route delivery issues to keep startup resilient.
    }
  }

  String? _companionRouteFromArguments(Object? arguments) {
    if (arguments is String) {
      return arguments;
    }
    if (arguments is Map) {
      final raw = arguments['route'] ?? arguments['action'];
      if (raw is String) {
        return raw;
      }
    }
    return null;
  }

  Future<void> _openCompanionRoute({
    required AppSessionController controller,
    required String route,
  }) async {
    if (_isHandlingCompanionRoute) {
      return;
    }

    _isHandlingCompanionRoute = true;
    try {
      await controller.refreshTeamStats();
      final snapshot = await controller.fetchNotificationCenterSnapshot();
      final navigator = _navigatorKey.currentState;
      if (navigator == null) {
        _pendingCompanionRoute = route;
        return;
      }

      final normalizedRoute = route.trim().toLowerCase();
      MatchSummary? targetMatch;
      EventSummary? targetEvent;

      if (normalizedRoute.contains('recent')) {
        final recent = snapshot.recentResults.isEmpty
            ? null
            : snapshot.recentResults.first;
        targetMatch = recent?.match;
        targetEvent = recent?.event;
      } else {
        targetMatch = snapshot.upcomingMatch;
        targetEvent = snapshot.upcomingEvent;
      }

      targetMatch ??= snapshot.recentResults.isEmpty
          ? null
          : snapshot.recentResults.first.match;
      targetEvent ??= snapshot.recentResults.isEmpty
          ? null
          : snapshot.recentResults.first.event;

      if (targetMatch == null) {
        await navigator.pushNamed(HomeScreen.routeName);
        return;
      }

      await navigator.pushNamed(
        MatchDetailsScreen.routeName,
        arguments: MatchDetailsScreenArgs(
          match: targetMatch,
          event: targetEvent,
          highlightTeamNumber: controller.currentAccount?.team.number,
        ),
      );
    } finally {
      _isHandlingCompanionRoute = false;
    }
  }
}

ThemeMode _themeModeForPreference(AppThemeModePreference preference) {
  switch (preference) {
    case AppThemeModePreference.system:
      return ThemeMode.system;
    case AppThemeModePreference.light:
      return ThemeMode.light;
    case AppThemeModePreference.dark:
      return ThemeMode.dark;
  }
}

const Set<String> _tabRouteNames = <String>{
  HomeScreen.routeName,
  RankingsScreen.routeName,
  CalendarScreen.routeName,
  ToolsScreen.routeName,
};

PageRoute<T> _buildPageRoute<T>({
  required RouteSettings settings,
  required WidgetBuilder builder,
  required BuildContext context,
}) {
  final routeName = settings.name;
  final entersTabs = routeName != null && _tabRouteNames.contains(routeName);
  final reduceMotion = MediaQuery.maybeOf(context)?.disableAnimations ?? false;

  final given = settings.arguments;
  final origin = entersTabs || reduceMotion
      ? null
      : given is Rect
      ? given
      : SolarTapTracker.take(context);
  if (origin != null) {
    return SolarUnfoldRoute<T>(
      settings: settings,
      builder: builder,
      origin: origin,
    );
  }

  // Keep the native interactive back swipe on iOS.
  if (!entersTabs &&
      !reduceMotion &&
      Theme.of(context).platform == TargetPlatform.iOS) {
    return CupertinoPageRoute<T>(builder: builder, settings: settings);
  }

  return PageRouteBuilder<T>(
    settings: settings,
    pageBuilder: (context, animation, secondaryAnimation) => builder(context),
    transitionDuration: reduceMotion ? Duration.zero : solarNavigationDuration,
    reverseTransitionDuration: reduceMotion
        ? Duration.zero
        : solarNavigationReverseDuration,
    transitionsBuilder: (context, animation, secondaryAnimation, child) {
      if (reduceMotion) return child;
      if (entersTabs) {
        return FadeTransition(
          opacity: animation.drive(CurveTween(curve: Curves.easeOutCubic)),
          child: child,
        );
      }
      return SolarPageReveal(animation: animation, child: child);
    },
  );
}

/// Bundled with the app (assets/fonts), so nothing is fetched to draw text.
const String _fontFamily = 'Manrope';

ThemeData _buildTheme({
  required ColorScheme colorScheme,
  required Color surface,
  required Color textPrimary,
  required Color accent,
  required bool dark,
}) {
  // One family everywhere (Manrope, as on skyloft.tech); titles are medium
  // weight with tight tracking rather than heavy.
  final baseTextTheme = ThemeData(
    brightness: dark ? Brightness.dark : Brightness.light,
    fontFamily: _fontFamily,
  ).textTheme.apply(bodyColor: textPrimary, displayColor: textPrimary);
  const displayFamily = _fontFamily;
  const titleWeight = FontWeight.w500;
  final line = dark ? const Color(0xFF252A33) : const Color(0xFFECEEF2);

  return ThemeData(
    fontFamily: _fontFamily,
    colorScheme: colorScheme,
    scaffoldBackgroundColor: surface,
    canvasColor: surface,
    dividerColor: line,
    splashFactory: InkSparkle.splashFactory,
    pageTransitionsTheme: const PageTransitionsTheme(
      builders: <TargetPlatform, PageTransitionsBuilder>{
        TargetPlatform.android: CupertinoPageTransitionsBuilder(),
        TargetPlatform.iOS: CupertinoPageTransitionsBuilder(),
        TargetPlatform.macOS: CupertinoPageTransitionsBuilder(),
        TargetPlatform.windows: CupertinoPageTransitionsBuilder(),
        TargetPlatform.linux: CupertinoPageTransitionsBuilder(),
        TargetPlatform.fuchsia: CupertinoPageTransitionsBuilder(),
      },
    ),
    textTheme: baseTextTheme.copyWith(
      headlineMedium: baseTextTheme.headlineMedium?.copyWith(
        fontFamily: displayFamily,
        fontSize: 34,
        fontWeight: titleWeight,
        height: 1.15,
        letterSpacing: -1.2,
      ),
      headlineSmall: baseTextTheme.headlineSmall?.copyWith(
        fontFamily: displayFamily,
        fontSize: 28,
        fontWeight: titleWeight,
        letterSpacing: -0.9,
      ),
      titleLarge: baseTextTheme.titleLarge?.copyWith(
        fontFamily: displayFamily,
        fontSize: 30,
        fontWeight: titleWeight,
        letterSpacing: -0.9,
      ),
      titleMedium: baseTextTheme.titleMedium?.copyWith(
        fontFamily: displayFamily,
        fontSize: 22,
        fontWeight: FontWeight.w500,
        letterSpacing: -0.44,
      ),
      bodyLarge: baseTextTheme.bodyLarge?.copyWith(
        fontSize: 16,
        fontWeight: FontWeight.w500,
        height: 1.5,
      ),
      bodyMedium: baseTextTheme.bodyMedium?.copyWith(
        fontSize: 14,
        fontWeight: FontWeight.w500,
        height: 1.5,
      ),
    ),
    useMaterial3: true,
    appBarTheme: const AppBarTheme(
      backgroundColor: Colors.transparent,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
    ),
    inputDecorationTheme: InputDecorationTheme(
      // Bare by default: no box, no outline. Fields that want a soft fill
      // (search, notes) set their own.
      filled: false,
      hintStyle: TextStyle(
        color: textPrimary.withValues(alpha: 0.45),
        fontSize: 15,
      ),
      contentPadding: const EdgeInsets.symmetric(vertical: 12),
      border: InputBorder.none,
    ),
  );
}

class _BootstrapErrorScreen extends StatelessWidget {
  const _BootstrapErrorScreen({required this.onRetry});

  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(28),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              const Icon(
                Icons.error_outline_rounded,
                size: 42,
                color: Color(0xFF16182C),
              ),
              const SizedBox(height: 16),
              const Text(
                "SolarScout didn't open properly",
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 22,
                  fontWeight: FontWeight.w700,
                  color: Color(0xFF16182C),
                ),
              ),
              const SizedBox(height: 10),
              const Text(
                'Try again. If it keeps happening, restart your phone.',
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 15,
                  height: 1.5,
                  color: Color(0xFF5E647A),
                ),
              ),
              const SizedBox(height: 22),
              FilledButton(onPressed: onRetry, child: const Text('Try again')),
            ],
          ),
        ),
      ),
    );
  }
}
