import 'package:solar_v6/src/ui/services/solar_disk_cache_store.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:solar_v6/src/app/app_session_controller.dart';
import 'package:solar_v6/src/models/open_skill_models.dart';
import 'package:solar_v6/src/app/solar_app.dart';
import 'package:solar_v6/src/models/robot_events_models.dart';
import 'package:solar_v6/src/models/world_skills_models.dart';
import 'package:solar_v6/src/ui/models/app_account.dart';
import 'package:solar_v6/src/ui/models/team_stats_snapshot.dart';
import 'package:solar_v6/src/ui/pages/calendar_screen.dart';
import 'package:solar_v6/src/ui/pages/rankings_screen.dart';
import 'package:solar_v6/src/ui/pages/search_screen.dart';
import 'package:solar_v6/src/ui/pages/tools_screen.dart';
import 'package:solar_v6/src/ui/pages/profile_screen.dart';
import 'package:solar_v6/src/ui/widgets/solar_page_reveal.dart';
import 'package:solar_v6/src/ui/services/in_memory_account_repository.dart';
import 'package:solar_v6/src/ui/services/team_directory_service.dart';

void main() {
  testWidgets('home enters competition mode on the final event day', (
    tester,
  ) async {
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    final event = EventSummary.fromJson({
      'id': 200,
      'sku': 'RE-VRC-001',
      'name': 'Override Championship',
      'start': today.subtract(const Duration(days: 1)).toIso8601String(),
      'end': DateTime.utc(now.year, now.month, now.day).toIso8601String(),
    });
    final match = MatchSummary.fromJson({
      'id': 701,
      'event': {'id': event.id},
      'division': {'id': 1, 'name': 'Main'},
      'round': 5,
      'matchnum': 1,
      'name': 'Final #1',
      'scheduled': today.toIso8601String(),
      'alliances': [
        {
          'color': 'red',
          'score': 0,
          'teams': [
            {'id': 17, 'number': '98601Y'},
          ],
        },
        {
          'color': 'blue',
          'score': 0,
          'teams': [
            {'id': 18, 'number': '229V'},
          ],
        },
      ],
    });
    final controller = await _buildSignedInController(
      event: event,
      match: match,
    );
    await controller.refreshTeamStats();
    final quickview = await controller.fetchQuickviewSnapshot();
    expect(quickview?.nextQualifyingMatch?.id, match.id);
    expect(quickview?.competitionMatches.single.id, match.id);
    await tester.pumpWidget(SolarApp(controller: controller));
    await tester.pump(const Duration(milliseconds: 1400));
    await _pumpUntilVisible(tester, find.text('At the event'));
    expect(find.text('Override Championship'), findsWidgets);
    expect(find.text("Next match · you're red"), findsOneWidget);
    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump(const Duration(seconds: 5));
    controller.dispose();
  });

  test('preferred season drives refresh and team validation', () async {
    final primaryTeam = TeamSummary(
      id: 17,
      number: '98601Y',
      teamName: 'Solar Squad',
      organization: 'Solar Robotics',
      robotName: 'Helios',
      location: _stLouisLocation,
      grade: 'High School',
      registered: true,
    );
    final secondaryTeam = TeamSummary(
      id: 18,
      number: '229V',
      teamName: 'Vector',
      organization: 'Solar Robotics',
      robotName: 'Nova',
      location: _stLouisLocation,
      grade: 'High School',
      registered: true,
    );
    final repository = InMemoryAccountRepository();
    await repository.saveAccount(
      AppAccount(
        fullName: 'Bob Smith',
        email: 'bob@solar.test',
        password: 'password123',
        team: primaryTeam,
        createdAt: DateTime(2026, 4, 4),
      ),
    );
    await repository.saveSettings(
      const AppSettings(
        hasCompletedOnboarding: true,
        currentUserEmail: 'bob@solar.test',
      ),
    );

    final teamDirectory = _RecordingTeamDirectoryService(
      teamsByNumber: <String, TeamSummary>{
        '98601Y': primaryTeam,
        '229V': secondaryTeam,
      },
      snapshotsByTeamId: <int, TeamStatsSnapshot>{
        17: TeamStatsSnapshot(team: primaryTeam),
        18: TeamStatsSnapshot(team: secondaryTeam),
      },
    );
    final controller = AppSessionController(
      cacheStore: SolarDiskCacheStore.inMemory(),
      repository: repository,
      teamDirectory: teamDirectory,
    );

    await controller.initialize();
    await Future<void>.delayed(Duration.zero);
    await controller.updatePreferredSeason(seasonId: 190);
    await Future<void>.delayed(Duration.zero);
    await controller.refreshTeamStats();
    expect(teamDirectory.lastLoadedPreferredSeasonId, 190);

    await controller.updateTeam(teamNumber: '229V');
    await Future<void>.delayed(Duration.zero);
    await controller.refreshTeamStats();
    expect(teamDirectory.lastValidatedPreferredSeasonId, 190);
    expect(teamDirectory.lastLoadedPreferredSeasonId, 190);
  });

  testWidgets('splash opens the welcome page, which leads to the team step', (
    tester,
  ) async {
    await tester.pumpWidget(SolarApp(controller: await _buildTestController()));
    await tester.pump(const Duration(milliseconds: 1400));
    await tester.pumpAndSettle();

    expect(find.text('Get started'), findsOneWidget);
    expect(find.text('I already have an account'), findsOneWidget);

    await _tapVisible(tester, find.text('Get started'));
    await tester.pumpAndSettle();

    expect(find.text('Step 1 of 4'), findsOneWidget);
    expect(find.text('Team number'), findsOneWidget);
  });

  testWidgets('onboarding creates a local team profile and opens home', (
    tester,
  ) async {
    await tester.pumpWidget(SolarApp(controller: await _buildTestController()));

    await tester.pump(const Duration(milliseconds: 1400));
    await _pumpUntilVisible(tester, find.text('Get started'));
    await _tapVisible(tester, find.text('Get started'));
    await _pumpUntilVisible(tester, find.text('Step 1 of 4'));

    await tester.enterText(
      find.descendant(
        of: find.byKey(const ValueKey<String>('onboarding-team')),
        matching: find.byType(TextField),
      ),
      '98601Y',
    );
    await _tapVisible(tester, find.text('Continue').last);
    await _pumpUntilVisible(tester, find.text('Step 2 of 4'));
    await _tapVisible(tester, find.text('Continue').last);
    await _pumpUntilVisible(tester, find.text('Step 3 of 4'));
    await _tapVisible(
      tester,
      find.byKey(const ValueKey<String>('onboarding-delays-on')),
    );
    await _tapVisible(tester, find.text('Continue').last);
    await _pumpUntilVisible(tester, find.text('Step 4 of 4'));
    await _tapVisible(tester, find.text('Finish'));
    await _pumpUntilVisible(
      tester,
      find.byKey(const ValueKey<String>('home-menu-button')),
      timeout: const Duration(seconds: 15),
    );

    expect(find.textContaining('Good '), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey<String>('home-menu-button')));
    await tester.pump();
    await _pumpUntilVisible(tester, find.byType(ProfileScreen));

    expect(find.text('98601Y'), findsWidgets);
    expect(find.text('Appearance'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('Sign out'),
      200,
      scrollable: find
          .descendant(
            of: find.byType(ProfileScreen),
            matching: find.byType(Scrollable),
          )
          .first,
    );
    expect(find.text('Sign out'), findsOneWidget);
    // Turned on during onboarding, and shown on in Profile.
    final delays = tester.widget<Switch>(
      find.descendant(
        of: find.byKey(const ValueKey<String>('profile-adjust-delays')),
        matching: find.byType(Switch),
      ),
    );
    expect(delays.value, isTrue);
  });

  testWidgets('home search shows both team and event results', (tester) async {
    final controller = await _buildTestController();
    await controller.signUp(
      fullName: 'Bob Smith',
      email: 'bob@solar.test',
      teamNumber: '98601Y',
      password: 'password123',
      confirmPassword: 'password123',
    );
    await controller.signIn(email: 'bob@solar.test', password: 'password123');

    await tester.pumpWidget(SolarApp(controller: controller));
    await tester.pump(const Duration(milliseconds: 1400));
    await tester.pumpAndSettle();

    expect(find.textContaining('Good '), findsOneWidget);

    // Search now lives on its own page, opened from the round search button.
    await tester.tap(find.byKey(const ValueKey<String>('home-search')));
    await tester.pump();
    await _pumpUntilVisible(tester, find.byType(SearchScreen));

    await tester.enterText(find.byType(TextField).first, 'st. louis');
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 350));
    await tester.pumpAndSettle();

    expect(find.text('Teams'), findsWidgets);
    expect(find.text('Events'), findsWidgets);
    expect(find.text('98601Y'), findsWidgets);
    // Event results sit below the team results on the Search page.
    await tester.scrollUntilVisible(
      find.textContaining('World Championships'),
      300,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.textContaining('World Championships'), findsWidgets);
  });

  testWidgets('profile, rankings and events open from the header and tabs', (
    tester,
  ) async {
    await tester.pumpWidget(
      SolarApp(controller: await _buildSignedInController()),
    );
    await tester.pump(const Duration(milliseconds: 1400));
    await _pumpUntilVisible(
      tester,
      find.byKey(const ValueKey<String>('home-menu-button')),
    );

    await tester.tap(find.byKey(const ValueKey<String>('home-menu-button')));
    await tester.pump();
    await _pumpUntilVisible(tester, find.byType(ProfileScreen));
    expect(find.text('Appearance'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('Season'),
      200,
      scrollable: find
          .descendant(
            of: find.byType(ProfileScreen),
            matching: find.byType(Scrollable),
          )
          .first,
    );
    expect(find.text('Division'), findsOneWidget);

    Navigator.of(tester.element(find.byType(ProfileScreen))).pop();
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const ValueKey<String>('nav-rankings')));
    await tester.pump();
    await _pumpUntilVisible(tester, find.byType(RankingsScreen));
    expect(find.text('Skills'), findsWidgets);
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const ValueKey<String>('nav-calendar')));
    await tester.pump();
    await _pumpUntilVisible(tester, find.byType(CalendarScreen));
    expect(find.text('Find events'), findsOneWidget);
  });

  testWidgets('tabs switch from Tools, and Back walks back through tabs', (
    tester,
  ) async {
    await tester.pumpWidget(
      SolarApp(controller: await _buildSignedInController()),
    );
    await tester.pump(const Duration(milliseconds: 1400));
    await _pumpUntilVisible(
      tester,
      find.byKey(const ValueKey<String>('home-menu-button')),
    );

    Finder visible(Type type) => find.byType(type).hitTestable();

    await tester.tap(find.byKey(const ValueKey<String>('nav-calendar')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 65));
    final enteringCalendar = find.ancestor(
      of: find.byType(CalendarScreen),
      matching: find.byType(SolarPageReveal),
    );
    expect(
      tester.widget<SolarPageReveal>(enteringCalendar).animation.value,
      lessThan(1),
    );

    // The most recent tap takes over even when the previous transition is still moving.
    await tester.tap(find.byKey(const ValueKey<String>('nav-tools')));
    await tester.pumpAndSettle();
    expect(find.text('Skills timer').hitTestable(), findsOneWidget);
    expect(find.byType(CalendarScreen), findsNothing);

    // The bar still works from Tools.
    await tester.tap(find.byKey(const ValueKey<String>('nav-calendar')));
    await tester.pumpAndSettle();
    expect(find.text('Find events').hitTestable(), findsOneWidget);
    // The tab left behind is really gone, not painted over the new one.
    expect(find.byType(ToolsScreen), findsNothing);

    await tester.tap(find.byKey(const ValueKey<String>('nav-rankings')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey<String>('nav-home')));
    await tester.pumpAndSettle();
    expect(find.byType(RankingsScreen), findsNothing);
    expect(find.textContaining('Good ').hitTestable(), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey<String>('nav-calendar')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey<String>('nav-tools')));
    await tester.pumpAndSettle();

    // Back goes to the previous tab instead of leaving.
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.text('Find events').hitTestable(), findsOneWidget);
    expect(find.byType(ToolsScreen), findsNothing);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(visible(CalendarScreen), findsNothing);
    expect(find.textContaining('Good ').hitTestable(), findsOneWidget);
  });

  testWidgets('scrolling a page brings in the compact top bar', (tester) async {
    await tester.pumpWidget(
      SolarApp(controller: await _buildSignedInController()),
    );
    await tester.pump(const Duration(milliseconds: 1400));
    await _pumpUntilVisible(
      tester,
      find.byKey(const ValueKey<String>('home-menu-button')),
    );
    await tester.tap(find.byKey(const ValueKey<String>('home-menu-button')));
    await tester.pumpAndSettle();

    // Not there before scrolling.
    expect(find.text('Profile'), findsNothing);

    await tester.drag(
      find
          .descendant(
            of: find.byType(ProfileScreen),
            matching: find.byType(Scrollable),
          )
          .first,
      const Offset(0, -300),
    );
    await tester.pumpAndSettle();
    expect(find.text('Profile'), findsOneWidget);

    // And it leaves again when scrolled back to the top.
    await tester.drag(
      find
          .descendant(
            of: find.byType(ProfileScreen),
            matching: find.byType(Scrollable),
          )
          .first,
      const Offset(0, 600),
    );
    await tester.pumpAndSettle();
    expect(find.text('Profile'), findsNothing);
  });
}

