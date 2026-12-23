import 'package:flutter/cupertino.dart' show CupertinoIcons;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/solar_event_freshness.dart';
import '../../models/robot_events_models.dart';
import '../services/skyloft_stream_marks.dart';
import '../theme/solar_ink.dart';
import 'solar_save.dart';
import 'solar_search_route.dart';
import 'solar_match_row.dart';
import 'solar_skeleton.dart';

export 'solar_skeleton.dart';

/// Shrinks its child slightly while pressed, so every tap has a soft,
/// physical response instead of an instant flash.
class SolarPressable extends StatefulWidget {
  const SolarPressable({
    required this.child,
    required this.onTap,
    this.scale = 0.97,
    this.haptic = true,
    super.key,
  });

  final Widget child;
  final VoidCallback? onTap;
  final double scale;
  final bool haptic;

  @override
  State<SolarPressable> createState() => _SolarPressableState();
}

class _SolarPressableState extends State<SolarPressable> {
  bool _down = false;

  void _set(bool value) {
    if (_down != value && mounted) {
      setState(() => _down = value);
    }
  }

  @override
  Widget build(BuildContext context) {
    final enabled = widget.onTap != null;
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTapDown: enabled ? (_) => _set(true) : null,
      onTapUp: enabled ? (_) => _set(false) : null,
      onTapCancel: enabled ? () => _set(false) : null,
      onTap: enabled
          ? () {
              if (widget.haptic) {
                HapticFeedback.selectionClick();
              }
              widget.onTap!();
            }
          : null,
      child: AnimatedScale(
        scale: _down ? widget.scale : 1,
        duration: MediaQuery.disableAnimationsOf(context)
            ? Duration.zero
            : const Duration(milliseconds: 130),
        curve: Curves.easeOutCubic,
        child: widget.child,
      ),
    );
  }
}

/// A rounded card that can be tapped (soft scale on press).
class SolarCard extends StatelessWidget {
  const SolarCard({
    required this.child,
    this.color,
    this.onTap,
    this.radius = 22,
    this.padding = const EdgeInsets.all(16),
    super.key,
  });

  final Widget child;
  final Color? color;
  final VoidCallback? onTap;
  final double radius;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final box = AnimatedContainer(
      duration: const Duration(milliseconds: 220),
      curve: Curves.easeOutCubic,
      padding: padding,
      decoration: BoxDecoration(
        color: color ?? ink.soft,
        borderRadius: BorderRadius.circular(radius),
      ),
      child: child,
    );
    return onTap == null ? box : SolarPressable(onTap: onTap, child: box);
  }
}

/// A leading chevron with a full-size hit target for pushed pages.
class SolarBackButton extends StatelessWidget {
  const SolarBackButton({this.onBack, this.size = 44, super.key});

  final VoidCallback? onBack;
  final double size;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Material(
      type: MaterialType.transparency,
      child: IconButton(
        tooltip: MaterialLocalizations.of(context).backButtonTooltip,
        onPressed: solarHaptic(
          onBack ?? () => Navigator.of(context).maybePop(),
        ),
        style: IconButton.styleFrom(
          foregroundColor: ink.ink,
          enableFeedback: false,
          overlayColor: ink.ink,
          minimumSize: Size.square(size),
          maximumSize: Size.square(size),
          padding: EdgeInsets.zero,
          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
          shape: const CircleBorder(),
          splashFactory: MediaQuery.disableAnimationsOf(context)
              ? NoSplash.splashFactory
              : InkRipple.splashFactory,
        ),
        icon: Icon(CupertinoIcons.left_chevron, size: size * 0.46),
      ),
    );
  }
}

/// Straight back to the tabs, on pages two or more deep; nothing elsewhere.
class SolarHomeButton extends StatelessWidget {
  const SolarHomeButton({this.compact = false, super.key});

  final bool compact;

  @override
  Widget build(BuildContext context) =>
      SolarOpenPages.instance.isDeep(ModalRoute.of(context))
      ? SolarHeaderButton(
          icon: CupertinoIcons.house,
          tooltip: 'Home',
          compact: compact,
          onTap: () => SolarOpenPages.instance.goHome(context),
        )
      : const SizedBox.shrink();
}

