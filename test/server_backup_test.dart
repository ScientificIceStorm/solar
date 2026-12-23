import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:solar_v6/src/config/solar_config.dart';
import 'package:solar_v6/src/models/robot_events_models.dart';
import 'package:solar_v6/src/services/solar_server_client.dart';
import 'package:solar_v6/src/solar_api.dart';
import 'package:solar_v6/src/ui/models/team_stats_snapshot.dart';
import 'package:solar_v6/src/ui/services/team_directory_service.dart';

const _config = SolarConfig(
  robotEventsApiKey: 'test-only',
  robotEventsBaseUrl: 'https://events.vex.com/api/v2',
  worldSkillsBaseUrl: 'https://events.vex.com/api',
  roboServerBaseUrl: 'http://localhost:8080',
  supabaseUrl: '',
  supabaseAnonKey: '',
  supabaseRedirectUrl: '',
);
const _team = TeamSummary(
  id: 7,
  number: '98601B',
  teamName: 'Basilisk',
  organization: '',
  robotName: '',
  location: LocationSummary(
    venue: '',
    address1: '',
    city: '',
    region: '',
    postcode: '',
    country: '',
  ),
  grade: 'High School',
  registered: true,
);

Map<String, Object?> _event(int id, DateTime day) => <String, Object?>{
  'id': id,
  'sku': 'RE-V5RC-26-000$id',
  'name': 'Event $id',
  'start': day.toIso8601String(),
  'end': day.toIso8601String(),
  'seasonId': 204,
  'divisions': <Object>[
    <String, Object>{'id': 1, 'name': 'Division 1'},
  ],
};

Map<String, Object?> _match(int event) => <String, Object?>{
  'id': event * 10,
  'event': <String, Object>{'id': event, 'sku': '', 'name': 'Event $event'},
  'division': <String, Object>{'id': 1, 'name': 'Division 1'},
  'roundCode': 2,
  'matchNumber': 1,
  'completed': true,
  'alliances': <Object>[
    for (final color in <String>['red', 'blue'])
      <String, Object>{
        'color': color,
        'score': 5,
        'teams': <Object>[
          <String, Object>{'id': 7, 'number': '98601B', 'name': 'Basilisk'},
        ],
      },
  ],
};

void main() {
  final now = DateTime.now();
  final past = now.subtract(const Duration(days: 30));
  late List<String> vex;
  late List<String> solar;

  /// RobotEvents answers with [status] (429: too many requests).
  SolarApi api({int status = 429, bool serverUp = true, DateTime? checked}) {
    vex = <String>[];
    solar = <String>[];
    return SolarApi(
      config: _config,
      httpClient: MockClient((request) async {
        vex.add(request.url.path);
        return http.Response(
          status == 200
              ? '{"data":[],"meta":{"current_page":1,"last_page":1}}'
              : '{}',
          status,
          headers: <String, String>{'retry-after': '60'},
        );
      }),
      server: SolarServerClient(
        httpClient: MockClient((request) async {
          solar.add('${request.url.path}?${request.url.query}');
          if (!serverUp) return http.Response('{"error":"down"}', 500);
          final body = switch (request.url.path) {
            '/api/seasons' => <String, Object>{
              'seasons': <Object>[
                <String, Object>{'id': 204, 'name': 'Override', 'programId': 1},
              ],
            },
            '/api/event' => <String, Object?>{
              'matchesUpdatedAt': (checked ?? now).toUtc().toIso8601String(),
              'matches': <Object>[_match(1)],
              'standings': <Object>[
                <String, Object>{
                  'id': 1,
                  'team': <String, Object>{'id': 7, 'number': '98601B'},
                  'rank': 15,
                },
              ],
            },
            _ when request.url.queryParameters['summary'] == '1' =>
              <String, Object?>{
                'team': request.url.queryParameters['number'] == '98601B'
                    ? _team.toJson()
                    : null,
              },
            _ => <String, Object?>{
              'events': <Object>[_event(1, past)],
              'matches': <Object>[_match(1)],
            },
          };
          return http.Response(jsonEncode(body), 200);
        }),
      ),
    );
  }

  test('a limited RobotEvents still gives a whole team page', () async {
    final service = SolarTeamDirectoryService(api: api());
    final stats = await service.loadTeamStats(_team, preferredSeasonId: 204);
    expect(stats.missing, isEmpty);
    expect(stats.allEvents.single.sku, 'RE-V5RC-26-0001');
    expect(stats.matchHistory.single.event.sku, 'RE-V5RC-26-0001');
    expect(stats.rankings.single.rank, 15);
    expect(stats.rankings.single.event.id, 1);
  });

  test('a team can still be found by its number', () async {
    final service = SolarTeamDirectoryService(api: api());
    expect((await service.validateTeamNumber('98601b')).id, 7);
    await expectLater(service.validateTeamNumber('1Z'), throwsException);
  });

  test('finished events spare RobotEvents; others ask it first', () async {
    final done = EventSummary.fromJson(_event(1, past));
    var client = api(status: 200);
    expect(
      await client.robotEvents.fetchDivisionMatches(
        eventId: 1,
        divisionId: 1,
        event: done,
      ),
      hasLength(1),
    );
    expect(vex, isEmpty);

    final today = EventSummary.fromJson(_event(2, now));
    await client.robotEvents.fetchDivisionMatches(
      eventId: 2,
      divisionId: 1,
      event: today,
    );
    expect(vex, <String>['/api/v2/events/2/divisions/1/matches']);
    expect(solar, hasLength(1));

    // A copy from while the event was still on could be missing the end.
    client = api(status: 200, checked: past);
    await client.robotEvents.fetchDivisionMatches(
      eventId: 1,
      divisionId: 1,
      event: done,
    );
    expect(vex, hasLength(1));
  });

  test('nothing answering is not the same as having no matches', () async {
    final service = SolarTeamDirectoryService(api: api(serverUp: false));
    final failed = await service.loadTeamStats(_team, preferredSeasonId: 204);
    expect(failed.missing, TeamStatsPart.values.toSet());

    final known = TeamStatsSnapshot(
      team: _team,
      allEvents: <EventSummary>[EventSummary.fromJson(_event(1, past))],
      matchHistory: <MatchSummary>[MatchSummary.fromJson(_match(1))],
      lastUpdated: past,
    );
    final kept = failed.filledFrom(known);
    expect(kept.matchHistory, hasLength(1));
    expect(kept.allEvents, hasLength(1));
    expect(kept.lastUpdated, past);

    // An answer that says there are none does replace the old ones.
    final empty = TeamStatsSnapshot(team: _team).filledFrom(known);
    expect(empty.matchHistory, isEmpty);
  });
}
