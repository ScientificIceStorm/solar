import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

/// Colours for the minimal SolarScout look: white (or near-black) pages, one
/// soft card colour, plain lists, and red/blue kept for alliances only.
@immutable
class SolarInk {
  const SolarInk._({
    required this.dark,
    required this.bg,
    required this.ink,
    required this.sub,
    required this.muted,
    required this.line,
    required this.chip,
    required this.chipInk,
    required this.on,
    required this.onInk,
    required this.card,
    required this.soft,
    required this.raised,
    required this.pill,
    required this.red,
    required this.blue,
    required this.redCard,
    required this.blueCard,
    required this.redOnCard,
    required this.blueOnCard,
    required this.rule,
  });

  final bool dark;

  /// Page background.
  final Color bg;

  /// Main text.
  final Color ink;

  /// Secondary text on cards.
  final Color sub;

  /// Labels, times and other quiet text.
  final Color muted;

  /// Hairlines between rows.
  final Color line;

  /// Unselected chips, round icon buttons, search fields.
  final Color chip;
  final Color chipInk;

  /// Selected chip and primary buttons.
  final Color on;
  final Color onInk;

  /// The one highlighted card (next event, your row).
  final Color card;

  /// Quiet panels (stat boxes, inputs).
  final Color soft;

  /// The selected segment inside a segmented control.
  final Color raised;

  /// The active tab's pill in the bottom bar.
  final Color pill;

  final Color red;
  final Color blue;

  /// Next-match card tinted by your alliance, and the team text on it.
  final Color redCard;
  final Color blueCard;
  final Color redOnCard;
  final Color blueOnCard;

  /// Divider on a coloured card.
  final Color rule;

  static const SolarInk light = SolarInk._(
    dark: false,
    bg: Color(0xFFFFFFFF),
    ink: Color(0xFF111827),
    sub: Color(0xFF4B5260),
    muted: Color(0xFF6B7280),
    line: Color(0xFFECEEF2),
    chip: Color(0xFFF2F3F5),
    chipInk: Color(0xFF4B5260),
    on: Color(0xFF111827),
    onInk: Color(0xFFFFFFFF),
    card: Color(0xFFDFE9FF),
    soft: Color(0xFFF6F7F9),
    raised: Color(0xFFFFFFFF),
    pill: Color(0xFFE4ECFD),
    red: Color(0xFFC8364A),
    blue: Color(0xFF2F5FD8),
    redCard: Color(0xFFFFE8E8),
    blueCard: Color(0xFFDFE9FF),
    redOnCard: Color(0xFFB42F40),
    blueOnCard: Color(0xFF2752C7),
    rule: Color(0x26111827),
  );

  static const SolarInk darkInk = SolarInk._(
    dark: true,
    bg: Color(0xFF0F1217),
    ink: Color(0xFFEEF0F4),
    sub: Color(0xFFB9BFCA),
    muted: Color(0xFF9BA2AE),
    line: Color(0xFF252A33),
    chip: Color(0xFF1C2028),
    chipInk: Color(0xFFC3C8D2),
    on: Color(0xFFEEF0F4),
    onInk: Color(0xFF0F1217),
    card: Color(0xFF1B2944),
    soft: Color(0xFF171B22),
    raised: Color(0xFF2A303B),
    pill: Color(0xFF24345A),
    red: Color(0xFFFF7D8C),
    blue: Color(0xFF8AABFF),
    redCard: Color(0xFF3A1D26),
    blueCard: Color(0xFF1B2944),
    redOnCard: Color(0xFFFF95A2),
    blueOnCard: Color(0xFFA3BCFF),
    rule: Color(0x24FFFFFF),
  );

  static SolarInk of(BuildContext context) =>
      Theme.of(context).brightness == Brightness.dark ? darkInk : light;

  Color allianceColor(String color) =>
      color.toLowerCase().contains('blue') ? blue : red;
}

/// Big page title: 34px, medium weight, tight tracking.
TextStyle solarTitleStyle(SolarInk ink, {double size = 34}) => TextStyle(
  color: ink.ink,
  fontSize: size,
  height: 1.12,
  fontWeight: FontWeight.w500,
  letterSpacing: -0.03 * size,
);

/// Section heading such as "Results".
TextStyle solarSectionStyle(SolarInk ink) => TextStyle(
  color: ink.ink,
  fontSize: 22,
  fontWeight: FontWeight.w500,
  letterSpacing: -0.44,
);

/// Small grey group label such as "Finals".
TextStyle solarLabelStyle(SolarInk ink) =>
    TextStyle(color: ink.muted, fontSize: 13, fontWeight: FontWeight.w600);

