import 'package:flutter/material.dart';

import '../../models/robot_events_models.dart';
import '../services/solar_running_late.dart';
import '../theme/solar_ink.dart';

class SolarMatchRow extends StatelessWidget {
  const SolarMatchRow({
    required this.match,
    this.highlightTeamNumber,
    this.stripeColorOverride,
    this.scoreTextOverride,
    this.onTap,
    this.onTeamTap,
    super.key,
  });

  final MatchSummary match;
  final String? highlightTeamNumber;
  final Color? stripeColorOverride;
  final TextSpan? scoreTextOverride;
  final VoidCallback? onTap;
  final void Function(TeamReference team)? onTeamTap;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final redAlliance = _allianceForColor(match, 'red');
    final blueAlliance = _allianceForColor(match, 'blue');
    final redScore = redAlliance?.score ?? -1;
    final blueScore = blueAlliance?.score ?? -1;
    final scored =
        redScore >= 0 && blueScore >= 0 && (redScore + blueScore) > 0;
    final redFaded = scored && redScore < blueScore;
    final blueFaded = scored && blueScore < redScore;
    final result = scored
        ? _resultLetter(match: match, highlightTeamNumber: highlightTeamNumber)
        : null;
    final field = match.field.trim();

    final content = Container(
      padding: const EdgeInsets.symmetric(vertical: 12),
      decoration: BoxDecoration(
        border: Border(bottom: BorderSide(color: ink.line)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: <Widget>[
          SizedBox(
            width: 70,
            child: FittedBox(
              fit: BoxFit.scaleDown,
              alignment: Alignment.centerLeft,
              child: Text(
                solarMatchScreenLabel(match),
                maxLines: 1,
                softWrap: false,
                style: TextStyle(
                  color: ink.ink,
                  fontSize: 24,
                  fontWeight: FontWeight.w500,
                  letterSpacing: -0.7,
                ),
              ),
            ),
          ),
          const SizedBox(width: 6),
          SizedBox(
            width: 70,
            child: Text(
              field.isEmpty
                  ? solarMatchTimeLabel(match)
                  : '${solarMatchTimeLabel(match)}\n$field',
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(color: ink.muted, fontSize: 12, height: 1.35),
            ),
          ),
          const SizedBox(width: 6),
          Expanded(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                _AllianceLine(
                  teams: redAlliance?.teams ?? const <TeamReference>[],
                  score: scoreTextOverride == null && redScore >= 0
                      ? '$redScore'
                      : '',
                  color: ink.red,
                  faded: redFaded,
                  highlightTeamNumber: highlightTeamNumber,
                ),
                const SizedBox(height: 2),
                _AllianceLine(
                  teams: blueAlliance?.teams ?? const <TeamReference>[],
                  score: scoreTextOverride == null && blueScore >= 0
                      ? '$blueScore'
                      : '',
                  color: ink.blue,
                  faded: blueFaded,
                  highlightTeamNumber: highlightTeamNumber,
                ),
              ],
            ),
          ),
          if (scoreTextOverride != null) ...<Widget>[
            const SizedBox(width: 8),
            RichText(text: scoreTextOverride!),
          ],
          SizedBox(
            width: 22,
            child: Text(
              result ?? '',
              textAlign: TextAlign.right,
              style: TextStyle(
                color: result == 'W' ? ink.ink : ink.muted,
                fontSize: 12,
                fontWeight: result == 'W' ? FontWeight.w700 : FontWeight.w500,
              ),
            ),
          ),
        ],
      ),
    );

    if (onTap == null) {
      return content;
    }

    return Material(
      color: Colors.transparent,
      child: InkWell(onTap: solarHaptic(onTap), child: content),
    );
  }
}

/// "W", "L" or "T" for the highlighted team, or null when no team is
/// highlighted or it did not play.
String? _resultLetter({
  required MatchSummary match,
  required String? highlightTeamNumber,
}) {
  if (highlightTeamNumber == null || highlightTeamNumber.trim().isEmpty) {
    return null;
  }
  final alliance = _allianceContainingTeam(match, highlightTeamNumber);
  final opponent = alliance == null ? null : _opposingAlliance(match, alliance);
  if (alliance == null || opponent == null) {
    return null;
  }
  if (alliance.score > opponent.score) {
    return 'W';
  }
  if (alliance.score < opponent.score) {
    return 'L';
  }
  return 'T';
}

class _AllianceLine extends StatelessWidget {
  const _AllianceLine({
    required this.teams,
    required this.score,
    required this.color,
    required this.faded,
    required this.highlightTeamNumber,
  });

  final List<TeamReference> teams;
  final String score;
  final Color color;
  final bool faded;
  final String? highlightTeamNumber;

  @override
  Widget build(BuildContext context) {
    final highlight = highlightTeamNumber?.trim().toUpperCase();
    final names = teams.take(2).toList(growable: false);
    final style = TextStyle(
      color: color,
      fontSize: 13,
      fontWeight: FontWeight.w600,
      height: 1.3,
    );
    return Opacity(
      opacity: faded ? 0.45 : 1,
      child: Row(
        children: <Widget>[
          Expanded(
            child: Text.rich(
              TextSpan(
                children: names.isEmpty
                    ? <InlineSpan>[const TextSpan(text: 'TBD')]
                    : <InlineSpan>[
                        for (var i = 0; i < names.length; i++)
                          TextSpan(
                            text: (i == 0 ? '' : ' ') + names[i].number,
                            style:
                                names[i].number.trim().toUpperCase() ==
                                    highlight
                                ? const TextStyle(fontWeight: FontWeight.w800)
                                : null,
                          ),
                      ],
              ),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: style,
            ),
          ),
          if (score.isNotEmpty) Text(score, style: style),
        ],
      ),
    );
  }
}