/// Back button, a quiet caption and optional round buttons on the right.
class SolarBackHeader extends StatelessWidget {
  const SolarBackHeader({
    this.caption = '',
    this.actions = const <Widget>[],
    this.onBack,
    super.key,
  });

  final String caption;
  final List<Widget> actions;
  final VoidCallback? onBack;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Row(
      children: <Widget>[
        SolarBackButton(
          key: const ValueKey<String>('subpage-back'),
          onBack: onBack,
        ),
        const SolarHomeButton(),
        const SizedBox(width: 12),
        Expanded(
          child: Text(
            caption,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(color: ink.muted, fontSize: 13),
          ),
        ),
        if (actions.isNotEmpty) const SizedBox(width: 8),
        ...actions,
      ],
    );
  }
}

/// A plain full-page scaffold for pushed pages (no tab bar).
class SolarPage extends StatelessWidget {
  const SolarPage({
    required this.child,
    this.padTop = true,
    this.collapsedTitle,
    this.collapsedActions = const <Widget>[],
    this.collapsedPinned,
    this.showCollapsedPinned,
    super.key,
  });

  final Widget child;
  final bool padTop;

  /// When set, a compact bar with a back button and this title slides in
  /// once the page is scrolled.
  final String? collapsedTitle;
  final List<Widget> collapsedActions;
  final Widget? collapsedPinned;
  final bool Function()? showCollapsedPinned;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    Widget body = padTop
        ? Padding(
            padding: EdgeInsets.only(
              top: MediaQuery.paddingOf(context).top + 14,
            ),
            child: child,
          )
        : child;
    if (collapsedTitle != null) {
      body = SolarCollapsingHeader(
        title: collapsedTitle!,
        back: true,
        actions: collapsedActions,
        pinned: collapsedPinned,
        showPinned: showCollapsedPinned,
        child: body,
      );
    }
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: ink.dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark,
      child: Scaffold(backgroundColor: ink.bg, body: body),
    );
  }
}

class SolarSectionTitle extends StatelessWidget {
  const SolarSectionTitle({
    required this.title,
    this.trailing,
    this.padding = const EdgeInsets.fromLTRB(20, 24, 20, 4),
    super.key,
  });

  final String title;
  final String? trailing;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Padding(
      padding: padding,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.baseline,
        textBaseline: TextBaseline.alphabetic,
        children: <Widget>[
          Text(title, style: solarSectionStyle(ink)),
          const SizedBox(width: 12),
          if (trailing != null)
            Expanded(
              child: Text(
                trailing!,
                textAlign: TextAlign.right,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(color: ink.muted, fontSize: 12),
              ),
            ),
        ],
      ),
    );
  }
}

/// Grey text for empty states, or placeholder shapes while loading.
class SolarNote extends StatelessWidget {
  const SolarNote(
    this.text, {
    this.loading = false,
    this.skeleton = SolarSkeletonShape.rows,
    this.skeletonCount = 7,
    this.padding = const EdgeInsets.fromLTRB(20, 20, 20, 0),
    super.key,
  });

  final String text;
  final bool loading;
  final SolarSkeletonShape skeleton;
  final int skeletonCount;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    if (loading) {
      return SolarSkeleton(
        shape: skeleton,
        count: skeletonCount,
        label: text,
        padding: padding,
      );
    }
    final ink = SolarInk.of(context);
    return Padding(
      padding: padding,
      child: Text(
        text,
        style: TextStyle(color: ink.muted, fontSize: 14, height: 1.45),
      ),
    );
  }
}

/// Primary (solid) or secondary (soft grey) full-width pill button.
class SolarPillButton extends StatelessWidget {
  const SolarPillButton({
    required this.label,
    required this.onTap,
    this.primary = true,
    this.loading = false,
    this.height = 54,
    super.key,
  });

