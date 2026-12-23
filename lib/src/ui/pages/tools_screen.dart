import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../app/solar_app_scope.dart';
import '../services/solar_manual_store.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_kit.dart';
import '../widgets/solar_navigation.dart';
import '../widgets/solar_video.dart';
import 'field_notes.dart';
import 'match_timer.dart';
import 'score_calculator.dart';

/// Tools tab: a match and skills timer, a scorer on the Override field, field
/// notes you can draw on, and the game manual.
class ToolsScreen extends StatefulWidget {
  const ToolsScreen({super.key});

  static const String routeName = '/tools';

  @override
  State<ToolsScreen> createState() => _ToolsScreenState();
}

class _ToolsScreenState extends State<ToolsScreen> {
  String _tool = 'Timer';

  @override
  Widget build(BuildContext context) {
    final controller = SolarAppScope.of(context);
    if (controller.currentAccount == null) {
      return const Scaffold(body: SizedBox.shrink());
    }
    final ink = SolarInk.of(context);
    final topInset = MediaQuery.paddingOf(context).top;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: ink.dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark,
      child: Scaffold(
        backgroundColor: ink.bg,
        extendBody: true,
        body: Padding(
          padding: EdgeInsets.only(top: topInset + 14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 20),
                child: SolarSegments(
                  labels: const <String>['Timer', 'Score', 'Notes', 'Manual'],
                  selected: _tool,
                  onSelected: (tool) => setState(() => _tool = tool),
                ),
              ),
              Expanded(
                child: switch (_tool) {
                  'Score' => const ScoreCalculator(),
                  'Notes' => const FieldNotes(),
                  'Manual' => const _Manual(),
                  _ => const MatchTimer(),
                },
              ),
            ],
          ),
        ),
        bottomNavigationBar: SolarBottomNavBar(
          current: SolarNavDestination.tools,
          onSelected: (destination) =>
              navigateToSolarDestination(context, destination),
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Game manual

/// The official Override manual and Q&A. The links are VEX's own pages, so
/// they always show the current version.
class _Manual extends StatefulWidget {
  const _Manual();

  @override
  State<_Manual> createState() => _ManualState();
}

class _ManualState extends State<_Manual> {
  static const String _manual = 'https://manuals.vex.com/';
  static const String _qa = 'https://events.vex.com/V5RC/2026-2027/QA';
  static const String _allManuals = 'https://www.vexrobotics.com/26-27-manuals';

  /// The copy saved on the phone, so the manual opens with no connection.
  SavedManual? _saved;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    SolarManualStore.saved().then((saved) {
      if (!mounted) return;
      setState(() {
        _saved = saved;
      });
      // Keep a copy for offline without being asked, and refresh it once
      // it's a week old (VEX updates the manual through the season).
      final stale =
          saved == null ||
          DateTime.now().difference(saved.savedAt) > const Duration(days: 7);
      if (stale) _save(quiet: true);
    });
  }

  Future<void> _save({bool quiet = false}) async {
    if (_saving || !SolarManualStore.supported) return;
    setState(() => _saving = true);
    final saved = await SolarManualStore.save();
    if (!mounted) return;
    setState(() {
      _saving = false;
      if (saved != null) _saved = saved;
    });
    if (saved == null && !quiet) {
      solarToast(context, 'Couldn’t save the manual. Check your connection.');
    }
  }

  /// Online (current, with VEX's search) when there's a connection; the
  /// saved copy when there isn't.
  void _read() {
    // VEX's manual hub always lists the current version; jump straight to
    // the V5 Override game manual on it.
    openSolarWebPage(
      context,
      url: _manual,
      title: 'Override game manual',
      followLink: r'/v5/override/v[0-9.]+/game/?$',
      until: '/v5/override/',
      fallback: 'https://manuals.vex.com/v5/override/v2.1/game/',
      offlineFile: _saved?.path,
    );
  }

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    Widget row(
      IconData icon,
      String title,
      String subtitle,
      VoidCallback onTap,
    ) {
      return SolarPressable(
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 14),
          decoration: BoxDecoration(
            border: Border(bottom: BorderSide(color: ink.line)),
          ),
          child: Row(
            children: <Widget>[
              Icon(icon, color: ink.sub, size: 20),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      title,
                      style: TextStyle(
                        color: ink.ink,
                        fontSize: 15.5,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    if (subtitle.isNotEmpty) ...<Widget>[
                      const SizedBox(height: 2),
                      Text(
                        subtitle,
                        style: TextStyle(color: ink.muted, fontSize: 13),
                      ),
                    ],
                  ],
                ),
              ),
              Icon(Icons.chevron_right_rounded, color: ink.muted, size: 18),
            ],
          ),
        ),
      );
    }

    return ListView(
      physics: const BouncingScrollPhysics(
        parent: AlwaysScrollableScrollPhysics(),
      ),
      padding: const EdgeInsets.fromLTRB(20, 24, 20, 128),
      children: <Widget>[
        Text('Game manual', style: solarTitleStyle(ink, size: 28)),
        const SizedBox(height: 18),
        SolarPressable(
          key: const ValueKey<String>('read-manual'),
          onTap: _read,
          child: Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              color: ink.soft,
              borderRadius: BorderRadius.circular(22),
            ),
            child: Row(
              children: <Widget>[
                Container(
                  width: 46,
                  height: 46,
                  decoration: BoxDecoration(
                    color: ink.on,
                    borderRadius: BorderRadius.circular(14),
                  ),
                  child: Icon(
                    Icons.menu_book_rounded,
                    color: ink.onInk,
                    size: 24,
                  ),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text(
                        'Read manual',
                        style: TextStyle(
                          color: ink.ink,
                          fontSize: 17,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ],
                  ),
                ),
                Icon(Icons.chevron_right_rounded, color: ink.muted, size: 20),
              ],
            ),
          ),
        ),
        const SizedBox(height: 8),
        row(
          Icons.forum_outlined,
          'Official Q&A',
          '',
          () => openSolarWebPage(context, url: _qa, title: 'Official Q&A'),
        ),
        row(
          Icons.folder_open_outlined,
          'All 2026–27 manuals',
          '',
          () => openSolarWebPage(
            context,
            url: _allManuals,
            title: '2026–27 manuals',
          ),
        ),
      ],
    );
  }
}
