import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../models/robot_events_models.dart';
import '../theme/solar_ink.dart';

/// Shows season choices beside the control that opened them.
class SolarSeasonMenu extends StatefulWidget {
  const SolarSeasonMenu({
    required this.selectedSeasonId,
    required this.onSelected,
    required this.builder,
    this.seasons = const [],
    this.loadSeasons,
    this.includeCurrent = false,
    super.key,
  });

  final int? selectedSeasonId;
  final ValueChanged<int?> onSelected;
  final Widget Function(
    BuildContext context,
    VoidCallback open,
    bool loading,
    List<SeasonSummary> seasons,
  )
  builder;
  final List<SeasonSummary> seasons;
  final Future<List<SeasonSummary>> Function()? loadSeasons;
  final bool includeCurrent;

  @override
  State<SolarSeasonMenu> createState() => _SolarSeasonMenuState();
}

class _SolarSeasonMenuState extends State<SolarSeasonMenu> {
  List<SeasonSummary>? _loadedSeasons;
  bool _loading = false;
  bool _open = false;

  List<SeasonSummary> get _seasons => _loadedSeasons ?? widget.seasons;

  Future<void> _show() async {
    if (_open) return;
    _open = true;
    try {
      final load = widget.loadSeasons;
      if (load != null) {
        setState(() => _loading = true);
        try {
          _loadedSeasons = await load();
        } catch (_) {
          // Keep the last season list if loading fails.
        }
        if (!mounted) return;
        setState(() => _loading = false);
      }

      final ink = SolarInk.of(context);
      final overlay = Navigator.of(context).overlay!.context.findRenderObject();
      final anchor = context.findRenderObject();
      if (anchor is! RenderBox || overlay is! RenderBox || !anchor.attached) {
        return;
      }

      final items = <PopupMenuEntry<int>>[
        if (widget.includeCurrent)
          _choice(0, 'Current season', widget.selectedSeasonId == null),
        for (final season in _seasons)
          _choice(season.id, season.name, widget.selectedSeasonId == season.id),
        if (_seasons.isEmpty)
          const PopupMenuItem<int>(
            enabled: false,
            child: Text('Seasons unavailable.'),
          ),
      ];
      final selection = await showMenu<int>(
        context: context,
        positionBuilder: (context, constraints) {
          final target = anchor.attached
              ? anchor.localToGlobal(Offset.zero, ancestor: overlay) &
                    anchor.size
              : Rect.zero;
          final safe = MediaQuery.paddingOf(context);
          final height = math.min(constraints.maxHeight * 0.46, 340.0);
          final below = constraints.maxHeight - safe.bottom - target.bottom;
          final above = target.top - safe.top;
          final menuHeight = math.min(height, items.length * 48 + 12.0);
          final top = below < menuHeight + 6 && above > below
              ? target.top - menuHeight - 6
              : target.bottom + 6;
          return RelativeRect.fromRect(
            Rect.fromLTWH(target.left, top, target.width, 0),
            Offset.zero & constraints.biggest,
          );
        },
        semanticLabel: 'Switch season',
        constraints: BoxConstraints(
          maxWidth: math.min(MediaQuery.sizeOf(context).width - 24, 340),
          maxHeight: math.min(MediaQuery.sizeOf(context).height * 0.46, 340),
        ),
        menuPadding: const EdgeInsets.symmetric(vertical: 6),
        items: items,
        elevation: 6,
        color: ink.raised,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(18),
          side: BorderSide(color: ink.line),
        ),
        clipBehavior: Clip.antiAlias,
        popUpAnimationStyle: MediaQuery.disableAnimationsOf(context)
            ? AnimationStyle.noAnimation
            : const AnimationStyle(
                duration: Duration(milliseconds: 210),
                reverseDuration: Duration(milliseconds: 145),
                curve: Curves.easeOutCubic,
                reverseCurve: Curves.easeInCubic,
              ),
      );
      if (mounted && selection != null) {
        final seasonId = selection == 0 ? null : selection;
        if (seasonId != widget.selectedSeasonId) {
          solarHapticValue(widget.onSelected)?.call(seasonId);
        }
      }
    } finally {
      _open = false;
    }
  }

  PopupMenuItem<int> _choice(int id, String label, bool selected) {
    final ink = SolarInk.of(context);
    return PopupMenuItem<int>(
      value: id,
      child: Semantics(
        selected: selected,
        child: Row(
          children: [
            Expanded(
              child: Text(
                label,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  color: ink.ink,
                  fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
                  fontSize: 13,
                ),
              ),
            ),
            const SizedBox(width: 10),
            Icon(
              selected ? Icons.check_rounded : null,
              size: 18,
              color: ink.ink,
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) =>
      widget.builder(context, _show, _loading, _seasons);
}