/// A round 44px icon button: filled grey, outlined, or solid ink.
class SolarRoundButton extends StatelessWidget {
  const SolarRoundButton({
    required this.icon,
    required this.tooltip,
    required this.onTap,
    this.style = SolarRoundButtonStyle.outline,
    this.badge = false,
    this.size = 44,
    super.key,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback? onTap;
  final SolarRoundButtonStyle style;
  final bool badge;

  /// 44 normally; 36 in the compact top bar.
  final double size;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final (Color fill, Color fg, Color? border) = switch (style) {
      SolarRoundButtonStyle.filled => (ink.chip, ink.ink, null),
      SolarRoundButtonStyle.outline => (Colors.transparent, ink.ink, ink.line),
      SolarRoundButtonStyle.solid => (ink.on, ink.onInk, null),
    };
    return Tooltip(
      message: tooltip,
      child: _Pressed(
        onTap: onTap,
        child: Material(
          color: fill,
          shape: CircleBorder(
            side: border == null ? BorderSide.none : BorderSide(color: border),
          ),
          child: SizedBox(
            width: size,
            height: size,
            child: Stack(
              alignment: Alignment.center,
              children: <Widget>[
                Icon(icon, size: size * 0.45, color: fg),
                if (badge)
                  Positioned(
                    top: 11,
                    right: 12,
                    child: Container(
                      width: 7,
                      height: 7,
                      decoration: BoxDecoration(
                        color: ink.blue,
                        shape: BoxShape.circle,
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

enum SolarRoundButtonStyle { filled, outline, solid }

/// An unfilled action in a page header or its compact toolbar.
class SolarHeaderButton extends StatelessWidget {
  const SolarHeaderButton({
    required this.icon,
    required this.tooltip,
    required this.onTap,
    this.compact = false,
    this.badge = false,
    super.key,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback? onTap;
  final bool compact;
  final bool badge;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final size = compact ? 36.0 : 44.0;
    return IconButton(
      tooltip: tooltip,
      onPressed: solarHaptic(onTap),
      icon: Badge(
        isLabelVisible: badge,
        backgroundColor: ink.blue,
        smallSize: 6,
        alignment: AlignmentDirectional.topEnd,
        offset: const Offset(2, -2),
        child: Icon(icon, size: compact ? 17 : 19),
      ),
      style: IconButton.styleFrom(
        foregroundColor: ink.sub,
        enableFeedback: false,
        overlayColor: ink.ink.withValues(alpha: 0.12),
        fixedSize: Size.square(size),
        minimumSize: Size.square(size),
        padding: EdgeInsets.zero,
        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
        splashFactory: MediaQuery.disableAnimationsOf(context)
            ? NoSplash.splashFactory
            : InkRipple.splashFactory,
        shape: const CircleBorder(),
      ),
    );
  }
}

/// A row of pill chips, one selected (dark) and the rest grey.
class SolarChipRow extends StatelessWidget {
  const SolarChipRow({
    required this.labels,
    required this.selected,
    required this.onSelected,
    this.trailing,
    this.padding = const EdgeInsets.symmetric(horizontal: 20),
    super.key,
  });

  final List<String> labels;
  final String selected;
  final ValueChanged<String> onSelected;
  final Widget? trailing;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      padding: padding,
      child: Row(
        children: <Widget>[
          for (final label in labels) ...<Widget>[
            SolarChip(
              label: label,
              selected: label == selected,
              onTap: () => onSelected(label),
            ),
            if (label != labels.last) const SizedBox(width: 8),
          ],
          if (trailing != null) ...<Widget>[
            const SizedBox(width: 8),
            trailing!,
          ],
        ],
      ),
    );
  }
}

class SolarChip extends StatelessWidget {
  const SolarChip({
    required this.label,
    required this.selected,
    required this.onTap,
    this.outlined = false,
    this.height = 40,
    super.key,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;
  final double height;

  /// Unselected chips draw an outline instead of a grey fill (used for
  /// toggles such as "Advanced stats").
  final bool outlined;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final fill = selected
        ? ink.on
        : outlined
        ? Colors.transparent
        : ink.chip;
    final fg = selected
        ? ink.onInk
        : outlined
        ? ink.ink
        : ink.chipInk;
    return Semantics(
      selected: selected,
      button: true,
      child: _Pressed(
        onTap: onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOutCubic,
          constraints: BoxConstraints(minHeight: height),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
          decoration: ShapeDecoration(
            color: fill,
            shape: StadiumBorder(
              side: outlined && !selected
                  ? BorderSide(color: ink.line)
                  : BorderSide.none,
            ),
          ),
          child: AnimatedDefaultTextStyle(
            duration: const Duration(milliseconds: 220),
            style: TextStyle(
              color: fg,
              fontSize: 13,
              fontWeight: FontWeight.w600,
              fontFamily: DefaultTextStyle.of(context).style.fontFamily,
            ),
            child: Center(widthFactor: 1, heightFactor: 1, child: Text(label)),
          ),
        ),
      ),
    );
  }
}

/// Soft press: shrink a little while the finger is down.
class _Pressed extends StatefulWidget {
  const _Pressed({required this.child, required this.onTap});

  final Widget child;
  final VoidCallback? onTap;

  @override
  State<_Pressed> createState() => _PressedState();
}

class _PressedState extends State<_Pressed> {
  bool _down = false;

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTapDown: (_) => setState(() => _down = true),
      onTapUp: (_) => setState(() => _down = false),
      onTapCancel: () => setState(() => _down = false),
      onTap: solarHaptic(widget.onTap),
      child: AnimatedScale(
        scale: _down ? 0.95 : 1,
        duration: const Duration(milliseconds: 130),
        curve: Curves.easeOutCubic,
        child: widget.child,
      ),
    );
  }
}

/// A full-width segmented control (grey track, raised selected segment).
class SolarSegments extends StatelessWidget {
  const SolarSegments({
    required this.labels,
    required this.selected,
    required this.onSelected,
    super.key,
  });

  final List<String> labels;
  final String selected;
  final ValueChanged<String> onSelected;

  @override
  Widget build(BuildContext context) {
    if (labels.isEmpty) return const SizedBox.shrink();

    final ink = SolarInk.of(context);
    final index = labels.indexOf(selected);
    final reducedMotion = MediaQuery.disableAnimationsOf(context);
    final slideDuration = reducedMotion
        ? Duration.zero
        : const Duration(milliseconds: 260);
    final textDuration = reducedMotion
        ? Duration.zero
        : const Duration(milliseconds: 180);
    final textStyle = TextStyle(
      fontSize: 13,
      fontWeight: FontWeight.w600,
      fontFamily: DefaultTextStyle.of(context).style.fontFamily,
    );
    final direction = Directionality.of(context);
    final textScaler = MediaQuery.textScalerOf(context);

    return LayoutBuilder(
      builder: (context, box) {
        final widths = <double>[];
        for (final label in labels) {
          final painter = TextPainter(
            text: TextSpan(text: label, style: textStyle),
            textDirection: direction,
            textScaler: textScaler,
            maxLines: 1,
          )..layout();
          widths.add((painter.width + 14).clamp(48.0, double.infinity));
          painter.dispose();
        }
        final total = widths.fold<double>(0, (sum, width) => sum + width);
        const inset = 4.0;
        final innerWidth = total.clamp(
          box.maxWidth - inset * 2,
          double.infinity,
        );
        final extra = (innerWidth - total) / labels.length;
        final start = index < 0
            ? 0.0
            : widths
                  .take(index)
                  .fold<double>(0, (sum, width) => sum + width + extra);
        final height = (textScaler.scale(13) + 26).clamp(48.0, double.infinity);

        final track = Container(
          width: innerWidth + inset * 2,
          height: height,
          padding: const EdgeInsets.all(inset),
          decoration: ShapeDecoration(
            color: ink.chip,
            shape: const StadiumBorder(),
          ),
          child: Material(
            type: MaterialType.transparency,
            child: Stack(
              children: [
                if (index >= 0)
                  AnimatedPositionedDirectional(
                    duration: slideDuration,
                    curve: Curves.easeOutCubic,
                    start: start,
                    top: 0,
                    bottom: 0,
                    width: widths[index] + extra,
                    child: DecoratedBox(
                      decoration: ShapeDecoration(
                        color: ink.raised,
                        shape: const StadiumBorder(),
                        shadows: [
                          BoxShadow(
                            color: Colors.black.withValues(
                              alpha: ink.dark ? 0.16 : 0.08,
                            ),
                            blurRadius: 4,
                            offset: const Offset(0, 1),
                          ),
                        ],
                      ),
                    ),
                  ),
                Row(
                  children: [
                    for (final (i, label) in labels.indexed)
                      SizedBox(
                        width: widths[i] + extra,
                        height: double.infinity,
                        child: Semantics(
                          selected: label == selected,
                          button: true,
                          child: InkWell(
                            customBorder: const StadiumBorder(),
                            splashFactory: NoSplash.splashFactory,
                            highlightColor: ink.ink.withValues(alpha: 0.05),
                            enableFeedback: false,
                            onTap: solarHaptic(
                              label == selected
                                  ? null
                                  : () => onSelected(label),
                            ),
                            child: Center(
                              child: AnimatedDefaultTextStyle(
                                duration: textDuration,
                                style: textStyle.copyWith(
                                  color: label == selected
                                      ? ink.ink
                                      : ink.chipInk,
                                ),
                                child: Text(label, maxLines: 1),
                              ),
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ],
            ),
          ),
        );
        return innerWidth + inset * 2 > box.maxWidth
            ? SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: track,
              )
            : track;
      },
    );
  }
}

/// A small stat: bold value above a grey label.
class SolarStat extends StatelessWidget {
  const SolarStat({
    required this.value,
    required this.label,
    this.valueSize = 15,
    super.key,
  });

  final String value;
  final String label;
  final double valueSize;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Text(
          value,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            color: ink.ink,
            fontSize: valueSize,
            fontWeight: FontWeight.w600,
          ),
        ),
        Text(label, style: TextStyle(color: ink.muted, fontSize: 11)),
      ],
    );
  }
}

/// A tap handler with a light haptic tick, for taps built on InkWell or
/// GestureDetector (SolarPressable already does this).
VoidCallback? solarHaptic(VoidCallback? onTap) => onTap == null
    ? null
    : () {
        HapticFeedback.selectionClick();
        onTap();
      };

/// The same for switches and other value changes.
ValueChanged<T>? solarHapticValue<T>(ValueChanged<T>? onChanged) =>
    onChanged == null
    ? null
    : (value) {
        HapticFeedback.selectionClick();
        onChanged(value);
      };
