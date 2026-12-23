import 'dart:async';
import 'dart:convert';

import 'package:html/parser.dart' as html;
import 'package:http/http.dart' as http;

import '../../core/solar_event_freshness.dart';
import '../../services/solar_public_event_page.dart';
import 'skyloft_stream_marks.dart';

/// One block of the organizer's event page ("Agenda", "Travel information").
class SkyloftInfoSection {
  const SkyloftInfoSection({
    required this.title,
    required this.text,
    this.links = const <SkyloftInfoLink>[],
  });

  final String title;
  final String text;
  final List<SkyloftInfoLink> links;

  bool get isAgenda => title.toLowerCase().contains('agenda');
}

class SkyloftInfoLink {
  const SkyloftInfoLink(this.url, this.label);
  final String url;
  final String label;
}

/// One stream for an event, with the organizer's label for it when there
/// is one ("Day 2 · Monday, November 23").
class SkyloftStream {
  const SkyloftStream(
    this.url, {
    this.label = '',
    this.day,
    this.start,
    this.live = false,
  });

  final String url;
  final String label;

  /// 1 for "Day 1", when the organizer numbered the days.
  final int? day;

  /// When it went live, and whether it still is, when that's known.
  final DateTime? start;
  final bool live;

  bool get playable => youTubeId(url) != null;
}

/// The organizer's information and webcast links for an event, as
/// skyloft.tech gathers them from the official event page.
class SkyloftEventInfo {
  const SkyloftEventInfo({
    this.sections = const <SkyloftInfoSection>[],
    this.webcasts = const <String>[],
    this.streams = const <SkyloftStream>[],
    this.unavailable = false,
  });

  final List<SkyloftInfoSection> sections;
  final List<String> webcasts;
  final bool unavailable;

  /// Every stream found: skyloft.tech's list plus any YouTube or Twitch link
  /// the organizer wrote into the event page, one per video, in order.
  final List<SkyloftStream> streams;

  /// The stream for a moment at the event: the day's own stream when the
  /// organizer split them by day, otherwise the first playable one.
  SkyloftStream? streamFor({DateTime? eventStart, DateTime? at}) {
    if (streams.isEmpty) return null;
    final playable = streams.where((s) => s.playable).toList();
    if (at != null) {
      // The broadcast that was on at that moment, when its time is known.
      final on = playable
          .where(
            (s) =>
                s.start != null &&
                s.start!.isBefore(at.add(const Duration(minutes: 10))) &&
                at.difference(s.start!) < const Duration(hours: 14),
          )
          .toList();
      final pick = on.where((s) => s.live).lastOrNull ?? on.lastOrNull;
      if (pick != null) return pick;
    }
    final pool = playable.isEmpty ? streams : playable;
    if (eventStart != null && at != null) {
      final start = solarEventDay(eventStart), when = at.toLocal();
      final dayIndex = DateTime.utc(
        when.year,
        when.month,
        when.day,
      ).difference(DateTime.utc(start.year, start.month, start.day)).inDays;
      if (dayIndex >= 0) {
        final onDay = streams.where((stream) => stream.day == dayIndex + 1);
        final exact =
            onDay.where((stream) => stream.playable).firstOrNull ??
            onDay.firstOrNull;
        if (exact != null) return exact;
        if (pool.every((s) => s.day == null) && pool.length > 1) {
          return pool[dayIndex.clamp(0, pool.length - 1)];
        }
      }
    }
    return pool.first;
  }

  /// Adds the broadcasts the stream indexer found. Organizers often post only
  /// their channel, or nothing; a video plays in the app, so once one is known
  /// a link to the channel it's on has nothing to add.
  SkyloftEventInfo withVideos(List<StreamVideo> videos) {
    if (videos.isEmpty) return this;
    final listed = <String, SkyloftStream>{
      for (final stream in streams) ?youTubeId(stream.url): stream,
    };
    final known = <String>{for (final video in videos) video.id};
    return SkyloftEventInfo(
      sections: sections,
      webcasts: webcasts,
      streams: <SkyloftStream>[
        for (final video in videos)
          SkyloftStream(
            listed[video.id]?.url ??
                'https://www.youtube.com/watch?v=${video.id}',
            label: listed[video.id]?.label.isNotEmpty == true
                ? listed[video.id]!.label
                : video.title,
            day: listed[video.id]?.day ?? _dayNumber(video.title),
            start: video.start,
            live: video.live,
          ),
        for (final stream in streams)
          if (!known.contains(youTubeId(stream.url)) &&
              !isYouTubeChannel(stream.url))
            stream,
      ],
    );
  }

