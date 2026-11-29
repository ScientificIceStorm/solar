import 'package:flutter/material.dart';

import '../../app/solar_app_scope.dart';
import '../../core/solar_competition_scope.dart';
import '../../models/robot_events_models.dart';
import '../models/solar_match_prediction.dart';
import '../services/skyloft_ratings.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_kit.dart';
import '../widgets/solar_event_subpage_scaffold.dart';
import '../widgets/solar_match_row.dart';
import '../widgets/solar_team_link.dart';
import 'event_team_screen.dart';

class MatchDetailsScreenArgs {
  const MatchDetailsScreenArgs({
    required this.match,
    this.event,
    this.highlightTeamNumber,
  });

  final MatchSummary match;
  final EventSummary? event;
  final String? highlightTeamNumber;
}

/// One match: when and where, the predicted (or final) result, and every team
/// on both alliances with its event standing. Tap a team to open it.
class MatchDetailsScreen extends StatelessWidget {
  const MatchDetailsScreen({required this.args, super.key});

  static const routeName = '/match-details';

  final MatchDetailsScreenArgs args;

  @override
  Widget build(BuildContext context) {
    final controller = SolarAppScope.of(context);
    final event =
        args.event ?? controller.resolveKnownEvent(args.match.event.id);
    final match = args.match;
    final when = match.scheduled ?? match.started;
    final subtitle = <String>[
      event?.name ?? match.event.name,
      if (match.division.name.trim().isNotEmpty) match.division.name,
    ].join(' · ');

    return SolarEventSubpageScaffold(
      title: solarMatchScreenLabel(match),
      subtitle: subtitle,
      bodyPadding: EdgeInsets.zero,
      headerBottom: _WhereAndWhen(
        time: when == null ? 'Time pending' : _timeLabel(when.toLocal()),
        field: match.field.trim().isEmpty ? null : match.field.trim(),
      ),
      body: _MatchBody(match: match, event: event, args: args),
    );
  }
}

/// The teams show at once; the prediction (odds bar and readout) fills in
/// when it arrives.
class _MatchBody extends StatefulWidget {
  const _MatchBody({
    required this.match,
    required this.event,
    required this.args,
  });

  final MatchSummary match;
  final EventSummary? event;
  final MatchDetailsScreenArgs args;

  @override
  State<_MatchBody> createState() => _MatchBodyState();
}

class _MatchBodyState extends State<_MatchBody> {
  Future<SolarMatchPrediction?>? _prediction;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _prediction ??= SolarAppScope.of(context)
        .predictMatch(match: widget.match, event: widget.event)
        .catchError((Object _) => null);
  }

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return FutureBuilder<SolarMatchPrediction?>(
      future: _prediction,
      builder: (context, snapshot) {
        final done = snapshot.connectionState == ConnectionState.done;
        final prediction = snapshot.data;
        return ListView(
          physics: const BouncingScrollPhysics(
            parent: AlwaysScrollableScrollPhysics(),
          ),
          padding: const EdgeInsets.fromLTRB(20, 4, 20, 128),
          children: <Widget>[
            AnimatedSize(
              duration: const Duration(milliseconds: 260),
              curve: Curves.easeOutCubic,
              alignment: Alignment.topCenter,
              child: prediction != null
                  ? _OddsBar(prediction: prediction)
                  : done
                  ? const SizedBox(width: double.infinity)
                  : const SolarNote(
                      'Working out the odds…',
                      loading: true,
                      padding: EdgeInsets.only(top: 8),
                    ),
            ),
            _MatchTeamsSection(
              match: widget.match,
              event: widget.event,
              highlightTeamNumber: widget.args.highlightTeamNumber,
            ),
            if (prediction != null && prediction.insights.isNotEmpty) ...[
              const SizedBox(height: 26),
              Text('$solarizeLabel readout', style: solarLabelStyle(ink)),
              for (var i = 0; i < prediction.insights.length; i++)
                _ReadoutRow(
                  text: prediction.insights[i],
                  showDivider: i != prediction.insights.length - 1,
                ),
            ],
          ],
        );
      },
    );
  }
}

class _WhereAndWhen extends StatelessWidget {
  const _WhereAndWhen({required this.time, required this.field});

  final String time;
  final String? field;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Text.rich(
      TextSpan(
        children: <InlineSpan>[
          TextSpan(
            text: time,
            style: TextStyle(color: ink.ink, fontWeight: FontWeight.w600),
          ),
          if (field != null) TextSpan(text: '  ·  Field $field'),
        ],
      ),
      style: TextStyle(color: ink.muted, fontSize: 13),
    );
  }
}