  final String label;
  final VoidCallback? onTap;
  final bool primary;
  final bool loading;
  final double height;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final fg = primary ? ink.onInk : ink.ink;
    final text = Text(
      label,
      style: TextStyle(color: fg, fontSize: 15, fontWeight: FontWeight.w600),
    );
    return SolarPressable(
      onTap: loading ? null : onTap,
      haptic: true,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 200),
        height: height,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: primary ? ink.on : ink.chip,
          borderRadius: BorderRadius.circular(height / 2),
        ),
        child: AnimatedSwitcher(
          duration: const Duration(milliseconds: 180),
          child: loading
              ? SolarShimmer(
                  key: const ValueKey<String>('loading'),
                  base: fg.withValues(alpha: 0.4),
                  highlight: fg,
                  child: text,
                )
              : KeyedSubtree(key: ValueKey<String>(label), child: text),
        ),
      ),
    );
  }
}

/// A text field with no box: a small label, the text, and one line under it
/// that draws across when you tap in.
class SolarField extends StatefulWidget {
  const SolarField({
    required this.label,
    required this.controller,
    this.hint,
    this.obscure = false,
    this.keyboardType,
    this.autofillHints,
    this.textCapitalization = TextCapitalization.none,
    this.onSubmitted,
    super.key,
  });

  final String label;
  final TextEditingController controller;
  final String? hint;
  final bool obscure;
  final TextInputType? keyboardType;
  final Iterable<String>? autofillHints;
  final TextCapitalization textCapitalization;
  final ValueChanged<String>? onSubmitted;

  @override
  State<SolarField> createState() => _SolarFieldState();
}

class _SolarFieldState extends State<SolarField> {
  late final FocusNode _focus = FocusNode()..addListener(_changed);

  void _changed() => setState(() {});

  @override
  void dispose() {
    _focus.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final focused = _focus.hasFocus;
    final duration = MediaQuery.disableAnimationsOf(context)
        ? Duration.zero
        : const Duration(milliseconds: 280);
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: _focus.requestFocus,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          ExcludeSemantics(
            child: AnimatedDefaultTextStyle(
              duration: duration,
              style: solarLabelStyle(ink).copyWith(
                color: focused ? ink.ink : ink.muted,
                fontFamily: DefaultTextStyle.of(context).style.fontFamily,
              ),
              child: Text(widget.label),
            ),
          ),
          Semantics(
            label: widget.label,
            child: TextField(
              controller: widget.controller,
              focusNode: _focus,
              obscureText: widget.obscure,
              keyboardType: widget.keyboardType,
              autofillHints: widget.autofillHints,
              textCapitalization: widget.textCapitalization,
              autocorrect: false,
              onSubmitted: widget.onSubmitted,
              cursorColor: ink.ink,
              cursorWidth: 1.5,
              style: TextStyle(
                color: ink.ink,
                fontSize: 19,
                fontWeight: FontWeight.w500,
                letterSpacing: -0.2,
              ),
              decoration: InputDecoration(
                hintText: widget.hint,
                hintStyle: TextStyle(
                  color: ink.muted.withValues(alpha: 0.45),
                  fontWeight: FontWeight.w400,
                ),
                contentPadding: const EdgeInsets.only(top: 6, bottom: 10),
                isDense: true,
              ),
            ),
          ),
          Stack(
            children: <Widget>[
              Container(height: 1.5, color: ink.line),
              AnimatedFractionallySizedBox(
                duration: duration,
                curve: Curves.easeOutCubic,
                widthFactor: focused ? 1 : 0,
                child: Container(height: 1.5, color: ink.ink),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

/// A grey pill search field.
class SolarSearchPill extends StatelessWidget {
  const SolarSearchPill({
    required this.hint,
    this.controller,
    this.focusNode,
    this.onChanged,
    this.onTap,
    this.autofocus = false,
    super.key,
  });

  final String hint;
  final TextEditingController? controller;
  final FocusNode? focusNode;
  final ValueChanged<String>? onChanged;

  /// When set, the pill is a button (it opens search elsewhere).
  final VoidCallback? onTap;
  final bool autofocus;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final icon = Icon(Icons.search_rounded, color: ink.muted, size: 20);
    if (onTap != null) {
      return SolarPressable(
        onTap: onTap,
        child: Container(
          height: 50,
          padding: const EdgeInsets.symmetric(horizontal: 18),
          decoration: BoxDecoration(
            color: ink.chip,
            borderRadius: BorderRadius.circular(25),
          ),
          child: Row(
            children: <Widget>[
              icon,
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  hint,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: ink.muted, fontSize: 15),
                ),
              ),
            ],
          ),
        ),
      );
    }
    return TextField(
      controller: controller,
      focusNode: focusNode,
      onChanged: onChanged,
      autofocus: autofocus,
      textInputAction: TextInputAction.search,
      style: TextStyle(color: ink.ink, fontSize: 15),
      decoration: InputDecoration(
        hintText: hint,
        prefixIcon: icon,
        suffixIcon: controller == null || controller!.text.isEmpty
            ? null
            : IconButton(
                tooltip: 'Clear',
                icon: Icon(Icons.close_rounded, color: ink.muted, size: 18),
                onPressed: solarHaptic(() {
                  controller!.clear();
                  onChanged?.call('');
                }),
                enableFeedback: false,
              ),
        filled: true,
        fillColor: ink.chip,
        contentPadding: const EdgeInsets.symmetric(vertical: 14),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(25),
          borderSide: BorderSide.none,
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(25),
          borderSide: BorderSide.none,
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(25),
          borderSide: BorderSide.none,
        ),
      ),
    );
  }
}