  SkyloftInfoSection? get agenda {
    for (final section in sections) {
      if (section.isAgenda) return section;
    }
    return null;
  }
}

/// Reads `skyloft.tech/api/event` for an event's information, webcasts and the
/// YouTube moment each match was played at. Answers are kept for a few
/// minutes; failures are not kept, so the next look tries again.
class SkyloftEvents {
  SkyloftEvents._();

  static final SkyloftEvents instance = SkyloftEvents._();
  static const String _base = 'https://skyloft.tech';
  static const Duration _fresh = Duration(minutes: 5);

  final Map<String, (DateTime, Future<SkyloftEventInfo>)> _info =
      <String, (DateTime, Future<SkyloftEventInfo>)>{};
  final Map<String, (DateTime, Future<Map<int, String>>)> _streams =
      <String, (DateTime, Future<Map<int, String>>)>{};

  Future<SkyloftEventInfo> info(String sku, {bool force = false}) {
    final key = sku.trim().toUpperCase();
    if (!isSolarEventCode(key)) {
      return Future.value(const SkyloftEventInfo(unavailable: true));
    }
    final cached = _info[key];
    if (!force &&
        cached != null &&
        DateTime.now().difference(cached.$1) < _fresh) {
      return cached.$2;
    }
    late final Future<SkyloftEventInfo> future;
    future = _loadInfo(key).then((info) {
      if (info.unavailable && identical(_info[key]?.$2, future)) {
        _info.remove(key);
      }
      return info;
    });
    _info[key] = (DateTime.now(), future);
    return future;
  }

  Future<SkyloftEventInfo> _loadInfo(String sku) async {
    final marks = SkyloftStreamMarks.instance
        .forEvent(sku)
        .timeout(
          const Duration(seconds: 6),
          onTimeout: () => EventStreamMarks.none,
        );
    return (await _loadListed(sku)).withVideos((await marks).videos);
  }

  /// What the event page and skyloft.tech's list say.
  Future<SkyloftEventInfo> _loadListed(String sku) async {
    SkyloftEventInfo feed;
    try {
      feed = _parseInfo(
        await _get({
          'sku': sku,
          'information': '1',
        }, timeout: const Duration(seconds: 6)),
      );
    } on Exception {
      feed = const SkyloftEventInfo(unavailable: true);
    } on StateError {
      feed = const SkyloftEventInfo(unavailable: true);
    }
    final hasAgenda = feed.agenda?.text.trim().isNotEmpty == true;
    if (hasAgenda && feed.streams.any((stream) => stream.playable)) return feed;

    final catalog = solarWebcastCatalog();
    final official = await _officialInfo(sku);
    final sections = {
      for (final section in feed.sections) section.title: section,
      for (final section in official.sections) section.title: section,
    }.values.toList(growable: false);
    final webcasts = <String>{
      ...feed.webcasts,
      ...(await catalog)[sku] ?? const <String>[],
    };
    var streams = _streamsFrom(webcasts.toList(), sections);
    final channel = solarVerifiedWebcastChannel(sku);
    if (streams.isEmpty && channel != null) {
      webcasts.add(channel);
      streams = _streamsFrom(webcasts.toList(), sections);
    }
    return SkyloftEventInfo(
      sections: sections,
      webcasts: webcasts.toList(growable: false),
      streams: streams,
      unavailable: sections.isEmpty && streams.isEmpty && official.unavailable,
    );
  }

