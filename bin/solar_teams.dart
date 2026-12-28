/// Where a team is from: [region] is the event region VEX ranks it in ("Texas - Region 3"), [state] the state or
/// province of its address.
typedef SolarPlace = ({String number, String city, String state, String country, String region});

String _club(String number) => number.replaceFirst(RegExp(r'[A-Z]+$'), '');
String _plain(String text) => text.trim().toLowerCase();

/// The event region of every team in [unknown], from the teams whose region is known. VEX only tells it for teams
/// with a Skills run. Teams of one club are always in the same region; next come states that are one region, the
/// region of most teams in the same city, and of the teams it plays [matches] with (team ids, one list per match).
/// A team none of this settles is left out.
Map<int, String> solarTeamRegions({
  required Map<int, SolarPlace> known,
  required Map<int, SolarPlace> unknown,
  required Iterable<List<int>> matches,
}) {
  final clubs = <String, Map<String, int>>{}, cities = <String, Map<String, int>>{};
  final states = <String, Set<String>>{}, countries = <String, Set<String>>{};
  void count(Map<String, Map<String, int>> into, String key, String region) =>
      into.putIfAbsent(key, () => {}).update(region, (n) => n + 1, ifAbsent: () => 1);
  for (final team in known.values) {
    if (team.region.isEmpty) continue;
    final country = _plain(team.country), state = '$country|${_plain(team.state)}';
    count(clubs, _club(team.number), team.region);
    count(cities, '$state|${_plain(team.city)}', team.region);
    states.putIfAbsent(state, () => {}).add(team.region);
    countries.putIfAbsent(country, () => {}).add(team.region);
  }
  final met = <int, Map<String, int>>{};
  for (final teams in matches) {
    for (final team in teams) {
      if (!unknown.containsKey(team)) continue;
      for (final other in teams) {
        final region = known[other]?.region ?? '';
        if (region.isNotEmpty) met.putIfAbsent(team, () => {}).update(region, (n) => n + 1, ifAbsent: () => 1);
      }
    }
  }
  String? most(Map<String, int>? counts, [Set<String>? among]) {
    String? best;
    for (final MapEntry(key: region, value: n) in (counts ?? const <String, int>{}).entries) {
      if (among != null && !among.contains(region)) continue;
      final lead = best == null ? 1 : n - counts![best]!;
      if (lead > 0 || lead == 0 && region.compareTo(best!) < 0) best = region;
    }
    return best;
  }

  final regions = <int, String>{};
  for (final MapEntry(key: id, value: team) in unknown.entries) {
    final country = _plain(team.country), state = '$country|${_plain(team.state)}';
    final inState = team.state.isEmpty ? null : states[state], inCountry = countries[country];
    final region = (inCountry == null ? null : most(clubs[_club(team.number)], inCountry)) ??
        (inState?.length == 1 ? inState!.first : null) ??
        (inState == null ? null : most(cities['$state|${_plain(team.city)}'])) ??
        (inState != null || inCountry != null ? most(met[id], inState ?? inCountry) : null) ??
        // A country VEX does not split is its own region.
        (inCountry?.length == 1 ? inCountry!.first : inCountry == null && team.country.isNotEmpty ? team.country : null);
    if (region != null) regions[id] = region;
  }
  return regions;
}