/// A list row: leading widget, title + subtitle, trailing widget, hairline.
class SolarRow extends StatelessWidget {
  const SolarRow({
    required this.title,
    this.subtitle,
    this.leading,
    this.trailing,
    this.onTap,
    this.divider = true,
    this.padding = const EdgeInsets.symmetric(horizontal: 20),
    super.key,
  });

  final String title;
  final String? subtitle;
  final Widget? leading;
  final Widget? trailing;
  final VoidCallback? onTap;
  final bool divider;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final row = Container(
      constraints: const BoxConstraints(minHeight: 52),
      padding: const EdgeInsets.symmetric(vertical: 12),
      decoration: BoxDecoration(
        border: divider ? Border(bottom: BorderSide(color: ink.line)) : null,
      ),
      child: Row(
        children: <Widget>[
          if (leading != null) ...<Widget>[leading!, const SizedBox(width: 12)],
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Text(
                  title,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: ink.ink,
                    fontSize: 15,
                    fontWeight: FontWeight.w600,
                    height: 1.3,
                  ),
                ),
                if (subtitle != null && subtitle!.trim().isNotEmpty)
                  Text(
                    subtitle!,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(color: ink.muted, fontSize: 12.5),
                  ),
              ],
            ),
          ),
          if (trailing != null) ...<Widget>[
            const SizedBox(width: 10),
            trailing!,
          ],
        ],
      ),
    );
    return Padding(
      padding: padding,
      child: onTap == null ? row : SolarPressable(onTap: onTap, child: row),
    );
  }
}

/// A heading that opens and closes its children with a smooth size change.
class SolarCollapsible extends StatefulWidget {
  const SolarCollapsible({
    required this.title,
    required this.children,
    this.subtitle,
    this.trailing,
    this.note,
    this.action,
    this.initiallyOpen = false,
    super.key,
  });

  /// A small button beside the title while open.
  final Widget? action;

  final String title;
  final String? subtitle;
  final String? trailing;

  /// A highlighted line under the subtitle (awards won at an event).
  final String? note;
  final List<Widget> children;
  final bool initiallyOpen;

  @override
  State<SolarCollapsible> createState() => _SolarCollapsibleState();
}

