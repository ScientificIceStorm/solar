import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/cupertino.dart' show CupertinoIcons;
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_wkwebview/webview_flutter_wkwebview.dart';

import '../../app/solar_app_scope.dart';
import '../../models/robot_events_models.dart';
import '../services/skyloft_event_info.dart';
import '../services/skyloft_stream_marks.dart';
import '../theme/solar_ink.dart';
import 'solar_kit.dart';
import 'solar_match_row.dart';
import 'solar_video.dart';

/// Plays a video and says where it is. The real one is YouTube's player in a
/// web view; tests use a stand-in.
abstract class SolarVideoEngine extends ChangeNotifier {
  static SolarVideoEngine Function() create = YouTubeEngine.new;

  /// Seconds into the video, and its length (0 until known).
  double position = 0;
  double duration = 0;
  bool playing = false;
  bool ready = false;

  /// The owner doesn't allow it here, it was removed, or there's no
  /// connection.
  bool failed = false;

  /// Loaded, but not playing after a while: YouTube may be asking for
  /// something first (a sign-in, an age check).
  bool stuck = false;

  Widget get view;
  void load(String videoId, int seconds);
  void seek(double seconds);
  void play();
  void pause();
}

/// YouTube's own player (its IFrame API), without its buttons: the page
/// around it has them.
class YouTubeEngine extends SolarVideoEngine {
  YouTubeEngine() {
    final params = !kIsWeb && defaultTargetPlatform == TargetPlatform.iOS
        ? WebKitWebViewControllerCreationParams(
            allowsInlineMediaPlayback: true,
            mediaTypesRequiringUserAction: const <PlaybackMediaTypes>{},
          )
        : const PlatformWebViewControllerCreationParams();
    _web = WebViewController.fromPlatformCreationParams(params)
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(Colors.black)
      ..addJavaScriptChannel('Solar', onMessageReceived: _heard)
      ..setNavigationDelegate(
        NavigationDelegate(
          onNavigationRequest: (request) {
            // The player stays put; its YouTube links open YouTube.
            if (!request.isMainFrame ||
                request.url.startsWith('https://skyloft.tech') ||
                request.url == 'about:blank') {
              return NavigationDecision.navigate;
            }
            openSolarLink(request.url);
            return NavigationDecision.prevent;
          },
        ),
      );
  }

  late final WebViewController _web;
  Timer? _patience;
  bool _loaded = false;
  bool _started = false;
  bool _gone = false;

  /// Until then the player may still report where it was before a jump.
  DateTime _settled = DateTime(0);

  @override
  Widget get view => WebViewWidget(controller: _web);

  void _heard(JavaScriptMessage message) {
    if (_gone) return;
    final Object? body = jsonDecode(message.message);
    if (body is! Map) return;
    if (body['error'] != null) {
      failed = true;
    } else {
      ready = true;
      failed = false;
      final state = body['s'];
      playing = state == 1 || state == 3;
      // Before it first plays it says 0, wherever it's about to start.
      if (state == 1 || state == 2) {
        _started = true;
        stuck = false;
        _patience?.cancel();
      }
      final at = (body['t'] as num?)?.toDouble() ?? position;
      if (_started &&
          (DateTime.now().isAfter(_settled) || (at - position).abs() < 2)) {
        position = at;
      }
      duration = (body['d'] as num?)?.toDouble() ?? duration;
    }
    notifyListeners();
  }

  void _run(String script) => unawaited(
    _web.runJavaScript(script).catchError((Object _) {
      // The page is still loading or already closed.
    }),
  );

  void _jumped(double seconds) {
    position = seconds;
    _settled = DateTime.now().add(const Duration(milliseconds: 1500));
  }

  @override
  void load(String videoId, int seconds) {
    failed = stuck = _started = false;
    _jumped(seconds.toDouble());
    _patience?.cancel();
    _patience = Timer(const Duration(seconds: 8), () {
      if (_gone || failed) return;
      stuck = true;
      notifyListeners();
    });
    final id = jsonEncode(videoId);
    if (_loaded) {
      duration = 0;
      _run('p.loadVideoById($id,$seconds)');
    } else {
      _loaded = true;
      // Loaded as a page on skyloft.tech so YouTube sees a real embedding
      // site (it refuses embeds with no referrer).
      _web.loadHtmlString(
        _html(id, seconds),
        baseUrl: 'https://skyloft.tech/app/',
      );
    }
    notifyListeners();
  }

