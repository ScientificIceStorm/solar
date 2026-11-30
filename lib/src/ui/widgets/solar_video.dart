import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_wkwebview/webview_flutter_wkwebview.dart';

import '../services/skyloft_event_info.dart';
import '../theme/solar_ink.dart';
import 'solar_kit.dart';

/// Opens a stream or match video. YouTube links play in a sheet inside the
/// app, starting at the right moment; anything else (a channel page, Twitch)
/// opens in its own app or the browser.
Future<void> openSolarVideo(
  BuildContext context, {
  required String url,
  required String title,
  String? subtitle,
}) async {
  final id = youTubeId(url);
  if (id == null) {
    await openSolarLink(url);
    return;
  }
  final start = youTubeStart(url);
  if (!context.mounted) return;
  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    showDragHandle: true,
    backgroundColor: SolarInk.of(context).bg,
    builder: (context) => _VideoSheet(
      videoId: id,
      start: start,
      title: title,
      subtitle: subtitle,
      watchUrl:
          'https://www.youtube.com/watch?v=$id${start > 0 ? '&t=${start}s' : ''}',
    ),
  );
}

/// Opens a link outside the app (YouTube app, Safari, Maps…).
Future<void> openSolarLink(String url) async {
  final uri = Uri.tryParse(url.trim());
  if (uri == null) return;
  await launchUrl(uri, mode: LaunchMode.externalApplication);
}

class _VideoSheet extends StatefulWidget {
  const _VideoSheet({
    required this.videoId,
    required this.start,
    required this.title,
    required this.watchUrl,
    this.subtitle,
  });

  final String videoId;
  final int start;
  final String title;
  final String? subtitle;
  final String watchUrl;

  @override
  State<_VideoSheet> createState() => _VideoSheetState();
}

class _VideoSheetState extends State<_VideoSheet> {
  late final WebViewController _controller;
  bool _loaded = false;

  @override
  void initState() {
    super.initState();
    final params = !kIsWeb && defaultTargetPlatform == TargetPlatform.iOS
        ? WebKitWebViewControllerCreationParams(
            allowsInlineMediaPlayback: true,
            mediaTypesRequiringUserAction: const <PlaybackMediaTypes>{},
          )
        : const PlatformWebViewControllerCreationParams();
    _controller = WebViewController.fromPlatformCreationParams(params)
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(Colors.black)
      ..setNavigationDelegate(
        NavigationDelegate(
          onPageFinished: (_) {
            if (mounted) setState(() => _loaded = true);
          },
          onNavigationRequest: (request) {
            // Keep the player in place; "Watch on YouTube" and similar links
            // open the YouTube app instead of replacing the player.
            final url = request.url;
            final embedded =
                url.startsWith('https://www.youtube-nocookie.com/embed/') ||
                url.startsWith('https://www.youtube.com/embed/') ||
                url.startsWith('https://skyloft.tech') ||
                url == 'about:blank';
            if (embedded || !request.isMainFrame) {
              return NavigationDecision.navigate;
            }
            openSolarLink(url);
            return NavigationDecision.prevent;
          },
        ),
      );
    // Loaded as a page on skyloft.tech so YouTube sees a real embedding site
    // (it refuses embeds with no referrer).
    _controller.loadHtmlString(_html, baseUrl: 'https://skyloft.tech/app/');
  }

  String get _html {
    final src =
        'https://www.youtube-nocookie.com/embed/${Uri.encodeComponent(widget.videoId)}'
        '?autoplay=1&playsinline=1&rel=0&modestbranding=1'
        '${widget.start > 0 ? '&start=${widget.start}' : ''}';
    return '<!doctype html><html><head>'
        '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">'
        '<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}'
        'iframe{position:fixed;inset:0;width:100%;height:100%;border:0}</style>'
        '</head><body><iframe src="$src" '
        'allow="autoplay; encrypted-media; picture-in-picture; fullscreen" '
        'allowfullscreen referrerpolicy="strict-origin-when-cross-origin">'
        '</iframe></body></html>';
  }

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            widget.title,
            style: TextStyle(
              color: ink.ink,
              fontSize: 22,
              fontWeight: FontWeight.w600,
              letterSpacing: -0.4,
            ),
          ),
          if (widget.subtitle != null &&
              widget.subtitle!.isNotEmpty) ...<Widget>[
            const SizedBox(height: 4),
            Text(
              widget.subtitle!,
              style: TextStyle(color: ink.muted, fontSize: 13.5),
            ),
          ],
          const SizedBox(height: 16),
          ClipRRect(
            borderRadius: BorderRadius.circular(18),
            child: AspectRatio(
              aspectRatio: 16 / 9,
              child: Stack(
                fit: StackFit.expand,
                children: <Widget>[
                  const ColoredBox(color: Colors.black),
                  WebViewWidget(controller: _controller),
                  IgnorePointer(
                    child: AnimatedOpacity(
                      opacity: _loaded ? 0 : 1,
                      duration: const Duration(milliseconds: 300),
                      child: const ColoredBox(
                        color: Colors.black,
                        child: Center(
                          child: SizedBox(
                            width: 22,
                            height: 22,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: Colors.white70,
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),
          SolarPillButton(
            label: 'Open in YouTube',
            primary: false,
            height: 48,
            onTap: () => openSolarLink(widget.watchUrl),
          ),
        ],
      ),
    );
  }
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
    MaterialPageRoute<void>(
      builder: (_) => _WebPage(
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
