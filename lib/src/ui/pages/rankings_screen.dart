import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/cupertino.dart' show CupertinoIcons;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../app/app_session_controller.dart';
import '../../app/solar_app_scope.dart';
import '../../core/solar_competition_scope.dart';
import '../../models/robot_events_models.dart';
import '../../models/world_skills_models.dart';
import '../services/skyloft_ratings.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_kit.dart';
import '../widgets/solar_refresh_indicator.dart';
import '../widgets/solar_navigation.dart';
import '../widgets/solar_season_menu.dart';
import '../widgets/solar_team_link.dart';

class RankingsScreen extends StatefulWidget {
  const RankingsScreen({super.key});

  static const routeName = '/rankings';

  @override
  State<RankingsScreen> createState() => _RankingsScreenState();
}

class _RankingsScreenState extends State<RankingsScreen>
    with WidgetsBindingObserver, SingleTickerProviderStateMixin {
  static const _allRegionsLabel = 'All Regions';
  static const _gradeOptions = <String>['High School', 'Middle School'];

  final TextEditingController _searchController = TextEditingController();
  final ScrollController _scrollController = ScrollController();
  final _reloadIndicator = GlobalKey<RefreshIndicatorState>();

  /// Both boards are one page, so switching keeps the header (and the pill
  /// mid-glide) and only the rows change.
  final GlobalKey _page = GlobalKey();
  late final AnimationController _swap = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 260),
    value: 1,
  );

  /// The last Solar rows shown, so coming back to them never flashes.
  final Map<String, List<SkyloftRating>> _shownBoards =
      <String, List<SkyloftRating>>{};

  AppSessionController? _sessionController;
  bool _isBootstrapping = true;
  bool _isLoadingRankings = false;
  int _loadGeneration = 0;
  List<SeasonSummary> _availableSeasons = const <SeasonSummary>[];
  List<WorldSkillsEntry> _activeRankings = const <WorldSkillsEntry>[];
  int? _selectedSeasonId;
  String? _selectedGradeLevel;
  String _board = 'Skills';
  final GlobalKey _myRow = GlobalKey();
  bool _searching = false;
  final Map<String, Future<List<SkyloftRating>>> _solarBoards =
      <String, Future<List<SkyloftRating>>>{};
  final _savedSolarBoards = <String, Future<List<SkyloftRating>>>{};
  String _selectedRegion = _allRegionsLabel;
  String? _loadError;
  Timer? _retryTimer;
  bool _didAutoRetry = false;
  int _seenDataRevision = -1;
  String? _displayedRankingsKey;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final controller = SolarAppScope.of(context);
    if (!identical(_sessionController, controller) ||
        (_seenDataRevision != controller.dataRevision && !_isLoadingRankings)) {
      _sessionController = controller;
      _seenDataRevision = controller.dataRevision;
      unawaited(_bootstrapFilters(controller, forceSeasons: false));
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _retryTimer?.cancel();
    _swap.dispose();
    _scrollController.dispose();
    _searchController.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    final controller = _sessionController;
    if (state == AppLifecycleState.resumed &&
        controller != null &&
        _loadError != null &&
        !_isBootstrapping &&
        !_isLoadingRankings) {
      unawaited(_bootstrapFilters(controller, forceSeasons: true));
    }
  }

  Future<void> _bootstrapFilters(
    AppSessionController controller, {
    required bool forceSeasons,
  }) async {
    final generation = ++_loadGeneration;
    _retryTimer?.cancel();

    setState(() {
      _isBootstrapping = true;
      _loadError = null;
    });

    final seasons = await controller.fetchWorldSkillsSeasons(
      programFilter: solarPrimaryProgramFilter,
      force: forceSeasons,
    );
    final defaultSeasonId =
        controller.preferredSeasonId ??
        (seasons.isEmpty ? null : seasons.first.id);
    if (!_isCurrentLoad(controller, generation)) {
      return;
    }

    final resolvedSeasonId = _resolveSeasonSelection(
      requested: _selectedSeasonId ?? defaultSeasonId,
      seasons: seasons,
    );
    final resolvedGradeLevel =
        _selectedGradeLevel ?? controller.defaultWorldSkillsGradeLevel;

    setState(() {
      _availableSeasons = seasons;
      _selectedSeasonId = resolvedSeasonId;
      _selectedGradeLevel = resolvedGradeLevel;
      _isBootstrapping = false;
      _loadError = seasons.isEmpty
          ? controller.seasonLoadError ?? "Seasons didn't load."
          : null;
    });

    if (seasons.isEmpty &&
        !_didAutoRetry &&
        controller.seasonRetryAfter != null) {
      _didAutoRetry = true;
      _retryTimer = Timer(
        controller.seasonRetryAfter! + const Duration(seconds: 1),
        () {
          if (mounted) {
            unawaited(_bootstrapFilters(controller, forceSeasons: true));
          }
        },
      );
    }

    await _loadRankings(
      controller,
      generation: generation,
      force: forceSeasons,
    );
  }

  Future<void> _loadRankings(
    AppSessionController controller, {
    required int generation,
    required bool force,
  }) async {
    final seasonId = _selectedSeasonId;
    final gradeLevel = _selectedGradeLevel;
    if (seasonId == null || gradeLevel == null) {
      if (!mounted) {
        return;
      }
      setState(() {
        _activeRankings = const <WorldSkillsEntry>[];
        _isLoadingRankings = false;
      });
      return;
    }

    setState(() {
      _isLoadingRankings = true;
      final key = '$seasonId|$gradeLevel';
      if (_displayedRankingsKey != key) _activeRankings = [];
      _displayedRankingsKey = key;
    });

    final entries = await controller.fetchWorldSkillsRankings(
      seasonId: seasonId,
      gradeLevel: gradeLevel,
      force: force,
    );

    if (!_isCurrentLoad(controller, generation)) {
      return;
    }

    final regions = _regionOptions(entries);
    setState(() {
      _activeRankings = entries;
      _isLoadingRankings = false;
      _loadError = controller.rankingsLoadError;
      if (!regions.contains(_selectedRegion)) {
        _selectedRegion = _allRegionsLabel;
      }
    });
  }

  bool _isCurrentLoad(AppSessionController controller, int generation) {
    return mounted &&
        identical(_sessionController, controller) &&
        _loadGeneration == generation;
  }

  int? _resolveSeasonSelection({
    required int? requested,
    required List<SeasonSummary> seasons,
  }) {
    if (requested != null && seasons.any((season) => season.id == requested)) {
      return requested;
    }
    if (seasons.isNotEmpty) {
      return seasons.first.id;
    }
    return requested;
  }

  Future<void> _showFilterSheet(AppSessionController controller) async {
    final ink = SolarInk.of(context);
    final selected = await showModalBottomSheet<_RankingsFilterSelection>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      backgroundColor: ink.bg,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
      ),
      builder: (context) => _FilterSheet(
        grades: _gradeOptions,
        grade: _selectedGradeLevel ?? controller.defaultWorldSkillsGradeLevel,
        regions: _regionOptions(_activeRankings),
        region: _selectedRegion,
      ),
    );

    if (!mounted || selected == null) return;
    final gradeChanged = selected.gradeLevel != _selectedGradeLevel;
    final regionChanged = selected.region != _selectedRegion;
    if (!gradeChanged && !regionChanged) {
      return;
    }

    setState(() {
      _selectedGradeLevel = selected.gradeLevel;
      _selectedRegion = selected.region;
    });

    if (gradeChanged) {
      final controller = _sessionController;
      if (controller != null) {
        final generation = ++_loadGeneration;
        await _loadRankings(controller, generation: generation, force: false);
      }
    }
  }

  void _selectSeason(int? seasonId) {
    final controller = _sessionController;
    if (controller == null ||
        seasonId == null ||
        seasonId == _selectedSeasonId) {
      return;
    }
    final generation = ++_loadGeneration;
    setState(() => _selectedSeasonId = seasonId);
    unawaited(_loadRankings(controller, generation: generation, force: false));
  }

  Future<void> _showRankingSystemDialog() {
    final ink = SolarInk.of(context);
    return showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      backgroundColor: ink.bg,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
      ),
      builder: (context) => SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Text('About rankings', style: solarTitleStyle(ink, size: 26)),
              const SizedBox(height: 10),
              Text(
                'Skills is the official VEX world skills list: best driver run '
                'plus best auton run.\n\n'
                'Solar score is our own rating, worked out from match results.',
                style: TextStyle(color: ink.sub, fontSize: 15, height: 1.5),
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final controller = SolarAppScope.of(context);

    return AnimatedBuilder(
      animation: controller,
      builder: (context, _) {
        final account = controller.currentAccount;
        if (account == null) {
          return const Scaffold(body: SizedBox.shrink());
        }

        final ink = SolarInk.of(context);
        final topInset = MediaQuery.paddingOf(context).top;
        final query = _searchController.text.trim().toLowerCase();
        final grade =
            _selectedGradeLevel ?? controller.defaultWorldSkillsGradeLevel;
        final mine = account.team.number.trim().toUpperCase();
        final solar = _board == 'Solar score';
        final shownKey = '$_selectedSeasonId|$grade';
        if (_selectedSeasonId != null && _shownBoards[shownKey] == null) {
          // Ready before the pill is tapped.
          _savedSolarBoard(grade).then((rows) {
            if (rows.isNotEmpty) _shownBoards.putIfAbsent(shownKey, () => rows);
          }, onError: (Object _) {});
        }

        // Skills rows (World Skills) or Solar rows (skyloft.tech ratings).
        final skillsRows = _filterEntries(
          entries: _filterEntriesByRegion(
            entries: _activeRankings,
            selectedRegion: _selectedRegion,
          ),
          query: _searchController.text,
        );
        final mySkills = _activeRankings
            .where((e) => e.teamNumber.trim().toUpperCase() == mine)
            .firstOrNull;
        Widget skillsYou({bool pinned = false}) => _YouCard(
          team: account.team,
          pinned: pinned,
          loading: mySkills == null && (_isLoadingRankings || _isBootstrapping),
          value: mySkills == null ? '–' : '#${mySkills.rank}',
          detail: mySkills == null
              ? 'No skills runs yet'
              : '${mySkills.combinedScore} skills',
          detail2: mySkills == null
              ? null
              : '${mySkills.maxDriverScore} driver · ${mySkills.maxProgrammingScore} auto',
        );

        final header = <Widget>[
          _RankingsHeader(
            topInset: topInset,
            seasonLabel: _selectedSeasonId == null
                ? (_isBootstrapping ? 'Loading' : 'No season')
                : '${_compactSeason(_seasonDisplayNameFromId(_availableSeasons, _selectedSeasonId!))} · ${_gradeShort(grade)}',
            searching: _searching,
            onSearchTap: () => setState(() {
              _searching = !_searching;
              if (!_searching) {
                _searchController.clear();
              }
            }),
            onInfoTap: _showRankingSystemDialog,
            seasonOptions: _availableSeasons,
            selectedSeasonId: _selectedSeasonId,
            onSeasonSelected: _selectSeason,
            onReloadTap: () => _reloadIndicator.currentState?.show(),
            onFilterTap: () => _showFilterSheet(controller),
          ),
          AnimatedSize(
            duration: const Duration(milliseconds: 260),
            curve: Curves.easeOutCubic,
            alignment: Alignment.topCenter,
            child: _searching
                ? Padding(
                    padding: const EdgeInsets.fromLTRB(20, 14, 20, 0),
                    child: SolarSearchPill(
                      key: const ValueKey<String>('rankings-search-field'),
                      hint: 'Team name or number',
                      controller: _searchController,
                      autofocus: true,
                      onChanged: (_) => setState(() {}),
                    ),
                  )
                : const SizedBox(width: double.infinity),
          ),
          const SizedBox(height: 14),
          SolarChipRow(
            labels: const <String>['Skills', 'Solar score'],
            selected: _board,
            onSelected: (board) {
              if (_board == board) return;
              setState(() {
                _solarBoards.clear();
                _board = board;
              });
              if (!MediaQuery.disableAnimationsOf(context)) {
                _swap.forward(from: 0);
              }
            },
          ),
        ];

        return AnnotatedRegion<SystemUiOverlayStyle>(
          value: ink.dark
              ? SystemUiOverlayStyle.light
              : SystemUiOverlayStyle.dark,
          child: Scaffold(
            extendBody: true,
            backgroundColor: ink.bg,
            body: SolarRefreshIndicator(
              indicatorKey: _reloadIndicator,
              top: topInset + 18,
              onRefresh: () => solarRefresh(() async {
                if (_selectedSeasonId == null) {
                  await _bootstrapFilters(controller, forceSeasons: true);
                } else if (solar) {
                  await _refreshSolarBoard(grade);
                } else {
                  await _loadRankings(
                    controller,
                    generation: ++_loadGeneration,
                    force: true,
                  );
                }
              }),
              child: solar
                  ? FutureBuilder<List<SkyloftRating>>(
                      key: ValueKey('solar-board-$_selectedSeasonId-$grade'),
                      future: _savedSolarBoard(grade),
                      builder: (context, saved) => FutureBuilder<List<SkyloftRating>>(
                        future: _solarBoard(grade),
                        builder: (context, snapshot) {
                          final shown = '$_selectedSeasonId|$grade';
                          final board =
                              snapshot.data ??
                              ((saved.data?.isNotEmpty ?? false)
                                  ? saved.data
                                  : _shownBoards[shown]);
                          if (board != null && board.isNotEmpty) {
                            _shownBoards[shown] = board;
                          }
                          final rows = (board ?? const <SkyloftRating>[])
                              .where(
                                (r) =>
                                    query.isEmpty ||
                                    r.teamNumber.toLowerCase().contains(
                                      query,
                                    ) ||
                                    r.teamName.toLowerCase().contains(query) ||
                                    r.organization.toLowerCase().contains(
                                      query,
                                    ),
                              )
                              .toList();
                          final me = board
                              ?.where((r) => r.teamNumber.toUpperCase() == mine)
                              .firstOrNull;
                          Widget solarYou({bool pinned = false}) => _YouCard(
                            team: account.team,
                            pinned: pinned,
                            loading: board == null && !snapshot.hasError,
                            value: me?.rank == null ? '–' : '#${me!.rank}',
                            detail: me?.score == null
                                ? (snapshot.hasError
                                      ? 'Not loaded'
                                      : 'Not rated yet')
                                : '${me!.score!.toStringAsFixed(1)} score',
                            detail2: me?.opr == null
                                ? null
                                : 'OPR ${me!.opr!.toStringAsFixed(1)}',
                          );
                          return _list(
                            header: <Widget>[...header, solarYou()],
                            pinned: solarYou(pinned: true),
                            count: rows.length,
                            empty:
                                snapshot.hasError ||
                                    (_loadError != null &&
                                        _selectedSeasonId == null)
                                ? _RankingsStatusCard.message(
                                    "Solar scores didn't load.",
                                    onRetry: () => _selectedSeasonId == null
                                        ? _bootstrapFilters(
                                            controller,
                                            forceSeasons: true,
                                          )
                                        : _refreshSolarBoard(grade),
                                  )
                                : board == null ||
                                      (snapshot.connectionState ==
                                              ConnectionState.waiting &&
                                          rows.isEmpty)
                                ? const _RankingsStatusCard.loading()
                                : _RankingsStatusCard.message(
                                    query.isEmpty
                                        ? 'No Solar scores for this season yet.'
                                        : 'No team called "${_searchController.text.trim()}".',
                                  ),
                            row: (i) => _keyed(
                              rows[i].teamNumber.toUpperCase() == mine,
                              _SolarRow(
                                rating: rows[i],
                                mine: rows[i].teamNumber.toUpperCase() == mine,
                                divider: i != rows.length - 1,
                              ),
                            ),
                          );
                        },
                      ),
                    )
                  : _list(
                      header: <Widget>[...header, skillsYou()],
                      pinned: skillsYou(pinned: true),
                      count: skillsRows.length,
                      empty: _isBootstrapping || _isLoadingRankings
                          ? const _RankingsStatusCard.loading()
                          : _RankingsStatusCard.message(
                              _loadError ??
                                  (query.isEmpty
                                      ? 'No skills scores yet.'
                                      : 'No team called "${_searchController.text.trim()}".'),
                              onRetry: () => _bootstrapFilters(
                                controller,
                                forceSeasons: true,
                              ),
                            ),
                      row: (i) => _keyed(
                        skillsRows[i].teamNumber.trim().toUpperCase() == mine,
                        _RankingRow(
                          entry: skillsRows[i],
                          highlighted:
                              skillsRows[i].teamNumber.trim().toUpperCase() ==
                              mine,
                          showDivider: i != skillsRows.length - 1,
                        ),
                      ),
                    ),
            ),
            bottomNavigationBar: SolarBottomNavBar(
              current: SolarNavDestination.rankings,
              onSelected: (destination) {
                navigateToSolarDestination(context, destination);
              },
            ),
          ),
        );
      },
    );
  }

  /// The page: header widgets, then [count] rows (or [empty] when none).
  Widget _keyed(bool mine, Widget row) =>
      mine ? KeyedSubtree(key: _myRow, child: row) : row;

  /// True while your own row is not on screen (so the pinned card shows).
  bool _myRowOffscreen() {
    final box = _myRow.currentContext?.findRenderObject();
    if (box is! RenderBox || !box.attached) {
      return true;
    }
    final y = box.localToGlobal(Offset.zero).dy;
    final height = MediaQuery.sizeOf(context).height;
    return y < 120 || y > height - 90;
  }

  Widget _list({
    required List<Widget> header,
    required int count,
    required Widget empty,
    required Widget Function(int index) row,
    Widget? pinned,
  }) {
    final rows = count == 0 ? 1 : count;
    return SolarCollapsingHeader(
      key: _page,
      title: 'Rankings',
      threshold: 120,
      pinned: pinned,
      showPinned: _myRowOffscreen,
      actions: <Widget>[
        SolarHeaderButton(
          icon: CupertinoIcons.search,
          tooltip: 'Search teams',
          compact: true,
          onTap: () {
            _scrollController.animateTo(
              0,
              duration: const Duration(milliseconds: 320),
              curve: Curves.easeOutCubic,
            );
            setState(() => _searching = true);
          },
        ),
        SolarHeaderButton(
          icon: CupertinoIcons.person,
          tooltip: 'Profile',
          compact: true,
          onTap: () => Navigator.of(context).pushNamed('/profile'),
        ),
      ],
      child: ListView.builder(
        controller: _scrollController,
        physics: const AlwaysScrollableScrollPhysics(
          parent: BouncingScrollPhysics(),
        ),
        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
        padding: const EdgeInsets.only(bottom: 128),
        itemCount: header.length + rows,
        itemBuilder: (context, index) {
          if (index < header.length) {
            return header[index];
          }
          return Padding(
            padding: const EdgeInsets.symmetric(horizontal: 20),
            child: FadeTransition(
              opacity: _swap.drive(CurveTween(curve: Curves.easeOut)),
              child: count == 0 ? empty : row(index - header.length),
            ),
          );
        },
      ),
    );
  }

  Future<List<SkyloftRating>> _solarBoard(String grade) {
    final season = _selectedSeasonId;
    if (season == null) {
      return Future<List<SkyloftRating>>.value(const <SkyloftRating>[]);
    }
    return _solarBoards.putIfAbsent(
      '$season|$grade',
      () => SkyloftRatings.instance.board(season, grade),
    );
  }

  Future<List<SkyloftRating>> _savedSolarBoard(String grade) {
    final season = _selectedSeasonId;
    if (season == null) return Future.value(const []);
    return _savedSolarBoards.putIfAbsent(
      '$season|$grade',
      () => SkyloftRatings.instance.cachedBoard(season, grade),
    );
  }

  Future<void> _refreshSolarBoard(String grade) async {
    final season = _selectedSeasonId;
    if (season == null) return;
    final request = SkyloftRatings.instance.board(season, grade, force: true);
    setState(() => _solarBoards['$season|$grade'] = request);
    try {
      final rows = await request;
      if (mounted) {
        setState(
          () => _savedSolarBoards['$season|$grade'] = Future.value(rows),
        );
      }
    } catch (_) {
      // The board displays the error and keeps its saved rows available.
    }
  }
}

