import 'package:flutter/material.dart';

import '../models/app_account.dart';
import '../theme/solar_ink.dart';
import 'solar_team_link.dart';

enum SolarNavDestination { home, rankings, search, calendar, profile, tools }

enum SolarDrawerAction { profile, settings, calendar }

String solarRouteForDestination(SolarNavDestination destination) {
  switch (destination) {
    case SolarNavDestination.home:
      return '/home';
    case SolarNavDestination.rankings:
      return '/rankings';
    case SolarNavDestination.search:
      return '/search';
    case SolarNavDestination.calendar:
      return '/calendar';
    case SolarNavDestination.profile:
      return '/profile';
    case SolarNavDestination.tools:
      return '/tools';
  }
}

String solarRouteForDrawerAction(SolarDrawerAction action) {
  switch (action) {
    case SolarDrawerAction.profile:
      return '/profile';
    case SolarDrawerAction.settings:
      return '/settings';
    case SolarDrawerAction.calendar:
      return '/calendar';
  }
}

void navigateToSolarDestination(
  BuildContext context,
  SolarNavDestination destination,
) {
  final routeName = solarRouteForDestination(destination);
  final currentRoute = ModalRoute.of(context)?.settings.name;
  if (currentRoute == routeName) {
    return;
  }

  Navigator.of(context).pushReplacementNamed(routeName);
}

void openSolarDrawerAction(BuildContext context, SolarDrawerAction action) {
  Navigator.of(context).pushNamed(solarRouteForDrawerAction(action));
}

class SolarMenuGlyph extends StatelessWidget {
  const SolarMenuGlyph({super.key, this.color = Colors.white});

  final Color color;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 36,
      height: 28,
      child: Column(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          _MenuLine(width: 34, color: color),
          _MenuLine(width: 24, color: color),
          _MenuLine(width: 34, color: color),
        ],
      ),
    );
  }
}

class SolarAppDrawer extends StatelessWidget {
  const SolarAppDrawer({
    required this.account,
    required this.onActionSelected,
    required this.onSignOut,
    super.key,
  });

  final AppAccount account;
  final ValueChanged<SolarDrawerAction> onActionSelected;
  final Future<void> Function() onSignOut;

  @override
  Widget build(BuildContext context) {
    return Drawer(
      width: MediaQuery.sizeOf(context).width * 0.78,
      backgroundColor: Colors.white,
      child: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(28, 20, 24, 24),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Row(
                children: <Widget>[
                  const Text(
                    'Team ',
                    style: TextStyle(
                      color: Color(0xFF6F748B),
                      fontSize: 18,
                      fontStyle: FontStyle.italic,
                    ),
                  ),
                  SolarTeamLinkText(
                    teamNumber: account.team.number,
                    teamId: account.team.id,
                    teamName: account.team.teamName,
                    organization: account.team.organization,
                    robotName: account.team.robotName,
                    grade: account.team.grade,
                    style: const TextStyle(
                      color: Color(0xFF6F748B),
                      fontSize: 18,
                      fontStyle: FontStyle.italic,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Text(
                account.fullName,
                style: const TextStyle(
                  color: Color(0xFF16182C),
                  fontSize: 28,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: 42),
              _DrawerItem(
                key: const ValueKey<String>('drawer-profile'),
                icon: Icons.person_outline_rounded,
                label: 'My Profile',
                onTap: () => onActionSelected(SolarDrawerAction.profile),
              ),
              _DrawerItem(
                key: const ValueKey<String>('drawer-settings'),
                icon: Icons.settings_outlined,
                label: 'Settings',
                onTap: () => onActionSelected(SolarDrawerAction.settings),
              ),
              _DrawerItem(
                key: const ValueKey<String>('drawer-calendar'),
                icon: Icons.calendar_month_outlined,
                label: 'Calendar',
                onTap: () => onActionSelected(SolarDrawerAction.calendar),
              ),
              _DrawerItem(
                key: const ValueKey<String>('drawer-sign-out'),
                icon: Icons.logout_rounded,
                label: 'Sign Out',
                onTap: () async {
                  Navigator.of(context).pop();
                  await onSignOut();
                },
              ),
              const Spacer(),
            ],
          ),
        ),
      ),
    );
  }
}

class SolarBottomNavBar extends StatelessWidget {
  const SolarBottomNavBar({
    required this.current,
    required this.onSelected,
    super.key,
  });

  final SolarNavDestination? current;
  final ValueChanged<SolarNavDestination> onSelected;

  static const List<(SolarNavDestination, String, IconData, String)> _tabs =
      <(SolarNavDestination, String, IconData, String)>[
        (SolarNavDestination.home, 'Home', Icons.home_outlined, 'nav-home'),
        (
          SolarNavDestination.calendar,
          'Events',
          Icons.calendar_today_outlined,
          'nav-calendar',
        ),
        (
          SolarNavDestination.rankings,
          'Rankings',
          Icons.emoji_events_outlined,
          'nav-rankings',
        ),
        (SolarNavDestination.tools, 'Tools', Icons.timer_outlined, 'nav-tools'),
      ];

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: ink.bg,
        border: Border(top: BorderSide(color: ink.line)),
      ),
      child: SafeArea(
        top: false,
        minimum: const EdgeInsets.only(bottom: 8),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(24, 8, 24, 4),
          child: Row(
            children: <Widget>[
              for (final (destination, label, icon, key) in _tabs)
                Expanded(
                  child: _BottomBarItem(
                    key: ValueKey<String>(key),
                    icon: icon,
                    label: label,
                    selected: current == destination,
                    onTap: () => onSelected(destination),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _BottomBarItem extends StatelessWidget {
  const _BottomBarItem({
    required this.icon,
    required this.label,
    required this.selected,
    required this.onTap,
    super.key,
  });

  final IconData icon;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Semantics(
      label: label,
      selected: selected,
      button: true,
      child: InkResponse(
        onTap: onTap,
        radius: 32,
        child: SizedBox(
          height: 52,
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: <Widget>[
              AnimatedContainer(
                duration: const Duration(milliseconds: 200),
                curve: Curves.easeOutCubic,
                width: 56,
                height: 30,
                decoration: BoxDecoration(
                  color: selected ? ink.pill : Colors.transparent,
                  borderRadius: BorderRadius.circular(15),
                ),
                child: Icon(
                  icon,
                  size: 21,
                  color: selected ? ink.ink : ink.muted,
                ),
              ),
              if (selected) ...<Widget>[
                const SizedBox(height: 3),
                Text(
                  label,
                  style: TextStyle(
                    color: ink.ink,
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _MenuLine extends StatelessWidget {
  const _MenuLine({required this.width, required this.color});

  final double width;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: width,
      height: 3.2,
      decoration: BoxDecoration(
        color: color,
        borderRadius: BorderRadius.circular(99),
      ),
    );
  }
}

class _DrawerItem extends StatelessWidget {
  const _DrawerItem({
    required this.icon,
    required this.label,
    required this.onTap,
    super.key,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: ListTile(
        contentPadding: EdgeInsets.zero,
        minLeadingWidth: 22,
        leading: Icon(icon, color: const Color(0xFF7B7F92), size: 28),
        title: Text(
          label,
          style: const TextStyle(
            color: Color(0xFF16182C),
            fontSize: 18,
            fontWeight: FontWeight.w500,
          ),
        ),
        onTap: onTap,
      ),
    );
  }
}
