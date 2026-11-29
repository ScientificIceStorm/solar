import 'package:flutter/material.dart';

import '../../app/solar_app_scope.dart';
import '../../core/api_exception.dart';
import '../models/app_account.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_kit.dart';
import 'home_screen.dart';
import 'sign_in_screen.dart';

/// Welcome, then four short steps: your team, your program, match day and
/// your look.
/// Pages slide between each other; nothing is saved until Finish.
class OnboardingScreen extends StatefulWidget {
  const OnboardingScreen({
    super.key,
    this.previewOnly = false,
    this.initialCompetitionPreference,
  });

  static const routeName = '/onboarding';

  final bool previewOnly;
  final AppCompetitionPreference? initialCompetitionPreference;

  @override
  State<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends State<OnboardingScreen> {
  final PageController _pages = PageController();
  final TextEditingController _team = TextEditingController();
  final TextEditingController _name = TextEditingController();
  final TextEditingController _favorites = TextEditingController();
  late AppCompetitionPreference _competition =
      widget.initialCompetitionPreference ?? AppCompetitionPreference.vexV5;
  AppThemeModePreference _theme = AppThemeModePreference.system;
  bool _adjustForDelays = false;
  bool _countMatches = false;
  bool _offline = false;
  bool _finishing = false;

  @override
  void dispose() {
    _pages.dispose();
    _team.dispose();
    _name.dispose();
    _favorites.dispose();
    super.dispose();
  }

  void _go(int step) {
    FocusScope.of(context).unfocus();
    _pages.animateToPage(
      step,
      duration: const Duration(milliseconds: 380),
      curve: Curves.easeOutCubic,
    );
  }

  Future<void> _finish() async {
    if (widget.previewOnly) {
      Navigator.of(context).pop();
      return;
    }
    if (_team.text.trim().isEmpty) {
      solarToast(context, 'Enter your team number first.');
      _go(1);
      return;
    }
    setState(() => _finishing = true);
    final controller = SolarAppScope.of(context);
    try {
      final primary = _team.text.trim().toUpperCase();
      await controller.createLocalAccount(
        teamNumber: primary,
        fullName: _name.text.trim().isEmpty ? null : _name.text.trim(),
        competitionPreference: _competition,
      );
      final extra =
          _favorites.text
              .split(RegExp(r'[,\s]+'))
              .map((t) => t.trim().toUpperCase())
              .where((t) => t.isNotEmpty && t != primary)
              .toSet()
              .toList()
            ..sort();
      if (extra.isNotEmpty) {
        await controller.setFollowMode(AppFollowMode.multi);
        await controller.setFavoriteTeamNumbers(extra);
      }
      await controller.completeOnboarding(
        themeModePreference: _theme,
        competitionPreference: _competition,
        adjustForDelays: _adjustForDelays,
        countMatchesUntilNext: _countMatches,
        offlineMode: _offline,
      );
      if (!mounted) return;
      Navigator.of(
        context,
      ).pushNamedAndRemoveUntil(HomeScreen.routeName, (route) => false);
    } on SolarApiException catch (error) {
      if (mounted) solarToast(context, error.userMessage);
    } on FormatException catch (error) {
      if (mounted) solarToast(context, error.message);
    } finally {
      if (mounted) setState(() => _finishing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return SolarPage(
      padTop: false,
      child: PageView(
        controller: _pages,
        physics: const NeverScrollableScrollPhysics(),
        children: <Widget>[
          _Welcome(
            onStart: () => _go(1),
            onSignIn: () =>
                Navigator.of(context).pushNamed(SignInScreen.routeName),
          ),
          _Step(
            step: 1,
            title: 'Your team',
            subtitle: "We'll put its matches and rankings first.",
            onBack: () => _go(0),
            primary: 'Continue',
            onPrimary: () {
              if (_team.text.trim().isEmpty) {
                solarToast(context, 'Enter your team number.');
                return;
              }
              _go(2);
            },
            secondary: 'Skip',
            onSecondary: () => _go(2),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                SolarField(
                  key: const ValueKey<String>('onboarding-team'),
                  label: 'Team number',
                  controller: _team,
                  hint: '98601B',
                  textCapitalization: TextCapitalization.characters,
                ),
                const SizedBox(height: 14),
                SolarField(
                  label: 'Your name (optional)',
                  controller: _name,
                  hint: 'What should we call you?',
                  textCapitalization: TextCapitalization.words,
                  autofillHints: const <String>[AutofillHints.givenName],
                ),
              ],
            ),
          ),
          _Step(
            step: 2,
            title: 'Your program',
            subtitle: 'Events, teams and rankings follow this.',
            onBack: () => _go(1),
            primary: 'Continue',
            onPrimary: () => _go(3),
            secondary: 'Skip',
            onSecondary: () => _go(3),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                for (final value in AppCompetitionPreference.values)
                  _Choice(
                    label: _programLabel(value),
                    selected: value == _competition,
                    onTap: () => setState(() => _competition = value),
                  ),
                const SizedBox(height: 18),
                SolarField(
                  label: 'Other teams to follow (optional)',
                  controller: _favorites,
                  hint: '1698Z, 2145V',
                  textCapitalization: TextCapitalization.characters,
                ),
              ],
            ),
          ),
          _Step(
            step: 3,
            title: 'Match day',
            subtitle:
                'How your next match is counted down, and what the app '
                'does when an event runs late or the Wi-Fi drops.',
            onBack: () => _go(2),
            primary: 'Continue',
            onPrimary: () => _go(4),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                const _Heading('Count down to your next match by'),
                _Choice(
                  label: 'Time',
                  detail: 'In 24 min',
                  selected: !_countMatches,
                  onTap: () => setState(() => _countMatches = false),
                ),
                _Choice(
                  key: const ValueKey<String>('onboarding-count-matches'),
                  label: 'Matches',
                  detail: '3 matches away',
                  selected: _countMatches,
                  onTap: () => setState(() => _countMatches = true),
                ),
                const SizedBox(height: 22),
                _Toggle(
                  key: const ValueKey<String>('onboarding-delays-on'),
                  label: 'Adjust for delays',
                  detail:
                      'When an event falls behind, move your match times and '
                      'alerts back to match.',
                  value: _adjustForDelays,
                  onChanged: (v) => setState(() => _adjustForDelays = v),
                ),
                _Toggle(
                  key: const ValueKey<String>('onboarding-offline'),
                  label: 'Offline mode',
                  detail:
                      'Save your events on this phone, so they work without a '
                      'connection. Results update when you’re back online.',
                  value: _offline,
                  onChanged: (v) => setState(() => _offline = v),
                ),
              ],
            ),
          ),
          _Step(
            step: 4,
            title: 'Your look',
            subtitle: 'You can change these any time in your profile.',
            onBack: () => _go(3),
            primary: 'Finish',
            loading: _finishing,
            onPrimary: _finish,
            child: SolarSegments(
              labels: const <String>['System', 'Light', 'Dark'],
              selected: switch (_theme) {
                AppThemeModePreference.light => 'Light',
                AppThemeModePreference.dark => 'Dark',
                AppThemeModePreference.system => 'System',
              },
              onSelected: (label) => setState(
                () => _theme = switch (label) {
                  'Light' => AppThemeModePreference.light,
                  'Dark' => AppThemeModePreference.dark,
                  _ => AppThemeModePreference.system,
                },
              ),
            ),
          ),
        ],
      ),
    );
  }
}