class _SolarCollapsibleState extends State<SolarCollapsible> {
  late bool _open = widget.initiallyOpen;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        SolarPressable(
          scale: 0.99,
          onTap: () => setState(() => _open = !_open),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 18, 20, 8),
            child: Row(
              children: <Widget>[
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text(
                        widget.title,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: ink.ink,
                          fontSize: 16,
                          fontWeight: FontWeight.w600,
                          height: 1.3,
                        ),
                      ),
                      if (widget.subtitle != null)
                        Text(
                          widget.subtitle!,
                          style: TextStyle(color: ink.muted, fontSize: 12.5),
                        ),
                      if (widget.note != null) ...<Widget>[
                        const SizedBox(height: 4),
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: <Widget>[
                            Padding(
                              padding: const EdgeInsets.only(top: 1),
                              child: Icon(
                                Icons.emoji_events_outlined,
                                size: 14,
                                color: ink.ink,
                              ),
                            ),
                            const SizedBox(width: 5),
                            Expanded(
                              child: Text(
                                widget.note!,
                                style: TextStyle(
                                  color: ink.ink,
                                  fontSize: 12.5,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
                if (_open && widget.action != null) widget.action!,
                if (widget.trailing != null) ...<Widget>[
                  const SizedBox(width: 12),
                  Text(
                    widget.trailing!,
                    style: TextStyle(
                      color: ink.ink,
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(width: 8),
                ],
                AnimatedRotation(
                  turns: _open ? 0.5 : 0,
                  duration: const Duration(milliseconds: 220),
                  curve: Curves.easeOutCubic,
                  child: Icon(
                    Icons.keyboard_arrow_down_rounded,
                    color: ink.muted,
                  ),
                ),
              ],
            ),
          ),
        ),
        AnimatedSize(
          duration: const Duration(milliseconds: 260),
          curve: Curves.easeOutCubic,
          alignment: Alignment.topCenter,
          child: _open
              ? Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: widget.children,
                )
              : const SizedBox(width: double.infinity),
        ),
      ],
    );
  }
}

/// Matches grouped by event (newest event first), each group collapsible.
/// The newest group starts open.
class SolarMatchesByEvent extends StatelessWidget {
  const SolarMatchesByEvent({
    required this.matches,
    required this.onTapMatch,
    this.highlightTeamNumber,
    this.eventsById = const <int, EventSummary>{},
    this.standingsByEvent = const <int, RankingRecord>{},
    this.awardsByEvent = const <int, List<String>>{},
    this.playedOnly = true,
    super.key,
  });

  final List<MatchSummary> matches;
  final String? highlightTeamNumber;
  final Map<int, EventSummary> eventsById;
  final Map<int, RankingRecord> standingsByEvent;

  /// Awards the highlighted team won, by event id.
  final Map<int, List<String>> awardsByEvent;
  final bool playedOnly;
  final void Function(MatchSummary match) onTapMatch;

  @override
  Widget build(BuildContext context) {
    final shown = matches
        .where(
          (m) =>
              !playedOnly ||
              (m.alliances.length > 1 && m.alliances.any((a) => a.score > 0)),
        )
        .toList();
    final groups = <int, List<MatchSummary>>{};
    for (final match in shown) {
      groups.putIfAbsent(match.event.id, () => <MatchSummary>[]).add(match);
    }
    DateTime when(MatchSummary m) => m.started ?? m.scheduled ?? DateTime(0);
    for (final list in groups.values) {
      list.sort((a, b) => when(b).compareTo(when(a)));
    }
    final ordered = groups.entries.toList()
      ..sort((a, b) => when(b.value.first).compareTo(when(a.value.first)));

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        for (var i = 0; i < ordered.length; i++)
          _group(context, ordered[i].key, ordered[i].value, i == 0),
      ],
    );
  }

  Widget _group(
    BuildContext context,
    int eventId,
    List<MatchSummary> list,
    bool open,
  ) {
    final event = eventsById[eventId];
    final name = event?.name ?? list.first.event.name;
    final eventDate = event?.start;
    final matchDate = list.first.started ?? list.first.scheduled;
    final standing = standingsByEvent[eventId];
    var wins = 0;
    var losses = 0;
    var ties = 0;
    final mine = highlightTeamNumber?.trim().toUpperCase();
    if (mine != null) {
      for (final m in list) {
        MatchAlliance? ours;
        MatchAlliance? theirs;
        for (final a in m.alliances) {
          if (a.teams.any((t) => t.number.trim().toUpperCase() == mine)) {
            ours = a;
          } else {
            theirs = a;
          }
        }
        if (ours == null || theirs == null) continue;
        if (ours.score > theirs.score) {
          wins++;
        } else if (ours.score < theirs.score) {
          losses++;
        } else {
          ties++;
        }
      }
    }
    final parts = <String>[
      if (eventDate != null)
        solarEventShortDate(eventDate)
      else if (matchDate != null)
        solarShortDate(matchDate),
      '${list.length} match${list.length == 1 ? '' : 'es'}',
      if (mine != null && wins + losses + ties > 0) '$wins–$losses–$ties',
    ];
    return SolarCollapsible(
      key: PageStorageKey<String>('event-group-$eventId'),
      title: name,
      subtitle: parts.join(' · '),
      trailing: standing == null ? null : '#${standing.rank}',
      note: (awardsByEvent[eventId]?.isEmpty ?? true)
          ? null
          : awardsByEvent[eventId]!.map(solarAwardName).join(' · '),
      action: Builder(
        builder: (button) => SolarHeaderButton(
          key: ValueKey<String>('save-schedule-$eventId'),
          icon: SolarSave.icon,
          tooltip: 'Save this schedule as an image',
          compact: true,
          onTap: () => SolarSave.card(
            button,
            name: '${highlightTeamNumber ?? ''} $name',
            child: SolarScheduleCard(
              team: highlightTeamNumber,
              eventName: name,
              detail: parts.join(' · '),
              rank: standing == null ? null : '#${standing.rank}',
              matches: list,
            ),
          ),
        ),
      ),
      initiallyOpen: open,
      children: <Widget>[
        for (final match in list)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 20),
            child: SolarMatchRow(
              match: match,
              highlightTeamNumber: highlightTeamNumber,
              onTap: () => onTapMatch(match),
            ),
          ),
      ],
    );
  }
}