Future<void> _pumpUntilVisible(
  WidgetTester tester,
  Finder finder, {
  Duration timeout = const Duration(seconds: 8),
  Duration step = const Duration(milliseconds: 100),
}) async {
  final maxPumps = timeout.inMilliseconds ~/ step.inMilliseconds;
  for (var i = 0; i < maxPumps; i++) {
    await tester.pump(step);
    if (finder.evaluate().isNotEmpty) {
      return;
    }
  }
  fail('Timed out waiting for ${finder.description} to appear.');
}

Future<void> _tapVisible(WidgetTester tester, Finder finder) async {
  await _pumpUntilVisible(tester, finder);
  await tester.ensureVisible(finder);
  await tester.pump();
  await tester.tap(finder);
  await tester.pump();
}

Future<AppSessionController> _buildTestController({
  EventSummary? event,
  MatchSummary? match,
}) async {
  final team = TeamSummary(
    id: 17,
    number: '98601Y',
    teamName: 'Solar Squad',
    organization: 'Solar Robotics',
    robotName: 'Helios',
    location: _stLouisLocation,
    grade: 'High School',
    registered: true,
  );

  final controller = AppSessionController(
    cacheStore: SolarDiskCacheStore.inMemory(),
    repository: InMemoryAccountRepository(),
    teamDirectory: FakeTeamDirectoryService(
      teamsByNumber: <String, TeamSummary>{'98601Y': team},
      snapshotsByTeamId: <int, TeamStatsSnapshot>{
        17: TeamStatsSnapshot(
          team: team,
          allEvents: event == null ? const [] : [event],
          matchHistory: match == null ? const [] : [match],
          upcomingEvents: <EventSummary>[
            EventSummary(
              id: 200,
              sku: 'RE-VRC-001',
              name: 'VEX Robotics World Championships - HS',
              start: DateTime(2026, 4, 21),
              end: DateTime(2026, 4, 23),
              seasonId: 190,
              location: const LocationSummary(
                venue: 'Convention Center',
                address1: '',
                city: 'St. Louis',
                region: 'Missouri',
                postcode: '',
                country: 'United States',
              ),
              divisions: const <DivisionSummary>[],
              livestreamLink: '',
            ),
          ],
          rankings: <RankingRecord>[
            RankingRecord(
              id: 88,
              team: const TeamReference(
                id: 17,
                number: '98601Y',
                name: 'Solar Squad',
              ),
              event: const EventReference(
                id: 200,
                sku: 'RE-VRC-001',
                name: 'VEX Robotics World Championships - HS',
              ),
              division: const DivisionSummary(id: 1, name: 'Science'),
              rank: 3,
              wins: 8,
              losses: 2,
              ties: 0,
              wp: 0,
              ap: 0,
              sp: 0,
              highScore: 121,
              averagePoints: 98.2,
              totalPoints: 982,
            ),
          ],
        ),
      },
    ),
  );

  await controller.initialize();
  await controller.updatePreferredSeason(seasonId: 190, refresh: false);
  return controller;
}

