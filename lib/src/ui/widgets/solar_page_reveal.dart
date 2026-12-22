import 'package:flutter/widgets.dart';

const solarNavigationDuration = Duration(milliseconds: 220);
const solarNavigationReverseDuration = Duration(milliseconds: 180);

/// Brings a page in from the selected side while the previous page stays visible.
class SolarPageReveal extends StatelessWidget {
  const SolarPageReveal({
    required this.animation,
    required this.child,
    this.fromEnd = true,
    super.key,
  });

  final Animation<double> animation;
  final Widget child;
  final bool fromEnd;

  @override
  Widget build(BuildContext context) {
    final reduceMotion = MediaQuery.disableAnimationsOf(context);
    final fromRight =
        fromEnd == (Directionality.of(context) == TextDirection.ltr);

    return AnimatedBuilder(
      animation: animation,
      child: RepaintBoundary(child: child),
      builder: (context, page) {
        final t = reduceMotion ? 1.0 : animation.value;
        final offset = 1 - Curves.easeOutCubic.transform(t);
        return FractionalTranslation(
          translation: Offset((fromRight ? 0.10 : -0.10) * offset, 0),
          child: page,
        );
      },
    );
  }
}
