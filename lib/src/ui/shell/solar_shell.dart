import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../app/app_session_controller.dart';
import '../../app/solar_app_scope.dart';
import '../../core/solar_launch.dart';
import '../../core/solar_motion.dart';
import '../pages/calendar_screen.dart';
import '../pages/home_screen.dart';
import '../pages/rankings_screen.dart';
import '../pages/tools_screen.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_navigation.dart';
import '../widgets/solar_page_reveal.dart';

/// Switches tabs in place so each page keeps its scroll position.
class SolarShell extends StatefulWidget {
  const SolarShell({this.initialTab = SolarNavDestination.home, super.key});

  final SolarNavDestination initialTab;

  static const List<SolarNavDestination> tabs = <SolarNavDestination>[
    SolarNavDestination.home,
    SolarNavDestination.calendar,
    SolarNavDestination.rankings,
    SolarNavDestination.tools,
  ];

  /// Lets pages outside the shell (a pushed event page, say) pick the tab
  /// the shell should show when they pop back to it.
  static final ValueNotifier<SolarNavDestination?> pendingTab =
      ValueNotifier<SolarNavDestination?>(null);

  @override
  State<SolarShell> createState() => _SolarShellState();
}

class _SolarShellState extends State<SolarShell>
    with SingleTickerProviderStateMixin {
  late SolarNavDestination _tab = widget.initialTab;
  late final Set<SolarNavDestination> _visited = <SolarNavDestination>{_tab};
  late final AnimationController _transition = AnimationController(
    vsync: SolarSteadyClock(this),
    duration: solarNavigationDuration,
    value: 1,
  )..addStatusListener(_onTransitionStatus);
  SolarNavDestination? _leaving;
  bool _fromEnd = true;

  /// Tabs visited before this one, so Back returns to the previous tab
  /// (Tools -> Events -> Home) before it leaves the app.
  final List<SolarNavDestination> _history = <SolarNavDestination>[];

  @override
  void initState() {
    super.initState();
    SolarMotion.follow(this, _transition);
    SolarShell.pendingTab.addListener(_takePending);
  }

  @override
  void dispose() {
    SolarShell.pendingTab.removeListener(_takePending);
    _transition.dispose();
    SolarMotion.stop(this);
    super.dispose();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_warmed || !SolarLaunch.holding) return;
    _warmed = true;
    unawaited(_warmUp(SolarAppScope.of(context)));
  }

  bool _warmed = false;

  /// Behind the launch screen: wait for Home's numbers, then build the other
  /// tabs, so opening one for the first time is as quick as the second.
  Future<void> _warmUp(AppSessionController controller) async {
    await _homeReady(controller);
    await SolarLaunch.whenDrawn;
    for (final tab in SolarShell.tabs) {
      if (!mounted || !SolarLaunch.holding) break;
      if (_visited.contains(tab)) continue;
      setState(() => _visited.add(tab));
      await SolarLaunch.frame();
    }
    if (mounted) await SolarLaunch.steady();
    SolarLaunch.release();
  }

  Future<void> _homeReady(AppSessionController controller) async {
    bool ready() =>
        (controller.teamStats?.allEvents.isNotEmpty ?? false) ||
        !controller.isRefreshingTeamStats;
    // The first load starts just after launch.
    await SolarLaunch.frame();
    if (ready()) return;
    final done = Completer<void>();
    void check() {
      if (ready() && !done.isCompleted) done.complete();
    }

    controller.addListener(check);
    await Future.any(<Future<void>>[done.future, SolarLaunch.whenReleased]);
    controller.removeListener(check);
  }

  void _takePending() {
    final next = SolarShell.pendingTab.value;
    if (next != null) {
      SolarShell.pendingTab.value = null;
      select(next);
    }
  }

  void select(SolarNavDestination tab) {
    if (!SolarShell.tabs.contains(tab) || tab == _tab) {
      return;
    }
    _history
      ..remove(tab)
      ..add(_tab);
    _showTab(tab);
  }

  void _back() {
    if (_history.isEmpty) {
      return;
    }
    HapticFeedback.selectionClick();
    _showTab(_history.removeLast());
  }

  void _showTab(SolarNavDestination next) {
    final animate = !MediaQuery.disableAnimationsOf(context);
    setState(() {
      _leaving = animate ? _tab : null;
      _fromEnd = SolarShell.tabs.indexOf(next) > SolarShell.tabs.indexOf(_tab);
      _tab = next;
      _visited.add(next);
    });
    if (animate) {
      _transition.forward(from: 0);
    } else {
      _transition.value = 1;
    }
  }

  void _onTransitionStatus(AnimationStatus status) {
    if (status == AnimationStatus.completed && _leaving != null) {
      setState(() => _leaving = null);
    }
  }

  Widget _page(SolarNavDestination tab) => switch (tab) {
    SolarNavDestination.calendar => const CalendarScreen(),
    SolarNavDestination.rankings => const RankingsScreen(),
    SolarNavDestination.tools => const ToolsScreen(),
    _ => const HomeScreen(),
  };

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return SolarShellScope(
      state: this,
      current: _tab,
      child: PopScope(
        canPop: _history.isEmpty,
        onPopInvokedWithResult: (didPop, _) {
          if (!didPop) {
            _back();
          }
        },
        child: Scaffold(
          backgroundColor: ink.bg,
          extendBody: true,
          body: Stack(
            fit: StackFit.expand,
            children: <Widget>[
              for (final tab in [
                ..._visited.where((tab) => tab != _tab && tab != _leaving),
                ?_leaving,
                _tab,
              ])
                _TabLayer(
                  key: ValueKey<SolarNavDestination>(tab),
                  active: tab == _tab,
                  visible: tab == _tab || tab == _leaving,
                  animation: tab == _tab
                      ? _transition
                      : kAlwaysCompleteAnimation,
                  fromEnd: _fromEnd,
                  child: _page(tab),
                ),
            ],
          ),
          bottomNavigationBar: SolarBottomNavBar(
            current: _tab,
            shellBar: true,
            onSelected: (destination) {
              if (SolarShell.tabs.contains(destination)) {
                HapticFeedback.selectionClick();
                select(destination);
              } else {
                navigateToSolarDestination(context, destination);
              }
            },
          ),
        ),
      ),
    );
  }
}

/// Only the selected page paints after the transition. Hidden pages stay mounted.
class _TabLayer extends StatelessWidget {
  const _TabLayer({
    required this.active,
    required this.visible,
    required this.animation,
    required this.fromEnd,
    required this.child,
    super.key,
  });

  final bool active;
  final bool visible;
  final Animation<double> animation;
  final bool fromEnd;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Offstage(
      offstage: !visible,
      child: IgnorePointer(
        ignoring: !active,
        child: ExcludeSemantics(
          excluding: !active,
          child: SolarPageReveal(
            animation: animation,
            fromEnd: fromEnd,
            child: TickerMode(enabled: active, child: child),
          ),
        ),
      ),
    );
  }
}

class SolarShellScope extends InheritedWidget {
  const SolarShellScope({
    required this.state,
    required this.current,
    required super.child,
    super.key,
  });

  final State<SolarShell> state;
  final SolarNavDestination current;

  void select(SolarNavDestination tab) =>
      (state as _SolarShellState).select(tab);

  static SolarShellScope? maybeOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<SolarShellScope>();

  @override
  bool updateShouldNotify(SolarShellScope oldWidget) =>
      current != oldWidget.current;
}