  static String _html(String id, int seconds) =>
      '<!doctype html><html><head>'
      '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">'
      '<meta name="referrer" content="strict-origin-when-cross-origin">'
      '<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}'
      'iframe{position:fixed;inset:0;width:100%;height:100%;border:0}</style>'
      '</head><body><div id="p"></div><script>'
      'var p;function say(o){Solar.postMessage(JSON.stringify(o))}'
      'function tick(){if(p&&p.getPlayerState)say({t:p.getCurrentTime(),'
      'd:p.getDuration(),s:p.getPlayerState()})}'
      'function onYouTubeIframeAPIReady(){p=new YT.Player("p",{'
      'host:"https://www.youtube-nocookie.com",videoId:$id,'
      'playerVars:{autoplay:1,playsinline:1,controls:0,fs:0,rel:0,'
      'iv_load_policy:3,origin:"https://skyloft.tech"'
      '${seconds > 0 ? ',start:$seconds' : ''}},'
      'events:{onReady:function(){p.playVideo();setInterval(tick,300)},'
      'onStateChange:tick,onError:function(e){say({error:e.data})}}})}'
      '</script><script src="https://www.youtube.com/iframe_api" '
      'onerror="say({error:0})"></script></body></html>';

  @override
  void seek(double seconds) {
    _jumped(seconds);
    _run('p.seekTo($seconds,true)');
    notifyListeners();
  }

  @override
  void play() {
    playing = true;
    _run('p.playVideo()');
    notifyListeners();
  }

  @override
  void pause() {
    playing = false;
    _run('p.pauseVideo()');
    notifyListeners();
  }

  @override
  void dispose() {
    _gone = true;
    _patience?.cancel();
    _web.loadHtmlString('');
    super.dispose();
  }
}

/// A moment in a video where a match starts.
typedef _Mark = ({int matchId, String videoId, int seconds});

/// The match player: the video, a scrubber for the match being shown, skips,
/// and a list to hop to any other match of the event.
class SolarPlayerPage extends StatefulWidget {
  const SolarPlayerPage({
    required this.videoId,
    required this.title,
    this.start = 0,
    this.event,
    this.match,
    super.key,
  });

  final String videoId;
  final int start;
  final String title;
  final EventSummary? event;
  final MatchSummary? match;

  @override
  State<SolarPlayerPage> createState() => _SolarPlayerPageState();
}

class _SolarPlayerPageState extends State<SolarPlayerPage> {
  final GlobalKey _screen = GlobalKey();
  SolarVideoEngine? _engine;
  late String _videoId = widget.videoId;

  /// Where the finger is on the scrubber, while it's there.
  double? _drag;
  bool _full = false;
  bool _asked = false;

  EventStreamMarks _streams = EventStreamMarks.none;
  int _division = 0;
  List<MatchSummary> _matches = const <MatchSummary>[];

  /// The division's marks, in playing order.
  List<_Mark> _marks = const <_Mark>[];

  @override
  void initState() {
    super.initState();
    unawaited(
      SystemChrome.setPreferredOrientations(const <DeviceOrientation>[
        DeviceOrientation.portraitUp,
        DeviceOrientation.landscapeLeft,
        DeviceOrientation.landscapeRight,
      ]),
    );
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_asked) return;
    _asked = true;
    unawaited(_loadMarks());
    // The web view starts once the page has opened, so opening stays smooth.
    final opening = ModalRoute.of(context)?.animation;
    void start([AnimationStatus status = AnimationStatus.completed]) {
      if (status != AnimationStatus.completed || !mounted) return;
      opening?.removeStatusListener(start);
      setState(
        () => _engine = SolarVideoEngine.create()
          ..addListener(_moved)
          ..load(widget.videoId, widget.start),
      );
    }

