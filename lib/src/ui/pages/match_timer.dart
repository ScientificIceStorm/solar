import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter/services.dart';

import '../../app/app_session_controller.dart';
import '../../app/solar_app_scope.dart';
import '../../app/solar_ios_companion_service.dart';
import '../models/skills_run.dart';
import '../services/solar_sounds.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_kit.dart';
import '../widgets/solar_team_picker.dart';

/// One stretch of running clock.
class _Period {
  const _Period(this.name, this.seconds, {this.warnAt});

  final String name;
  final int seconds;

  /// Seconds left when the warning chirps.
  final int? warnAt;

  Duration get length => Duration(seconds: seconds);
}

const _Period _auton = _Period('Auton', 15);
const _Period _driver = _Period('Driver', 105, warnAt: 30);

/// V5RC times: 0:15 of auton then 1:45 of driving, and one minute for skills.
enum _Mode {
  match('Full match', <_Period>[_auton, _driver]),
  auton('Auton', <_Period>[_auton]),
  driver('Driver', <_Period>[_driver]),
  driverSkills('Driver skills', <_Period>[
    _Period('Driver skills', 60, warnAt: 10),
  ], kind: SkillsRunKind.driver),
  autonSkills('Auton skills', <_Period>[
    _Period('Auton skills', 60),
  ], kind: SkillsRunKind.auton);

  const _Mode(this.label, this.periods, {this.kind});

  final String label;
  final List<_Period> periods;

  /// Set when the run ends in a skills score.
  final SkillsRunKind? kind;
}

enum _State { ready, countdown, running, paused, between, done }

/// Match and skills timer with field sounds, and the skills scores you save.
class MatchTimer extends StatefulWidget {
  const MatchTimer({super.key});

  @override
  State<MatchTimer> createState() => _MatchTimerState();
}

