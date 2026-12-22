import 'package:flutter/widgets.dart';

const solarNavigationDuration = Duration(milliseconds: 300);
const solarNavigationReverseDuration = Duration(milliseconds: 240);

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
        final rounding = Radius.circular(24 * offset);
        return FractionalTranslation(
          translation: Offset((fromRight ? 0.10 : -0.10) * offset, 0),
          child: Opacity(
            opacity: Curves.easeOutCubic.transform((t / 0.72).clamp(0.0, 1.0)),
            child: ClipRRect(
              borderRadius: BorderRadius.horizontal(
                left: fromRight ? rounding : Radius.zero,
                right: fromRight ? Radius.zero : rounding,
              ),
              clipBehavior: offset > 0 ? Clip.antiAlias : Clip.none,
              child: page,
            ),
          ),
        );
      },
    );
  }
}
