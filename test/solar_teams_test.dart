import 'package:flutter_test/flutter_test.dart';

import '../bin/solar_teams.dart';

SolarPlace place(String number, String city, String state, String region, [String country = 'United States']) =>
    (number: number, city: city, state: state, country: country, region: region);

void main() {
  final known = {
    1: place('10A', 'Austin', 'Texas', 'Texas - Region 3'),
    2: place('20A', 'Dallas', 'Texas', 'Texas - Region 1'),
    3: place('30A', 'Dallas', 'Texas', 'Texas - Region 1'),
    4: place('40A', 'Salem', 'Oregon', 'Oregon'),
    5: place('50A', 'Lyon', '', 'France', 'France'),
  };
  Map<int, String> find(SolarPlace team, [List<List<int>> matches = const []]) =>
      solarTeamRegions(known: known, unknown: {9: team}, matches: matches);

  test('a team takes the region of its club, its state, its city or the teams it plays', () {
    expect(find(place('10B', 'Dallas', 'Texas', '')), {9: 'Texas - Region 3'});
    expect(find(place('99A', 'Bend', 'Oregon', '')), {9: 'Oregon'});
    expect(find(place('99A', ' dallas', 'Texas', '')), {9: 'Texas - Region 1'});
    expect(find(place('99A', 'Waco', 'Texas', ''), [[9, 1, 4, 4], [9, 1, 2, 4]]), {9: 'Texas - Region 3'});
  });

  test('a country of its own is its region, and a team nothing settles has none', () {
    expect(find(place('99A', 'Nice', '', '', 'France')), {9: 'France'});
    expect(find(place('99A', 'Suva', '', '', 'Fiji')), {9: 'Fiji'});
    expect(find(place('99A', 'Waco', 'Texas', '')), isEmpty);
    // The same club number in another country is another club.
    expect(find(place('10B', 'Suva', '', '', 'Fiji')), {9: 'Fiji'});
  });
}
