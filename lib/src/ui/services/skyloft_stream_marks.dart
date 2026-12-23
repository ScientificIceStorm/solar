import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

/// Where one match starts in its event's YouTube livestream.
class StreamMark {
  const StreamMark({
    required this.videoId,
    required this.seconds,
    required this.verified,
    this.partial = false,
    this.live = false,
    this.division = 0,
  });

  final String videoId;

  /// The match's division, or 0 when the feed doesn't say.
  final int division;

  /// Seconds into the video: a few seconds before autonomous begins.
  final int seconds;

  /// True when the stream's overlay showed this match's name, its running
  /// clock and its teams at this moment. False for an estimate from the
  /// matches around it.
  final bool verified;

  /// The stream picked the match up after it began (the video started
  /// later, or the stream was down), so it shows only the rest.
  final bool partial;

  /// The video is a stream that is still live.
  final bool live;

  Uri get url => Uri.https('www.youtube.com', '/watch', <String, String>{
    'v': videoId,
    if (seconds > 0) 't': '${seconds}s',
  });

  /// "1:02:05" or "12:40".
  String get clock {
    final h = seconds ~/ 3600;
    final m = seconds ~/ 60 % 60;
    final s = (seconds % 60).toString().padLeft(2, '0');
    return h > 0 ? '$h:${m.toString().padLeft(2, '0')}:$s' : '$m:$s';
  }
}

/// One of an event's broadcasts, as the indexer found it.
class StreamVideo {
  const StreamVideo({
    required this.id,
    this.title = '',
    this.start,
    this.live = false,
  });

  final String id;
  final String title;

  /// When the broadcast began.
  final DateTime? start;
  final bool live;
}

/// An event's stream marks: per match, and the stream that is live now.
class EventStreamMarks {
  const EventStreamMarks({
    required this.matches,
    this.liveVideoId,
    this.videos = const <StreamVideo>[],
  });

  static const EventStreamMarks none = EventStreamMarks(
    matches: <int, StreamMark>{},
  );

  final Map<int, StreamMark> matches;

  /// The event's broadcasts, earliest first.
  final List<StreamVideo> videos;

  /// A stream of this event that is live right now, if any.
  final String? liveVideoId;

  static EventStreamMarks fromJson(Object? body) {
    if (body is! Map) return none;
    final videos = body['videos'];
    final live = <String>{
      if (videos is Map)
        for (final entry in videos.entries)
          if (entry.value is Map && (entry.value as Map)['live'] == true)
            '${entry.key}',
    };
    final rows = body['matches'];
    final matches = <int, StreamMark>{};
    if (rows is Map) {
      for (final entry in rows.entries) {
        final id = int.tryParse('${entry.key}');
        final row = entry.value;
        if (id == null || row is! Map) continue;
        final video = row['video'];
        final t = row['t'];
        if (video is! String || video.length != 11 || t is! int || t < 0) {
          continue;
        }
        matches[id] = StreamMark(
          videoId: video,
          seconds: t,
          verified: row['verified'] == true,
          partial: row['partial'] == true,
          live: live.contains(video),
          division: row['division'] is int ? row['division'] as int : 0,
        );
      }
    }
    final broadcasts =
        <StreamVideo>[
          if (videos is Map)
            for (final entry in videos.entries)
              if ('${entry.key}'.length == 11 && entry.value is Map)
                StreamVideo(
                  id: '${entry.key}',
                  title: '${(entry.value as Map)['title'] ?? ''}'.trim(),
                  start: switch ((entry.value as Map)['broadcastStart']) {
                    final num seconds => DateTime.fromMillisecondsSinceEpoch(
                      seconds.round() * 1000,
                    ),
                    _ => null,
                  },
                  live: live.contains('${entry.key}'),
                ),
        ]..sort((a, b) {
          final first = a.start, second = b.start;
          if (first == null || second == null) {
            return first == second ? 0 : (first == null ? 1 : -1);
          }
          return first.compareTo(second);
        });
    return EventStreamMarks(
      matches: matches,
      videos: broadcasts,
      liveVideoId: live.isEmpty ? null : live.first,
    );
  }
}

/// Match timestamps in event livestreams, published to skyloft.tech by the
/// stream indexer (tools/stream_marks), which reads each match's name, clock
/// and teams off the Tournament Manager overlay.
class SkyloftStreamMarks {
  SkyloftStreamMarks._();

  static final SkyloftStreamMarks instance = SkyloftStreamMarks._();

  // Live events gain a mark every few minutes.
  static const Duration _fresh = Duration(minutes: 1);

  final Map<String, (DateTime, Future<EventStreamMarks>)> _events =
      <String, (DateTime, Future<EventStreamMarks>)>{};

  // The list of events with match jumps changes when an event is indexed.
  static const Duration _indexFresh = Duration(minutes: 10);

  /// SKUs of events whose livestream has verified match jumps. Empty until
  /// [loadEventsWithJumps] has answered.
  final ValueNotifier<Set<String>> eventsWithJumps = ValueNotifier<Set<String>>(
    const <String>{},
  );
  DateTime? _indexAsked;

  /// Fetches the list behind [eventsWithJumps], at most every ten minutes.
  void loadEventsWithJumps() {
    final asked = _indexAsked;
    if (asked != null && DateTime.now().difference(asked) < _indexFresh) {
      return;
    }
    _indexAsked = DateTime.now();
    unawaited(() async {
      try {
        final uri = Uri.https('skyloft.tech', '/api/stream-marks');
        final response = await http
            .get(uri, headers: const {'Accept': 'application/json'})
            .timeout(const Duration(seconds: 15));
        if (response.statusCode != 200) throw StateError('no list');
        final skus = skusWithJumps(jsonDecode(response.body));
        if (!setEquals(skus, eventsWithJumps.value)) {
          eventsWithJumps.value = skus;
        }
      } on Object {
        _indexAsked = null; // ask again next time
      }
    }());
  }

  /// The SKUs in `/api/stream-marks` (no `sku`): `{events: {SKU: {...}}}`.
  static Set<String> skusWithJumps(Object? body) {
    if (body is! Map) return const <String>{};
    final events = body['events'];
    if (events is! Map) return const <String>{};
    return <String>{
      for (final entry in events.entries)
        if (entry.value is Map) '${entry.key}',
    };
  }

  @visibleForTesting
  void remember(String sku, EventStreamMarks marks) =>
      _events[sku] = (DateTime.now(), Future<EventStreamMarks>.value(marks));

  Future<EventStreamMarks> forEvent(String sku) {
    final cached = _events[sku];
    if (cached != null && DateTime.now().difference(cached.$1) < _fresh) {
      return cached.$2;
    }
    final future = _load(sku);
    _events[sku] = (DateTime.now(), future);
    return future;
  }

  Future<EventStreamMarks> _load(String sku) async {
    try {
      final uri = Uri.https('skyloft.tech', '/api/stream-marks', {'sku': sku});
      final response = await http
          .get(uri, headers: const {'Accept': 'application/json'})
          .timeout(const Duration(seconds: 15));
      if (response.statusCode != 200) return EventStreamMarks.none;
      return EventStreamMarks.fromJson(jsonDecode(response.body));
    } on Object {
      // Ask again next time rather than keeping a failure for a minute.
      _events.remove(sku);
      return EventStreamMarks.none;
    }
  }
}
