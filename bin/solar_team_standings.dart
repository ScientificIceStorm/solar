part of 'solar_rankings_site.dart';

Map<String, int> _teamAutonomousWinPoints(
  List<RankingRecord> rankings,
  Map<int, EventSummary> events,
) {
  final byDivision = {
    for (final row in rankings) (row.event.id, row.division.id): row,
  };
  var awp = 0;
  var counted = 0;
  var missing = 0;
  for (final row in byDivision.values) {
    final event = events[row.event.id];
    final league =
        event?.eventType.toLowerCase().contains('league') == true ||
        RegExp(
          r'\bleague\b',
          caseSensitive: false,
        ).hasMatch(event?.name ?? row.event.name);
    final played = row.wins + row.losses + row.ties;
    final fromWinPoints = row.wp - 2 * row.wins - row.ties;
    final extra =
        row.awp ??
        (!league &&
                row.wins >= 0 &&
                row.losses >= 0 &&
                row.ties >= 0 &&
                row.wp >= 0 &&
                fromWinPoints >= 0 &&
                fromWinPoints <= played
            ? fromWinPoints
            : null);
    if (extra == null || extra < 0) {
      missing++;
    } else {
      awp += extra;
      counted++;
    }
  }
  return {'awp': awp, 'countedDivisions': counted, 'missingDivisions': missing};
}
