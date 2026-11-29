import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../pages/calendar_screen.dart';
import '../pages/home_screen.dart';
import '../pages/rankings_screen.dart';
import '../pages/tools_screen.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_navigation.dart';

/// The four tabs live here together. Switching tabs cross-fades the pages
/// (each keeps its scroll position) and slides the bar's pill across.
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

class _SolarShellState extends State<SolarShell> {
  late SolarNavDestination _tab = widget.initialTab;
  late final Set<SolarNavDestination> _visited = <SolarNavDestination>{_tab};

  /// Tabs visited before this one, so Back returns to the previous tab
  /// (Tools -> Events -> Home) before it leaves the app.
  final List<SolarNavDestination> _history = <SolarNavDestination>[];

  @override
  void initState() {
    super.initState();
    SolarShell.pendingTab.addListener(_takePending);
  }

  @override
  void dispose() {
    SolarShell.pendingTab.removeListener(_takePending);
    super.dispose();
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
    setState(() {
      _history
        ..remove(tab)
        ..add(_tab);
      _tab = tab;
      _visited.add(tab);
    });
  }

  void _back() {
    if (_history.isEmpty) {
      return;
    }
    HapticFeedback.selectionClick();
    setState(() => _tab = _history.removeLast());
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
            children: <Widget>[
              for (final tab in SolarShell.tabs)
                if (_visited.contains(tab))
                  _TabLayer(
                    key: ValueKey<SolarNavDestination>(tab),
                    active: tab == _tab,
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

/// One tab page. The fade and slide always run (they must not be paused, or
/// a tab that is leaving stays painted over the one arriving); only the page
/// inside is paused while hidden, and once faded out it stops painting.
class _TabLayer extends StatefulWidget {
  const _TabLayer({required this.active, required this.child, super.key});

  final bool active;
  final Widget child;

  @override
  State<_TabLayer> createState() => _TabLayerState();
}

class _TabLayerState extends State<_TabLayer> {
  late bool _faded = !widget.active;

  @override
  void didUpdateWidget(_TabLayer oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.active && _faded) {
      setState(() => _faded = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final active = widget.active;
    return Offstage(
      offstage: !active && _faded,
      child: IgnorePointer(
        ignoring: !active,
        child: AnimatedOpacity(
          opacity: active ? 1 : 0,
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOutCubic,
          onEnd: () {
            if (!widget.active && mounted) {
              setState(() => _faded = true);
            }
          },
          child: AnimatedSlide(
            offset: active ? Offset.zero : const Offset(0, 0.015),
            duration: const Duration(milliseconds: 260),
            curve: Curves.easeOutCubic,
            child: TickerMode(
              enabled: active,
              child: ExcludeSemantics(excluding: !active, child: widget.child),
            ),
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
