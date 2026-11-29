import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../app/solar_app_scope.dart';
import '../theme/solar_ink.dart';
import '../pages/onboarding_screen.dart';
import 'solar_navigation.dart';
import 'solar_scaffold_metrics.dart';
import 'solar_screen_background.dart';

class SolarEventSubpageScaffold extends StatelessWidget {
  const SolarEventSubpageScaffold({
    required this.title,
    required this.subtitle,
    required this.body,
    super.key,
    this.headerBottom,
    this.bodyPadding = solarPageBodyPadding,
  });

  final String title;
  final String subtitle;
  final Widget body;
  final Widget? headerBottom;
  final EdgeInsetsGeometry bodyPadding;

  @override
  Widget build(BuildContext context) {
    final controller = SolarAppScope.of(context);
    final ink = SolarInk.of(context);
    final topInset = MediaQuery.paddingOf(context).top;
    final account = controller.currentAccount;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: ink.dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark,
      child: Scaffold(
        backgroundColor: ink.bg,
        extendBody: true,
        drawer: account == null
            ? null
            : SolarAppDrawer(
                account: account,
                onActionSelected: (action) {
                  Navigator.of(context).pop();
                  openSolarDrawerAction(context, action);
                },
                onSignOut: () async {
                  await controller.signOut();
                  if (!context.mounted) {
                    return;
                  }
                  Navigator.of(context).pushNamedAndRemoveUntil(
                    OnboardingScreen.routeName,
                    (route) => false,
                  );
                },
              ),
        body: SolarScreenBackground(
          padding: EdgeInsets.zero,
          respectSafeArea: false,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Padding(
                padding: EdgeInsets.fromLTRB(20, topInset + 14, 20, 8),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Row(
                      children: <Widget>[
                        SolarRoundButton(
                          key: const ValueKey<String>('subpage-back'),
                          icon: Icons.arrow_back_rounded,
                          tooltip: 'Back',
                          style: SolarRoundButtonStyle.filled,
                          onTap: () => Navigator.of(context).maybePop(),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Text(
                            subtitle,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(color: ink.muted, fontSize: 13),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 18),
                    Text(
                      title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: solarTitleStyle(ink),
                    ),
                    if (headerBottom != null) ...<Widget>[
                      const SizedBox(height: 16),
                      headerBottom!,
                    ],
                  ],
                ),
              ),
              Expanded(
                child: Padding(padding: bodyPadding, child: body),
              ),
            ],
          ),
        ),
        bottomNavigationBar: SolarBottomNavBar(
          current: null,
          onSelected: (destination) {
            navigateToSolarDestination(context, destination);
          },
        ),
      ),
    );
  }
}
