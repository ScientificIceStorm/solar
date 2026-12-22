import 'package:flutter/cupertino.dart' show CupertinoIcons;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../app/solar_app_scope.dart';
import '../theme/solar_ink.dart';
import 'solar_search_route.dart';
import 'solar_navigation.dart';
import 'solar_scaffold_metrics.dart';
import 'solar_screen_background.dart';

/// A tab page: big title on the left, search and profile buttons on the
/// right, the page body, and the bottom tab bar.
class SolarPageScaffold extends StatelessWidget {
  const SolarPageScaffold({
    required this.title,
    required this.currentDestination,
    required this.body,
    super.key,
    this.trailing,
    this.bodyPadding = solarPageBodyPadding,
  });

  final String title;
  final SolarNavDestination currentDestination;
  final Widget body;
  final Widget? trailing;
  final EdgeInsetsGeometry bodyPadding;

  @override
  Widget build(BuildContext context) {
    final controller = SolarAppScope.of(context);
    final account = controller.currentAccount;
    if (account == null) {
      return const Scaffold(body: SizedBox.shrink());
    }
    final ink = SolarInk.of(context);
    final topInset = MediaQuery.paddingOf(context).top;

    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: ink.dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark,
      child: Scaffold(
        backgroundColor: ink.bg,
        extendBody: true,
        body: SolarScreenBackground(
          padding: EdgeInsets.zero,
          respectSafeArea: false,
          child: Column(
            children: <Widget>[
              Padding(
                padding: EdgeInsets.fromLTRB(20, topInset + 14, 20, 4),
                child: SolarHeaderRow(
                  title: Text(
                    title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: solarTitleStyle(ink),
                  ),
                  trailing: trailing,
                  showSearch: currentDestination != SolarNavDestination.search,
                  showProfile:
                      currentDestination != SolarNavDestination.profile,
                ),
              ),
              Expanded(
                child: Padding(padding: bodyPadding, child: body),
              ),
            ],
          ),
        ),
        bottomNavigationBar: SolarBottomNavBar(
          current: currentDestination,
          onSelected: (destination) {
            navigateToSolarDestination(context, destination);
          },
        ),
      ),
    );
  }
}

/// Title (or any leading widget) with search and profile actions.
class SolarHeaderRow extends StatelessWidget {
  const SolarHeaderRow({
    required this.title,
    this.trailing,
    this.showSearch = true,
    this.showProfile = true,
    this.extra = const <Widget>[],
    super.key,
  });

  final Widget title;
  final Widget? trailing;
  final bool showSearch;
  final bool showProfile;

  /// More actions placed before search (for example notifications).
  final List<Widget> extra;

  @override
  Widget build(BuildContext context) {
    final buttons = <Widget>[
      ?trailing,
      ...extra,
      if (showSearch)
        Builder(
          builder: (button) => SolarHeaderButton(
            key: const ValueKey<String>('header-search'),
            icon: CupertinoIcons.search,
            tooltip: 'Search',
            onTap: () => openSolarSearch(button),
          ),
        ),
      if (showProfile)
        SolarHeaderButton(
          key: const ValueKey<String>('header-profile'),
          icon: CupertinoIcons.person,
          tooltip: 'Profile',
          onTap: () => Navigator.of(context).pushNamed('/profile'),
        ),
    ];
    return Row(
      children: <Widget>[
        Expanded(child: title),
        if (buttons.isNotEmpty) const SizedBox(width: 8),
        ...buttons,
      ],
    );
  }
}
