import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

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

/// The organizer's information and webcast links for an event, as
/// skyloft.tech gathers them from the official event page.
class SkyloftEventInfo {
  const SkyloftEventInfo({
    this.sections = const <SkyloftInfoSection>[],
    this.webcasts = const <String>[],
  });

  final List<SkyloftInfoSection> sections;
  final List<String> webcasts;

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

  Future<SkyloftEventInfo> info(String sku) {
    final key = sku.trim();
    final cached = _info[key];
    if (cached != null && DateTime.now().difference(cached.$1) < _fresh) {
      return cached.$2;
    }
    final future = _get(<String, String>{'sku': key, 'information': '1'})
        .then(_parseInfo)
        .catchError((Object _) {
          _info.remove(key);
          return const SkyloftEventInfo();
        });
    _info[key] = (DateTime.now(), future);
    return future;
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

  Future<Object?> _get(Map<String, String> query) async {
    final uri = Uri.parse('$_base/api/event').replace(queryParameters: query);
    final response = await http
        .get(uri, headers: const <String, String>{'Accept': 'application/json'})
        .timeout(const Duration(seconds: 20));
    if (response.statusCode != 200) {
      throw StateError('status ${response.statusCode}');
    }
    return jsonDecode(response.body);
  }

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
    return SkyloftEventInfo(sections: sections, webcasts: webcasts);
  }
}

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
    return uri.pathSegments.isEmpty ? null : uri.pathSegments.first;
  }
  if (!host.endsWith('youtube.com') && !host.endsWith('youtube-nocookie.com')) {
    return null;
  }
  final v = uri.queryParameters['v'];
  if (v != null && v.isNotEmpty) return v;
  final segments = uri.pathSegments;
  if (segments.length >= 2 &&
      const <String>{'live', 'embed', 'shorts', 'v'}.contains(segments.first)) {
    return segments[1];
  }
  return null;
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
