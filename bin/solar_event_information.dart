import 'package:html/dom.dart';
import 'package:html/parser.dart' as html;
import 'package:http/http.dart' as http;

import 'package:solar_v6/src/services/solar_public_event_page.dart';

export 'package:solar_v6/src/services/solar_public_event_page.dart'
    show solarWebcastCatalog;

Future<Document?> _readPage(Uri url) async {
  try {
    final response = await http.get(url).timeout(const Duration(seconds: 5));
    if (response.statusCode == 200 &&
        response.bodyBytes.length < 2 * 1024 * 1024) {
      return html.parse(response.body);
    }
  } on Exception {
    // An unavailable public page does not affect results from the official API.
  }
  return null;
}

Future<Map<String, dynamic>> solarEventInformation(
  String sku, {
  bool fallbacks = true,
}) async {
  final catalog = fallbacks ? solarWebcastCatalog() : null;
  final source = solarOfficialEventUrl(sku);
  final page = await _readPage(source);
  final sections = page == null
      ? <Map<String, Object>>[]
      : solarEventSections(page, source);
  final links = solarPublishedWebcasts(sections, source).toSet();
  if (catalog != null) {
    links.addAll((await catalog)[sku] ?? const []);
  }
  if (fallbacks && links.isEmpty) {
    links.addAll(await _mirroredWebcasts(sku));
  }
  return {
    'source': source.toString(),
    'sections': sections,
    'webcasts': [
      ...links,
      if (links.isEmpty) ?solarVerifiedWebcastChannel(sku),
    ],
    if (page == null) 'unavailable': true,
  };
}

Future<List<String>> _mirroredWebcasts(String sku) async {
  // This public event index retains organizer links after VEX rotates its list.
  final url = Uri.https('www.vrchq.app', '/event/$sku');
  final page = await _readPage(url);
  if (page == null) return [];
  for (final heading in page.querySelectorAll('h2')) {
    if (heading.text.toLowerCase().replaceAll(RegExp(r'[^a-z]'), '') !=
        'webcast')
      continue;
    final panel = heading.parent;
    if (panel == null ||
        !panel.text.contains(
          'Posted by the Event Partner on events.vex.com/webcasts',
        )) {
      continue;
    }
    return solarEventSectionLinks(
      panel,
      url,
    ).map((link) => link['url']!).toList();
  }
  return [];
}
