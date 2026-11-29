import 'package:flutter/material.dart';

import '../theme/solar_ink.dart';

/// The page background: plain white, or near-black in dark mode. (The old
/// gradient and glow blobs are gone; the minimal look keeps pages flat.)
class SolarScreenBackground extends StatelessWidget {
  const SolarScreenBackground({
    required this.child,
    super.key,
    this.padding = const EdgeInsets.symmetric(horizontal: 24),
    this.respectSafeArea = true,
    this.topFillColor,
    this.topFillHeight = 0,
  });

  final Widget child;
  final EdgeInsets padding;
  final bool respectSafeArea;
  final Color? topFillColor;
  final double topFillHeight;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final content = Padding(padding: padding, child: child);
    return ColoredBox(
      color: ink.bg,
      child: Stack(
        children: <Widget>[
          if (topFillColor != null && topFillHeight > 0)
            Positioned(
              left: 0,
              right: 0,
              top: 0,
              height: topFillHeight,
              child: ColoredBox(color: topFillColor!),
            ),
          if (respectSafeArea) SafeArea(child: content) else content,
        ],
      ),
    );
  }
}