class _MatchTimerState extends State<MatchTimer>
    with SingleTickerProviderStateMixin {
  static const Duration _countdown = Duration(seconds: 3);
  static const SolarIosCompanionService _device = SolarIosCompanionService();

  _Mode _mode = _Mode.match;
  _State _state = _State.ready;
  int _index = 0;
  bool _muted = false;

  /// What the clock had left when it last started, and has left now.
  Duration _from = Duration.zero;
  late final ValueNotifier<Duration> _left = ValueNotifier<Duration>(
    _period.length,
  );
  late final Ticker _ticker;

  final TextEditingController _score = TextEditingController();
  bool _entering = false;

  _Period get _period => _mode.periods[_index];

  @override
  void initState() {
    super.initState();
    _ticker = createTicker(_tick);
    SolarSounds.instance.prepare();
  }

  @override
  void dispose() {
    _ticker.dispose();
    _left.dispose();
    _score.dispose();
    unawaited(_device.keepAwake(false));
    unawaited(SolarSounds.instance.release());
    super.dispose();
  }

  void _play(SolarSound sound) {
    if (!_muted) unawaited(SolarSounds.instance.play(sound));
  }

  void _runClock(_State state, Duration from) {
    if (_ticker.isActive) _ticker.stop();
    _from = from;
    _state = state;
    _left.value = from;
    unawaited(_ticker.start());
    unawaited(_device.keepAwake(true));
  }

  void _stopClock(_State state) {
    if (_ticker.isActive) _ticker.stop();
    _state = state;
    unawaited(_device.keepAwake(false));
  }

  void _tick(Duration elapsed) {
    final before = _left.value;
    var left = _from - elapsed;
    if (left.isNegative) left = Duration.zero;
    // True on the frame the clock passes this mark.
    bool crossed(int seconds) {
      final mark = Duration(seconds: seconds);
      return before > mark && left <= mark;
    }

    if (_state == _State.countdown) {
      if (crossed(2) || crossed(1)) _play(SolarSound.tick);
      _left.value = left;
      if (left == Duration.zero) {
        _play(SolarSound.start);
        HapticFeedback.heavyImpact();
        setState(() => _runClock(_State.running, _period.length));
      }
      return;
    }

    final warnAt = _period.warnAt;
    if (warnAt != null && crossed(warnAt)) {
      _play(SolarSound.warning);
      HapticFeedback.mediumImpact();
    }
    _left.value = left;
    if (left > Duration.zero) return;
    HapticFeedback.heavyImpact();
    setState(() {
      if (_index + 1 < _mode.periods.length) {
        _play(SolarSound.stop);
        _stopClock(_State.between);
      } else {
        _play(SolarSound.end);
        _stopClock(_State.done);
        _entering = _mode.kind != null;
      }
    });
  }

  void _press() => setState(() {
    switch (_state) {
      case _State.ready:
        _play(SolarSound.tick);
        _runClock(_State.countdown, _countdown);
      case _State.countdown:
        _stopClock(_State.ready);
        _left.value = _period.length;
      case _State.running:
        _stopClock(_State.paused);
      case _State.paused:
        _runClock(_State.running, _left.value);
      case _State.between:
        _index++;
        _play(SolarSound.start);
        HapticFeedback.heavyImpact();
        _runClock(_State.running, _period.length);
      case _State.done:
        _reset();
    }
  });

  void _reset() {
    _stopClock(_State.ready);
    _index = 0;
    _left.value = _period.length;
    _entering = false;
    _score.clear();
  }

  Future<void> _save(SkillsRunKind kind) async {
    final score = int.tryParse(_score.text);
    if (score == null) return;
    await SolarAppScope.of(context).saveSkillsRun(kind: kind, score: score);
    if (!mounted) return;
    HapticFeedback.selectionClick();
    FocusScope.of(context).unfocus();
    setState(_reset);
  }

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final kind = _mode.kind;
    final action = switch (_state) {
      _State.ready => 'Start',
      _State.countdown => 'Cancel',
      _State.running => 'Pause',
      _State.paused => 'Resume',
      _State.between => 'Start driver',
      _State.done => 'Go again',
    };
    final status = switch (_state) {
      _State.ready =>
        _mode == _Mode.match ? '15 seconds of auton, then driver' : ' ',
      _State.countdown => 'Get ready',
      _State.running => _period.name,
      _State.paused => 'Paused',
      _State.between => 'Auton is over',
      _State.done => "Time's up",
    };

    return ListView(
      padding: const EdgeInsets.fromLTRB(0, 18, 0, 140),
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      children: <Widget>[
        SolarChipRow(
          labels: <String>[for (final mode in _Mode.values) mode.label],
          selected: _mode.label,
          onSelected: (label) => setState(() {
            _mode = _Mode.values.firstWhere((mode) => mode.label == label);
            _reset();
          }),
        ),
        const SizedBox(height: 40),
        _Clock(
          left: _left,
          total: _state == _State.countdown ? _countdown : _period.length,
          countdown: _state == _State.countdown,
        ),
        const SizedBox(height: 22),
        Text(
          status,
          key: const ValueKey<String>('timer-status'),
          textAlign: TextAlign.center,
          style: TextStyle(color: ink.sub, fontSize: 16),
        ),
        const SizedBox(height: 28),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20),
          child: Row(
            children: <Widget>[
              SolarRoundButton(
                icon: _muted
                    ? Icons.volume_off_rounded
                    : Icons.volume_up_rounded,
                tooltip: _muted ? 'Turn sound on' : 'Turn sound off',
                onTap: () => setState(() => _muted = !_muted),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: SolarPillButton(
                  key: const ValueKey<String>('timer-action'),
                  label: action,
                  primary: !_entering,
                  onTap: _press,
                ),
              ),
              const SizedBox(width: 10),
              SolarRoundButton(
                icon: Icons.replay_rounded,
                tooltip: 'Reset',
                onTap: () => setState(_reset),
              ),
            ],
          ),
        ),
        if (kind != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 36, 20, 0),
            child: _SkillsScores(
              kind: kind,
              entering: _entering,
              score: _score,
              onAdd: () => setState(() => _entering = true),
              onSave: () => unawaited(_save(kind)),
            ),
          ),
      ],
    );
  }
}

/// The time left, with a line that runs out under it. Repaints on its own so
/// the rest of the page stays still while it counts.
class _Clock extends StatelessWidget {
  const _Clock({
    required this.left,
    required this.total,
    required this.countdown,
  });

