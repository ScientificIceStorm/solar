import 'package:html/dom.dart';
import 'package:html/parser.dart' as html;
import 'package:http/http.dart' as http;

const _host = 'events.vex.com';
const _eventPath = '/robot-competitions/vex-robotics-competition';
const _labels = {
  'generalinfo': 'General information',
  'generalinformation': 'General information',
  'agenda': 'Agenda',
  'volunteer': 'Volunteer',
  'emergencybadweatherpolicy': 'Emergency and weather policy',
  'refundandpaymentpolicies': 'Refund and payment policies',
  'webcast': 'Webcast',
  'webcasts': 'Webcast',
  'livestream': 'Webcast',
  'livestreams': 'Webcast',
  'watchlive': 'Webcast',
  'judgingformat': 'Judging format',
  'documents': 'Documents',
  'travelinfo': 'Travel information',
  'travelinformation': 'Travel information',
  'sustainability': 'Sustainability',
};

final _eventCode = RegExp(r'\b(?:RE|VE)-[A-Z0-9]+-\d{2,4}-\d+\b');

bool isSolarEventCode(String sku) => _eventCode.stringMatch(sku) == sku;

Uri solarOfficialEventUrl(String sku) {
  final program = sku.split('-').elementAtOrNull(1);
  final directory = switch (program) {
    'VRC' || 'V5RC' || 'V5' => _eventPath,
    'VIQC' || 'VIQRC' || 'IQ' => '/robot-competitions/vex-iq-competition',
    'VEXU' || 'VURC' || 'U' => '/robot-competitions/college-competition',
    'VAIC' || 'VAIRC' || 'AI' => '/robot-competitions/vex-ai-competition',
    'AIR' => '/robot-competitions/vex-air-drone-competition',
    _ => '',
  };
  return Uri.https(_host, '$directory/$sku.html');
}

// The event's official listing names this host but omits a clickable link.
String? solarVerifiedWebcastChannel(String sku) => switch (sku) {
  'RE-V5RC-26-4247' => 'https://www.youtube.com/@2011-Robotics/streams',
  _ => null,
};

bool solarHasWebcastLabel(String text) => RegExp(
  r'webcast|live[ -]?stream|watch live|broadcast',
  caseSensitive: false,
).hasMatch(text);

bool solarLooksLikeWebcast(Uri url) {
  final host = url.host.toLowerCase().replaceFirst('www.', '');
  final path = url.pathSegments;
  return ((host == 'youtube.com' || host == 'm.youtube.com') &&
          (path.firstOrNull == 'live' || path.lastOrNull == 'streams')) ||
      host == 'twitch.tv' ||
      (host == 'vimeo.com' && path.firstOrNull == 'event');
}

Iterable<String> solarPublishedWebcasts(
  Iterable<Map<String, Object>> sections,
  Uri source,
) sync* {
  for (final section in sections) {
    final isWebcast = solarHasWebcastLabel(section['title'] as String);
    for (final link in section['links'] as List<Map<String, String>>) {
      final url = solarPublicLink(source, link['url']);
      if (url != null &&
          (isWebcast ||
              solarHasWebcastLabel(link['label'] ?? '') ||
              solarLooksLikeWebcast(url))) {
        yield url.toString();
      }
    }
    if (isWebcast)
      continue; // Plain-text links are already collected in webcast sections.
    for (final line in (section['text'] as String).split('\n')) {
      for (final match in RegExp(
        r'https?://[^\s<>"\u00a0]+',
      ).allMatches(line)) {
        final url = solarPublicLink(
          source,
          match[0]!.replaceFirst(RegExp(r'[.,;)]+$'), ''),
        );
        if (url != null &&
            (solarHasWebcastLabel(line) || solarLooksLikeWebcast(url))) {
          yield url.toString();
        }
      }
    }
  }
}

final _webcastCatalogUrl = Uri.https(_host, '/webcasts');
Future<Map<String, List<String>>>? _catalog;
DateTime? _catalogExpires;

Future<Map<String, List<String>>> solarWebcastCatalog() {
  final now = DateTime.now();
  if (_catalogExpires?.isAfter(now) ?? false) return _catalog!;
  _catalogExpires = now.add(const Duration(minutes: 2));
  return _catalog = _loadWebcastCatalog();
}

Future<Map<String, List<String>>> _loadWebcastCatalog() async {
  try {
    final page = await http
        .get(_webcastCatalogUrl)
        .timeout(const Duration(seconds: 5));
    if (page.statusCode == 200 && page.bodyBytes.length < 2 * 1024 * 1024) {
      return parseSolarWebcastCatalog(html.parse(page.body));
    }
  } on Exception {
    // Retry after the short error cache expires.
  }
  _catalogExpires = DateTime.now().add(const Duration(seconds: 20));
  return {};
}

Map<String, List<String>> parseSolarWebcastCatalog(Document page) {
  final linksByEvent = <String, Set<String>>{};
  for (final row in page.querySelectorAll('tr')) {
    final cells = row.children
        .where((cell) => cell.localName == 'th' || cell.localName == 'td')
        .toList();
    if (cells.length < 2) continue;
    final event = cells.first;
    final sku =
        _eventCode.stringMatch(event.text.toUpperCase()) ??
        _eventCode.stringMatch(
          (event.querySelector('a[href]')?.attributes['href'] ?? '')
              .toUpperCase(),
        );
    if (sku == null) continue;
    final links = solarEventSectionLinks(
      cells.last,
      _webcastCatalogUrl,
      includeEmbeds: true,
    );
    linksByEvent
        .putIfAbsent(sku, () => {})
        .addAll(links.map((link) => link['url']!));
  }
  return {
    for (final entry in linksByEvent.entries) entry.key: entry.value.toList(),
  };
}

