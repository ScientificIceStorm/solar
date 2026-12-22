import 'dart:async';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

/// The match timer's cues. Made for this app, not VEX's recordings.
enum SolarSound { tick, start, warning, stop, end }

/// Plays short cues over whatever else is playing, even with the ringer off:
/// a match timer you can't hear is no use.
class SolarSounds {
  SolarSounds._();

  static final SolarSounds instance = SolarSounds._();

  /// Tests listen here; nothing is played while it is set.
  @visibleForTesting
  static void Function(SolarSound sound)? debugOnPlay;

  final Map<SolarSound, Future<AudioPlayer?>> _players =
      <SolarSound, Future<AudioPlayer?>>{};

  /// Loads every cue, so the first one is on time.
  void prepare() {
    if (debugOnPlay != null) return;
    for (final sound in SolarSound.values) {
      unawaited(_player(sound));
    }
  }

  Future<AudioPlayer?> _player(SolarSound sound) =>
      _players[sound] ??= _load(sound);

  Future<AudioPlayer?> _load(SolarSound sound) async {
    try {
      final player = AudioPlayer();
      await player.setAudioContext(
        AudioContextConfig(
          focus: AudioContextConfigFocus.mixWithOthers,
        ).build(),
      );
      await player.setReleaseMode(ReleaseMode.stop);
      await player.setSource(AssetSource('sounds/${sound.name}.wav'));
      return player;
    } on MissingPluginException {
      return null;
    } on PlatformException {
      return null;
    }
  }

  Future<void> play(SolarSound sound) async {
    final listener = debugOnPlay;
    if (listener != null) {
      listener(sound);
      return;
    }
    try {
      final player = await _player(sound);
      await player?.stop();
      await player?.resume();
    } on PlatformException {
      // The clock matters more than the beep.
    }
  }

  /// Frees the players when the timer is put away.
  Future<void> release() async {
    final players = _players.values.toList();
    _players.clear();
    for (final player in players) {
      try {
        await (await player)?.dispose();
      } on PlatformException {
        // Already gone.
      }
    }
  }
}