  final ValueNotifier<Duration> left;
  final Duration total;
  final bool countdown;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return RepaintBoundary(
      child: ValueListenableBuilder<Duration>(
        valueListenable: left,
        builder: (context, value, _) {
          final tenths = (value.inMilliseconds / 100).ceil();
          final seconds = tenths ~/ 10;
          final text = countdown
              ? '${(value.inMilliseconds / 1000).ceil()}'
              : '${seconds ~/ 60}:${(seconds % 60).toString().padLeft(2, '0')}';
          return Semantics(
            label: '$text left',
            excludeSemantics: true,
            child: Column(
              children: <Widget>[
                Text.rich(
                  TextSpan(
                    text: text,
                    children: <InlineSpan>[
                      if (!countdown)
                        TextSpan(
                          text: '.${tenths % 10}',
                          style: TextStyle(fontSize: 40, color: ink.muted),
                        ),
                    ],
                  ),
                  key: const ValueKey<String>('timer-clock'),
                  textAlign: TextAlign.center,
                  textScaler: TextScaler.noScaling,
                  style: TextStyle(
                    color: ink.ink,
                    fontSize: 112,
                    height: 1,
                    fontWeight: FontWeight.w500,
                    letterSpacing: -5.6,
                    fontFeatures: const <FontFeature>[
                      FontFeature.tabularFigures(),
                    ],
                  ),
                ),
                const SizedBox(height: 26),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 20),
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(2),
                    child: LinearProgressIndicator(
                      value: value.inMilliseconds / total.inMilliseconds,
                      minHeight: 4,
                      backgroundColor: ink.line,
                      color: ink.ink,
                    ),
                  ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}

/// Type in what you scored; the ones you saved are listed underneath.
class _SkillsScores extends StatelessWidget {
  const _SkillsScores({
    required this.kind,
    required this.entering,
    required this.score,
    required this.onAdd,
    required this.onSave,
  });

  final SkillsRunKind kind;
  final bool entering;
  final TextEditingController score;
  final VoidCallback onAdd;
  final VoidCallback onSave;

  @override
  Widget build(BuildContext context) {
    final controller = SolarAppScope.of(context);
    return AnimatedBuilder(
      animation: controller,
      builder: (context, _) => _content(context, controller),
    );
  }

  Widget _content(BuildContext context, AppSessionController controller) {
    final ink = SolarInk.of(context);
    final runs = controller.skillsRuns
        .where((run) => run.kind == kind)
        .toList(growable: false);
    int? best(SkillsRunKind kind) => controller.bestSkillsScore(kind);
    final driver = best(SkillsRunKind.driver);
    final auton = best(SkillsRunKind.auton);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        AnimatedSize(
          duration: MediaQuery.disableAnimationsOf(context)
              ? Duration.zero
              : const Duration(milliseconds: 260),
          curve: Curves.easeOutCubic,
          alignment: Alignment.topCenter,
          child: !entering
              ? const SizedBox(width: double.infinity)
              : Padding(
                  padding: const EdgeInsets.only(bottom: 34),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      Text(
                        'What did you score?',
                        style: TextStyle(color: ink.sub, fontSize: 17),
                      ),
                      const SizedBox(height: 10),
                      Row(
                        children: <Widget>[
                          Expanded(
                            child: SolarBigField(
                              key: const ValueKey<String>('skills-score'),
                              label: '${kind.label} skills score',
                              hint: '0',
                              controller: score,
                              size: 56,
                              keyboard: TextInputType.number,
                              action: TextInputAction.done,
                              formatters: <TextInputFormatter>[
                                FilteringTextInputFormatter.digitsOnly,
                                LengthLimitingTextInputFormatter(3),
                              ],
                              onSubmitted: onSave,
                            ),
                          ),
                          ValueListenableBuilder<TextEditingValue>(
                            valueListenable: score,
                            builder: (context, value, _) => SizedBox(
                              width: 120,
                              child: Opacity(
                                opacity: value.text.isEmpty ? 0.3 : 1,
                                child: SolarPillButton(
                                  key: const ValueKey<String>('skills-save'),
                                  label: 'Save',
                                  onTap: value.text.isEmpty ? null : onSave,
                                ),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
        ),
        Row(
          children: <Widget>[
            Expanded(
              child: Text(
                '${kind.label} scores',
                style: solarSectionStyle(ink),
              ),
            ),
            if (!entering)
              SolarRoundButton(
                key: const ValueKey<String>('skills-add'),
                icon: Icons.add_rounded,
                tooltip: 'Add a score',
                onTap: onAdd,
              ),
          ],
        ),
        if (driver != null || auton != null)
          Padding(
            padding: const EdgeInsets.only(top: 14, bottom: 8),
            child: Row(
              children: <Widget>[
                for (final (label, value) in <(String, int?)>[
                  ('Best driver', driver),
                  ('Best auton', auton),
                  ('Together', (driver ?? 0) + (auton ?? 0)),
                ])
                  Expanded(
                    child: SolarStat(
                      value: value == null ? '–' : '$value',
                      label: label,
                      valueSize: 24,
                    ),
                  ),
              ],
            ),
          ),
        if (runs.isEmpty)
          const SolarNote(
            'Nothing saved yet.',
            padding: EdgeInsets.only(top: 8),
          ),
        for (final run in runs)
          Dismissible(
            key: ValueKey<String>('run-${run.id}'),
            direction: DismissDirection.endToStart,
            background: Container(
              alignment: Alignment.centerRight,
              child: Text(
                'Delete',
                style: TextStyle(color: ink.red, fontWeight: FontWeight.w600),
              ),
            ),
            onDismissed: (_) => unawaited(controller.deleteSkillsRun(run.id)),
            child: SolarRow(
              padding: EdgeInsets.zero,
              title: '${run.score}',
              trailing: Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Text(
                    _when(run.at),
                    style: TextStyle(color: ink.muted, fontSize: 13),
                  ),
                  IconButton(
                    tooltip: 'Delete ${run.score}',
                    onPressed: () =>
                        unawaited(controller.deleteSkillsRun(run.id)),
                    icon: Icon(Icons.close_rounded, size: 18, color: ink.muted),
                  ),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

String _when(DateTime at) {
  final hour = at.hour % 12 == 0 ? 12 : at.hour % 12;
  return '${at.month}/${at.day}, $hour:${at.minute.toString().padLeft(2, '0')} '
      '${at.hour < 12 ? 'AM' : 'PM'}';
}
