import 'package:flutter/material.dart';

import '../../app/solar_app_scope.dart';
import '../../core/api_exception.dart';
import '../models/app_account.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_kit.dart';
import '../widgets/solar_startup_animation.dart';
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

  /// Null until picked: then the team's grade on RobotEvents is used.
  String? _grade;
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
        gradeLevel: _grade,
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
            title: 'Your division',
            subtitle: 'Rankings and search follow this.',
            onBack: () => _go(1),
            primary: 'Continue',
            onPrimary: () => _go(3),
            secondary: 'Skip',
            onSecondary: () => _go(3),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                SolarSegments(
                  key: const ValueKey<String>('onboarding-grade'),
                  labels: const <String>['High School', 'Middle School'],
                  selected: _grade ?? 'High School',
                  onSelected: (value) => setState(() => _grade = value),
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

class _Welcome extends StatelessWidget {
  const _Welcome({required this.onStart, required this.onSignIn});

  final VoidCallback onStart;
  final VoidCallback onSignIn;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final ready = SolarStartupAnimation.hasFinishedOf(context);
    final reduceMotion = MediaQuery.disableAnimationsOf(context);
    return SafeArea(
      child: LayoutBuilder(
        builder: (context, box) {
          final heroHeight = (box.maxHeight * 0.38).clamp(158.0, 264.0);
          return TweenAnimationBuilder<double>(
            tween: Tween<double>(begin: 0, end: ready || reduceMotion ? 1 : 0),
            duration: reduceMotion
                ? Duration.zero
                : const Duration(milliseconds: 910),
            builder: (context, progress, copy) {
              final pullback = Curves.easeOutCubic.transform(progress);
              final reveal = const Interval(
                0.20,
                0.82,
                curve: Curves.easeOut,
              ).transform(progress);
              return SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(24, 16, 24, 24),
                child: ConstrainedBox(
                  constraints: BoxConstraints(
                    minHeight: (box.maxHeight - 40).clamp(0.0, double.infinity),
                  ),
                  child: IntrinsicHeight(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        ExcludeSemantics(
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(28),
                            child: ColoredBox(
                              color: SolarOrbitMark.paper,
                              child: SizedBox(
                                height: heroHeight,
                                child: Center(
                                  child: Transform.translate(
                                    offset: Offset(
                                      48 * (1 - pullback),
                                      24 * (1 - pullback),
                                    ),
                                    child: Transform.rotate(
                                      angle: -0.19 * (1 - pullback),
                                      child: Transform.scale(
                                        scale: 1 + 1.55 * (1 - pullback),
                                        child: SolarOrbitMark(
                                          size: heroHeight * 0.615,
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(height: 26),
                        Opacity(
                          opacity: 0.55 + 0.45 * reveal,
                          child: Transform.translate(
                            offset: Offset(0, 8 * (1 - reveal)),
                            child: copy,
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
              );
            },
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text('SolarScout', style: solarLabelStyle(ink)),
                const SizedBox(height: 8),
                Text(
                  'Scout every match, all season.',
                  style: solarTitleStyle(ink, size: 38),
                ),
                const SizedBox(height: 10),
                Text(
                  'Track your VEX team’s schedule, see how teams stack up, '
                  'and get ready for your next match.',
                  style: TextStyle(color: ink.sub, fontSize: 16, height: 1.5),
                ),
              ],
            ),
          );
        },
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
                SolarBackButton(onBack: onBack),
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
              onChanged: solarHapticValue(onChanged),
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