/// "VEX V5 Robotics Competition 2026-2027: Override" -> "2026–27 Override".
String _compactSeason(String name) {
  final years = RegExp(r'(\d{4})\s*[-–]\s*(\d{4})').firstMatch(name);
  final game = name.contains(':') ? name.split(':').last.trim() : '';
  if (years == null) {
    return game.isEmpty ? name : game;
  }
  final span = '${years.group(1)}–${years.group(2)!.substring(2)}';
  return game.isEmpty ? span : '$span $game';
}

String _gradeShort(String grade) => switch (grade.toLowerCase()) {
  'high school' => 'HS',
  'middle school' => 'MS',
  _ => grade,
};

/// Your own place, pinned above the list.
class _YouCard extends StatelessWidget {
  const _YouCard({
    required this.team,
    required this.value,
    required this.detail,
    this.detail2,
    this.pinned = false,
    this.loading = false,
  });

  final TeamSummary team;
  final String value;
  final String detail;

  /// Second line, e.g. "50 driver · 38 auto".
  final String? detail2;

  /// The copy riding under the compact bar (no page margins).
  final bool pinned;
  final bool loading;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Padding(
      padding: pinned
          ? EdgeInsets.zero
          : const EdgeInsets.fromLTRB(20, 14, 20, 6),
      child: SolarCard(
        key: const ValueKey<String>('rankings-you'),
        color: ink.card,
        onTap: () => openSolarTeamProfileForSummary(context, team),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        child: Row(
          children: <Widget>[
            SizedBox(
              width: 44,
              child: Text(
                'You',
                style: TextStyle(
                  color: ink.blue,
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    team.number,
                    style: TextStyle(
                      color: ink.ink,
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  Text(
                    team.teamName,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(color: ink.sub, fontSize: 12.5),
                  ),
                ],
              ),
            ),
            if (loading)
              SolarShimmer(
                base: ink.rule,
                highlight: ink.bg.withValues(alpha: 0.7),
                child: const Column(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: <Widget>[
                    SolarBone(width: 58, height: 20, radius: 7),
                    SizedBox(height: 7),
                    SolarBone(width: 84, height: 10),
                  ],
                ),
              )
            else
              AnimatedSwitcher(
                duration: const Duration(milliseconds: 260),
                layoutBuilder: (current, previous) => Stack(
                  alignment: Alignment.centerRight,
                  children: <Widget>[...previous, ?current],
                ),
                child: Column(
                  key: ValueKey<String>('$value $detail'),
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: <Widget>[
                    Text(
                      value,
                      style: TextStyle(
                        color: ink.ink,
                        fontSize: 22,
                        fontWeight: FontWeight.w500,
                        letterSpacing: -0.5,
                      ),
                    ),
                    Text(
                      detail,
                      style: TextStyle(color: ink.sub, fontSize: 11.5),
                    ),
                    if (detail2 != null)
                      Text(
                        detail2!,
                        style: TextStyle(color: ink.sub, fontSize: 11.5),
                      ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _SolarRow extends StatelessWidget {
  const _SolarRow({
    required this.rating,
    required this.mine,
    required this.divider,
  });

  final SkyloftRating rating;
  final bool mine;
  final bool divider;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return SolarPressable(
      onTap: () => openSolarTeamProfileForReference(
        context,
        teamNumber: rating.teamNumber,
        teamId: rating.teamId,
        teamName: rating.teamName,
      ),
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 12),
        decoration: BoxDecoration(
          border: divider ? Border(bottom: BorderSide(color: ink.line)) : null,
        ),
        child: Row(
          children: <Widget>[
            SizedBox(
              width: 52,
              child: FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: Text(
                  '${rating.rank ?? '–'}',
                  style: TextStyle(
                    color: mine ? ink.blue : ink.ink,
                    fontSize: 24,
                    fontWeight: FontWeight.w500,
                    letterSpacing: -0.7,
                  ),
                ),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    rating.teamNumber,
                    style: TextStyle(
                      color: ink.ink,
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  if (rating.teamName.isNotEmpty)
                    Text(
                      rating.teamName,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(color: ink.muted, fontSize: 12.5),
                    ),
                ],
              ),
            ),
            Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: <Widget>[
                Text(
                  rating.score == null ? '–' : rating.score!.toStringAsFixed(1),
                  style: TextStyle(
                    color: ink.ink,
                    fontSize: 20,
                    fontWeight: FontWeight.w500,
                    letterSpacing: -0.4,
                  ),
                ),
                Text(
                  rating.opr == null
                      ? 'Solar score'
                      : 'OPR ${rating.opr!.toStringAsFixed(1)}',
                  style: TextStyle(color: ink.muted, fontSize: 11.5),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _RankingsHeader extends StatelessWidget {
  const _RankingsHeader({
    required this.topInset,
    required this.seasonLabel,
    required this.searching,
    required this.onSearchTap,
    required this.onInfoTap,
    required this.onFilterTap,
    required this.seasonOptions,
    required this.selectedSeasonId,
    required this.onSeasonSelected,
    required this.onReloadTap,
  });

  final double topInset;
  final String seasonLabel;
  final bool searching;
  final VoidCallback onSearchTap;
  final VoidCallback onInfoTap;
  final VoidCallback onFilterTap;
  final List<SeasonSummary> seasonOptions;
  final int? selectedSeasonId;
  final ValueChanged<int?> onSeasonSelected;
  final VoidCallback onReloadTap;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Padding(
      padding: EdgeInsets.fromLTRB(20, topInset + 14, 20, 0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Expanded(
                child: SolarSeasonMenu(
                  seasons: seasonOptions,
                  selectedSeasonId: selectedSeasonId,
                  onSelected: onSeasonSelected,
                  builder: (context, open, _, _) => InkWell(
                    key: const ValueKey<String>('rankings-season'),
                    borderRadius: BorderRadius.circular(22),
                    onTap: solarHaptic(open),
                    child: Row(
                      children: <Widget>[
                        Container(
                          width: 44,
                          height: 44,
                          decoration: BoxDecoration(
                            color: ink.chip,
                            shape: BoxShape.circle,
                          ),
                          child: Icon(
                            Icons.emoji_events_outlined,
                            size: 20,
                            color: ink.ink,
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: <Widget>[
                              Text(
                                'Season',
                                style: TextStyle(
                                  color: ink.muted,
                                  fontSize: 12,
                                ),
                              ),
                              Row(
                                children: <Widget>[
                                  Flexible(
                                    child: Text(
                                      seasonLabel,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(
                                        color: ink.ink,
                                        fontSize: 15,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  ),
                                  Icon(
                                    Icons.keyboard_arrow_down_rounded,
                                    size: 18,
                                    color: ink.muted,
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              SolarHeaderButton(
                key: const ValueKey<String>('rankings-search'),
                icon: searching ? CupertinoIcons.xmark : CupertinoIcons.search,
                tooltip: searching ? 'Close search' : 'Search teams',
                onTap: onSearchTap,
              ),
              SolarHeaderButton(
                key: const ValueKey<String>('page-menu-button'),
                icon: CupertinoIcons.person,
                tooltip: 'Profile',
                onTap: () => Navigator.of(context).pushNamed('/profile'),
              ),
            ],
          ),
          const SizedBox(height: 26),
          Row(
            crossAxisAlignment: CrossAxisAlignment.center,
            children: <Widget>[
              Expanded(child: Text('Rankings', style: solarTitleStyle(ink))),
              SolarHeaderButton(
                tooltip: 'Reload rankings',
                onTap: onReloadTap,
                icon: CupertinoIcons.arrow_clockwise,
              ),
              SolarHeaderButton(
                tooltip: 'Filters',
                onTap: onFilterTap,
                icon: CupertinoIcons.slider_horizontal_3,
              ),
              SolarHeaderButton(
                tooltip: 'How rankings work',
                onTap: onInfoTap,
                icon: CupertinoIcons.info,
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _RankingsStatusCard extends StatelessWidget {
  const _RankingsStatusCard.loading()
    : message = null,
      loading = true,
      onRetry = null;

  const _RankingsStatusCard.message(this.message, {this.onRetry})
    : loading = false;

  final String? message;
  final bool loading;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    if (loading) {
      return const SolarSkeleton(
        count: 10,
        label: 'Loading rankings',
        padding: EdgeInsets.zero,
      );
    }
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            message!,
            style: TextStyle(color: ink.muted, fontSize: 15, height: 1.45),
          ),
          if (onRetry != null) ...<Widget>[
            const SizedBox(height: 12),
            SolarChip(
              key: const ValueKey('rankings-retry'),
              label: 'Try again',
              selected: false,
              onTap: onRetry!,
            ),
          ],
        ],
      ),
    );
  }
}

class _RankingRow extends StatelessWidget {
  const _RankingRow({
    required this.entry,
    required this.highlighted,
    required this.showDivider,
  });

  final WorldSkillsEntry entry;
  final bool highlighted;
  final bool showDivider;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final subtitle = _teamSubtitle(entry.teamName, entry.organization);
    final row = Row(
      crossAxisAlignment: CrossAxisAlignment.center,
      children: <Widget>[
        SizedBox(
          width: 52,
          child: FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Text(
              highlighted ? 'You' : '${entry.rank}',
              maxLines: 1,
              softWrap: false,
              style: highlighted
                  ? TextStyle(
                      color: ink.blue,
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                    )
                  : TextStyle(
                      color: ink.ink,
                      fontSize: 24,
                      fontWeight: FontWeight.w500,
                      letterSpacing: -0.7,
                    ),
            ),
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              SolarTeamLinkText(
                teamNumber: entry.teamNumber,
                teamId: entry.teamId,
                teamName: entry.teamName,
                organization: entry.organization,
                maxLines: 1,
                style: TextStyle(
                  color: ink.ink,
                  fontSize: 15,
                  fontWeight: FontWeight.w600,
                ),
              ),
              if (subtitle.isNotEmpty)
                Text(
                  subtitle,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: highlighted ? ink.sub : ink.muted,
                    fontSize: 12.5,
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(width: 10),
        Column(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: <Widget>[
            Text(
              highlighted ? '#${entry.rank}' : '${entry.combinedScore}',
              style: TextStyle(
                color: ink.ink,
                fontSize: 20,
                fontWeight: FontWeight.w500,
                letterSpacing: -0.4,
              ),
            ),
            Text(
              highlighted
                  ? '${entry.combinedScore} skills'
                  : '${entry.maxDriverScore} driver · ${entry.maxProgrammingScore} auto',
              style: TextStyle(
                color: highlighted ? ink.sub : ink.muted,
                fontSize: 11.5,
              ),
            ),
          ],
        ),
      ],
    );

    // The whole row opens the team.
    void open() => openSolarTeamProfileForReference(
      context,
      teamNumber: entry.teamNumber,
      teamId: entry.teamId,
      teamName: entry.teamName,
      organization: entry.organization,
    );
    if (highlighted) {
      return SolarPressable(
        onTap: open,
        child: Container(
          margin: const EdgeInsets.symmetric(vertical: 6),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
          decoration: BoxDecoration(
            color: ink.card,
            borderRadius: BorderRadius.circular(22),
          ),
          child: row,
        ),
      );
    }
    return SolarPressable(
      onTap: open,
      scale: 0.99,
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 12),
        decoration: BoxDecoration(
          border: showDivider
              ? Border(bottom: BorderSide(color: ink.line))
              : null,
        ),
        child: row,
      ),
    );
  }
}

class _FilterSectionTitle extends StatelessWidget {
  const _FilterSectionTitle(this.title);

  final String title;

  @override
  Widget build(BuildContext context) {
    return Text(title, style: solarLabelStyle(SolarInk.of(context)));
  }
}

/// Grade and region. Picking a region turns the same sheet into the list of
/// them and back.
class _FilterSheet extends StatefulWidget {
  const _FilterSheet({
    required this.grades,
    required this.grade,
    required this.regions,
    required this.region,
  });

  final List<String> grades;
  final String grade;
  final List<String> regions;
  final String region;

  @override
  State<_FilterSheet> createState() => _FilterSheetState();
}

class _FilterSheetState extends State<_FilterSheet> {
  static const double _rowHeight = 52;

  late String _grade = widget.grade;
  late String _region = widget.region;
  bool _choosing = false;
  final TextEditingController _find = TextEditingController();
  ScrollController _scroll = ScrollController();

  @override
  void dispose() {
    _find.dispose();
    _scroll.dispose();
    super.dispose();
  }

  void _openRegions() {
    _find.clear();
    // Opens with the chosen one in sight.
    final at = widget.regions.indexOf(_region);
    _scroll.dispose();
    _scroll = ScrollController(
      initialScrollOffset: math.max(0, (at - 3) * _rowHeight),
    );
    setState(() => _choosing = true);
  }

  Future<void> _choose(String region) async {
    FocusScope.of(context).unfocus();
    setState(() => _region = region);
    // Long enough to see the tick move.
    await Future<void>.delayed(const Duration(milliseconds: 160));
    if (mounted) setState(() => _choosing = false);
  }

  @override
  Widget build(BuildContext context) {
    final still = MediaQuery.disableAnimationsOf(context);
    final duration = still ? Duration.zero : const Duration(milliseconds: 340);
    return PopScope(
      canPop: !_choosing,
      onPopInvokedWithResult: (popped, _) {
        if (!popped) setState(() => _choosing = false);
      },
      child: Padding(
        padding: EdgeInsets.only(
          bottom: MediaQuery.viewInsetsOf(context).bottom,
        ),
        child: SafeArea(
          top: false,
          child: AnimatedSize(
            duration: duration,
            curve: Curves.easeInOutCubicEmphasized,
            alignment: Alignment.topCenter,
            child: AnimatedSwitcher(
              duration: duration,
              switchInCurve: const Interval(.3, 1, curve: Curves.easeOutCubic),
              switchOutCurve: const Interval(.6, 1, curve: Curves.easeOut),
              layoutBuilder: (current, previous) => Stack(
                children: <Widget>[
                  for (final child in previous)
                    Positioned(top: 0, left: 0, right: 0, child: child),
                  ?current,
                ],
              ),
              transitionBuilder: (child, animation) {
                final list = child.key == const ValueKey<bool>(true);
                return FadeTransition(
                  opacity: animation,
                  child: SlideTransition(
                    position: Tween<Offset>(
                      begin: Offset(list ? .12 : -.12, 0),
                      end: Offset.zero,
                    ).animate(animation),
                    child: child,
                  ),
                );
              },
              child: KeyedSubtree(
                key: ValueKey<bool>(_choosing),
                child: _choosing ? _regions(context) : _filters(context),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _filters(BuildContext context) {
    final ink = SolarInk.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(22, 0, 22, 22),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Text('Filters', style: solarTitleStyle(ink, size: 26)),
          const SizedBox(height: 18),
          const _FilterSectionTitle('Grade'),
          const SizedBox(height: 10),
          SolarChipRow(
            padding: EdgeInsets.zero,
            labels: widget.grades,
            selected: _grade,
            onSelected: (grade) => setState(() => _grade = grade),
          ),
          const SizedBox(height: 20),
          const _FilterSectionTitle('Region'),
          const SizedBox(height: 10),
          SolarPressable(
            key: const ValueKey<String>('filter-region'),
            scale: .985,
            onTap: _openRegions,
            child: Container(
              height: 52,
              padding: const EdgeInsets.fromLTRB(18, 0, 14, 0),
              decoration: BoxDecoration(
                color: ink.chip,
                borderRadius: BorderRadius.circular(26),
              ),
              child: Row(
                children: <Widget>[
                  Expanded(
                    child: Text(
                      _region,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: ink.ink,
                        fontSize: 15,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  Icon(
                    CupertinoIcons.chevron_right,
                    size: 16,
                    color: ink.muted,
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 24),
          SolarPillButton(
            label: 'Apply',
            onTap: () => Navigator.of(context).pop(
              _RankingsFilterSelection(gradeLevel: _grade, region: _region),
            ),
          ),
        ],
      ),
    );
  }

  Widget _regions(BuildContext context) {
    final ink = SolarInk.of(context);
    final find = _find.text.trim().toLowerCase();
    final shown = widget.regions
        .where((region) => region.toLowerCase().contains(find))
        .toList(growable: false);
    final height = MediaQuery.sizeOf(context).height;
    final keyboard = MediaQuery.viewInsetsOf(context).bottom;
    return SizedBox(
      height: math.max(240, math.min(height * .72, height * .86 - keyboard)),
      child: Column(
        children: <Widget>[
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 0, 22, 0),
            child: Row(
              children: <Widget>[
                SolarBackButton(
                  onBack: () => setState(() => _choosing = false),
                ),
                const SizedBox(width: 4),
                Text('Region', style: solarTitleStyle(ink, size: 26)),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(22, 10, 22, 8),
            child: SolarSearchPill(
              hint: 'Find a region',
              controller: _find,
              onChanged: (_) => setState(() {}),
            ),
          ),
          Expanded(
            child: shown.isEmpty
                ? const SolarNote('No region by that name.')
                : ListView.builder(
                    controller: _scroll,
                    keyboardDismissBehavior:
                        ScrollViewKeyboardDismissBehavior.onDrag,
                    physics: const BouncingScrollPhysics(),
                    padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
                    itemExtent: _rowHeight,
                    itemCount: shown.length,
                    itemBuilder: (context, i) => _regionRow(ink, shown[i]),
                  ),
          ),
        ],
      ),
    );
  }

  Widget _regionRow(SolarInk ink, String region) {
    final on = region == _region;
    return Semantics(
      selected: on,
      button: true,
      child: SolarPressable(
        scale: .985,
        onTap: () => _choose(region),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 180),
          margin: const EdgeInsets.symmetric(vertical: 2),
          padding: const EdgeInsets.symmetric(horizontal: 14),
          decoration: BoxDecoration(
            color: on ? ink.card : ink.card.withValues(alpha: 0),
            borderRadius: BorderRadius.circular(16),
          ),
          child: Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  region,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: ink.ink,
                    fontSize: 15.5,
                    fontWeight: on ? FontWeight.w600 : FontWeight.w500,
                  ),
                ),
              ),
              AnimatedScale(
                scale: on ? 1 : 0,
                duration: const Duration(milliseconds: 180),
                curve: Curves.easeOutCubic,
                child: Icon(Icons.check_rounded, size: 20, color: ink.blue),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _RankingsFilterSelection {
  const _RankingsFilterSelection({
    required this.gradeLevel,
    required this.region,
  });

  final String gradeLevel;
  final String region;
}

List<WorldSkillsEntry> _filterEntries({
  required List<WorldSkillsEntry> entries,
  required String query,
}) {
  final normalizedQuery = query.trim().toLowerCase();
  if (normalizedQuery.isEmpty) {
    return entries;
  }

  final filtered = entries
      .where((entry) {
        final haystack = <String>[
          entry.teamNumber,
          entry.teamName,
          entry.organization,
          entry.city,
          entry.region,
          entry.country,
          entry.eventRegion,
        ].join(' ').toLowerCase();
        return haystack.contains(normalizedQuery);
      })
      .toList(growable: false);

  return filtered;
}

List<WorldSkillsEntry> _filterEntriesByRegion({
  required List<WorldSkillsEntry> entries,
  required String selectedRegion,
}) {
  if (selectedRegion == _RankingsScreenState._allRegionsLabel) {
    return entries;
  }

  return entries
      .where((entry) => _regionLabel(entry) == selectedRegion)
      .toList(growable: false);
}

List<String> _regionOptions(List<WorldSkillsEntry> entries) {
  final regions =
      <String>{
        _RankingsScreenState._allRegionsLabel,
        ...entries
            .map(_regionLabel)
            .where((region) => region.trim().isNotEmpty),
      }.toList(growable: false)..sort((a, b) {
        if (a == _RankingsScreenState._allRegionsLabel) {
          return -1;
        }
        if (b == _RankingsScreenState._allRegionsLabel) {
          return 1;
        }
        return a.compareTo(b);
      });
  return regions;
}

String _regionLabel(WorldSkillsEntry entry) {
  final value = entry.eventRegion.trim();
  if (value.isNotEmpty) {
    return value;
  }
  return <String>[
    entry.region.trim(),
    entry.country.trim(),
  ].where((value) => value.isNotEmpty).join(', ');
}

String _seasonDisplayName(SeasonSummary season) {
  final name = season.name.trim();
  if (name.isNotEmpty) {
    return name;
  }
  final programName = season.programName.trim();
  if (programName.isNotEmpty) {
    return '$programName season';
  }
  return 'Season unavailable';
}

String _seasonDisplayNameFromId(List<SeasonSummary> seasons, int seasonId) {
  for (final season in seasons) {
    if (season.id == seasonId) {
      return _seasonDisplayName(season);
    }
  }
  return 'Season unavailable';
}

String _teamSubtitle(String primary, String secondary) {
  final normalizedPrimary = primary.trim();
  if (normalizedPrimary.isNotEmpty) {
    return normalizedPrimary;
  }
  final normalizedSecondary = secondary.trim();
  return normalizedSecondary;
}