  Future<SkyloftEventInfo> _officialInfo(String sku) async {
    final url = solarOfficialEventUrl(sku);
    try {
      final response = await http.get(url).timeout(const Duration(seconds: 5));
      if (response.statusCode == 200 &&
          response.bodyBytes.length < 2 * 1024 * 1024) {
        return _parseInfo({
          'sections': solarEventSections(html.parse(response.body), url),
        });
      }
    } on Exception {
      // Keep the primary feed's information if the official page is unreachable.
    }
    return const SkyloftEventInfo(unavailable: true);
  }

  /// Match id → YouTube embed URL starting at that match, for one division.
  Future<Map<int, String>> matchVideos(String sku, int divisionId) {
    final key = '${sku.trim()}|$divisionId';
    final cached = _streams[key];
    if (cached != null && DateTime.now().difference(cached.$1) < _fresh) {
      return cached.$2;
    }
    final future =
        _get(<String, String>{
              'sku': sku.trim(),
              'division': '$divisionId',
              'streams': '1',
            })
            .then((body) {
              final out = <int, String>{};
              if (body is Map) {
                body.forEach((id, url) {
                  final matchId = int.tryParse('$id');
                  if (matchId != null && url is String && url.isNotEmpty) {
                    out[matchId] = url;
                  }
                });
              }
              return out;
            })
            .catchError((Object _) {
              _streams.remove(key);
              return const <int, String>{};
            });
    _streams[key] = (DateTime.now(), future);
    return future;
  }

  Future<Object?> _get(
    Map<String, String> query, {
    Duration timeout = const Duration(seconds: 20),
  }) async {
    final uri = Uri.parse('$_base/api/event').replace(queryParameters: query);
    final response = await http
        .get(uri, headers: const <String, String>{'Accept': 'application/json'})
        .timeout(timeout);
    if (response.statusCode != 200) {
      throw StateError('status ${response.statusCode}');
    }
    return jsonDecode(response.body);
  }

  /// Reads an `information=1` answer (public for tests).
  SkyloftEventInfo parseInfo(Object? body) => _parseInfo(body);

  SkyloftEventInfo _parseInfo(Object? body) {
    if (body is! Map) return const SkyloftEventInfo();
    final sections = <SkyloftInfoSection>[];
    final raw = body['sections'];
    if (raw is List) {
      for (final item in raw.whereType<Map>()) {
        final title = '${item['title'] ?? ''}'.trim();
        final text = '${item['text'] ?? ''}'.replaceAll(' ', ' ').trim();
        if (title.isEmpty && text.isEmpty) continue;
        final links = <SkyloftInfoLink>[
          if (item['links'] is List)
            for (final link in (item['links'] as List).whereType<Map>())
              if ('${link['url'] ?? ''}'.startsWith('http'))
                SkyloftInfoLink(
                  '${link['url']}',
                  '${link['label'] ?? link['url']}'.trim(),
                ),
        ];
        sections.add(
          SkyloftInfoSection(title: title, text: text, links: links),
        );
      }
    }
    final webcasts = <String>[
      if (body['webcasts'] is List)
        for (final url in (body['webcasts'] as List).whereType<String>())
          if (url.startsWith('http')) url,
    ];
    return SkyloftEventInfo(
      sections: sections,
      webcasts: webcasts,
      streams: _streamsFrom(webcasts, sections),
    );
  }

