import 'dart:async';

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
import '../widgets/solar_navigation.dart';
import '../widgets/solar_team_link.dart';

class RankingsScreen extends StatefulWidget {
  const RankingsScreen({super.key});

  static const routeName = '/rankings';

  @override
  State<RankingsScreen> createState() => _RankingsScreenState();
}

class _RankingsScreenState extends State<RankingsScreen>
    with WidgetsBindingObserver {
  static const _allRegionsLabel = 'All Regions';
  static const _gradeOptions = <String>['High School', 'Middle School'];

  final TextEditingController _searchController = TextEditingController();
  final ScrollController _scrollController = ScrollController();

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
          ? controller.seasonLoadError ??
                'No seasons are available. Tap Retry to check again.'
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
    final selected = await showModalBottomSheet<_RankingsFilterSelection>(
      context: context,
      backgroundColor: Colors.transparent,
      isScrollControlled: true,
      builder: (context) {
        var tempSeasonId = _selectedSeasonId;
        var tempGradeLevel =
            _selectedGradeLevel ?? controller.defaultWorldSkillsGradeLevel;
        var tempRegion = _selectedRegion;
        final regionOptions = _regionOptions(_activeRankings);

        return StatefulBuilder(
          builder: (context, setModalState) {
            final ink = SolarInk.of(context);
            return Container(
              decoration: BoxDecoration(
                color: ink.bg,
                borderRadius: const BorderRadius.vertical(
                  top: Radius.circular(28),
                ),
              ),
              child: SafeArea(
                top: false,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(22, 14, 22, 22),
                  child: SingleChildScrollView(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Center(
                          child: Container(
                            width: 48,
                            height: 5,
                            decoration: BoxDecoration(
                              color: ink.line,
                              borderRadius: BorderRadius.circular(99),
                            ),
                          ),
                        ),
                        const SizedBox(height: 18),
                        Text('Filters', style: solarTitleStyle(ink, size: 26)),
                        const SizedBox(height: 18),
                        const _FilterSectionTitle('Season'),
                        const SizedBox(height: 10),
                        _SeasonDropdownField(
                          seasons: _availableSeasons,
                          selectedSeasonId: tempSeasonId,
                          onChanged: (seasonId) {
                            setModalState(() {
                              tempSeasonId = seasonId;
                            });
                          },
                        ),
                        const SizedBox(height: 20),
                        const _FilterSectionTitle('Grade'),
                        const SizedBox(height: 10),
                        Wrap(
                          spacing: 10,
                          runSpacing: 10,
                          children: _gradeOptions
                              .map((grade) {
                                return SolarChip(
                                  label: grade,
                                  selected: tempGradeLevel == grade,
                                  onTap: () {
                                    setModalState(() {
                                      tempGradeLevel = grade;
                                    });
                                  },
                                );
                              })
                              .toList(growable: false),
                        ),
                        const SizedBox(height: 20),
                        const _FilterSectionTitle('Region'),
                        const SizedBox(height: 10),
                        _StringDropdownField(
                          values: regionOptions,
                          selectedValue: tempRegion,
                          hint: 'Select region',
                          onChanged: (region) {
                            if (region == null) {
                              return;
                            }
                            setModalState(() {
                              tempRegion = region;
                            });
                          },
                        ),
                        const SizedBox(height: 24),
                        SolarPillButton(
                          label: 'Apply',
                          onTap: () => Navigator.of(context).pop(
                            _RankingsFilterSelection(
                              seasonId: tempSeasonId,
                              gradeLevel: tempGradeLevel,
                              region: tempRegion,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            );
          },
        );
      },
    );

    if (selected == null) {
      return;
    }

    final seasonChanged = selected.seasonId != _selectedSeasonId;
    final gradeChanged = selected.gradeLevel != _selectedGradeLevel;
    final regionChanged = selected.region != _selectedRegion;
    if (!seasonChanged && !gradeChanged && !regionChanged) {
      return;
    }

    setState(() {
      _selectedSeasonId = selected.seasonId;
      _selectedGradeLevel = selected.gradeLevel;
      _selectedRegion = selected.region;
    });

    if (seasonChanged || gradeChanged) {
      final controller = _sessionController;
      if (controller != null) {
        final generation = ++_loadGeneration;
        await _loadRankings(controller, generation: generation, force: false);
      }
    }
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
              Text('How rankings work', style: solarTitleStyle(ink, size: 26)),
              const SizedBox(height: 10),
              Text(
                'Official World Skills scores from VEX, by season, grade and '
                'region. Saved scores open straight away; pull down to '
                'refresh.',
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
          value: mySkills == null ? '–' : '#${mySkills.rank}',
          detail: mySkills == null
              ? (_isLoadingRankings || _isBootstrapping
                    ? 'Loading…'
                    : 'No skills runs yet')
              : '${mySkills.combinedScore} skills',
          detail2: mySkills == null
              ? null
              : '${mySkills.maxDriverScore} driver · ${mySkills.maxProgrammingScore} auto',
        );

        final header = <Widget>[
          _RankingsHeader(
            topInset: topInset,
            seasonLabel: _selectedSeasonId == null
                ? (_isBootstrapping ? 'Season loading' : 'Season unavailable')
                : '${_compactSeason(_seasonDisplayNameFromId(_availableSeasons, _selectedSeasonId!))} · ${_gradeShort(grade)}',
            searching: _searching,
            onSearchTap: () => setState(() {
              _searching = !_searching;
              if (!_searching) {
                _searchController.clear();
              }
            }),
            onInfoTap: _showRankingSystemDialog,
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
                      hint: 'Search for a team',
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
            onSelected: (board) => setState(() => _board = board),
          ),
        ];

        return AnnotatedRegion<SystemUiOverlayStyle>(
          value: ink.dark
              ? SystemUiOverlayStyle.light
              : SystemUiOverlayStyle.dark,
          child: Scaffold(
            extendBody: true,
            backgroundColor: ink.bg,
            body: RefreshIndicator(
              color: ink.ink,
              onRefresh: () => solarRefresh(
                () => _bootstrapFilters(controller, forceSeasons: true),
              ),
              child: solar
                  ? FutureBuilder<List<SkyloftRating>>(
                      future: _solarBoard(grade),
                      builder: (context, snapshot) {
                        final board = snapshot.data;
                        final rows = (board ?? const <SkyloftRating>[])
                            .where(
                              (r) =>
                                  query.isEmpty ||
                                  r.teamNumber.toLowerCase().contains(query) ||
                                  r.teamName.toLowerCase().contains(query) ||
                                  r.organization.toLowerCase().contains(query),
                            )
                            .toList();
                        final me = board
                            ?.where((r) => r.teamNumber.toUpperCase() == mine)
                            .firstOrNull;
                        Widget solarYou({bool pinned = false}) => _YouCard(
                          team: account.team,
                          pinned: pinned,
                          value: me?.rank == null ? '–' : '#${me!.rank}',
                          detail: me?.score == null
                              ? (board == null ? 'Loading…' : 'Not rated yet')
                              : '${me!.score!.toStringAsFixed(1)} score',
                          detail2: me?.opr == null
                              ? null
                              : 'OPR ${me!.opr!.toStringAsFixed(1)}',
                        );
                        return _list(
                          header: <Widget>[...header, solarYou()],
                          pinned: solarYou(pinned: true),
                          count: rows.length,
                          empty: board == null
                              ? const _RankingsStatusCard.loading()
                              : _RankingsStatusCard.message(
                                  query.isEmpty
                                      ? 'Solar scores are not available for this season and grade yet.'
                                      : 'No teams matched "${_searchController.text.trim()}".',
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
                                      ? 'No world skills scores have been posted for this season and grade.'
                                      : 'No ranked teams matched "${_searchController.text.trim()}".'),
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
      title: 'Rankings',
      threshold: 120,
      pinned: pinned,
      showPinned: _myRowOffscreen,
      actions: <Widget>[
        SolarRoundButton(
          icon: Icons.search_rounded,
          tooltip: 'Search teams',
          size: 36,
          onTap: () {
            _scrollController.animateTo(
              0,
              duration: const Duration(milliseconds: 320),
              curve: Curves.easeOutCubic,
            );
            setState(() => _searching = true);
          },
        ),
        SolarRoundButton(
          icon: Icons.person_outline_rounded,
          tooltip: 'Profile',
          size: 36,
          style: SolarRoundButtonStyle.solid,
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
            child: count == 0 ? empty : row(index - header.length),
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
  });

  final TeamSummary team;
  final String value;
  final String detail;

  /// Second line, e.g. "50 driver · 38 auto".
  final String? detail2;

  /// The copy riding under the compact bar (no page margins).
  final bool pinned;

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
            Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: <Widget>[
                AnimatedSwitcher(
                  duration: const Duration(milliseconds: 220),
                  child: Text(
                    value,
                    key: ValueKey<String>(value),
                    style: TextStyle(
                      color: ink.ink,
                      fontSize: 22,
                      fontWeight: FontWeight.w500,
                      letterSpacing: -0.5,
                    ),
                  ),
                ),
                Text(detail, style: TextStyle(color: ink.sub, fontSize: 11.5)),
                if (detail2 != null)
                  Text(
                    detail2!,
                    style: TextStyle(color: ink.sub, fontSize: 11.5),
                  ),
              ],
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
  });

  final double topInset;
  final String seasonLabel;
  final bool searching;
  final VoidCallback onSearchTap;
  final VoidCallback onInfoTap;
  final VoidCallback onFilterTap;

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
                child: SolarPressable(
                  key: const ValueKey<String>('rankings-season'),
                  onTap: onFilterTap,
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
                              style: TextStyle(color: ink.muted, fontSize: 12),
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
              const SizedBox(width: 10),
              SolarRoundButton(
                key: const ValueKey<String>('rankings-search'),
                icon: searching ? Icons.close_rounded : Icons.search_rounded,
                tooltip: searching ? 'Close search' : 'Search teams',
                onTap: onSearchTap,
              ),
              const SizedBox(width: 10),
              SolarRoundButton(
                key: const ValueKey<String>('page-menu-button'),
                icon: Icons.person_outline_rounded,
                tooltip: 'Profile',
                style: SolarRoundButtonStyle.solid,
                onTap: () => Navigator.of(context).pushNamed('/profile'),
              ),
            ],
          ),
          const SizedBox(height: 26),
          Row(
            crossAxisAlignment: CrossAxisAlignment.center,
            children: <Widget>[
              Expanded(child: Text('Rankings', style: solarTitleStyle(ink))),
              IconButton(
                tooltip: 'How rankings work',
                onPressed: onInfoTap,
                icon: Icon(Icons.info_outline_rounded, color: ink.muted),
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
      return SizedBox(
        height: 172,
        child: Center(
          child: CircularProgressIndicator(strokeWidth: 2.4, color: ink.ink),
        ),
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
              label: 'Retry',
              selected: false,
              outlined: true,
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

class _SeasonDropdownField extends StatelessWidget {
  const _SeasonDropdownField({
    required this.seasons,
    required this.selectedSeasonId,
    required this.onChanged,
  });

  final List<SeasonSummary> seasons;
  final int? selectedSeasonId;
  final ValueChanged<int?> onChanged;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
      decoration: BoxDecoration(
        color: ink.soft,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: ink.line),
      ),
      child: DropdownButtonHideUnderline(
        child: DropdownButton<int>(
          isExpanded: true,
          dropdownColor: ink.bg,
          value: seasons.any((season) => season.id == selectedSeasonId)
              ? selectedSeasonId
              : (seasons.isEmpty ? null : seasons.first.id),
          hint: const Text('Select season'),
          items: seasons
              .map(
                (season) => DropdownMenuItem<int>(
                  value: season.id,
                  child: Text(
                    _seasonDisplayName(season),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: ink.ink,
                      fontSize: 14,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              )
              .toList(growable: false),
          onChanged: onChanged,
        ),
      ),
    );
  }
}

class _StringDropdownField extends StatelessWidget {
  const _StringDropdownField({
    required this.values,
    required this.selectedValue,
    required this.hint,
    required this.onChanged,
  });

  final List<String> values;
  final String? selectedValue;
  final String hint;
  final ValueChanged<String?> onChanged;

  @override
  Widget build(BuildContext context) {
    final value = values.contains(selectedValue) ? selectedValue : null;

    final ink = SolarInk.of(context);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
      decoration: BoxDecoration(
        color: ink.soft,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: ink.line),
      ),
      child: DropdownButtonHideUnderline(
        child: DropdownButton<String>(
          isExpanded: true,
          dropdownColor: ink.bg,
          value: value,
          hint: Text(hint),
          items: values
              .map(
                (entry) => DropdownMenuItem<String>(
                  value: entry,
                  child: Text(
                    entry,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: ink.ink,
                      fontSize: 14,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              )
              .toList(growable: false),
          onChanged: onChanged,
        ),
      ),
    );
  }
}

class _RankingsFilterSelection {
  const _RankingsFilterSelection({
    required this.seasonId,
    required this.gradeLevel,
    required this.region,
  });

  final int? seasonId;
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