/// Red and blue win chances over a thin split bar; the final score instead
/// when the match has been played.
class _OddsBar extends StatelessWidget {
  const _OddsBar({required this.prediction});

  final SolarMatchPrediction prediction;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final red = (prediction.redWinProbability * 100).round();
    final blue = 100 - red;
    final played = prediction.hasActualResult;
    return Padding(
      padding: const EdgeInsets.only(top: 8, bottom: 4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          if (played) ...<Widget>[
            Text.rich(
              TextSpan(
                children: <InlineSpan>[
                  TextSpan(
                    text: '${prediction.actualRedScore}',
                    style: TextStyle(color: ink.red),
                  ),
                  TextSpan(
                    text: '  –  ',
                    style: TextStyle(color: ink.muted, fontSize: 22),
                  ),
                  TextSpan(
                    text: '${prediction.actualBlueScore}',
                    style: TextStyle(color: ink.blue),
                  ),
                ],
              ),
              style: solarTitleStyle(ink),
            ),
            const SizedBox(height: 4),
            Text(
              prediction.predictionDeltaSummary,
              style: TextStyle(color: ink.muted, fontSize: 13, height: 1.45),
            ),
            const SizedBox(height: 14),
          ],
          Row(
            children: <Widget>[
              Text(
                'Red $red%',
                style: TextStyle(
                  color: ink.red,
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                ),
              ),
              Expanded(
                child: Text(
                  played ? 'Was predicted' : 'Predicted',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: ink.muted, fontSize: 13),
                ),
              ),
              Text(
                '$blue% Blue',
                style: TextStyle(
                  color: ink.blue,
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            children: <Widget>[
              Expanded(
                flex: red.clamp(1, 99),
                child: Container(
                  height: 4,
                  decoration: BoxDecoration(
                    color: ink.red,
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
              ),
              const SizedBox(width: 3),
              Expanded(
                flex: blue.clamp(1, 99),
                child: Container(
                  height: 4,
                  decoration: BoxDecoration(
                    color: ink.blue,
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _MatchTeamsSection extends StatefulWidget {
  const _MatchTeamsSection({
    required this.match,
    required this.event,
    required this.highlightTeamNumber,
  });

  final MatchSummary match;
  final EventSummary? event;
  final String? highlightTeamNumber;

  @override
  State<_MatchTeamsSection> createState() => _MatchTeamsSectionState();
}

class _MatchTeamsSectionState extends State<_MatchTeamsSection> {
  bool _advanced = false;
  Future<List<RankingRecord>>? _rankings;
  Map<String, SkyloftRating> _ratings = const <String, SkyloftRating>{};
  bool _ratingsLoaded = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_ratingsLoaded) {
      _ratingsLoaded = true;
      SkyloftRatings.instance
          .forTeams(SolarAppScope.of(context), <String>[
            for (final a in widget.match.alliances)
              for (final t in a.teams) t.number,
          ])
          .then((ratings) {
            if (mounted) setState(() => _ratings = ratings);
          });
    }
    final division = widget.match.division.id;
    if (_rankings == null && division > 0) {
      _rankings = SolarAppScope.of(context)
          .fetchDivisionRankings(
            eventId: widget.match.event.id,
            divisionId: division,
          )
          .catchError((Object _) => <RankingRecord>[]);
    }
  }

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final mine = widget.highlightTeamNumber?.trim().toUpperCase();
    return FutureBuilder<List<RankingRecord>>(
      future: _rankings,
      builder: (context, snapshot) {
        final standings = <String, RankingRecord>{
          for (final r in snapshot.data ?? const <RankingRecord>[])
            r.team.number.trim().toUpperCase(): r,
        };

        final children = <Widget>[
          Padding(
            padding: const EdgeInsets.only(top: 18),
            child: Row(
              children: <Widget>[
                Expanded(child: Text('Teams', style: solarSectionStyle(ink))),
                SolarChip(
                  key: const ValueKey<String>('match-advanced-stats'),
                  label: 'Advanced stats',
                  selected: _advanced,
                  outlined: true,
                  onTap: () => setState(() => _advanced = !_advanced),
                ),
              ],
            ),
          ),
        ];
        for (final color in <String>['red', 'blue']) {
          final alliance = widget.match.alliances
              .where((a) => a.color.toLowerCase().contains(color))
              .firstOrNull;
          if (alliance == null) {
            continue;
          }
          final ours =
              mine != null &&
              alliance.teams.any((t) => t.number.trim().toUpperCase() == mine);
          children.add(
            Padding(
              padding: const EdgeInsets.only(top: 14),
              child: Text(
                '${color == 'red' ? 'Red' : 'Blue'} alliance${ours ? ' · you' : ''}',
                style: TextStyle(
                  color: ink.allianceColor(color),
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          );
          for (final team in alliance.teams) {
            final key = team.number.trim().toUpperCase();
            children.add(
              _TeamStatsRow(
                team: team,
                standing: standings[key],
                rating: _ratings[key],
                advanced: _advanced,
                loading: snapshot.connectionState != ConnectionState.done,
                onTap: () => _openTeam(context, team),
              ),
            );
          }
        }
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: children,
        );
      },
    );
  }

  void _openTeam(BuildContext context, TeamReference team) {
    final event = widget.event;
    if (event != null) {
      final resolvedTeam = SolarAppScope.of(context).resolveKnownTeamSummary(
        teamNumber: team.number,
        teamId: team.id,
        teamName: team.name,
      );
      openSolarEventTeamScreen(
        context,
        event: event,
        team: resolvedTeam,
        highlightTeamNumber: team.number,
      );
      return;
    }
    openSolarTeamProfileForReference(
      context,
      teamNumber: team.number,
      teamId: team.id,
      teamName: team.name,
    );
  }
}

class _TeamStatsRow extends StatelessWidget {
  const _TeamStatsRow({
    required this.team,
    required this.standing,
    required this.rating,
    required this.advanced,
    required this.loading,
    required this.onTap,
  });

  final TeamReference team;
  final RankingRecord? standing;
  final SkyloftRating? rating;
  final bool advanced;
  final bool loading;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final blank = loading ? '…' : '–';
    String fixed(double? v) => v == null ? blank : v.toStringAsFixed(1);
    final s = standing;
    final stats = <(String, String)>[
      ('Rank', s == null ? blank : '#${s.rank}'),
      ('Record', s == null ? blank : '${s.wins}–${s.losses}–${s.ties}'),
      ('WP', s == null ? blank : '${s.wp}'),
      ('AP', s == null ? blank : '${s.ap}'),
      ('SP', s == null ? blank : '${s.sp}'),
      if (advanced) ...<(String, String)>[
        ('OPR', fixed(rating?.opr)),
        ('DPR', fixed(rating?.dpr)),
        ('CCWM', fixed(rating?.ccwm)),
        ('Solar', rating?.rank == null ? blank : '#${rating!.rank}'),
        (
          'Score',
          rating?.score == null ? blank : rating!.score!.toStringAsFixed(1),
        ),
      ],
    ];
    return InkWell(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 10),
        decoration: BoxDecoration(
          border: Border(bottom: BorderSide(color: ink.line)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Row(
              crossAxisAlignment: CrossAxisAlignment.center,
              children: <Widget>[
                Text(
                  team.number,
                  style: TextStyle(
                    color: ink.ink,
                    fontSize: 17,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    // Match data often repeats the number as the name.
                    team.name.trim().toUpperCase() ==
                            team.number.trim().toUpperCase()
                        ? ''
                        : team.name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(color: ink.muted, fontSize: 13),
                  ),
                ),
                Icon(Icons.chevron_right_rounded, color: ink.muted, size: 18),
              ],
            ),
            const SizedBox(height: 6),
            for (var row = 0; row < stats.length; row += 5)
              Padding(
                padding: EdgeInsets.only(top: row == 0 ? 0 : 6),
                child: Row(
                  children: <Widget>[
                    for (final (label, value) in stats.skip(row).take(5))
                      Expanded(
                        child: SolarStat(
                          value: value,
                          label: label,
                          valueSize: 14,
                        ),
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

class _ReadoutRow extends StatelessWidget {
  const _ReadoutRow({required this.text, required this.showDivider});

  final String text;
  final bool showDivider;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 12),
      decoration: BoxDecoration(
        border: showDivider
            ? Border(bottom: BorderSide(color: ink.line))
            : null,
      ),
      child: Text(
        text,
        style: TextStyle(color: ink.sub, fontSize: 14, height: 1.45),
      ),
    );
  }
}

String _timeLabel(DateTime value) {
  final hour = value.hour == 0
      ? 12
      : value.hour > 12
      ? value.hour - 12
      : value.hour;
  final minute = value.minute.toString().padLeft(2, '0');
  final suffix = value.hour >= 12 ? 'PM' : 'AM';
  return '${value.month}/${value.day} · $hour:$minute $suffix';
}