  /// Streams from skyloft.tech's list and from the organizer's own text,
  /// one per video, each labelled with the line above it ("DAY 2 | Monday").
  List<SkyloftStream> _streamsFrom(
    List<String> webcasts,
    List<SkyloftInfoSection> sections,
  ) {
    final found = <String, SkyloftStream>{};
    String keyOf(String url) => youTubeId(url) ?? url.trim();
    void add(String url, {String label = '', bool official = false}) {
      final clean = url.trim().replaceFirst(RegExp(r'[.,;)]+$'), '');
      final uri = Uri.tryParse(clean);
      if (uri == null ||
          !_isPublicWebUrl(uri) ||
          (!official && !solarLooksLikeWebcast(uri)))
        return;
      final key = keyOf(clean);
      final known = found[key];
      if (known != null && (known.label.isNotEmpty || label.isEmpty)) return;
      found[key] = SkyloftStream(
        known?.url ?? clean,
        label: label,
        day: _dayNumber(label),
      );
    }

    // The organizer's webcast section first: it says which day is which.
    final ordered = <SkyloftInfoSection>[
      ...sections.where((s) => s.title.toLowerCase().contains('webcast')),
      ...sections.where((s) => !s.title.toLowerCase().contains('webcast')),
    ];
    for (final section in ordered) {
      final webcastSection = solarHasWebcastLabel(section.title);
      String label = '';
      for (final raw in section.text.split('\n')) {
        final line = raw.replaceAll(RegExp(r'\s+'), ' ').trim();
        if (line.isEmpty) continue;
        final urls = RegExp(r'https?://\S+').allMatches(line);
        if (urls.isEmpty) {
          if (_dayLine.hasMatch(line) && line.length < 60) {
            label = line.replaceAll(RegExp(r'\s*[|•]\s*'), ' · ');
          }
          continue;
        }
        for (final url in urls) {
          add(
            url.group(0)!,
            label: label,
            official: webcastSection || solarHasWebcastLabel(line),
          );
        }
      }
      for (final link in section.links) {
        add(
          link.url,
          official: webcastSection || solarHasWebcastLabel(link.label),
        );
      }
    }
    for (final url in webcasts) {
      add(url, official: true);
    }
    return found.values.toList(growable: false);
  }
}

final RegExp _dayLine = RegExp(
  r'^(day\s*\d|monday|tuesday|wednesday|thursday|friday|saturday|sunday)',
  caseSensitive: false,
);

int? _dayNumber(String label) {
  final match = RegExp(r'day\s*(\d+)', caseSensitive: false).firstMatch(label);
  return match == null ? null : int.tryParse(match.group(1)!);
}

bool _isPublicWebUrl(Uri uri) =>
    (uri.scheme == 'http' || uri.scheme == 'https') &&
    uri.host.isNotEmpty &&
    uri.userInfo.isEmpty;

/// A time and what happens then, read from an organizer's agenda text.
class AgendaLine {
  const AgendaLine({this.time, required this.text, this.heading = false});

  final String? time;
  final String text;

  /// A day or section heading ("Saturday, September 5th").
  final bool heading;
}

// "9:00 AM", "9am", "12:30-1:15 PM", and "4:30 PMEarly inspection" (no space
// after the time, as some organizers paste it).
final RegExp _timePattern = RegExp(
  r'^(\d{1,2}(:\d{2})?\s*([ap]\.?m\.?)?)(\s*[-–]\s*\d{1,2}(:\d{2})?\s*([ap]\.?m\.?)?)?[\s:.\-–]*',
  caseSensitive: false,
);
final RegExp _dayPattern = RegExp(
  r'^(monday|tuesday|wednesday|thursday|friday|saturday|sunday|day \d)',
  caseSensitive: false,
);

/// Turns agenda text like "9:00 AM\n Doors open\n10:00 AM\n Inspection" into
/// time rows. Lines that aren't times or days are attached to the row above.
List<AgendaLine> parseAgenda(String text) {
  final lines = text
      .split('\n')
      .map((l) => l.replaceAll(RegExp(r'\s+'), ' ').trim())
      .where((l) => l.isNotEmpty)
      // Table headers some organizers paste in.
      .where(
        (l) => !RegExp(
          r'^(time|event|activity)$',
          caseSensitive: false,
        ).hasMatch(l),
      )
      .toList();
  final out = <AgendaLine>[];
  String? pendingTime;
  for (final line in lines) {
    final time = _timePattern.firstMatch(line);
    final hasClock =
        time != null &&
        RegExp(r'\d').hasMatch(time.group(1)!) &&
        (time.group(2) != null || time.group(3) != null);
    if (hasClock) {
      final rest = line.substring(time.end).trim();
      if (pendingTime != null) {
        out.add(AgendaLine(time: pendingTime, text: ''));
      }
      if (rest.isEmpty) {
        pendingTime = time
            .group(0)!
            .replaceAll(RegExp(r'[\s:.\-–]+$'), '')
            .trim();
      } else {
        out.add(
          AgendaLine(
            time: time.group(0)!.replaceAll(RegExp(r'[\s:.\-–]+$'), '').trim(),
            text: rest,
          ),
        );
        pendingTime = null;
      }
    } else if (_dayPattern.hasMatch(line) && line.length < 60) {
      if (pendingTime != null) {
        out.add(AgendaLine(time: pendingTime, text: ''));
        pendingTime = null;
      }
      out.add(AgendaLine(text: line, heading: true));
    } else if (pendingTime != null) {
      out.add(AgendaLine(time: pendingTime, text: line));
      pendingTime = null;
    } else if (out.isNotEmpty && !out.last.heading && out.last.time != null) {
      final last = out.removeLast();
      out.add(
        AgendaLine(
          time: last.time,
          text: last.text.isEmpty ? line : '${last.text} $line',
        ),
      );
    } else {
      // A line on its own ("High School", "Main gym") reads as a subheading.
      out.add(AgendaLine(text: line, heading: true));
    }
  }
  if (pendingTime != null) out.add(AgendaLine(time: pendingTime, text: ''));
  return out
      .where((l) => l.heading || l.text.isNotEmpty || l.time != null)
      .toList();
}