/// An award title without RobotEvents' program suffix:
/// "Tournament Champions (VRC/VEXU/VAIRC)" → "Tournament Champions".
String solarAwardName(String title) =>
    title.replaceAll(RegExp(r'\s*\([^)]*\)\s*$'), '').trim();

const List<String> solarMonths = <String>[
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

String solarShortDate(DateTime? date) {
  if (date == null) {
    return 'Date TBD';
  }
  final local = date.toLocal();
  return '${solarMonths[local.month - 1]} ${local.day}';
}

String solarEventShortDate(DateTime? date) =>
    solarShortDate(date == null ? null : solarEventDay(date));

String solarDateRange(DateTime? start, DateTime? end) {
  if (start == null) {
    return 'Date TBD';
  }
  final s = solarEventDay(start);
  final e = solarEventDay(end ?? start);
  if (s.year == e.year && s.month == e.month && s.day == e.day) {
    return '${solarShortDate(s)}, ${s.year}';
  }
  if (s.year == e.year && s.month == e.month) {
    return '${solarMonths[s.month - 1]} ${s.day}–${e.day}, ${s.year}';
  }
  final first = solarShortDate(s);
  final last = solarShortDate(e);
  return s.year == e.year
      ? '$first – $last, ${e.year}'
      : '$first, ${s.year} – $last, ${e.year}';
}

String solarPlace(LocationSummary location) {
  return <String>[
    location.city,
    location.region,
  ].where((p) => p.trim().isNotEmpty).join(', ');
}

/// Calendar-style date tile: month above the day.
class SolarDateTile extends StatelessWidget {
  const SolarDateTile({required this.date, super.key});

  final DateTime? date;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final d = date == null ? null : solarEventDay(date!);
    return SizedBox(
      width: 52,
      child: Column(
        children: <Widget>[
          Text(
            d == null ? '' : solarMonths[d.month - 1].toUpperCase(),
            style: TextStyle(
              color: ink.muted,
              fontSize: 11,
              fontWeight: FontWeight.w700,
              letterSpacing: 0.9,
            ),
          ),
          Text(
            d == null ? 'TBD' : '${d.day}',
            style: TextStyle(
              color: ink.ink,
              fontSize: 26,
              height: 1.05,
              fontWeight: FontWeight.w500,
              letterSpacing: -0.8,
            ),
          ),
        ],
      ),
    );
  }
}

/// An event as a soft card (tinted when it is one of yours).
class SolarEventCard extends StatelessWidget {
  const SolarEventCard({
    required this.event,
    required this.onTap,
    this.highlighted = false,
    this.detail,
    this.trailing,
    super.key,
  });

