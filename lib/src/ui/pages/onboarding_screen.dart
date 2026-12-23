import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/physics.dart';
import 'package:flutter/services.dart';

import '../../app/app_session_controller.dart';
import '../../app/solar_app_scope.dart';
import '../../core/api_exception.dart';
import '../models/app_account.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_kit.dart';
import '../widgets/solar_links.dart';
import '../widgets/solar_team_picker.dart';
import 'home_screen.dart';
import 'sign_in_screen.dart';

/// First run: a welcome, then one question per page. Everything rides on a
/// single position that a finger can drag and a spring lets go of, so pages,
/// the progress line and the button all move together.
class OnboardingScreen extends StatefulWidget {
  const OnboardingScreen({super.key});

  static const routeName = '/onboarding';

  @override
  State<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends State<OnboardingScreen>
    with SingleTickerProviderStateMixin {
  static const int _welcome = 0;
  static const int _teamPage = 1;
  static const int _namePage = 2;
  static const int _followPage = 3;
  static const int _dayPage = 4;
  static const int _lookPage = 5;

  late final AnimationController _position = AnimationController.unbounded(
    vsync: this,
    value: 0,
  );
  final TextEditingController _team = TextEditingController();
  final TextEditingController _name = TextEditingController();
  final TextEditingController _follow = TextEditingController();
  final FocusNode _teamFocus = FocusNode();
  final FocusNode _nameFocus = FocusNode();
  final FocusNode _followFocus = FocusNode();
  List<String> _following = const <String>[];
  AppThemeModePreference? _pickedTheme;

  /// Null until picked: then the team's grade on RobotEvents is used.
  String? _grade;
  bool _countMatches = false;
  bool _adjustForDelays = false;
  bool _offline = false;
  int _page = _welcome;
  bool _finishing = false;

  Timer? _lookup;
  String? _found;

  @override
  void initState() {
    super.initState();
    _team.addListener(_teamChanged);
    _name.addListener(_refresh);
    _follow.addListener(_refresh);
  }

  @override
  void dispose() {
    _lookup?.cancel();
    _position.dispose();
    _team.dispose();
    _name.dispose();
    _follow.dispose();
    _teamFocus.dispose();
    _nameFocus.dispose();
    _followFocus.dispose();
    super.dispose();
  }

  void _refresh() => setState(() {});

  String get _teamNumber => _team.text.trim();

  /// The furthest page you can get to: no going past the team number
  /// without one.
  int get _reach => _teamNumber.isEmpty ? _teamPage : _lookPage;

  /// Looks the number up as it is typed and shows whose it is.
  void _teamChanged() {
    final number = _teamNumber;
    final controller = SolarAppScope.of(context);
    setState(() => _found = _describe(controller, number));
    _lookup?.cancel();
    if (number.length < 3 || _found != null) return;
    _lookup = Timer(const Duration(milliseconds: 350), () async {
      await controller.preloadLiveSearchTeams(number);
      if (!mounted || _teamNumber != number) return;
      setState(() => _found = _describe(controller, number));
    });
  }

  String? _describe(AppSessionController controller, String number) {
    final team = controller
        .searchCachedTeams(number)
        .where((t) => t.number.trim().toUpperCase() == number)
        .firstOrNull;
    if (team == null) return null;
    final text = <String>[
      team.teamName.trim(),
      solarPlace(team.location),
    ].where((p) => p.isNotEmpty).join(', ');
    return text.isEmpty ? null : text;
  }

  void _go(int page, {double velocity = 0}) {
    final next = page.clamp(_welcome, _reach);
    if (next != _page) {
      HapticFeedback.selectionClick();
      setState(() => _page = next);
      switch (next) {
        case _teamPage:
          _teamFocus.requestFocus();
        case _namePage:
          _nameFocus.requestFocus();
        case _followPage:
          _followFocus.requestFocus();
        default:
          FocusScope.of(context).unfocus();
      }
    }
    if (MediaQuery.disableAnimationsOf(context)) {
      _position.value = next.toDouble();
      return;
    }
    _position.animateWith(
      SpringSimulation(
        const SpringDescription(mass: 1, stiffness: 190, damping: 25),
        _position.value,
        next.toDouble(),
        velocity,
      )..tolerance = const Tolerance(distance: 0.001, velocity: 0.01),
    );
  }

  void _dragged(DragUpdateDetails details) {
    final width = MediaQuery.sizeOf(context).width;
    var by = -details.delta.dx / width;
    final past =
        (_position.value <= 0 && by < 0) ||
        (_position.value >= _reach && by > 0);
    if (past) by *= 0.25;
    _position.value += by;
  }

  void _released(DragEndDetails details) {
    final speed =
        -(details.primaryVelocity ?? 0) / MediaQuery.sizeOf(context).width;
    final target = speed.abs() > 0.6
        ? (speed > 0 ? _page + 1 : _page - 1)
        : _position.value.round();
    _go(target, velocity: speed);
  }

  void _next() {
    if (_page == _followPage && _follow.text.isNotEmpty) {
      final typed = _follow.text.trim();
      _follow.clear();
      if (!_following.contains(typed)) {
        setState(() => _following = <String>[..._following, typed]);
      }
    }
    if (_page == _lookPage) {
      unawaited(_finish());
    } else {
      _go(_page + 1);
    }
  }

  Future<void> _finish() async {
    setState(() => _finishing = true);
    final controller = SolarAppScope.of(context);
    try {
      final name = _name.text.trim();
      await controller.createLocalAccount(
        teamNumber: _teamNumber,
        fullName: name.isEmpty ? null : name,
      );
      if (_following.isNotEmpty) {
        await controller.setFollowMode(AppFollowMode.multi);
        await controller.setFavoriteTeamNumbers(_following);
      }
      await controller.completeOnboarding(
        themeModePreference: _pickedTheme,
        gradeLevel: _grade,
        countMatchesUntilNext: _countMatches,
        adjustForDelays: _adjustForDelays,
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
    final ink = SolarInk.of(context);
    final controller = SolarAppScope.of(context);
    final empty = switch (_page) {
      _namePage => _name.text.trim().isEmpty,
      _followPage => _following.isEmpty && _follow.text.isEmpty,
      _ => false,
    };
    final blocked = _page == _teamPage && _teamNumber.isEmpty;
    final label = switch (_page) {
      _welcome => 'Get started',
      _lookPage => 'Done',
      _ => empty ? 'Skip' : 'Continue',
    };

    return PopScope(
      canPop: _page == _welcome,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _go(_page - 1);
      },
      child: AnnotatedRegion<SystemUiOverlayStyle>(
        value: ink.dark
            ? SystemUiOverlayStyle.light
            : SystemUiOverlayStyle.dark,
        child: Scaffold(
          backgroundColor: ink.bg,
          body: SafeArea(
            child: GestureDetector(
              behavior: HitTestBehavior.translucent,
              onHorizontalDragUpdate: _dragged,
              onHorizontalDragEnd: _released,
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 560),
                  child: Column(
                    children: <Widget>[
                      _TopBar(
                        position: _position,
                        last: _lookPage,
                        page: _page,
                        onBack: () => _go(_page - 1),
                      ),
                      Expanded(
                        child: Stack(
                          fit: StackFit.expand,
                          children: <Widget>[
                            _Layer(
                              index: _welcome,
                              position: _position,
                              builder: (drift) => _WelcomePage(drift: drift),
                            ),
                            _Layer(
                              index: _teamPage,
                              position: _position,
                              builder: (drift) => _Question(
                                drift: drift,
                                title: "What's your team number?",
                                note: _found,
                                child: SolarBigField(
                                  key: const ValueKey<String>(
                                    'onboarding-team',
                                  ),
                                  label: 'Team number',
                                  hint: '98601B',
                                  size: 60,
                                  controller: _team,
                                  focusNode: _teamFocus,
                                  capitalization: TextCapitalization.characters,
                                  formatters: const <TextInputFormatter>[
                                    SolarTeamNumberFormatter(),
                                  ],
                                  onSubmitted: blocked ? null : _next,
                                ),
                              ),
                            ),
                            _Layer(
                              index: _namePage,
                              position: _position,
                              builder: (drift) => _Question(
                                drift: drift,
                                title: "What's your name?",
                                child: SolarBigField(
                                  key: const ValueKey<String>(
                                    'onboarding-name',
                                  ),
                                  label: 'Your name',
                                  hint: 'First name',
                                  controller: _name,
                                  focusNode: _nameFocus,
                                  capitalization: TextCapitalization.words,
                                  autofillHints: const <String>[
                                    AutofillHints.givenName,
                                  ],
                                  onSubmitted: _next,
                                ),
                              ),
                            ),
                            _Layer(
                              index: _followPage,
                              position: _position,
                              builder: (drift) => _Question(
                                drift: drift,
                                title: 'Following any other teams?',
                                child: SolarTeamPicker(
                                  teams: _following,
                                  input: _follow,
                                  focusNode: _followFocus,
                                  onChanged: (teams) => setState(
                                    () => _following = teams
                                        .where((t) => t != _teamNumber)
                                        .toList(),
                                  ),
                                ),
                              ),
                            ),
                            _Layer(
                              index: _dayPage,
                              position: _position,
                              builder: (drift) => _Question(
                                drift: drift,
                                title: 'High school or middle school?',
                                child: _MatchDayOptions(
                                  grade: _grade ?? controller.gradeLevel,
                                  countMatches: _countMatches,
                                  adjustForDelays: _adjustForDelays,
                                  offline: _offline,
                                  onGrade: (v) => setState(() => _grade = v),
                                  onCountMatches: (v) =>
                                      setState(() => _countMatches = v),
                                  onAdjust: (v) =>
                                      setState(() => _adjustForDelays = v),
                                  onOffline: (v) =>
                                      setState(() => _offline = v),
                                ),
                              ),
                            ),
                            _Layer(
                              index: _lookPage,
                              position: _position,
                              builder: (drift) => _Question(
                                drift: drift,
                                title: 'Light or dark?',
                                child: _LookPicker(
                                  selected: controller.themeModePreference,
                                  onSelected: (theme) {
                                    HapticFeedback.selectionClick();
                                    // Takes effect at once, so you see it.
                                    setState(() => _pickedTheme = theme);
                                    unawaited(
                                      controller.setThemeModePreference(theme),
                                    );
                                  },
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                      Padding(
                        padding: const EdgeInsets.fromLTRB(24, 8, 24, 16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: <Widget>[
                            AnimatedOpacity(
                              duration: const Duration(milliseconds: 200),
                              opacity: blocked ? 0.3 : 1,
                              child: SolarPillButton(
                                key: const ValueKey<String>('onboarding-next'),
                                label: label,
                                primary: !empty,
                                loading: _finishing,
                                onTap: blocked ? null : _next,
                              ),
                            ),
                            _WelcomeFooter(
                              position: _position,
                              onSignIn: controller.hasCloudAccounts
                                  ? () => Navigator.of(
                                      context,
                                    ).pushNamed(SignInScreen.routeName)
                                  : null,
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Moves a page's parts at different speeds as the page comes and goes.
class _Drift {
  const _Drift(this.offset, this.width);

  /// 0 on screen, 1 a page to the right, -1 a page to the left.
  final double offset;
  final double width;

  Widget call(double depth, Widget child) => Transform.translate(
    offset: Offset(offset * width * (0.55 + depth * 0.35), 0),
    child: Opacity(
      opacity: (1 - offset.abs() * (1.3 + depth * 0.5)).clamp(0.0, 1.0),
      child: child,
    ),
  );
}

/// One page in the stack. Pages stay alive off screen, so a field can take
/// focus (and keep the keyboard up) before its page has slid in.
class _Layer extends StatelessWidget {
  const _Layer({
    required this.index,
    required this.position,
    required this.builder,
  });

  final int index;
  final Animation<double> position;
  final Widget Function(_Drift drift) builder;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) => AnimatedBuilder(
      animation: position,
      builder: (context, _) {
        final offset = index - position.value;
        final hidden = offset.abs() >= 0.98;
        return Offstage(
          offstage: hidden,
          child: TickerMode(
            enabled: !hidden,
            child: IgnorePointer(
              ignoring: offset.abs() > 0.5,
              child: builder(_Drift(offset, box.maxWidth)),
            ),
          ),
        );
      },
    ),
  );
}

class _TopBar extends StatelessWidget {
  const _TopBar({
    required this.position,
    required this.last,
    required this.page,
    required this.onBack,
  });

  final Animation<double> position;
  final int last;
  final int page;
  final VoidCallback onBack;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return AnimatedBuilder(
      animation: position,
      builder: (context, _) {
        final shown = position.value.clamp(0.0, 1.0);
        return IgnorePointer(
          ignoring: page == 0,
          child: ExcludeSemantics(
            excluding: page == 0,
            child: Opacity(
              opacity: shown,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(12, 8, 24, 0),
                child: Row(
                  children: <Widget>[
                    SolarBackButton(onBack: onBack),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Semantics(
                        label: 'Step $page of $last',
                        child: ClipRRect(
                          borderRadius: BorderRadius.circular(2),
                          child: Stack(
                            children: <Widget>[
                              Container(height: 3, color: ink.line),
                              FractionallySizedBox(
                                widthFactor: (position.value / last).clamp(
                                  0.0,
                                  1.0,
                                ),
                                child: Container(height: 3, color: ink.ink),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        );
      },
    );
  }
}

class _Question extends StatelessWidget {
  const _Question({
    required this.drift,
    required this.title,
    required this.child,
    this.note,
  });

  final _Drift drift;
  final String title;
  final Widget child;

  /// A quiet line under the answer, such as whose number it is.
  final String? note;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(24, 36, 24, 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          drift(
            0,
            Text(
              title,
              style: TextStyle(
                color: ink.sub,
                fontSize: 20,
                height: 1.3,
                fontWeight: FontWeight.w500,
                letterSpacing: -0.3,
              ),
            ),
          ),
          const SizedBox(height: 18),
          drift(1, child),
          AnimatedSwitcher(
            duration: const Duration(milliseconds: 260),
            transitionBuilder: (child, animation) => FadeTransition(
              opacity: animation,
              child: SlideTransition(
                position: Tween<Offset>(
                  begin: const Offset(0, -0.4),
                  end: Offset.zero,
                ).animate(animation),
                child: child,
              ),
            ),
            child: note == null
                ? const SizedBox(width: double.infinity)
                : Padding(
                    key: ValueKey<String>(note!),
                    padding: const EdgeInsets.only(top: 14),
                    child: SizedBox(
                      width: double.infinity,
                      child: drift(
                        1.6,
                        Text(
                          note!,
                          style: TextStyle(color: ink.muted, fontSize: 16),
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

/// Sign in and the small print; folds away as the questions slide in.
class _WelcomeFooter extends StatelessWidget {
  const _WelcomeFooter({required this.position, required this.onSignIn});

  final Animation<double> position;
  final VoidCallback? onSignIn;

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: position,
    builder: (context, child) {
      final shown = (1 - position.value).clamp(0.0, 1.0);
      return ClipRect(
        child: Align(
          alignment: Alignment.topCenter,
          heightFactor: shown,
          child: Opacity(
            opacity: shown,
            child: IgnorePointer(
              ignoring: shown < 0.5,
              child: ExcludeSemantics(excluding: shown < 0.5, child: child),
            ),
          ),
        ),
      );
    },
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        if (onSignIn != null) ...<Widget>[
          const SizedBox(height: 8),
          SolarPillButton(
            label: 'I have an account',
            primary: false,
            onTap: onSignIn,
          ),
        ],
        const SizedBox(height: 14),
        const SolarLegalText(lead: ''),
      ],
    ),
  );
}

/// The welcome: match cards dealt one after another, like a day at an event.
class _WelcomePage extends StatelessWidget {
  const _WelcomePage({required this.drift});

  final _Drift drift;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return LayoutBuilder(
      builder: (context, box) => SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(24, 0, 24, 20),
        child: ConstrainedBox(
          constraints: BoxConstraints(
            minHeight: math.max(0, box.maxHeight - 20),
          ),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              SizedBox(height: box.maxHeight < 500 ? 0 : 24),
              drift(1.2, const _DealtMatches()),
              SizedBox(height: box.maxHeight < 500 ? 16 : 40),
              Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  drift(
                    0.4,
                    Text('SolarScout', style: solarTitleStyle(ink, size: 40)),
                  ),
                  const SizedBox(height: 8),
                  drift(
                    0,
                    Text(
                      'Match times, scores and rankings for VEX\u{00A0}V5.',
                      style: TextStyle(
                        color: ink.sub,
                        fontSize: 17,
                        height: 1.4,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
            ],
          ),
        ),
      ),
    );
  }
}

typedef _Sample = ({
  String match,
  String time,
  bool red,
  List<String> ours,
  List<String> theirs,
});

class _DealtMatches extends StatefulWidget {
  const _DealtMatches();

  @override
  State<_DealtMatches> createState() => _DealtMatchesState();
}

class _DealtMatchesState extends State<_DealtMatches>
    with SingleTickerProviderStateMixin {
  static const List<_Sample> _samples = <_Sample>[
    (
      match: 'Q12',
      time: '9:40 AM',
      red: true,
      ours: <String>['98601B', '8737H'],
      theirs: <String>['90262A', '3588T'],
    ),
    (
      match: 'Q27',
      time: '11:15 AM',
      red: false,
      ours: <String>['98601B', '1727A'],
      theirs: <String>['5225B', '2011C'],
    ),
    (
      match: 'Q41',
      time: '2:05 PM',
      red: true,
      ours: <String>['98601B', '15442X'],
      theirs: <String>['687G', '92821A'],
    ),
  ];

  late final AnimationController _deal = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 900),
  )..addStatusListener(_dealt);
  Timer? _rest;
  int _top = 0;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (MediaQuery.disableAnimationsOf(context)) {
      _rest?.cancel();
      _rest = null;
    } else {
      _rest ??= _wait();
    }
  }

  Timer _wait() => Timer(const Duration(milliseconds: 2200), () {
    if (mounted) _deal.forward(from: 0);
  });

  void _dealt(AnimationStatus status) {
    if (status != AnimationStatus.completed) return;
    setState(() => _top++);
    _deal.value = 0;
    _rest = _wait();
  }

  @override
  void dispose() {
    _rest?.cancel();
    _deal.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ExcludeSemantics(
    child: SizedBox(
      height: 246,
      child: AnimatedBuilder(
        animation: _deal,
        builder: (context, _) {
          final leave = Curves.easeInCubic.transform(_deal.value);
          final rise = Curves.easeOutCubic.transform(_deal.value);
          return Stack(
            clipBehavior: Clip.none,
            children: <Widget>[
              for (var depth = 3; depth >= 0; depth--)
                _card(depth, leave: leave, rise: rise),
            ],
          );
        },
      ),
    ),
  );

  /// Depth 0 is the card on top (on its way out while dealing); the ones
  /// behind it step forward.
  Widget _card(int depth, {required double leave, required double rise}) {
    final sample = _samples[(_top + depth) % _samples.length];
    final back = depth == 0 ? 0.0 : depth - rise;
    return Positioned(
      left: 0,
      right: 0,
      bottom: 0,
      child: Opacity(
        opacity: depth == 0
            // Solid until it is nearly gone, so the two never read as one.
            ? ((1 - leave) * 5).clamp(0.0, 1.0)
            : (1 - (back - 1).clamp(0.0, 2.0)).clamp(0.0, 1.0),
        child: Transform(
          alignment: Alignment.bottomCenter,
          transform: Matrix4.identity()
            ..translateByDouble(
              depth == 0 ? -leave * 560 : 0,
              depth == 0 ? leave * 30 : -back * 24,
              0,
              1,
            )
            ..rotateZ(depth == 0 ? -leave * 0.16 : 0)
            ..scaleByDouble(1 - back * 0.07, 1 - back * 0.07, 1, 1),
          child: _SampleCard(sample: sample),
        ),
      ),
    );
  }
}

class _SampleCard extends StatelessWidget {
  const _SampleCard({required this.sample});

  final _Sample sample;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    Widget teams(List<String> numbers, bool red, bool end) => Column(
      crossAxisAlignment: end
          ? CrossAxisAlignment.end
          : CrossAxisAlignment.start,
      children: <Widget>[
        for (final number in numbers)
          Text(
            number,
            style: TextStyle(
              color: red ? ink.redOnCard : ink.blueOnCard,
              fontSize: 17,
              height: 1.4,
              fontWeight: number == '98601B'
                  ? FontWeight.w700
                  : FontWeight.w500,
            ),
          ),
      ],
    );
    return Container(
      height: 188,
      padding: const EdgeInsets.fromLTRB(24, 22, 24, 20),
      decoration: BoxDecoration(
        color: sample.red ? ink.redCard : ink.blueCard,
        borderRadius: BorderRadius.circular(30),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Expanded(
                child: Text(
                  sample.match,
                  style: TextStyle(
                    color: ink.ink,
                    fontSize: 54,
                    height: 1,
                    fontWeight: FontWeight.w500,
                    letterSpacing: -2.6,
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text(
                  sample.time,
                  style: TextStyle(
                    color: ink.ink,
                    fontSize: 15,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
          const Spacer(),
          Row(
            children: <Widget>[
              Expanded(child: teams(sample.ours, sample.red, false)),
              teams(sample.theirs, !sample.red, true),
            ],
          ),
        ],
      ),
    );
  }
}

/// Division, how the next match is counted down, and what to do when an
/// event runs late or the Wi-Fi drops. All of it is also in Profile.
class _MatchDayOptions extends StatelessWidget {
  const _MatchDayOptions({
    required this.grade,
    required this.countMatches,
    required this.adjustForDelays,
    required this.offline,
    required this.onGrade,
    required this.onCountMatches,
    required this.onAdjust,
    required this.onOffline,
  });

  final String grade;
  final bool countMatches;
  final bool adjustForDelays;
  final bool offline;
  final ValueChanged<String> onGrade;
  final ValueChanged<bool> onCountMatches;
  final ValueChanged<bool> onAdjust;
  final ValueChanged<bool> onOffline;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        SolarSegments(
          key: const ValueKey<String>('onboarding-grade'),
          labels: const <String>['High School', 'Middle School'],
          selected: grade,
          onSelected: onGrade,
        ),
        const SizedBox(height: 24),
        Text('Next match countdown', style: solarLabelStyle(ink)),
        const SizedBox(height: 10),
        SolarSegments(
          key: const ValueKey<String>('onboarding-countdown'),
          labels: const <String>['Time', 'Matches away'],
          selected: countMatches ? 'Matches away' : 'Time',
          onSelected: (v) => onCountMatches(v != 'Time'),
        ),
        const SizedBox(height: 16),
        SolarRow(
          key: const ValueKey<String>('onboarding-delays'),
          padding: EdgeInsets.zero,
          title: 'Adjust for delays',
          subtitle: 'Move times and alerts when an event runs late',
          trailing: Switch.adaptive(
            value: adjustForDelays,
            activeTrackColor: ink.on,
            onChanged: solarHapticValue(onAdjust),
          ),
        ),
        SolarRow(
          key: const ValueKey<String>('onboarding-offline'),
          padding: EdgeInsets.zero,
          divider: false,
          title: 'Offline mode',
          subtitle: 'Keep your events on this phone',
          trailing: Switch.adaptive(
            value: offline,
            activeTrackColor: ink.on,
            onChanged: solarHapticValue(onOffline),
          ),
        ),
      ],
    );
  }
}

/// Three little phones: like the system, light, dark.
class _LookPicker extends StatelessWidget {
  const _LookPicker({required this.selected, required this.onSelected});

  final AppThemeModePreference selected;
  final ValueChanged<AppThemeModePreference> onSelected;

  @override
  Widget build(BuildContext context) => Row(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: <Widget>[
      for (final (theme, label) in const <(AppThemeModePreference, String)>[
        (AppThemeModePreference.system, 'Match phone'),
        (AppThemeModePreference.light, 'Light'),
        (AppThemeModePreference.dark, 'Dark'),
      ]) ...<Widget>[
        if (theme != AppThemeModePreference.system) const SizedBox(width: 12),
        Expanded(
          child: _LookOption(
            theme: theme,
            label: label,
            selected: theme == selected,
            onTap: () => onSelected(theme),
          ),
        ),
      ],
    ],
  );
}

class _LookOption extends StatelessWidget {
  const _LookOption({
    required this.theme,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final AppThemeModePreference theme;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    const duration = Duration(milliseconds: 260);
    return Semantics(
      button: true,
      selected: selected,
      label: label,
      excludeSemantics: true,
      child: SolarPressable(
        onTap: onTap,
        child: Column(
          children: <Widget>[
            AnimatedContainer(
              duration: duration,
              curve: Curves.easeOutCubic,
              padding: EdgeInsets.all(selected ? 10 : 14),
              decoration: BoxDecoration(
                color: selected ? ink.card : ink.chip,
                borderRadius: BorderRadius.circular(24),
              ),
              child: AspectRatio(
                aspectRatio: 0.56,
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(14),
                  child: switch (theme) {
                    AppThemeModePreference.light => const _MiniHome(
                      SolarInk.light,
                    ),
                    AppThemeModePreference.dark => const _MiniHome(
                      SolarInk.darkInk,
                    ),
                    AppThemeModePreference.system => const Stack(
                      fit: StackFit.expand,
                      children: <Widget>[
                        _MiniHome(SolarInk.light),
                        ClipPath(
                          clipper: _HalfClipper(),
                          child: _MiniHome(SolarInk.darkInk),
                        ),
                      ],
                    ),
                  },
                ),
              ),
            ),
            const SizedBox(height: 10),
            AnimatedDefaultTextStyle(
              duration: duration,
              style: TextStyle(
                color: selected ? ink.ink : ink.muted,
                fontSize: 13,
                fontWeight: FontWeight.w600,
                fontFamily: DefaultTextStyle.of(context).style.fontFamily,
              ),
              child: Text(label, textAlign: TextAlign.center),
            ),
          ],
        ),
      ),
    );
  }
}

/// The right half, cut on a slant.
class _HalfClipper extends CustomClipper<Path> {
  const _HalfClipper();

  @override
  Path getClip(Size size) => Path()
    ..moveTo(size.width * 0.68, 0)
    ..lineTo(size.width, 0)
    ..lineTo(size.width, size.height)
    ..lineTo(size.width * 0.32, size.height)
    ..close();

  @override
  bool shouldReclip(_HalfClipper oldClipper) => false;
}

/// The home page in miniature.
class _MiniHome extends StatelessWidget {
  const _MiniHome(this.ink);

  final SolarInk ink;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) {
      final u = box.maxWidth / 20;
      Widget bar(double width, double height, Color color) => Container(
        width: width * u,
        height: height * u,
        decoration: BoxDecoration(
          color: color,
          borderRadius: BorderRadius.circular(height * u / 2),
        ),
      );
      return Container(
        color: ink.bg,
        padding: EdgeInsets.fromLTRB(2 * u, 3 * u, 2 * u, 0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            bar(8, 1.8, ink.ink),
            SizedBox(height: 1.8 * u),
            Container(
              height: 9 * u,
              decoration: BoxDecoration(
                color: ink.card,
                borderRadius: BorderRadius.circular(2.4 * u),
              ),
            ),
            SizedBox(height: 2 * u),
            for (final width in const <double>[13, 10, 12]) ...<Widget>[
              bar(width, 1.1, ink.bone),
              SizedBox(height: 1.6 * u),
            ],
          ],
        ),
      );
    },
  );
}