/// The YouTube video id in a watch, live, short or embed link, if any.
String? youTubeId(String url) {
  final uri = Uri.tryParse(url.trim());
  if (uri == null) return null;
  final host = uri.host
      .toLowerCase()
      .replaceFirst('www.', '')
      .replaceFirst('m.', '');
  if (host == 'youtu.be') {
    return uri.pathSegments.isEmpty ? null : _videoId(uri.pathSegments.first);
  }
  if (host != 'youtube.com' && host != 'youtube-nocookie.com') {
    return null;
  }
  final v = uri.queryParameters['v'];
  if (v != null && v.isNotEmpty) return _videoId(v);
  final segments = uri.pathSegments;
  if (segments.length >= 2 &&
      const <String>{'live', 'embed', 'shorts', 'v'}.contains(segments.first)) {
    return _videoId(segments[1]);
  }
  return null;
}

/// A YouTube link to a channel rather than to one video.
bool isYouTubeChannel(String url) {
  final host = Uri.tryParse(url.trim())?.host.toLowerCase() ?? '';
  return (host == 'youtube.com' || host.endsWith('.youtube.com')) &&
      youTubeId(url) == null;
}

/// The page that shows what a channel is broadcasting now:
/// "youtube.com/@club/streams" → "youtube.com/@club/live".
Uri? youTubeLivePage(String url) {
  if (!isYouTubeChannel(url)) return null;
  final parts = Uri.parse(
    url.trim(),
  ).pathSegments.where((part) => part.isNotEmpty).toList();
  if (parts.isEmpty) return null;
  final named = const <String>{'channel', 'c', 'user'}.contains(parts.first);
  if (named ? parts.length < 2 : !parts.first.startsWith('@')) return null;
  return Uri.https(
    'www.youtube.com',
    '/${<String>[...parts.take(named ? 2 : 1), 'live'].join('/')}',
  );
}

/// The video a channel's live page is about, or null when nothing is on.
String? youTubeLiveVideo(String page) {
  final link = RegExp(
    r'<link rel="canonical" href="([^"]+)"',
  ).firstMatch(page)?.group(1);
  return link == null ? null : youTubeId(link);
}

/// Seconds into the video a link starts at (`start=`, `t=`), or 0.
int youTubeStart(String url) {
  final uri = Uri.tryParse(url.trim());
  if (uri == null) return 0;
  final raw = uri.queryParameters['start'] ?? uri.queryParameters['t'] ?? '';
  final match = RegExp(r'^(?:(\d+)h)?(?:(\d+)m)?(\d+)s?$').firstMatch(raw);
  if (match == null) return int.tryParse(raw) ?? 0;
  return (int.tryParse(match.group(1) ?? '') ?? 0) * 3600 +
      (int.tryParse(match.group(2) ?? '') ?? 0) * 60 +
      (int.tryParse(match.group(3) ?? '') ?? 0);
}

/// YouTube ids are 11 characters; text pasted straight after a link
/// ("…I_oHosted by…") is cut off.
String? _videoId(String raw) =>
    RegExp(r'^[A-Za-z0-9_-]{11}').firstMatch(raw)?.group(0);