  final EventSummary event;
  final VoidCallback onTap;
  final bool highlighted;
  final String? detail;
  final String? trailing;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final line = detail ?? solarPlace(event.location);
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 8, 20, 0),
      child: SolarCard(
        color: highlighted ? ink.card : ink.soft,
        onTap: onTap,
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        child: Row(
          children: <Widget>[
            SolarDateTile(date: event.start),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    event.name,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: ink.ink,
                      fontSize: 15,
                      height: 1.3,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  if (line.isNotEmpty)
                    Row(
                      children: <Widget>[
                        SolarMatchJumpMark(sku: event.sku),
                        Expanded(
                          child: Text(
                            line,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              color: highlighted ? ink.sub : ink.muted,
                              fontSize: 12.5,
                            ),
                          ),
                        ),
                      ],
                    )
                  else
                    SolarMatchJumpMark(sku: event.sku),
                ],
              ),
            ),
            const SizedBox(width: 10),
            if (trailing != null)
              Text(
                trailing!,
                style: TextStyle(
                  color: ink.ink,
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                ),
              )
            else
              Icon(Icons.arrow_forward_rounded, color: ink.ink, size: 18),
          ],
        ),
      ),
    );
  }
}

/// A small play mark, shown only for an event whose livestream has match
/// jumps (tap a match to start the stream where it begins). With [label],
/// the words follow the mark.
class SolarMatchJumpMark extends StatelessWidget {
  const SolarMatchJumpMark({
    required this.sku,
    this.label,
    this.padding = const EdgeInsetsDirectional.only(end: 5),
    super.key,
  });

  final String sku;
  final String? label;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final marks = SkyloftStreamMarks.instance..loadEventsWithJumps();
    return ValueListenableBuilder<Set<String>>(
      valueListenable: marks.eventsWithJumps,
      builder: (context, skus, _) {
        if (!skus.contains(sku)) return const SizedBox.shrink();
        final ink = SolarInk.of(context);
        final icon = Icon(
          CupertinoIcons.play_circle,
          size: 13,
          color: ink.muted,
        );
        return Semantics(
          label: 'Livestream with match jumps',
          child: Padding(
            padding: padding,
            child: label == null
                ? icon
                : Row(
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      icon,
                      const SizedBox(width: 3),
                      Text(
                        label!,
                        style: TextStyle(color: ink.muted, fontSize: 13),
                      ),
                    ],
                  ),
          ),
        );
      },
    );
  }
}

void solarToast(BuildContext context, String message) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(
      SnackBar(
        content: Text(message),
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      ),
    );
}

/// Whether an event hasn't started, is running now, or is over (by date,
/// in local time). Leagues that run for months count as ongoing.
enum SolarEventStatus { upcoming, ongoing, finished }

SolarEventStatus solarEventStatus(EventSummary event, [DateTime? now]) {
  final clock = now ?? DateTime.now();
  final today = DateTime(clock.year, clock.month, clock.day);
  final start = event.start;
  if (start == null) {
    return SolarEventStatus.upcoming;
  }
  final startDay = solarEventDay(start);
  final endDay = solarEventDay(event.end ?? start);
  if (startDay.isAfter(today)) {
    return SolarEventStatus.upcoming;
  }
  if (endDay.isBefore(today)) {
    return SolarEventStatus.finished;
  }
  return SolarEventStatus.ongoing;
}

/// Filter chip labels for event status, with "All" first.
const List<String> solarEventStatusLabels = <String>[
  'All',
  'Upcoming',
  'Ongoing',
  'Finished',
];

bool solarEventMatchesStatus(EventSummary event, String label) =>
    switch (label) {
      'Upcoming' => solarEventStatus(event) == SolarEventStatus.upcoming,
      'Ongoing' => solarEventStatus(event) == SolarEventStatus.ongoing,
      'Finished' => solarEventStatus(event) == SolarEventStatus.finished,
      _ => true,
    };

/// A short status note for an event card: "Ongoing until Dec 4".
String solarEventStatusNote(EventSummary event) =>
    switch (solarEventStatus(event)) {
      SolarEventStatus.ongoing =>
        event.end == null
            ? 'Ongoing'
            : 'Ongoing until ${solarEventShortDate(event.end)}',
      SolarEventStatus.finished => 'Finished',
      SolarEventStatus.upcoming => '',
    };