Future<AppSessionController> _buildSignedInController({
  EventSummary? event,
  MatchSummary? match,
}) async {
  final controller = await _buildTestController(event: event, match: match);
  await controller.signUp(
    fullName: 'Bob Smith',
    email: 'bob@solar.test',
    teamNumber: '98601Y',
    password: 'password123',
    confirmPassword: 'password123',
  );
  await controller.signIn(email: 'bob@solar.test', password: 'password123');
  return controller;
}

const _stLouisLocation = LocationSummary(
  venue: '',
  address1: '',
  city: 'St. Louis',
  region: 'Missouri',
  postcode: '',
  country: 'United States',
);

class _RecordingTeamDirectoryService extends FakeTeamDirectoryService {
  _RecordingTeamDirectoryService({
    required super.teamsByNumber,
    required super.snapshotsByTeamId,
  });

  int? lastLoadedPreferredSeasonId;
  int? lastValidatedPreferredSeasonId;

  @override
  Future<TeamStatsSnapshot> loadTeamStats(
    TeamSummary team, {
    int? preferredSeasonId,
    WorldSkillsEntry? seedWorldSkillsEntry,
    OpenSkillCacheEntry? seedOpenSkillEntry,
  }) async {
    lastLoadedPreferredSeasonId = preferredSeasonId;
    return super.loadTeamStats(team, preferredSeasonId: preferredSeasonId);
  }

  @override
  Future<TeamSummary> validateTeamNumber(
    String teamNumber, {
    int? preferredSeasonId,
    List<int> programIds = const <int>[],
  }) async {
    lastValidatedPreferredSeasonId = preferredSeasonId;
    return super.validateTeamNumber(
      teamNumber,
      preferredSeasonId: preferredSeasonId,
      programIds: programIds,
    );
  }
}