    if (opening == null || opening.isCompleted) {
      WidgetsBinding.instance.addPostFrameCallback((_) => start());
    } else {
      opening.addStatusListener(start);
    }
  }

  @override
  void dispose() {
    _engine?.dispose();
    unawaited(
      SystemChrome.setPreferredOrientations(const <DeviceOrientation>[
        DeviceOrientation.portraitUp,
        DeviceOrientation.portraitDown,
      ]),
    );
    super.dispose();
  }

  void _moved() {
    if (mounted) setState(() {});
  }

  int get _eventId => widget.event?.id ?? widget.match?.event.id ?? 0;
  String get _sku =>
      (widget.event?.sku ?? widget.match?.event.sku ?? '').trim();

  Future<void> _loadMarks() async {
    if (_sku.isEmpty) return;
    _streams = await SkyloftStreamMarks.instance.forEvent(_sku);
    if (!mounted) return;
    final onVideo = _streams.matches.values
        .where((mark) => mark.videoId == _videoId)
        .firstOrNull;
    await _loadDivision(
      widget.match?.division.id ??
          (onVideo != null && onVideo.division > 0
              ? onVideo.division
              : widget.event?.divisions.firstOrNull?.id ?? 0),
    );
  }

  Future<void> _loadDivision(int division) async {
    if (division <= 0) return;
    final controller = context
        .getInheritedWidgetOfExactType<SolarAppScope>()!
        .notifier!;
    final sku = _sku;
    final (matches, videos) = await (
      controller
          .fetchDivisionMatches(eventId: _eventId, divisionId: division)
          .catchError((Object _) => const <MatchSummary>[]),
      SkyloftEvents.instance.matchVideos(sku, division),
    ).wait;
    if (!mounted) return;
    final marks = <_Mark>[];
    for (final match in matches) {
      final mark = _streams.matches[match.id];
      final link = videos[match.id];
      final id = mark?.videoId ?? (link == null ? null : youTubeId(link));
      if (id == null) continue;
      marks.add((
        matchId: match.id,
        videoId: id,
        seconds: mark?.seconds ?? youTubeStart(link!),
      ));
    }
    setState(() {
      _division = division;
      _matches = matches;
      _marks = marks;
    });
  }

  double get _at => _drag ?? _engine?.position ?? widget.start.toDouble();

  /// This video's marks by time.
  List<_Mark> get _here =>
      _marks.where((mark) => mark.videoId == _videoId).toList()
        ..sort((a, b) => a.seconds.compareTo(b.seconds));

  /// The match on screen: the last one to have started. A jump can land a
  /// moment early, so a few seconds before counts too.
  _Mark? _markAt(double seconds) =>
      _here.where((mark) => mark.seconds <= seconds + 3).lastOrNull;

  MatchSummary? _match(int? id) =>
      _matches.where((match) => match.id == id).firstOrNull;

  /// What the scrubber covers: this match up to the next one, so a small move
  /// is a few seconds; the whole video where no match is known.
  (double, double) get _span {
    final length = _engine?.duration ?? 0;
    final here = _here;
    final at = _markAt(_drag == null ? _at : _engine?.position ?? _at);
    if (here.isEmpty || (at == null && here.first.seconds < 30)) {
      return (0, math.max(length, 1));
    }
    final from = at?.seconds.toDouble() ?? 0;
    final next = here.where((mark) => mark.seconds > from).firstOrNull;
    var to = next?.seconds.toDouble() ?? (length > from ? length : from + 180);
    // Lunch or the end of the stream after it: ten minutes is plenty.
    if (_at < from + 590) to = math.min(to, from + 600);
    return (from, math.max(to, from + 1));
  }

  void _skip(double by) {
    final engine = _engine;
    if (engine == null) return;
    final end = engine.duration > 0 ? engine.duration : double.infinity;
    engine.seek((engine.position + by).clamp(0, end).toDouble());
  }

  void _hop(_Mark mark) {
    final engine = _engine;
    if (engine == null) return;
    if (mark.videoId == _videoId && !engine.failed) {
      engine
        ..seek(mark.seconds.toDouble())
        ..play();
    } else {
      setState(() => _videoId = mark.videoId);
      engine.load(mark.videoId, mark.seconds);
    }
  }

  Future<void> _pickMatch() async {
    final mark = await showModalBottomSheet<_Mark>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      backgroundColor: SolarInk.of(context).bg,
      builder: (_) => _MatchPicker(
        divisions: widget.event?.divisions ?? const <DivisionSummary>[],
        division: () => _division,
        matches: () => _matches,
        marks: () => _marks,
        current: _markAt(_at)?.matchId,
        onDivision: _loadDivision,
      ),
    );
    if (mark != null && mounted) _hop(mark);
  }

  void _setFull(bool full) {
    setState(() => _full = full);
    unawaited(
      SystemChrome.setPreferredOrientations(
        full
            ? const <DeviceOrientation>[
                DeviceOrientation.landscapeRight,
                DeviceOrientation.landscapeLeft,
              ]
            : const <DeviceOrientation>[DeviceOrientation.portraitUp],
      ),
    );
  }

  String get _watchUrl =>
      'https://www.youtube.com/watch?v=$_videoId&t=${_at.floor()}s';

  @override
  Widget build(BuildContext context) {
    final size = MediaQuery.sizeOf(context);
    final sideways = size.width > size.height && size.shortestSide < 500;
    final full = _full || sideways;
    return PopScope(
      canPop: !full,
      onPopInvokedWithResult: (popped, _) {
        if (!popped) _setFull(false);
      },
      child: full ? _fullScreen(context) : _page(context),
    );
  }

  Widget _video(double radius) => ClipRRect(
    key: _screen,
    borderRadius: BorderRadius.circular(radius),
    child: AspectRatio(
      aspectRatio: 16 / 9,
      child: ColoredBox(
        color: Colors.black,
        child: Stack(
          fit: StackFit.expand,
          children: <Widget>[
            if (_engine != null && !_engine!.failed) _engine!.view,
            if (_engine?.failed == true)
              Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    const Text(
                      "This video won't play here.",
                      style: TextStyle(color: Colors.white70, fontSize: 14),
                    ),
                    TextButton(
                      onPressed: () => openSolarLink(_watchUrl),
                      child: const Text(
                        'Open in YouTube',
                        style: TextStyle(
                          color: Colors.white,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ],
                ),
              )
            else if (_engine?.ready != true)
              const ColoredBox(
                color: Colors.black,
                child: Center(
                  child: SizedBox.square(
                    dimension: 22,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: Colors.white70,
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    ),
  );

  Widget _page(BuildContext context) {
    final ink = SolarInk.of(context);
    final match = _match(_markAt(_at)?.matchId) ?? _unmarked;
    return SolarPage(
      child: Align(
        alignment: Alignment.topCenter,
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 760),
          child: ListView(
            padding: EdgeInsets.only(
              bottom: MediaQuery.paddingOf(context).bottom + 24,
            ),
            children: <Widget>[
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 20),
                child: SolarBackHeader(
                  caption: widget.event?.name ?? widget.match?.event.name ?? '',
                  actions: <Widget>[
                    SolarHeaderButton(
                      icon: CupertinoIcons.arrow_up_right_square,
                      tooltip: 'Open in YouTube',
                      onTap: () {
                        _engine?.pause();
                        openSolarLink(_watchUrl);
                      },
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 14),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 12),
                child: _video(18),
              ),
              AnimatedSize(
                duration: const Duration(milliseconds: 220),
                curve: Curves.easeOutCubic,
                alignment: Alignment.topCenter,
                child: _engine?.stuck == true && !_engine!.failed
                    ? TextButton(
                        onPressed: () => openSolarLink(_watchUrl),
                        child: Text(
                          'Not playing? Open in YouTube',
                          style: TextStyle(color: ink.sub, fontSize: 13.5),
                        ),
                      )
                    : const SizedBox(width: double.infinity),
              ),
              const SizedBox(height: 18),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    _MatchTitle(
                      title: match == null
                          ? widget.title
                          : solarMatchScreenLabel(match),
                      onTap: _marks.isEmpty ? null : _pickMatch,
                    ),
                    if (match != null) ...<Widget>[
                      const SizedBox(height: 4),
                      _Teams(match: match, size: 14),
                    ],
                    const SizedBox(height: 14),
                    _scrubber(ink.ink, ink.line, ink.muted),
                    const SizedBox(height: 6),
                    _buttons(ink.ink, ink.chip),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  /// The match this was opened for, when the stream has no moment for it.
  MatchSummary? get _unmarked => _marks.isEmpty ? widget.match : null;

  /// Sideways: the video as large as it goes, everything else in one line
  /// under it.
  Widget _fullScreen(BuildContext context) {
    final match = _match(_markAt(_at)?.matchId) ?? _unmarked;
    const ink = Colors.white;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Scaffold(
        backgroundColor: Colors.black,
        body: SafeArea(
          minimum: const EdgeInsets.symmetric(horizontal: 12),
          child: Column(
            children: <Widget>[
              Expanded(child: Center(child: _video(0))),
              SizedBox(
                height: 48,
                child: Row(
                  children: <Widget>[
                    _Skip(by: -10, color: ink, onTap: _skip),
                    _Skip(by: -5, color: ink, onTap: _skip),
                    _playButton(ink, 44),
                    _Skip(by: 5, color: ink, onTap: _skip),
                    _Skip(by: 10, color: ink, onTap: _skip),
                    Expanded(
                      child: _scrubber(
                        ink,
                        Colors.white24,
                        Colors.white60,
                        inline: true,
                      ),
                    ),
                    if (_marks.isNotEmpty)
                      TextButton(
                        onPressed: solarHaptic(_pickMatch),
                        child: Text(
                          match == null
                              ? 'Matches'
                              : solarMatchScreenLabel(match),
                          style: const TextStyle(
                            color: ink,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    IconButton(
                      tooltip: 'Leave full screen',
                      onPressed: solarHaptic(() => _setFull(false)),
                      icon: const Icon(
                        CupertinoIcons.arrow_down_right_arrow_up_left,
                        color: ink,
                        size: 18,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _playButton(Color ink, double size) {
    final playing = _engine?.playing ?? false;
    return IconButton(
      key: const ValueKey<String>('player-play'),
      tooltip: playing ? 'Pause' : 'Play',
      onPressed: solarHaptic(
        _engine?.ready == true
            ? () => playing ? _engine!.pause() : _engine!.play()
            : null,
      ),
      constraints: BoxConstraints.tightFor(width: size, height: size),
      padding: EdgeInsets.zero,
      icon: AnimatedSwitcher(
        duration: const Duration(milliseconds: 160),
        child: Icon(
          playing ? CupertinoIcons.pause_fill : CupertinoIcons.play_fill,
          key: ValueKey<bool>(playing),
          color: ink,
          size: size * .5,
        ),
      ),
    );
  }

  Widget _buttons(Color ink, Color chip) => Row(
    children: <Widget>[
      // Keeps play in the middle, across from the full-screen button.
      const SizedBox(width: 40),
      Expanded(
        child: FittedBox(
          fit: BoxFit.scaleDown,
          child: Row(
            children: <Widget>[
              _Skip(by: -10, color: ink, onTap: _skip),
              _Skip(by: -5, color: ink, onTap: _skip),
              const SizedBox(width: 4),
              DecoratedBox(
                decoration: BoxDecoration(color: chip, shape: BoxShape.circle),
                child: _playButton(ink, 56),
              ),
              const SizedBox(width: 4),
              _Skip(by: 5, color: ink, onTap: _skip),
              _Skip(by: 10, color: ink, onTap: _skip),
            ],
          ),
        ),
      ),
      SizedBox(
        width: 40,
        child: IconButton(
          tooltip: 'Full screen',
          padding: EdgeInsets.zero,
          onPressed: solarHaptic(() => _setFull(true)),
          icon: Icon(
            CupertinoIcons.arrow_up_left_arrow_down_right,
            color: ink,
            size: 18,
          ),
        ),
      ),
    ],
  );

  Widget _scrubber(Color ink, Color track, Color quiet, {bool inline = false}) {
    final (from, to) = _span;
    final at = _at.clamp(from, to).toDouble();
    final known = (_engine?.duration ?? 0) > 0;
    final style = TextStyle(
      color: quiet,
      fontSize: 12,
      fontFeatures: const <FontFeature>[FontFeature.tabularFigures()],
    );
    final now = Text(solarClock(at - from), style: style);
    final end = Text(known ? solarClock(to - from) : '', style: style);
    final slider = SliderTheme(
      data: SliderThemeData(
        trackHeight: 4,
        activeTrackColor: ink,
        inactiveTrackColor: track,
        disabledActiveTrackColor: track,
        disabledInactiveTrackColor: track,
        disabledThumbColor: track,
        thumbColor: ink,
        overlayColor: ink.withValues(alpha: .08),
        thumbShape: const RoundSliderThumbShape(
          enabledThumbRadius: 7,
          elevation: 0,
          pressedElevation: 0,
        ),
        overlayShape: const RoundSliderOverlayShape(overlayRadius: 16),
        padding: EdgeInsets.symmetric(horizontal: inline ? 12 : 0),
      ),
      child: Slider(
        key: const ValueKey<String>('player-scrubber'),
        min: from,
        max: to,
        value: at,
        semanticFormatterCallback: (value) => solarClock(value - from),
        onChanged: known ? (value) => setState(() => _drag = value) : null,
        onChangeEnd: (value) {
          // Short of the next match, so letting go at the end stays put.
          final next = to < _engine!.duration ? to - 4 : to;
          _engine!.seek(math.max(from, math.min(value, next)));
          setState(() => _drag = null);
        },
      ),
    );
    if (inline) {
      return Row(
        children: <Widget>[
          now,
          Expanded(child: slider),
          end,
        ],
      );
    }
    return Column(
      children: <Widget>[
        SizedBox(height: 32, child: slider),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: <Widget>[now, end],
        ),
      ],
    );
  }
}

/// "1:02:05" or "12:40".
String solarClock(double seconds) => StreamMark(
  videoId: '',
  seconds: math.max(0, seconds.round()),
  verified: true,
).clock;

/// "Q12 ⌄": what's on, and the way to the other matches.
class _MatchTitle extends StatelessWidget {
  const _MatchTitle({required this.title, required this.onTap});

  final String title;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Align(
      alignment: AlignmentDirectional.centerStart,
      child: Semantics(
        button: onTap != null,
        hint: onTap == null ? null : 'Choose another match',
        child: SolarPressable(
          key: const ValueKey<String>('player-matches'),
          onTap: onTap,
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Flexible(
                child: Text(
                  title,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: solarTitleStyle(ink, size: 26),
                ),
              ),
              if (onTap != null) ...<Widget>[
                const SizedBox(width: 6),
                Icon(CupertinoIcons.chevron_down, color: ink.muted, size: 18),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

String _plain(String text) =>
    text.toUpperCase().replaceAll(RegExp('[^A-Z0-9]'), '');

/// The ids of [matches] that fit [query]: a match ("12", "Q12", "SF 1-1") or
/// a team ("98601B", or how its number starts). The match asked for by
/// number comes first; the rest stay in playing order.
List<int> searchSolarMatches(List<MatchSummary> matches, String query) {
  final wanted = _plain(query);
  if (wanted.isEmpty) return <int>[for (final match in matches) match.id];
  final exact = <int>[];
  final others = <int>[];
  for (final match in matches) {
    final label = _plain(solarMatchScreenLabel(match));
    final number = label.replaceFirst(RegExp('^Q(?=[0-9])'), '');
    if (label == wanted || number == wanted) {
      exact.add(match.id);
    } else if (label.startsWith(wanted) ||
        number.startsWith(wanted) ||
        match.alliances.any(
          (alliance) => alliance.teams.any(
            (team) => _plain(team.number).startsWith(wanted),
          ),
        )) {
      others.add(match.id);
    }
  }
  return <int>[...exact, ...others];
}

/// Red's teams, then blue's, each in its colour. Teams that fit [query]
/// stand out.
class _Teams extends StatelessWidget {
  const _Teams({required this.match, required this.size, this.query = ''});

  final MatchSummary match;
  final double size;
  final String query;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final wanted = _plain(query);
    List<InlineSpan> side(String color, Color shade) => <InlineSpan>[
      for (final team
          in match.alliances
              .where((a) => a.color.toLowerCase().contains(color))
              .expand((a) => a.teams))
        TextSpan(
          text: '${team.number} ',
          style: TextStyle(
            color: shade,
            fontWeight:
                wanted.isNotEmpty && _plain(team.number).startsWith(wanted)
                ? FontWeight.w800
                : null,
          ),
        ),
    ];
    return Text.rich(
      TextSpan(
        children: <InlineSpan>[
          ...side('red', ink.red),
          const TextSpan(text: '  '),
          ...side('blue', ink.blue),
        ],
      ),
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
      style: TextStyle(fontSize: size, fontWeight: FontWeight.w500),
    );
  }
}

/// "+5": jumps that many seconds.
class _Skip extends StatelessWidget {
  const _Skip({required this.by, required this.color, required this.onTap});

  final double by;
  final Color color;
  final ValueChanged<double> onTap;

  @override
  Widget build(BuildContext context) {
    final seconds = by.abs().round();
    return Semantics(
      button: true,
      excludeSemantics: true,
      label: by < 0 ? 'Back $seconds seconds' : 'Ahead $seconds seconds',
      onTap: () => onTap(by),
      child: SolarPressable(
        scale: .86,
        onTap: () => onTap(by),
        child: SizedBox.square(
          dimension: 48,
          child: Center(
            child: Text(
              '${by < 0 ? '−' : '+'}$seconds',
              textScaler: TextScaler.noScaling,
              style: TextStyle(
                color: color,
                fontSize: 16,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Every match the stream has a moment for; tapping one hops to it.
class _MatchPicker extends StatefulWidget {
  const _MatchPicker({
    required this.divisions,
    required this.division,
    required this.matches,
    required this.marks,
    required this.current,
    required this.onDivision,
  });

  final List<DivisionSummary> divisions;
  final int Function() division;
  final List<MatchSummary> Function() matches;
  final List<_Mark> Function() marks;
  final int? current;
  final Future<void> Function(int division) onDivision;

  @override
  State<_MatchPicker> createState() => _MatchPickerState();
}

class _MatchPickerState extends State<_MatchPicker> {
  final TextEditingController _search = TextEditingController();
  ScrollController? _scroll;
  int? _loading;

  @override
  void dispose() {
    _search.dispose();
    _scroll?.dispose();
    super.dispose();
  }

  void _searched(String _) {
    setState(() {});
    if (_scroll!.hasClients) _scroll!.jumpTo(0);
  }

  Future<void> _choose(int division) async {
    setState(() => _loading = division);
    await widget.onDivision(division);
    if (!mounted) return;
    setState(() => _loading = null);
    if (_scroll!.hasClients) _scroll!.jumpTo(0);
  }

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final matches = <int, MatchSummary>{
      for (final match in widget.matches()) match.id: match,
    };
    final query = _search.text;
    final marks = query.trim().isEmpty
        ? widget.marks()
        : <_Mark>[
            for (final id in searchSolarMatches(widget.matches(), query))
              ...widget.marks().where((mark) => mark.matchId == id),
          ];
    final row = math.max(54.0, MediaQuery.textScalerOf(context).scale(15) + 34);
    final at = marks.indexWhere((mark) => mark.matchId == widget.current);
    _scroll ??= ScrollController(
      initialScrollOffset: math.max(0, (at - 2) * row),
    );
    final divisions = widget.divisions;
    final chosen = _loading ?? widget.division();
    final keyboard = MediaQuery.viewInsetsOf(context).bottom;
    final screen = MediaQuery.sizeOf(context).height;
    return Container(
      padding: EdgeInsets.only(bottom: keyboard),
      height: math.min(screen * .7 + keyboard, screen * .88),
      child: Column(
        children: <Widget>[
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 10),
            child: SizedBox(
              height: 46,
              child: SolarSearchPill(
                key: const ValueKey<String>('player-search'),
                hint: 'Match or team number',
                controller: _search,
                onChanged: _searched,
              ),
            ),
          ),
          if (divisions.length > 1) ...<Widget>[
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: SolarChipRow(
                labels: <String>[for (final d in divisions) d.name],
                selected:
                    divisions.where((d) => d.id == chosen).firstOrNull?.name ??
                    divisions.first.name,
                onSelected: (name) =>
                    _choose(divisions.firstWhere((d) => d.name == name).id),
              ),
            ),
            const SizedBox(height: 10),
          ],
          Expanded(
            child: _loading != null
                ? const SolarNote('Loading the matches', loading: true)
                : marks.isEmpty
                ? SolarNote(
                    query.trim().isEmpty
                        ? "No matches found in this division's video."
                        : 'No match or team "${query.trim()}" in this video.',
                  )
                : ListView.builder(
                    controller: _scroll,
                    keyboardDismissBehavior:
                        ScrollViewKeyboardDismissBehavior.onDrag,
                    itemExtent: row,
                    padding: EdgeInsets.fromLTRB(
                      12,
                      0,
                      12,
                      MediaQuery.paddingOf(context).bottom + 12,
                    ),
                    itemCount: marks.length,
                    itemBuilder: (context, index) {
                      final mark = marks[index];
                      final match = matches[mark.matchId];
                      if (match == null) return const SizedBox.shrink();
                      final on = mark.matchId == widget.current;
                      return Semantics(
                        button: true,
                        selected: on,
                        child: SolarPressable(
                          onTap: () => Navigator.of(context).pop(mark),
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 12),
                            decoration: BoxDecoration(
                              color: on ? ink.chip : null,
                              borderRadius: BorderRadius.circular(14),
                            ),
                            child: Row(
                              children: <Widget>[
                                ConstrainedBox(
                                  constraints: const BoxConstraints(
                                    minWidth: 64,
                                  ),
                                  child: Text(
                                    solarMatchScreenLabel(match),
                                    style: TextStyle(
                                      color: ink.ink,
                                      fontSize: 15,
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: _Teams(
                                    match: match,
                                    size: 14,
                                    query: query,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }
}