Uri? solarPublicLink(Uri base, String? value) {
  if (value == null ||
      value.trim().isEmpty ||
      value.trimLeft().startsWith('#')) {
    return null;
  }
  final parsed = Uri.tryParse(value.trim());
  if (parsed == null) return null;
  final uri = base.resolveUri(parsed);
  return (uri.scheme == 'https' || uri.scheme == 'http') &&
          uri.path != '/cdn-cgi/l/email-protection' &&
          uri.host.isNotEmpty &&
          uri.userInfo.isEmpty &&
          uri != base
      ? uri
      : null;
}

String _key(String value) =>
    value.toLowerCase().replaceAll(RegExp(r'[^a-z]'), '');

List<Map<String, Object>> solarEventSections(Document page, Uri source) {
  final containers = <String, Element>{};
  for (final tab in page.querySelectorAll(
    'a[href*="#"], [data-bs-target^="#"], [data-target^="#"], [aria-controls]',
  )) {
    final fragment =
        tab.attributes['data-bs-target'] ??
        tab.attributes['data-target'] ??
        tab.attributes['href'];
    final id = fragment?.contains('#') == true
        ? fragment!.split('#').last
        : tab.attributes['aria-controls'];
    if (id == null) continue;
    final title =
        _labels[_key(tab.text)] ??
        (_key(id).contains('agenda') ? 'Agenda' : null);
    if (title == null) continue;
    final pane = page.getElementById(id);
    if (pane != null) containers[title] = pane;
  }
  for (final heading in page.querySelectorAll('h2, h3, h4, h5, h6, summary')) {
    final title = _labels[_key(heading.text)];
    if (title == null || containers.containsKey(title)) continue;
    var pane = heading.parent;
    while (pane != null &&
        !pane.classes.contains('tab-pane') &&
        !pane.classes.contains('accordion-item') &&
        !const {'section', 'details'}.contains(pane.localName)) {
      pane = pane.parent;
    }
    if (pane != null &&
        pane
                .querySelectorAll('h2, h3, h4')
                .where((item) => _labels.containsKey(_key(item.text)))
                .length ==
            1) {
      containers[title] = pane;
      continue;
    }
    final content = Element.tag('div');
    var sibling = heading.nextElementSibling;
    while (sibling != null && !_labels.containsKey(_key(sibling.text))) {
      content.append(sibling.clone(true));
      sibling = sibling.nextElementSibling;
    }
    containers[title] = content;
  }

  return [
    for (final entry in containers.entries)
      if (entry.value.text.trim().isNotEmpty ||
          entry.value.querySelector('iframe') != null)
        {
          'title': entry.key,
          'text': _sectionText(entry.value.clone(true), entry.key),
          'links': solarEventSectionLinks(
            entry.value,
            source,
            includeEmbeds: entry.key == 'Webcast',
          ),
        },
  ];
}

String _sectionText(Element element, String title) {
  for (final node in element.querySelectorAll(
    'script, style, template, noscript, form, iframe',
  )) {
    node.remove();
  }
  for (final node in element.querySelectorAll(
    'h1,h2,h3,h4,h5,p,li,br,div,tr',
  )) {
    if (_labels[_key(node.text)] == title &&
        RegExp(r'^h[1-5]$').hasMatch(node.localName ?? '')) {
      node.remove();
    } else {
      node.append(Text('\n'));
    }
  }
  return element.text
      .replaceAll(
        RegExp(r'\[email\s+protected\]', caseSensitive: false),
        '(see official event page for contact details)',
      )
      .replaceAll(RegExp(r'[\t\r ]+'), ' ')
      .replaceAll(RegExp(r' *\n[ \n]*'), '\n')
      .trim();
}

List<Map<String, String>> solarEventSectionLinks(
  Element element,
  Uri source, {
  bool includeEmbeds = false,
}) {
  final links = <Uri, String>{};
  for (final node in element.querySelectorAll(
    includeEmbeds ? 'a[href], iframe[src]' : 'a[href]',
  )) {
    final href = Uri.tryParse(node.attributes['href'] ?? '');
    if (source.host == _host &&
        href != null &&
        source.resolveUri(href).path == '/cdn-cgi/l/email-protection') {
      links[source] = 'Contact the organizer on VEX Events';
      continue;
    }
    final url = solarPublicLink(
      source,
      node.attributes['href'] ?? node.attributes['src'],
    );
    if (url != null) links[url] = node.text.trim();
  }
  if (includeEmbeds) {
    for (final match in RegExp(
      r'https?://[^\s<>"\u00a0]+',
    ).allMatches(element.text)) {
      final url = solarPublicLink(
        source,
        match[0]!.replaceFirst(RegExp(r'[.,;)]+$'), ''),
      );
      if (url != null) links.putIfAbsent(url, () => '');
    }
  }
  return [
    for (final entry in links.entries)
      {
        'url': entry.key.toString(),
        'label': entry.value.isEmpty ? entry.key.host : entry.value,
      },
  ];
}
