import 'dart:math' as math;
import 'dart:ui' show lerpDouble;

import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart' show Material, MaterialPageRoute;
import 'package:flutter/rendering.dart';

import '../theme/solar_ink.dart';

/// Opens search out of whatever was tapped: [context] is the search bar or
/// button, and the page grows from there.
Future<void> openSolarSearch(BuildContext context) {
  final box = context.findRenderObject();
  final navigator = Navigator.of(context);
  final page = navigator.context.findRenderObject();
  final origin = box is RenderBox && box.hasSize
      ? SolarTapTracker.spot(
          box.localToGlobal(Offset.zero, ancestor: page) & box.size,
        )
      : null;
  return navigator.pushNamed('/search', arguments: origin);
}

/// Remembers where the last tap landed, so the page it opens can grow out of
/// whatever was tapped.
class SolarTapTracker extends StatelessWidget {
  const SolarTapTracker({required this.child, super.key});

  final Widget child;

  static Offset? _at;
  static DateTime _when = DateTime(0);

  @override
  Widget build(BuildContext context) => Listener(
    behavior: HitTestBehavior.translucent,
    onPointerUp: (event) {
      _at = event.position;
      _when = DateTime.now();
    },
    child: child,
  );

  /// Where in [rect] the finger was: the whole of a button, or a round spot
  /// under the finger on a wide row or card.
  static Rect spot(Rect rect, [Offset? at]) {
    at ??= _at;
    final side = math.min(rect.shortestSide, 56.0);
    if (at == null || rect.longestSide <= side * 1.6) {
      return Rect.fromCenter(center: rect.center, width: side, height: side);
    }
    double along(double value, double low, double high) => high - low <= side
        ? (low + high) / 2
        : value.clamp(low + side / 2, high - side / 2);
    return Rect.fromCenter(
      center: Offset(
        along(at.dx, rect.left, rect.right),
        along(at.dy, rect.top, rect.bottom),
      ),
      width: side,
      height: side,
    );
  }

  /// The button, row or card just tapped; null when nothing was (a widget or
  /// a notification opened the page).
  static Rect? take(BuildContext context) {
    final at = _at;
    _at = null;
    if (at == null ||
        DateTime.now().difference(_when) > const Duration(seconds: 1)) {
      return null;
    }
    final view = View.of(context);
    final screen = Offset.zero & (view.physicalSize / view.devicePixelRatio);
    final hit = HitTestResult();
    RendererBinding.instance.hitTestInView(hit, at, view.viewId);
    // Innermost first: the first thing listening for a finger is what was
    // tapped.
    for (final entry in hit.path) {
      final target = entry.target;
      if (target is! RenderPointerListener || !target.hasSize) continue;
      final rect = MatrixUtils.transformRect(
        target.getTransformTo(null),
        Offset.zero & target.size,
      ).intersect(screen);
      return rect.isEmpty || rect.height > screen.height * .7
          ? null
          : spot(rect, at);
    }
    return null;
  }
}

/// A page opened by a tap: out of what was tapped, or the usual slide when
/// that isn't known or motion is reduced.
PageRoute<T> solarPageRoute<T>(BuildContext context, WidgetBuilder builder) {
  final origin = MediaQuery.disableAnimationsOf(context)
      ? null
      : SolarTapTracker.take(context);
  return origin == null
      ? MaterialPageRoute<T>(builder: builder)
      : SolarUnfoldRoute<T>(builder: builder, origin: origin);
}

/// The pages open now, so a deep one can offer a way straight home.
class SolarOpenPages extends NavigatorObserver {
  SolarOpenPages._();

  static final SolarOpenPages instance = SolarOpenPages._();
  final List<Route<dynamic>> _pages = <Route<dynamic>>[];

  @override
  void didPush(Route<dynamic> route, Route<dynamic>? previousRoute) {
    if (previousRoute == null) _pages.clear();
    if (route is PageRoute) _pages.add(route);
  }

  @override
  void didPop(Route<dynamic> route, Route<dynamic>? previousRoute) =>
      _pages.remove(route);

  @override
  void didRemove(Route<dynamic> route, Route<dynamic>? previousRoute) =>
      _pages.remove(route);

  @override
  void didReplace({Route<dynamic>? newRoute, Route<dynamic>? oldRoute}) {
    final at = oldRoute == null ? -1 : _pages.indexOf(oldRoute);
    if (at >= 0) _pages.removeAt(at);
    if (newRoute is PageRoute) {
      _pages.insert(at < 0 ? _pages.length : at, newRoute);
    }
  }

