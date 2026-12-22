import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/solar_app_scope.dart';
import '../../models/robot_events_models.dart';
import '../services/skyloft_forecasts.dart';
import '../services/skyloft_ratings.dart';
import '../services/skyloft_stream_marks.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_kit.dart';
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

    final ink = SolarInk.of(context);
    return SolarPage(
      collapsedTitle: '${solarMatchScreenLabel(match)} · $subtitle',
      child: _MatchBody(
        match: match,
        event: event,
        args: args,
        header: <Widget>[
          SolarBackHeader(caption: subtitle),
          const SizedBox(height: 18),
          Text(solarMatchScreenLabel(match), style: solarTitleStyle(ink)),
          const SizedBox(height: 8),
          _WhereAndWhen(
            time: when == null ? 'No time yet' : _timeLabel(when.toLocal()),
            field: match.field.trim().isEmpty ? null : match.field.trim(),
          ),
          const SizedBox(height: 8),
        ],
      ),
    );
  }
}

/// The teams show at once; the forecast fills in when it arrives.
class _MatchBody extends StatefulWidget {
  const _MatchBody({
    required this.match,
    required this.event,
    required this.args,
    required this.header,
  });

  final MatchSummary match;
  final EventSummary? event;
  final MatchDetailsScreenArgs args;

  /// Back button, title and time; they scroll with the page.
  final List<Widget> header;

  @override
  State<_MatchBody> createState() => _MatchBodyState();
}

class _MatchBodyState extends State<_MatchBody> {
  Future<SkyloftForecast?>? _forecast;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _forecast ??= SkyloftForecasts.instance.forMatchOrEstimate(
      SolarAppScope.of(context),
      widget.match,
    );
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<SkyloftForecast?>(
      future: _forecast,
      builder: (context, snapshot) {
        final done = snapshot.connectionState == ConnectionState.done;
        return ListView(
          physics: const BouncingScrollPhysics(
            parent: AlwaysScrollableScrollPhysics(),
          ),
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 128),
          children: <Widget>[
            ...widget.header,
            _WatchMatch(match: widget.match),
            AnimatedSize(
              duration: const Duration(milliseconds: 260),
              curve: Curves.easeOutCubic,
              alignment: Alignment.topCenter,
              child: done
                  ? _ResultAndOdds(match: widget.match, forecast: snapshot.data)
                  : const SolarNote(
                      'Loading the odds',
                      loading: true,
                      skeleton: SolarSkeletonShape.line,
                      skeletonCount: 1,
                      padding: EdgeInsets.only(top: 8),
                    ),
            ),
            _MatchTeamsSection(
              match: widget.match,
              event: widget.event,
              highlightTeamNumber: widget.args.highlightTeamNumber,
            ),
          ],
        );
      },
    );
  }
}

/// The final score (when played) and the forecast going in, said plainly.
class _ResultAndOdds extends StatelessWidget {
  const _ResultAndOdds({required this.match, required this.forecast});

  final MatchSummary match;
  final SkyloftForecast? forecast;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    MatchAlliance? side(String color) => match.alliances
        .where((a) => a.color.toLowerCase().contains(color))
        .firstOrNull;
    final red = side('red');
    final blue = side('blue');
    final played =
        red != null && blue != null && (red.score > 0 || blue.score > 0);
    final f = forecast;
    final redPct = f == null ? null : (f.red * 100).round();

