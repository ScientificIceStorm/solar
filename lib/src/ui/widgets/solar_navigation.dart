import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../shell/solar_shell.dart';
import '../theme/solar_ink.dart';
import 'solar_page_reveal.dart';

enum SolarNavDestination { home, rankings, search, calendar, profile, tools }

String solarRouteForDestination(SolarNavDestination destination) {
  switch (destination) {
    case SolarNavDestination.home:
      return '/home';
    case SolarNavDestination.rankings:
      return '/rankings';
    case SolarNavDestination.search:
      return '/search';
    case SolarNavDestination.calendar:
      return '/calendar';
    case SolarNavDestination.profile:
      return '/profile';
    case SolarNavDestination.tools:
      return '/tools';
  }
}

/// Go to a tab (inside the shell, with its animation) or open Search or
/// Profile on top of the current page.
void navigateToSolarDestination(
  BuildContext context,
  SolarNavDestination destination,
) {
  if (!SolarShell.tabs.contains(destination)) {
    Navigator.of(context).pushNamed(solarRouteForDestination(destination));
    return;
  }
  HapticFeedback.selectionClick();
  final shell = SolarShellScope.maybeOf(context);
  if (shell != null) {
    shell.select(destination);
    return;
  }
  // On a page pushed over the shell: go back down to it and switch tabs.
  final navigator = Navigator.of(context);
  var foundShell = false;
  navigator.popUntil((route) {
    final name = route.settings.name;
    if (name != null && _shellRouteNames.contains(name)) {
      foundShell = true;
      return true;
    }
    return route.isFirst;
  });
  if (foundShell) {
    SolarShell.pendingTab.value = destination;
  } else {
    navigator.pushNamedAndRemoveUntil(
      solarRouteForDestination(destination),
      (route) => false,
    );
  }
}

const Set<String> _shellRouteNames = <String>{
  '/home',
  '/calendar',
  '/rankings',
  '/tools',
};

/// The bottom tab bar. The selected tab's pill slides between tabs.
/// Inside the shell only the shell's own bar draws; pages that still pass a
/// bar of their own get nothing.
/// How much of the bottom of the screen the tab bar covers.
double solarNavBarHeight(BuildContext context) =>
    69 +
    math.max(8, MediaQueryData.fromView(View.of(context)).viewPadding.bottom);

class SolarBottomNavBar extends StatelessWidget {
  const SolarBottomNavBar({
    required this.current,
    required this.onSelected,
    this.shellBar = false,
    super.key,
  });

  final SolarNavDestination? current;
  final ValueChanged<SolarNavDestination> onSelected;
  final bool shellBar;

  static const List<(SolarNavDestination, String, IconData, String)> _tabs =
      <(SolarNavDestination, String, IconData, String)>[
        (SolarNavDestination.home, 'Home', Icons.home_outlined, 'nav-home'),
        (
          SolarNavDestination.calendar,
          'Events',
          Icons.calendar_today_outlined,
          'nav-calendar',
        ),
        (
          SolarNavDestination.rankings,
          'Rankings',
          Icons.emoji_events_outlined,
          'nav-rankings',
        ),
        (SolarNavDestination.tools, 'Tools', Icons.timer_outlined, 'nav-tools'),
      ];

  @override
  Widget build(BuildContext context) {
    if (!shellBar && SolarShellScope.maybeOf(context) != null) {
      return const SizedBox.shrink();
    }
    final ink = SolarInk.of(context);
    final index = _tabs.indexWhere((t) => t.$1 == current);
    final reduceMotion = MediaQuery.disableAnimationsOf(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: ink.bg,
        border: Border(top: BorderSide(color: ink.line)),
      ),
      child: SafeArea(
        top: false,
        minimum: const EdgeInsets.only(bottom: 8),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(24, 8, 24, 4),
          child: SizedBox(
            height: 56,
            child: LayoutBuilder(
              builder: (context, box) {
                final slot = box.maxWidth / _tabs.length;
                return Stack(
                  children: <Widget>[
                    AnimatedPositionedDirectional(
                      duration: reduceMotion
                          ? Duration.zero
                          : solarNavigationDuration,
                      curve: Curves.easeOutCubic,
                      start: (index < 0 ? 0 : index) * slot + (slot - 56) / 2,
                      top: index < 0 ? 11 : 4,
                      child: AnimatedOpacity(
                        duration: reduceMotion
                            ? Duration.zero
                            : const Duration(milliseconds: 180),
                        opacity: index < 0 ? 0 : 1,
                        child: Container(
                          width: 56,
                          height: 30,
                          decoration: BoxDecoration(
                            color: ink.pill,
                            borderRadius: BorderRadius.circular(15),
                          ),
                        ),
                      ),
                    ),
                    Row(
                      children: <Widget>[
                        for (final (destination, label, icon, key) in _tabs)
                          Expanded(
                            child: _BottomBarItem(
                              key: ValueKey<String>(key),
                              icon: icon,
                              label: label,
                              selected: current == destination,
                              onTap: () => onSelected(destination),
                            ),
                          ),
                      ],
                    ),
                  ],
                );
              },
            ),
          ),
        ),
      ),
    );
  }
}

class _BottomBarItem extends StatelessWidget {
  const _BottomBarItem({
    required this.icon,
    required this.label,
    required this.selected,
    required this.onTap,
    super.key,
  });

  final IconData icon;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final duration = MediaQuery.disableAnimationsOf(context)
        ? Duration.zero
        : const Duration(milliseconds: 180);
    return Semantics(
      label: label,
      selected: selected,
      button: true,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: onTap,
        child: Column(
          children: <Widget>[
            const SizedBox(height: 4),
            SizedBox(
              height: 30,
              child: Center(
                child: TweenAnimationBuilder<Color?>(
                  tween: ColorTween(end: selected ? ink.ink : ink.muted),
                  duration: duration,
                  builder: (context, color, _) =>
                      Icon(icon, size: 21, color: color),
                ),
              ),
            ),
            const SizedBox(height: 3),
            AnimatedOpacity(
              opacity: selected ? 1 : 0,
              duration: duration,
              child: AnimatedSlide(
                offset: selected ? Offset.zero : const Offset(0, -0.2),
                duration: duration,
                curve: Curves.easeOutCubic,
                child: Text(
                  label,
                  style: TextStyle(
                    color: ink.ink,
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