MatchAlliance? _allianceContainingTeam(MatchSummary match, String teamNumber) {
  final normalized = teamNumber.trim().toUpperCase();
  for (final alliance in match.alliances) {
    for (final team in alliance.teams) {
      if (team.number.trim().toUpperCase() == normalized) {
        return alliance;
      }
    }
  }
  return null;
}

MatchAlliance? _opposingAlliance(
  MatchSummary match,
  MatchAlliance selectedAlliance,
) {
  for (final alliance in match.alliances) {
    if (!identical(alliance, selectedAlliance) &&
        alliance.color.toLowerCase() != selectedAlliance.color.toLowerCase()) {
      return alliance;
    }
  }

  for (final alliance in match.alliances) {
    if (!identical(alliance, selectedAlliance)) {
      return alliance;
    }
  }

  return null;
}

MatchAlliance? _allianceForColor(MatchSummary match, String colorName) {
  for (final alliance in match.alliances) {
    if (alliance.color.toLowerCase().contains(colorName)) {
      return alliance;
    }
  }

  if (match.alliances.isEmpty) {
    return null;
  }

  return colorName == 'red'
      ? match.alliances.first
      : match.alliances.length > 1
      ? match.alliances[1]
      : match.alliances.first;
}

String solarMatchScreenLabel(MatchSummary match) {
  switch (match.round) {
    case MatchRound.qualification:
      return 'Q${match.matchNumber > 0 ? match.matchNumber : match.instance}';
    case MatchRound.round128:
      return _eliminationLabel(
        prefix: 'R128',
        instance: match.instance,
        matchNumber: match.matchNumber,
      );
    case MatchRound.round64:
      return _eliminationLabel(
        prefix: 'R64',
        instance: match.instance,
        matchNumber: match.matchNumber,
      );
    case MatchRound.round32:
      return _eliminationLabel(
        prefix: 'R32',
        instance: match.instance,
        matchNumber: match.matchNumber,
      );
    case MatchRound.round16:
      return _eliminationLabel(
        prefix: 'R16',
        instance: match.instance,
        matchNumber: match.matchNumber,
      );
    case MatchRound.quarterfinals:
      return _eliminationLabel(
        prefix: 'QF',
        instance: match.instance,
        matchNumber: match.matchNumber,
      );
    case MatchRound.semifinals:
      return _eliminationLabel(
        prefix: 'SF',
        instance: match.instance,
        matchNumber: match.matchNumber,
      );
    case MatchRound.finals:
      return _eliminationLabel(
        prefix: 'F',
        instance: match.instance,
        matchNumber: match.matchNumber,
      );
    case MatchRound.practice:
      return 'P${match.matchNumber > 0 ? match.matchNumber : match.instance}';
    default:
      return match.name;
  }
}

String _eliminationLabel({
  required String prefix,
  required int instance,
  required int matchNumber,
}) {
  final game = matchNumber > 0 ? '$matchNumber' : '';
  if (game.isNotEmpty) {
    return '$prefix-$game';
  }
  if (instance > 0) {
    return '$prefix-$instance';
  }
  return prefix;
}

String solarMatchScoreLabel(
  MatchAlliance? redAlliance,
  MatchAlliance? blueAlliance,
) {
  final redScore = redAlliance?.score ?? -1;
  final blueScore = blueAlliance?.score ?? -1;
  final left = redScore >= 0 ? '$redScore' : '--';
  final right = blueScore >= 0 ? '$blueScore' : '--';
  return '$left - $right';
}

TextSpan solarMatchScoreText(
  MatchAlliance? redAlliance,
  MatchAlliance? blueAlliance,
) {
  final redScore = redAlliance?.score ?? -1;
  final blueScore = blueAlliance?.score ?? -1;
  final redWins = redScore >= 0 && blueScore >= 0 && redScore > blueScore;
  final blueWins = redScore >= 0 && blueScore >= 0 && blueScore > redScore;

  TextStyle scoreStyle(bool isWinner) {
    return TextStyle(
      color: Colors.black,
      fontSize: 20,
      fontWeight: isWinner ? FontWeight.w800 : FontWeight.w400,
      letterSpacing: -0.5,
    );
  }

  return TextSpan(
    children: <InlineSpan>[
      TextSpan(
        text: redScore >= 0 ? '$redScore' : '--',
        style: scoreStyle(redWins || (!redWins && !blueWins)),
      ),
      const TextSpan(
        text: ' - ',
        style: TextStyle(
          color: Colors.black,
          fontSize: 20,
          fontWeight: FontWeight.w400,
          letterSpacing: -0.5,
        ),
      ),
      TextSpan(
        text: blueScore >= 0 ? '$blueScore' : '--',
        style: scoreStyle(blueWins || (!redWins && !blueWins)),
      ),
    ],
  );
}

String solarMatchTimeLabel(MatchSummary match) {
  // Moved back when the event is running late and the user asked for it.
  final date = SolarRunningLate.instance.displayTime(match)?.toLocal();
  if (date == null) {
    return 'TBD';
  }

  final minutes = date.minute.toString().padLeft(2, '0');
  final hour = date.hour == 0
      ? 12
      : date.hour > 12
      ? date.hour - 12
      : date.hour;
  final suffix = date.hour >= 12 ? 'P' : 'A';
  return '$hour:$minutes$suffix';
}
