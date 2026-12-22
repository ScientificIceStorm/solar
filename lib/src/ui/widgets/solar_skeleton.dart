import 'package:flutter/material.dart';

import '../theme/solar_ink.dart';

/// Sweeps a soft light across [child] while something loads. Holds still when
/// the phone asks for less motion.
class SolarShimmer extends StatefulWidget {
  const SolarShimmer({
    required this.child,
    this.base,
    this.highlight,
    super.key,
  });

  final Widget child;
  final Color? base;
  final Color? highlight;

  @override
  State<SolarShimmer> createState() => _SolarShimmerState();
}

class _SolarShimmerState extends State<SolarShimmer>
    with SingleTickerProviderStateMixin {
  late final AnimationController _sweep = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1500),
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (MediaQuery.disableAnimationsOf(context)) {
      _sweep.stop();
    } else if (!_sweep.isAnimating) {
      _sweep.repeat();
    }
  }

  @override
  void dispose() {
    _sweep.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final base = widget.base ?? ink.bone;
    final highlight = widget.highlight ?? ink.boneLight;
    return AnimatedBuilder(
      animation: _sweep,
      child: widget.child,
      builder: (context, child) => ShaderMask(
        blendMode: BlendMode.srcIn,
        shaderCallback: (bounds) => LinearGradient(
          begin: Alignment.centerLeft,
          end: Alignment.centerRight,
          colors: <Color>[base, highlight, base],
          stops: const <double>[0.35, 0.5, 0.65],
          transform: _Slide(_sweep.isAnimating ? _sweep.value * 2.4 - 1.2 : -2),
        ).createShader(bounds),
        child: child,
      ),
    );
  }
}

class _Slide extends GradientTransform {
  const _Slide(this.by);

  final double by;

  @override
  Matrix4 transform(Rect bounds, {TextDirection? textDirection}) =>
      Matrix4.translationValues(bounds.width * by, 0, 0);
}

/// One grey placeholder shape. Give [width] or let it fill the space.
class SolarBone extends StatelessWidget {
  const SolarBone({this.width, this.height = 14, this.radius, super.key});

  final double? width;
  final double height;
  final double? radius;

  @override
  Widget build(BuildContext context) => Container(
    width: width,
    height: height,
    decoration: BoxDecoration(
      // The shimmer repaints this; the colour only has to be opaque.
      color: SolarInk.of(context).bone,
      borderRadius: BorderRadius.circular(radius ?? height / 2),
    ),
  );
}

/// What the content will look like once it is here.
enum SolarSkeletonShape { rows, matches, cards, line }

/// Placeholder shapes in the layout of the content that is loading.
class SolarSkeleton extends StatelessWidget {
  const SolarSkeleton({
    this.shape = SolarSkeletonShape.rows,
    this.count = 7,
    this.label = 'Loading',
    this.padding = const EdgeInsets.fromLTRB(20, 12, 20, 0),
    super.key,
  });

  final SolarSkeletonShape shape;
  final int count;

  /// Read out by screen readers in place of the shapes.
  final String label;
  final EdgeInsetsGeometry padding;

  // Uneven widths, so the rows read as text and not as a table.
  static const List<double> _widths = <double>[0.62, 0.44, 0.7, 0.52, 0.38];

  @override
  Widget build(BuildContext context) => Semantics(
    label: label,
    child: ExcludeSemantics(
      child: Padding(
        padding: padding,
        child: SolarShimmer(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[for (var i = 0; i < count; i++) _item(i)],
          ),
        ),
      ),
    ),
  );

  Widget _text(int i, {double second = 0.7}) => LayoutBuilder(
    builder: (context, box) {
      final width = box.maxWidth * _widths[i % _widths.length];
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          SolarBone(width: width, height: 14),
          const SizedBox(height: 8),
          SolarBone(width: width * second, height: 10),
        ],
      );
    },
  );

  Widget _item(int i) => switch (shape) {
    SolarSkeletonShape.rows => Padding(
      padding: const EdgeInsets.symmetric(vertical: 13),
      child: Row(
        children: <Widget>[
          const SolarBone(width: 34, height: 26, radius: 8),
          const SizedBox(width: 18),
          Expanded(child: _text(i)),
          const SizedBox(width: 18),
          const SolarBone(width: 40, height: 18),
        ],
      ),
    ),
    SolarSkeletonShape.matches => const Padding(
      padding: EdgeInsets.symmetric(vertical: 14),
      child: Row(
        children: <Widget>[
          SolarBone(width: 52, height: 26, radius: 8),
          SizedBox(width: 24),
          SolarBone(width: 48, height: 12),
          SizedBox(width: 24),
          Expanded(
            child: Column(
              children: <Widget>[
                SolarBone(height: 13),
                SizedBox(height: 9),
                SolarBone(height: 13),
              ],
            ),
          ),
        ],
      ),
    ),
    SolarSkeletonShape.cards => const Padding(
      padding: EdgeInsets.only(bottom: 8),
      child: SolarBone(height: 76, radius: 22),
    ),
    SolarSkeletonShape.line => Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: _text(i),
    ),
  };
}

/// The home page before anything has loaded. The app opens on this too, so
/// the real page appears to fill in rather than replace a splash screen.
class SolarHomeSkeleton extends StatelessWidget {
  const SolarHomeSkeleton({this.header = true, super.key});

  /// Whether to draw the team number at the top as well.
  final bool header;

  @override
  Widget build(BuildContext context) => Semantics(
    label: 'Loading',
    child: ExcludeSemantics(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 20),
        child: SolarShimmer(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              if (header) ...const <Widget>[
                SizedBox(height: 10),
                Row(
                  children: <Widget>[
                    SolarBone(width: 118, height: 26, radius: 9),
                    Spacer(),
                    SolarBone(width: 26, height: 26),
                    SizedBox(width: 16),
                    SolarBone(width: 26, height: 26),
                  ],
                ),
                SizedBox(height: 34),
                SolarBone(width: 210, height: 26, radius: 9),
                SizedBox(height: 12),
                SolarBone(width: 130, height: 12),
              ],
              const SizedBox(height: 22),
              const SolarBone(height: 190, radius: 28),
              const SizedBox(height: 34),
              const SolarBone(width: 110, height: 20, radius: 7),
              const SizedBox(height: 8),
              for (var i = 0; i < 4; i++)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 14),
                  child: Row(
                    children: <Widget>[
                      SolarBone(width: 52, height: 26, radius: 8),
                      SizedBox(width: 24),
                      Expanded(
                        child: Column(
                          children: <Widget>[
                            SolarBone(height: 13),
                            SizedBox(height: 9),
                            SolarBone(height: 13),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ),
    ),
  );
}
