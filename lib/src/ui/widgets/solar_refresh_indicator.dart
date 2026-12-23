import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../theme/solar_ink.dart';

/// Uses Flutter's refresh gesture and shows the result in a compact status pill.
class SolarRefreshIndicator extends StatefulWidget {
  const SolarRefreshIndicator({
    required this.indicatorKey,
    required this.onRefresh,
    required this.top,
    required this.child,
    super.key,
  });

  final GlobalKey<RefreshIndicatorState> indicatorKey;
  final RefreshCallback onRefresh;
  final double top;
  final Widget child;

  @override
  State<SolarRefreshIndicator> createState() => _SolarRefreshIndicatorState();
}

class _SolarRefreshIndicatorState extends State<SolarRefreshIndicator> {
  RefreshIndicatorStatus? _status;

  /// Pulled past the top. Flutter calls any drag from the top a refresh drag,
  /// scrolling down included.
  bool _pulled = false;

  bool _onScroll(ScrollNotification note) {
    if (note.depth != 0 || note.metrics.axis != Axis.vertical) return false;
    final pulled = note.metrics.pixels < note.metrics.minScrollExtent - 4;
    if (pulled != _pulled) setState(() => _pulled = pulled);
    return false;
  }

  @override
  Widget build(BuildContext context) {
    final reducedMotion = MediaQuery.disableAnimationsOf(context);
    final (String? label, IconData? icon) = switch (_status) {
      RefreshIndicatorStatus.drag when _pulled => (
        'Pull to refresh',
        Icons.south_rounded,
      ),
      RefreshIndicatorStatus.armed => (
        'Release to refresh',
        Icons.refresh_rounded,
      ),
      RefreshIndicatorStatus.snap ||
      RefreshIndicatorStatus.refresh => ('Refreshing', null),
      _ => (null, null),
    };
    final ink = SolarInk.of(context);

    return Stack(
      fit: StackFit.passthrough,
      children: [
        RefreshIndicator.noSpinner(
          key: widget.indicatorKey,
          onRefresh: widget.onRefresh,
          onStatusChange: (status) => setState(() => _status = status),
          child: NotificationListener<ScrollNotification>(
            onNotification: _onScroll,
            child: widget.child,
          ),
        ),
        Positioned(
          top: widget.top,
          left: 16,
          right: 16,
          child: IgnorePointer(
            child: Center(
              child: AnimatedSwitcher(
                duration: reducedMotion
                    ? Duration.zero
                    : const Duration(milliseconds: 180),
                reverseDuration: reducedMotion
                    ? Duration.zero
                    : const Duration(milliseconds: 140),
                switchInCurve: Curves.easeOutCubic,
                switchOutCurve: Curves.easeInCubic,
                transitionBuilder: (child, animation) => FadeTransition(
                  opacity: animation,
                  child: SlideTransition(
                    position: Tween(
                      begin: const Offset(0, -0.16),
                      end: Offset.zero,
                    ).animate(animation),
                    child: child,
                  ),
                ),
                child: label == null
                    ? const SizedBox.shrink()
                    : Semantics(
                        key: ValueKey(label),
                        liveRegion: icon == null,
                        child: DecoratedBox(
                          decoration: ShapeDecoration(
                            color: ink.raised,
                            shape: const StadiumBorder(),
                            shadows: [
                              BoxShadow(
                                color: Colors.black.withValues(
                                  alpha: ink.dark ? 0.22 : 0.10,
                                ),
                                blurRadius: 14,
                                offset: const Offset(0, 3),
                              ),
                            ],
                          ),
                          child: Padding(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 14,
                              vertical: 8,
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                if (icon != null)
                                  Icon(icon, size: 15, color: ink.muted)
                                else if (!reducedMotion)
                                  _RefreshDots(color: ink.blue),
                                if (icon != null || !reducedMotion)
                                  const SizedBox(width: 8),
                                Flexible(
                                  child: Text(
                                    label,
                                    style: TextStyle(
                                      color: ink.ink,
                                      fontSize: 12,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class _RefreshDots extends StatefulWidget {
  const _RefreshDots({required this.color});

  final Color color;

  @override
  State<_RefreshDots> createState() => _RefreshDotsState();
}

class _RefreshDotsState extends State<_RefreshDots>
    with SingleTickerProviderStateMixin {
  late final AnimationController _cycle = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1080),
  )..repeat();

  @override
  void dispose() {
    _cycle.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: _cycle,
    builder: (context, _) => SizedBox(
      width: 20,
      height: 12,
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          for (var i = 0; i < 3; i++)
            DecoratedBox(
              decoration: BoxDecoration(
                color: widget.color.withValues(
                  alpha:
                      0.62 +
                      0.38 * math.cos(2 * math.pi * (_cycle.value - i / 3)),
                ),
                shape: BoxShape.circle,
              ),
              child: const SizedBox.square(dimension: 4),
            ),
        ],
      ),
    ),
  );
}
