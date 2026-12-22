import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../theme/solar_ink.dart';
import 'solar_kit.dart';

/// Team numbers as people type them: letters and digits, in capitals.
class SolarTeamNumberFormatter extends TextInputFormatter {
  const SolarTeamNumberFormatter();

  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) {
    final text = newValue.text.toUpperCase().replaceAll(
      RegExp('[^A-Z0-9]'),
      '',
    );
    if (text.length > 12) return oldValue;
    return TextEditingValue(
      text: text,
      selection: TextSelection.collapsed(
        offset: newValue.selection.end.clamp(0, text.length),
      ),
    );
  }
}

/// A big, bare text input: just the words and a caret on the page.
class SolarBigField extends StatelessWidget {
  const SolarBigField({
    required this.label,
    required this.controller,
    this.focusNode,
    this.hint,
    this.size = 44,
    this.capitalization = TextCapitalization.none,
    this.formatters,
    this.autofillHints,
    this.action = TextInputAction.next,
    this.keyboard,
    this.autofocus = false,
    this.onChanged,
    this.onSubmitted,
    super.key,
  });

  /// For screen readers; the page itself asks the question.
  final String label;
  final TextEditingController controller;
  final FocusNode? focusNode;
  final String? hint;
  final double size;
  final TextCapitalization capitalization;
  final List<TextInputFormatter>? formatters;
  final Iterable<String>? autofillHints;
  final TextInputAction action;
  final TextInputType? keyboard;
  final bool autofocus;
  final ValueChanged<String>? onChanged;
  final VoidCallback? onSubmitted;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final style = solarTitleStyle(ink, size: size);
    return Semantics(
      label: label,
      child: TextField(
        controller: controller,
        focusNode: focusNode,
        autofocus: autofocus,
        autocorrect: false,
        enableSuggestions: false,
        textCapitalization: capitalization,
        inputFormatters: formatters,
        autofillHints: autofillHints,
        textInputAction: action,
        keyboardType: keyboard,
        onChanged: onChanged,
        // Keeps the keyboard up; the page decides where to go next.
        onEditingComplete: onSubmitted ?? () {},
        cursorColor: ink.blue,
        cursorWidth: 2.5,
        cursorRadius: const Radius.circular(2),
        style: style,
        decoration: InputDecoration(
          hintText: hint,
          hintStyle: style.copyWith(color: ink.muted.withValues(alpha: 0.28)),
          contentPadding: EdgeInsets.zero,
          isDense: true,
        ),
      ),
    );
  }
}

/// Type a team number, add it, and it drops into the row below.
class SolarTeamPicker extends StatefulWidget {
  const SolarTeamPicker({
    required this.teams,
    required this.onChanged,
    required this.input,
    this.focusNode,
    this.size = 44,
    this.autofocus = false,
    super.key,
  });

  final List<String> teams;
  final ValueChanged<List<String>> onChanged;

  /// Owned by the page, so it can pick up a number typed but not added.
  final TextEditingController input;
  final FocusNode? focusNode;
  final double size;
  final bool autofocus;

  @override
  State<SolarTeamPicker> createState() => _SolarTeamPickerState();
}

class _SolarTeamPickerState extends State<SolarTeamPicker> {
  void _add() {
    final team = widget.input.text.trim();
    if (team.isEmpty) return;
    HapticFeedback.selectionClick();
    widget.input.clear();
    if (!widget.teams.contains(team)) {
      widget.onChanged(<String>[...widget.teams, team]);
    }
  }

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final duration = MediaQuery.disableAnimationsOf(context)
        ? Duration.zero
        : const Duration(milliseconds: 260);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Row(
          children: <Widget>[
            Expanded(
              child: SolarBigField(
                key: const ValueKey<String>('team-picker-input'),
                label: 'Team number to follow',
                hint: '1698Z',
                controller: widget.input,
                focusNode: widget.focusNode,
                autofocus: widget.autofocus,
                size: widget.size,
                capitalization: TextCapitalization.characters,
                formatters: const <TextInputFormatter>[
                  SolarTeamNumberFormatter(),
                ],
                action: TextInputAction.done,
                onSubmitted: _add,
              ),
            ),
            ValueListenableBuilder<TextEditingValue>(
              valueListenable: widget.input,
              builder: (context, value, _) {
                final ready = value.text.isNotEmpty;
                return IgnorePointer(
                  ignoring: !ready,
                  child: AnimatedScale(
                    scale: ready ? 1 : 0,
                    duration: duration,
                    curve: Curves.easeOutBack,
                    child: SolarRoundButton(
                      key: const ValueKey<String>('team-picker-add'),
                      icon: Icons.add_rounded,
                      tooltip: 'Add team',
                      style: SolarRoundButtonStyle.solid,
                      onTap: _add,
                    ),
                  ),
                );
              },
            ),
          ],
        ),
        AnimatedSize(
          duration: duration,
          curve: Curves.easeOutCubic,
          alignment: Alignment.topLeft,
          child: Padding(
            padding: EdgeInsets.only(top: widget.teams.isEmpty ? 0 : 22),
            child: Wrap(
              spacing: 8,
              runSpacing: 8,
              children: <Widget>[
                for (final team in widget.teams)
                  TweenAnimationBuilder<double>(
                    key: ValueKey<String>('picked-$team'),
                    tween: Tween<double>(begin: 0, end: 1),
                    duration: duration,
                    curve: Curves.easeOutBack,
                    builder: (context, t, child) => Transform.scale(
                      scale: 0.7 + 0.3 * t,
                      child: Opacity(opacity: t.clamp(0, 1), child: child),
                    ),
                    child: Semantics(
                      button: true,
                      label: 'Remove $team',
                      excludeSemantics: true,
                      child: SolarPressable(
                        onTap: () => widget.onChanged(
                          widget.teams.where((t) => t != team).toList(),
                        ),
                        child: Container(
                          height: 44,
                          padding: const EdgeInsets.fromLTRB(16, 0, 12, 0),
                          decoration: ShapeDecoration(
                            color: ink.chip,
                            shape: const StadiumBorder(),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: <Widget>[
                              Text(
                                team,
                                style: TextStyle(
                                  color: ink.ink,
                                  fontSize: 15,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              const SizedBox(width: 6),
                              Icon(
                                Icons.close_rounded,
                                size: 16,
                                color: ink.muted,
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