String _programLabel(AppCompetitionPreference value) => switch (value) {
  AppCompetitionPreference.vexV5 => 'VEX V5',
  AppCompetitionPreference.vexIQ => 'VEX IQ',
  AppCompetitionPreference.vexU => 'VEX U',
  AppCompetitionPreference.vexAI => 'VEX AI',
};

class _Welcome extends StatelessWidget {
  const _Welcome({required this.onStart, required this.onSignIn});

  final VoidCallback onStart;
  final VoidCallback onSignIn;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final points = <(IconData, String, String)>[
      (
        Icons.schedule_rounded,
        'Your next match, first',
        'Field, time, alliance partners and a win chance.',
      ),
      (
        Icons.emoji_events_outlined,
        'Every team, ranked',
        'Skills, Solar ratings and event standings.',
      ),
      (
        Icons.timer_outlined,
        'Tools for the pits',
        'A skills timer, a score calculator and field notes.',
      ),
    ];
    return SafeArea(
      child: LayoutBuilder(
        builder: (context, box) => SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(24, 40, 24, 24),
          child: ConstrainedBox(
            constraints: BoxConstraints(minHeight: box.maxHeight - 64),
            child: IntrinsicHeight(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  // No logo here: the canvas Welcome leads with the words.
                  const SizedBox(height: 48),
                  Text(
                    'SolarScout',
                    style: TextStyle(
                      color: ink.muted,
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    'Scout every match,\nall season.',
                    style: solarTitleStyle(ink, size: 40),
                  ),
                  const SizedBox(height: 14),
                  Text(
                    'Schedules, scores and rankings for your VEX team, in one place.',
                    style: TextStyle(color: ink.sub, fontSize: 16, height: 1.5),
                  ),
                  const SizedBox(height: 30),
                  for (final (icon, title, body) in points)
                    Container(
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      decoration: BoxDecoration(
                        border: Border(top: BorderSide(color: ink.line)),
                      ),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          Icon(icon, color: ink.ink, size: 20),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: <Widget>[
                                Text(
                                  title,
                                  style: TextStyle(
                                    color: ink.ink,
                                    fontSize: 15,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                                Text(
                                  body,
                                  style: TextStyle(
                                    color: ink.muted,
                                    fontSize: 13,
                                    height: 1.45,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  const Spacer(),
                  const SizedBox(height: 24),
                  SolarPillButton(
                    key: const ValueKey<String>('onboarding-start'),
                    label: 'Get started',
                    onTap: onStart,
                  ),
                  const SizedBox(height: 10),
                  SolarPillButton(
                    label: 'I already have an account',
                    primary: false,
                    onTap: onSignIn,
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Step extends StatelessWidget {
  const _Step({
    required this.step,
    required this.title,
    required this.subtitle,
    required this.onBack,
    required this.primary,
    required this.onPrimary,
    required this.child,
    this.secondary,
    this.onSecondary,
    this.loading = false,
  });

  final int step;
  final String title;
  final String subtitle;
  final VoidCallback onBack;
  final String primary;
  final VoidCallback onPrimary;
  final String? secondary;
  final VoidCallback? onSecondary;
  final bool loading;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(24, 14, 24, 24),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Row(
              children: <Widget>[
                SolarRoundButton(
                  icon: Icons.arrow_back_rounded,
                  tooltip: 'Back',
                  style: SolarRoundButtonStyle.filled,
                  onTap: onBack,
                ),
                const SizedBox(width: 16),
                Expanded(
                  child: Row(
                    children: <Widget>[
                      for (var i = 1; i <= _stepCount; i++) ...<Widget>[
                        Expanded(
                          child: AnimatedContainer(
                            duration: const Duration(milliseconds: 300),
                            height: 4,
                            decoration: BoxDecoration(
                              color: i <= step ? ink.ink : ink.line,
                              borderRadius: BorderRadius.circular(2),
                            ),
                          ),
                        ),
                        if (i < _stepCount) const SizedBox(width: 6),
                      ],
                    ],
                  ),
                ),
              ],
            ),
            Expanded(
              child: ListView(
                padding: const EdgeInsets.only(top: 28, bottom: 16),
                children: <Widget>[
                  Text(
                    'Step $step of $_stepCount',
                    style: TextStyle(
                      color: ink.muted,
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(title, style: solarTitleStyle(ink)),
                  const SizedBox(height: 8),
                  Text(
                    subtitle,
                    style: TextStyle(
                      color: ink.muted,
                      fontSize: 15,
                      height: 1.5,
                    ),
                  ),
                  const SizedBox(height: 24),
                  child,
                ],
              ),
            ),
            SolarPillButton(label: primary, onTap: onPrimary, loading: loading),
            if (secondary != null) ...<Widget>[
              const SizedBox(height: 6),
              SolarPillButton(
                label: secondary!,
                primary: false,
                height: 48,
                onTap: onSecondary,
              ),
            ],
          ],
        ),
      ),
    );
  }
}

const int _stepCount = 4;

class _Heading extends StatelessWidget {
  const _Heading(this.text);
  final String text;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 2),
      child: Text(
        text,
        style: TextStyle(
          color: ink.muted,
          fontSize: 13,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}

class _Toggle extends StatelessWidget {
  const _Toggle({
    required this.label,
    required this.detail,
    required this.value,
    required this.onChanged,
    super.key,
  });

  final String label;
  final String detail;
  final bool value;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return SolarPressable(
      onTap: () => onChanged(!value),
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 14),
        decoration: BoxDecoration(
          border: Border(bottom: BorderSide(color: ink.line)),
        ),
        child: Row(
          children: <Widget>[
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    label,
                    style: TextStyle(
                      color: ink.ink,
                      fontSize: 16,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 3),
                  Text(
                    detail,
                    style: TextStyle(
                      color: ink.muted,
                      fontSize: 13,
                      height: 1.4,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 12),
            Switch.adaptive(
              value: value,
              activeTrackColor: ink.on,
              onChanged: onChanged,
            ),
          ],
        ),
      ),
    );
  }
}

class _Choice extends StatelessWidget {
  const _Choice({
    required this.label,
    required this.selected,
    required this.onTap,
    this.detail,
    super.key,
  });

  final String label;
  final String? detail;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return SolarPressable(
      onTap: onTap,
      child: Container(
        constraints: const BoxConstraints(minHeight: 56),
        decoration: BoxDecoration(
          border: Border(bottom: BorderSide(color: ink.line)),
        ),
        child: Row(
          children: <Widget>[
            Expanded(
              child: Padding(
                padding: EdgeInsets.symmetric(
                  vertical: detail == null ? 0 : 12,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      label,
                      style: TextStyle(
                        color: ink.ink,
                        fontSize: 16,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    if (detail != null) ...<Widget>[
                      const SizedBox(height: 2),
                      Text(
                        detail!,
                        style: TextStyle(color: ink.muted, fontSize: 13),
                      ),
                    ],
                  ],
                ),
              ),
            ),
            AnimatedContainer(
              duration: const Duration(milliseconds: 200),
              width: 22,
              height: 22,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                border: Border.all(
                  color: selected ? ink.ink : ink.line,
                  width: 2,
                ),
              ),
              alignment: Alignment.center,
              child: AnimatedScale(
                scale: selected ? 1 : 0,
                duration: const Duration(milliseconds: 200),
                curve: Curves.easeOutBack,
                child: Container(
                  width: 10,
                  height: 10,
                  decoration: BoxDecoration(
                    color: ink.ink,
                    shape: BoxShape.circle,
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
