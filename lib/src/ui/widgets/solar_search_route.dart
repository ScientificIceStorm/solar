import 'dart:math' as math;

import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart' show MaterialPageRoute;
import 'package:flutter/rendering.dart';

import '../../core/solar_motion.dart';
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
  Duration get transitionDuration => const Duration(milliseconds: 440);

  @override
  Duration get reverseTransitionDuration => const Duration(milliseconds: 340);

  @override
  AnimationController createAnimationController() {
    final controller = AnimationController(
      duration: transitionDuration,
      reverseDuration: reverseTransitionDuration,
      debugLabel: debugLabel,
      vsync: SolarSteadyClock(navigator!),
    );
    SolarMotion.follow(this, controller);
    return controller;
  }

  @override
  void dispose() {
    SolarMotion.stop(this);
    super.dispose();
  }

  /// This page is being pulled off by a finger, or finishing that move. The
  /// navigator only knows that some page is, so a page closing by its button
  /// would switch to sliding halfway.
  bool _swiping = false;

  @override
  Widget buildTransitions(
    BuildContext context,
    Animation<double> animation,
    Animation<double> secondaryAnimation,
    Widget child,
  ) {
    _swiping = popGestureInProgress && (_swiping || isCurrent);
    return _Unfold(
      animation: animation,
      origin: origin,
      sliding: _swiping,
      child: CupertinoRouteTransitionMixin.buildPageTransitions<T>(
        this,
        context,
        // The page is moved here; this only adds the edge swipe.
        kAlwaysCompleteAnimation,
        secondaryAnimation,
        child,
      ),
    );
  }
}

/// Draws the page as a growing circle, or beside the finger pulling it off.
/// Only clips and moves: no see-through layers, which slow phones are bad at.
class _Unfold extends StatefulWidget {
  const _Unfold({
    required this.animation,
    required this.origin,
    required this.sliding,
    required this.child,
  });

  final Animation<double> animation;
  final Rect origin;
  final bool sliding;
  final Widget child;

  @override
  State<_Unfold> createState() => _UnfoldState();
}

class _UnfoldState extends State<_Unfold> {
  /// The keyboard as it was before the page closed or another opened over it.
  /// It drops meanwhile; following it would lay the page out again on every
  /// frame.
  EdgeInsets? _insets;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final media = MediaQuery.of(context);
    final size = media.size;
    final leaving =
        widget.animation.status == AnimationStatus.reverse ||
        !(ModalRoute.isCurrentOf(context) ?? true);
    if (!leaving || _insets == null) _insets = media.viewInsets;
    final center = widget.origin.center;
    // Far enough to reach the corner furthest from the tap.
    final reach = Offset(
      math.max(center.dx, size.width - center.dx),
      math.max(center.dy, size.height - center.dy),
    ).distance;
    final fromLeft = Directionality.of(context) == TextDirection.ltr;
    return AnimatedBuilder(
      animation: widget.animation,
      child: MediaQuery(
        data: media.copyWith(viewInsets: _insets),
        child: RepaintBoundary(child: widget.child),
      ),
      builder: (context, page) {
        final value = widget.animation.value;
        final sliding = widget.sliding;
        final t = sliding ? 1.0 : Curves.easeInOut.transform(value);
        final away = sliding ? (1 - value) * size.width : 0.0;
        // The page's colour first, its content coming through as it grows.
        final veil = (1 - t / .35).clamp(0.0, 1.0);
        return Transform.translate(
          offset: Offset(fromLeft ? away : -away, 0),
          child: DecoratedBox(
            decoration: BoxDecoration(
              boxShadow: away > 0
                  ? const <BoxShadow>[
                      BoxShadow(color: Color(0x14000000), blurRadius: 16),
                    ]
                  : null,
            ),
            child: ClipPath(
              key: const ValueKey<String>('unfold'),
              clipper: SolarCircleClip(center, reach * t),
              clipBehavior: t < 1 ? Clip.antiAlias : Clip.none,
              child: Stack(
                fit: StackFit.expand,
                children: <Widget>[
                  page!,
                  if (veil > 0)
                    IgnorePointer(
                      child: ColoredBox(color: ink.bg.withValues(alpha: veil)),
                    ),
                ],
              ),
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
