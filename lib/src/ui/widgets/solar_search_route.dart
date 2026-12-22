import 'dart:ui' show lerpDouble;

import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart' show Material;

import '../theme/solar_ink.dart';

/// Opens search out of whatever was tapped: [context] is the search bar or
/// button, and the page grows from there.
Future<void> openSolarSearch(BuildContext context) {
  final box = context.findRenderObject();
  final navigator = Navigator.of(context);
  final page = navigator.context.findRenderObject();
  final origin = box is RenderBox && box.hasSize
      ? box.localToGlobal(Offset.zero, ancestor: page) & box.size
      : null;
  return navigator.pushNamed('/search', arguments: origin);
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
  final Rect origin;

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
        final rect = Rect.lerp(origin, Offset.zero & size, t)!;
        final show = Curves.easeOut.transform(((t - .25) / .6).clamp(0, 1));
        return ClipPath(
          key: const ValueKey<String>('unfold'),
          clipper: _Window(
            RRect.fromRectAndRadius(
              rect,
              Radius.circular(lerpDouble(origin.shortestSide / 2, 0, t)!),
            ),
          ),
          clipBehavior: t < 1 ? Clip.antiAlias : Clip.none,
          child: Material(
            // Leaves as the colour of the bar it came from.
            color: Color.lerp(ink.chip, ink.bg, (t * 2).clamp(0, 1)),
            child: Opacity(
              opacity: show,
              child: Transform.translate(
                offset: Offset(0, (1 - t) * origin.top.clamp(0, 160) * .35),
                child: page,
              ),
            ),
          ),
        );
      },
    );
  }
}

class _Window extends CustomClipper<Path> {
  const _Window(this.shape);

  final RRect shape;

  @override
  Path getClip(Size size) => Path()..addRRect(shape);

  @override
  bool shouldReclip(_Window old) => old.shape != shape;
}
