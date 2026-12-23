import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../../core/solar_event_freshness.dart';
import '../../models/robot_events_models.dart';
import '../services/skyloft_event_info.dart';
import '../theme/solar_ink.dart';
import 'solar_player.dart';
import 'solar_search_route.dart';

/// Opens a stream or match video inside the app. YouTube plays in SolarScout's
/// own player, starting at the right moment and with the event's other matches
/// one tap away; anything else (a channel page, Twitch) opens in a browser
/// over the app.
Future<void> openSolarVideo(
  BuildContext context, {
  required String url,
  required String title,
  EventSummary? event,
  MatchSummary? match,
}) async {
  var id = youTubeId(url);
  // Only the channel is known: while the event is on, what it's broadcasting
  // is the event.
  if (id == null &&
      event != null &&
      solarEventIsUnderway(event, DateTime.now())) {
    id = await _liveVideoOn(url);
    if (!context.mounted) return;
  }
  if (id == null) {
    final uri = Uri.tryParse(url.trim());
    if (uri == null) return;
    try {
      if (await launchUrl(uri, mode: LaunchMode.inAppBrowserView)) return;
    } on Exception {
      // Not a web address: whatever app handles it.
    }
    await openSolarLink(url);
    return;
  }
  await Navigator.of(context).push(
    solarPageRoute<void>(
      context,
      (_) => SolarPlayerPage(
        videoId: id!,
        start: youTubeStart(url),
        title: title,
        event: event,
        match: match,
      ),
    ),
  );
}

/// The video a YouTube channel is broadcasting right now, if any.
Future<String?> _liveVideoOn(String url) async {
  final page = youTubeLivePage(url);
  if (page == null) return null;
  try {
    final response = await http.get(page).timeout(const Duration(seconds: 5));
    return response.statusCode == 200 ? youTubeLiveVideo(response.body) : null;
  } on Exception {
    return null;
  }
}

/// Opens a link outside the app (YouTube app, Safari, Maps…).
Future<void> openSolarLink(String url) async {
  final uri = Uri.tryParse(url.trim());
  if (uri == null) return;
  await launchUrl(uri, mode: LaunchMode.externalApplication);
}

/// Opens a page (the game manual, the official Q&A) full screen inside the
/// app, with a way out to Safari. Android's web view can't show PDFs, so
/// there it opens outside the app.
Future<void> openSolarWebPage(
  BuildContext context, {
  required String url,
  required String title,
  String? followLink,
  String? until,
  String? fallback,
  String? filePath,
  String? offlineFile,
}) async {
  if (filePath == null &&
      (kIsWeb || defaultTargetPlatform != TargetPlatform.iOS)) {
    await openSolarLink(url);
    return;
  }
  await Navigator.of(context).push(
    solarPageRoute<void>(
      context,
      (_) => _WebPage(
        url: url,
        title: title,
        followLink: followLink,
        until: until,
        fallback: fallback,
        filePath: filePath,
        offlineFile: offlineFile,
      ),
    ),
  );
}

class _WebPage extends StatefulWidget {
  const _WebPage({
    required this.url,
    required this.title,
    this.followLink,
    this.until,
    this.fallback,
    this.filePath,
    this.offlineFile,
  });

  final String url;
  final String title;

  /// A file on the phone to show instead of [url] (the saved manual).
  final String? filePath;

  /// A file on the phone to fall back to when [url] can't load (no
  /// connection).
  final String? offlineFile;

  /// A pattern for a link on the first page to go straight to (for a hub
  /// page that always lists the current version); the page stays hidden
  /// until the URL contains [until]. [fallback] is used if no link matches.
  final String? followLink;
  final String? until;
  final String? fallback;

  @override
  State<_WebPage> createState() => _WebPageState();
}

class _WebPageState extends State<_WebPage> {
  late final WebViewController _controller;
  int _progress = 0;
  late bool _ready = widget.until == null || widget.filePath != null;
  bool _usedOffline = false;

  Future<void> _settle(String url) async {
    if (_ready || !mounted || _usedOffline) return;
    if (url.contains(widget.until!)) {
      setState(() => _ready = true);
      return;
    }
    final pattern = jsonEncode(widget.followLink ?? r'$^');
    final fallback = jsonEncode(widget.fallback ?? widget.url);
    await _controller.runJavaScript(
      'var l=Array.from(document.querySelectorAll("a")).map(function(a){return a.href;})'
      '.find(function(h){return new RegExp($pattern).test(h);});'
      'location.href=l||$fallback;',
    );
  }

  @override
  void initState() {
    super.initState();
    _controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setNavigationDelegate(
        NavigationDelegate(
          onProgress: (value) {
            if (mounted) setState(() => _progress = value);
          },
          onPageFinished: (url) => _settle(url),
          onWebResourceError: (error) {
            final offline = widget.offlineFile;
            if (offline == null || _usedOffline) return;
            if (error.isForMainFrame == false) return;
            _usedOffline = true;
            if (mounted) setState(() => _ready = true);
            _controller.loadFile(offline);
          },
        ),
      );
    final file = widget.filePath;
    if (file != null) {
      _controller.loadFile(file);
    } else {
      _controller.loadRequest(Uri.parse(widget.url));
    }
  }

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Scaffold(
      backgroundColor: ink.bg,
      body: SafeArea(
        bottom: false,
        child: Column(
          children: <Widget>[
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
              child: Row(
                children: <Widget>[
                  SolarRoundButton(
                    icon: Icons.arrow_back_rounded,
                    tooltip: 'Back',
                    size: 40,
                    onTap: () => Navigator.of(context).maybePop(),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      widget.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: ink.ink,
                        fontSize: 17,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  SolarRoundButton(
                    icon: Icons.ios_share_rounded,
                    tooltip: 'Open in Safari',
                    size: 40,
                    onTap: () => openSolarLink(widget.url),
                  ),
                ],
              ),
            ),
            AnimatedOpacity(
              opacity: _progress < 100 || !_ready ? 1 : 0,
              duration: const Duration(milliseconds: 300),
              child: LinearProgressIndicator(
                value: _progress / 100,
                minHeight: 2,
                color: ink.ink,
                backgroundColor: ink.line,
              ),
            ),
            Expanded(
              child: AnimatedOpacity(
                opacity: _ready ? 1 : 0,
                duration: const Duration(milliseconds: 250),
                child: WebViewWidget(controller: _controller),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
