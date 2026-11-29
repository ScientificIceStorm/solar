import 'package:flutter/material.dart';

import '../theme/solar_ink.dart';

enum SolarSearchFieldTone { light, chrome, embedded }

class SolarSearchField extends StatelessWidget {
  const SolarSearchField({
    required this.controller,
    required this.hintText,
    super.key,
    this.onChanged,
    this.resultCount,
    this.textInputAction = TextInputAction.search,
    this.prefixIcon = Icons.search_rounded,
    this.tone = SolarSearchFieldTone.light,
    this.horizontalPadding = 16,
    this.verticalPadding = 8,
    this.borderRadius = 22,
  });

  final TextEditingController controller;
  final String hintText;
  final ValueChanged<String>? onChanged;
  final int? resultCount;
  final TextInputAction textInputAction;
  final IconData prefixIcon;
  final SolarSearchFieldTone tone;
  final double horizontalPadding;
  final double verticalPadding;
  final double borderRadius;

  @override
  Widget build(BuildContext context) {
    // Every tone now uses the minimal look: a grey pill on the page, or a
    // hairline outline when embedded in a list.
    final ink = SolarInk.of(context);
    final isEmbedded = tone == SolarSearchFieldTone.embedded;
    final containerColor = isEmbedded ? Colors.transparent : ink.chip;
    final borderColor = isEmbedded ? ink.line : Colors.transparent;
    final iconColor = ink.muted;
    final textColor = ink.ink;
    final hintColor = ink.muted;
    final badgeColor = isEmbedded ? ink.chip : ink.bg;
    final badgeTextColor = ink.sub;

    return Container(
      padding: EdgeInsets.symmetric(
        horizontal: horizontalPadding,
        vertical: verticalPadding,
      ),
      decoration: BoxDecoration(
        color: containerColor,
        borderRadius: BorderRadius.circular(borderRadius),
        border: Border.all(color: borderColor),
      ),
      child: Row(
        children: <Widget>[
          Icon(prefixIcon, color: iconColor, size: isEmbedded ? 18 : 20),
          SizedBox(width: isEmbedded ? 10 : 12),
          Expanded(
            child: TextField(
              controller: controller,
              onChanged: onChanged,
              textInputAction: textInputAction,
              cursorColor: textColor,
              decoration: InputDecoration(
                isCollapsed: true,
                border: InputBorder.none,
                enabledBorder: InputBorder.none,
                focusedBorder: InputBorder.none,
                hintText: hintText,
                hintStyle: TextStyle(
                  color: hintColor,
                  fontSize: isEmbedded ? 13 : 14,
                  fontWeight: FontWeight.w500,
                ),
              ),
              style: TextStyle(
                color: textColor,
                fontSize: isEmbedded ? 13 : 15,
                fontWeight: FontWeight.w500,
              ),
            ),
          ),
          if (controller.text.trim().isNotEmpty) ...<Widget>[
            const SizedBox(width: 8),
            InkWell(
              onTap: () {
                controller.clear();
                onChanged?.call('');
              },
              borderRadius: BorderRadius.circular(999),
              child: Padding(
                padding: const EdgeInsets.all(4),
                child: Icon(Icons.close_rounded, color: iconColor, size: 18),
              ),
            ),
          ],
          if (resultCount != null) ...<Widget>[
            const SizedBox(width: 8),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              decoration: BoxDecoration(
                color: badgeColor,
                borderRadius: BorderRadius.circular(999),
              ),
              child: Text(
                '$resultCount',
                style: TextStyle(
                  color: badgeTextColor,
                  fontSize: 12,
                  fontWeight: FontWeight.w800,
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