  /// Two or more pages above the tabs: back alone takes a while.
  bool isDeep(Route<dynamic>? route) =>
      _pages.isNotEmpty &&
      _pages.first.settings.name == '/home' &&
      _pages.indexOf(route ?? _pages.first) >= 2;

  /// Drops the pages in between, then folds this one into the Home tab.
  void goHome(BuildContext context) {
    final navigator = Navigator.of(context);
    final size = MediaQuery.sizeOf(context);
    final bottom = MediaQuery.paddingOf(context).bottom;
    for (final page in _pages.sublist(1, math.max(1, _pages.length - 1))) {
      navigator.removeRoute(page);
    }
    final top = _pages.last;
    if (top is SolarUnfoldRoute) {
      top.origin = Rect.fromLTWH(
        24 + (size.width - 48) / 8 - 28,
        size.height - bottom - 56,
        56,
        30,
      );
    }
    navigator.pop();
  }
}

/// A page that unfolds from [origin] and folds back into it. The usual swipe
/// from the left edge still goes back.
class SolarUnfoldRoute<T> extends PageRoute<T>
    with CupertinoRouteTransitionMixin<T> {
  SolarUnfoldRoute({
    required this.builder,
    required this.origin,
    super.settings,
  });

  final WidgetBuilder builder;
  Rect origin;

  /// Pages opening over this one leave it where it is.
  @override
  bool canTransitionTo(TransitionRoute<dynamic> nextRoute) =>
      nextRoute is! SolarUnfoldRoute && super.canTransitionTo(nextRoute);

  @override
  Widget buildContent(BuildContext context) => builder(context);

  @override
  String? get title => null;

  @override
  bool get maintainState => true;

  /// The page it came from is seen around the edges until it has unfolded.
  @override
  DelegatedTransitionBuilder? get delegatedTransition => null;

  @override
  Duration get transitionDuration => const Duration(milliseconds: 420);

  @override
  Duration get reverseTransitionDuration => const Duration(milliseconds: 320);

  @override
  Widget buildTransitions(
    BuildContext context,
    Animation<double> animation,
    Animation<double> secondaryAnimation,
    Widget child,
  ) {
    final swiping = popGestureInProgress;
    return _Unfold(
      animation: swiping ? kAlwaysCompleteAnimation : animation,
      origin: origin,
      child: CupertinoRouteTransitionMixin.buildPageTransitions<T>(
        this,
        context,
        swiping ? animation : kAlwaysCompleteAnimation,
        secondaryAnimation,
        child,
      ),
    );
  }
}

class _Unfold extends StatelessWidget {
  const _Unfold({
    required this.animation,
    required this.origin,
    required this.child,
  });

  final Animation<double> animation;
  final Rect origin;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return AnimatedBuilder(
      animation: animation,
      child: RepaintBoundary(child: child),
      builder: (context, page) {
        final value = animation.value;
        final t = Curves.easeInOutCubic.transform(value);
        final size = MediaQuery.sizeOf(context);
        final center = origin.center;
        // Far enough to reach the corner furthest from the tap.
        final reach = Offset(
          math.max(center.dx, size.width - center.dx),
          math.max(center.dy, size.height - center.dy),
        ).distance;
        return ClipPath(
          key: const ValueKey<String>('unfold'),
          clipper: SolarCircleClip(
            center,
            lerpDouble(origin.shortestSide / 2, reach, t)!,
          ),
          clipBehavior: t < 1 ? Clip.antiAlias : Clip.none,
          child: Material(
            // Appears over what was tapped rather than covering it at once.
            color: Color.lerp(
              ink.chip,
              ink.bg,
              (t * 5).clamp(0, 1),
            )!.withValues(alpha: (t * 16).clamp(0, 1)),
            child: Opacity(
              opacity: Curves.easeOut.transform(((t - .04) / .3).clamp(0, 1)),
              child: page,
            ),
          ),
        );
      },
    );
  }
}

/// The part of the page that shows: a circle around what was tapped.
class SolarCircleClip extends CustomClipper<Path> {
  const SolarCircleClip(this.center, this.radius);

  final Offset center;
  final double radius;

  @override
  Path getClip(Size size) =>
      Path()..addOval(Rect.fromCircle(center: center, radius: radius));

  @override
  bool shouldReclip(SolarCircleClip old) =>
      old.center != center || old.radius != radius;
}