    String? verdict;
    if (played) {
      final winner = red.score > blue.score
          ? 'red'
          : blue.score > red.score
          ? 'blue'
          : null;
      if (f == null || f.unrated) {
        verdict = winner == null ? 'A tie.' : '${_cap(winner)} won.';
      } else {
        final favored = f.favored;
        final pct = (f.chanceFor(favored) * 100).round();
        final source = f.estimated ? 'our ratings had' : 'we had';
        if (winner == null) {
          verdict = 'A tie. ${_cap(source)} $favored at $pct%.';
        } else if (winner == favored) {
          verdict = '${_cap(winner)} won. ${_cap(source)} them at $pct%.';
        } else {
          verdict = 'Upset: $winner won. ${_cap(source)} $favored at $pct%.';
        }
      }
    }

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
                    text: '${red.score}',
                    style: TextStyle(color: ink.red),
                  ),
                  TextSpan(
                    text: '  –  ',
                    style: TextStyle(color: ink.muted, fontSize: 22),
                  ),
                  TextSpan(
                    text: '${blue.score}',
                    style: TextStyle(color: ink.blue),
                  ),
                ],
              ),
              style: solarTitleStyle(ink),
            ),
            const SizedBox(height: 4),
            Text(
              verdict!,
              style: TextStyle(color: ink.muted, fontSize: 13, height: 1.45),
            ),
            const SizedBox(height: 14),
          ],
          if (redPct == null)
            Text(
              "No odds yet. These teams haven't been rated.",
              style: TextStyle(color: ink.muted, fontSize: 13, height: 1.45),
            )
          else ...<Widget>[
            Row(
              children: <Widget>[
                Text(
                  'Red $redPct%',
                  style: TextStyle(
                    color: ink.red,
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                Expanded(
                  child: Text(
                    f!.unrated
                        ? 'Coin flip, not rated yet'
                        : f.estimated
                        ? 'Based on ratings'
                        : played
                        ? 'Odds before the match'
                        : 'Win chance',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: ink.muted, fontSize: 13),
                  ),
                ),
                Text(
                  '${100 - redPct}% Blue',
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
                  flex: redPct.clamp(1, 99),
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
                  flex: (100 - redPct).clamp(1, 99),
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
        ],
      ),
    );
  }
}

/// A way into the event's livestream at this match, when the stream indexer
/// has found it (or the stream is live now). Nothing shows otherwise.
class _WatchMatch extends StatefulWidget {
  const _WatchMatch({required this.match});

  final MatchSummary match;

  @override
  State<_WatchMatch> createState() => _WatchMatchState();
}

class _WatchMatchState extends State<_WatchMatch> {
  late final Future<EventStreamMarks> _marks = widget.match.event.sku.isEmpty
      ? Future<EventStreamMarks>.value(EventStreamMarks.none)
      : SkyloftStreamMarks.instance.forEvent(widget.match.event.sku);

  Future<void> _open(Uri url) async {
    final opened = await launchUrl(url, mode: LaunchMode.externalApplication);
    if (!opened && mounted) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text("Couldn't open YouTube.")));
    }
  }

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return FutureBuilder<EventStreamMarks>(
      future: _marks,
      builder: (context, snapshot) {
        final marks = snapshot.data ?? EventStreamMarks.none;
        final mark = marks.matches[widget.match.id];
        String? title;
        String? detail;
        Uri? url;
        if (mark != null) {
          title = 'Watch this match';
          url = mark.url;
          detail = mark.partial
              ? 'The stream cuts in partway'
              : mark.verified
              ? 'Starts at ${mark.clock} in the stream'
              : 'Around ${mark.clock} in the stream';
        } else if (marks.liveVideoId != null && !widget.match.hasPostedResult) {
          title = 'Watch the livestream';
          detail = 'On YouTube now';
          url = Uri.https('www.youtube.com', '/watch', {
            'v': marks.liveVideoId!,
          });
        }
        return AnimatedSize(
          duration: const Duration(milliseconds: 260),
          curve: Curves.easeOutCubic,
          alignment: Alignment.topCenter,
          child: url == null
              ? const SizedBox(width: double.infinity)
              : Padding(
                  padding: const EdgeInsets.only(top: 6, bottom: 10),
                  child: SolarCard(
                    onTap: () => _open(url!),
                    padding: const EdgeInsets.fromLTRB(14, 12, 16, 12),
                    radius: 18,
                    child: Row(
                      children: <Widget>[
                        Container(
                          width: 34,
                          height: 34,
                          decoration: BoxDecoration(
                            color: ink.on,
                            shape: BoxShape.circle,
                          ),
                          child: Icon(
                            Icons.play_arrow_rounded,
                            color: ink.onInk,
                            size: 22,
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: <Widget>[
                              Text(
                                title!,
                                style: TextStyle(
                                  color: ink.ink,
                                  fontSize: 15,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                detail!,
                                style: TextStyle(
                                  color: ink.muted,
                                  fontSize: 12.5,
                                ),
                              ),
                            ],
                          ),
                        ),
                        Icon(
                          Icons.north_east_rounded,
                          color: ink.muted,
                          size: 18,
                        ),
                      ],
                    ),
                  ),
                ),
        );
      },
    );
  }
}

String _cap(String value) =>
    value.isEmpty ? value : value[0].toUpperCase() + value.substring(1);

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
                  label: 'More stats',
                  selected: _advanced,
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