/// Wraps a scrolling page. Once the big title has scrolled away, a compact
/// bar slides in at the top with the page name and its buttons, so the page
/// never feels frozen and its actions stay in reach. [pinned] (for example
/// your own ranking) can ride under the bar while [showPinned] says so.
class SolarCollapsingHeader extends StatefulWidget {
  const SolarCollapsingHeader({
    required this.child,
    required this.title,
    this.actions = const <Widget>[],
    this.back = false,
    this.threshold = 72,
    this.pinned,
    this.showPinned,
    super.key,
  });

  final Widget child;
  final String title;
  final List<Widget> actions;

  /// Show a back button at the start of the compact bar.
  final bool back;
  final double threshold;
  final Widget? pinned;
  final bool Function()? showPinned;

  @override
  State<SolarCollapsingHeader> createState() => _SolarCollapsingHeaderState();
}

class _SolarCollapsingHeaderState extends State<SolarCollapsingHeader> {
  bool _collapsed = false;
  bool _pin = false;

  /// True once the bar has faded out; it then leaves the page entirely.
  bool _gone = true;

  bool _onScroll(ScrollNotification note) {
    if (note.depth != 0 || note.metrics.axis != Axis.vertical) {
      return false;
    }
    final collapsed = note.metrics.pixels > widget.threshold;
    final pin =
        collapsed &&
        widget.pinned != null &&
        (widget.showPinned?.call() ?? true);
    if (collapsed != _collapsed || pin != _pin) {
      setState(() {
        _collapsed = collapsed;
        _pin = pin;
        if (collapsed) {
          _gone = false;
        }
      });
    }
    return false;
  }

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final top = MediaQuery.paddingOf(context).top;
    return NotificationListener<ScrollNotification>(
      onNotification: _onScroll,
      child: Stack(
        children: <Widget>[
          widget.child,
          Positioned(
            top: 0,
            left: 0,
            right: 0,
            child: Offstage(
              offstage: _gone,
              child: IgnorePointer(
                ignoring: !_collapsed,
                child: AnimatedSlide(
                  offset: _collapsed ? Offset.zero : const Offset(0, -0.25),
                  duration: const Duration(milliseconds: 240),
                  curve: Curves.easeOutCubic,
                  child: AnimatedOpacity(
                    opacity: _collapsed ? 1 : 0,
                    duration: const Duration(milliseconds: 200),
                    onEnd: () {
                      if (!_collapsed && mounted) {
                        setState(() => _gone = true);
                      }
                    },
                    child: DecoratedBox(
                      decoration: BoxDecoration(
                        color: ink.bg,
                        border: Border(bottom: BorderSide(color: ink.line)),
                      ),
                      child: Padding(
                        padding: EdgeInsets.fromLTRB(16, top + 6, 16, 8),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: <Widget>[
                            SizedBox(
                              height: 40,
                              child: Row(
                                children: <Widget>[
                                  if (widget.back) ...<Widget>[
                                    const SolarBackButton(size: 36),
                                    const SolarHomeButton(compact: true),
                                    const SizedBox(width: 10),
                                  ],
                                  Expanded(
                                    child: Text(
                                      widget.title,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(
                                        color: ink.ink,
                                        fontSize: 17,
                                        fontWeight: FontWeight.w600,
                                        letterSpacing: -0.2,
                                      ),
                                    ),
                                  ),
                                  if (widget.actions.isNotEmpty)
                                    const SizedBox(width: 8),
                                  ...widget.actions,
                                ],
                              ),
                            ),
                            AnimatedSize(
                              duration: const Duration(milliseconds: 240),
                              curve: Curves.easeOutCubic,
                              alignment: Alignment.topCenter,
                              child: _pin && widget.pinned != null
                                  ? Padding(
                                      padding: const EdgeInsets.only(top: 8),
                                      child: widget.pinned,
                                    )
                                  : const SizedBox(width: double.infinity),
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
      ),
    );
  }
}

/// Runs a pull-to-refresh job but lets the spinner go after [limit] even if
/// a download is slow or stuck; the data keeps loading in the background and
/// the page updates when it lands.
Future<void> solarRefresh(
  Future<void> Function() job, {
  Duration limit = const Duration(seconds: 8),
}) async {
  try {
    await job().timeout(limit);
  } catch (_) {
    // Timed out or failed: the page shows what it has; nothing to report.
  }
}
