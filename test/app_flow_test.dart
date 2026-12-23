import 'package:solar_v6/src/ui/services/solar_disk_cache_store.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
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
import 'package:solar_v6/src/ui/widgets/solar_navigation.dart';
import 'package:solar_v6/src/ui/widgets/solar_refresh_indicator.dart';
import 'package:solar_v6/src/ui/widgets/solar_team_link.dart';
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
    await _pumpUntilVisible(
      tester,
      find.byKey(const ValueKey<String>('home-event')),
    );
    expect(find.text('Override Championship'), findsWidgets);
    expect(find.text("Next match, you're red"), findsOneWidget);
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
    // No account server in this build, so there is nothing to sign in to.
    expect(find.text('I have an account'), findsNothing);

    await _tapVisible(tester, find.text('Get started'));
    await tester.pumpAndSettle();

    expect(find.text("What's your team number?"), findsOneWidget);
    expect(
      find.byKey(const ValueKey<String>('onboarding-team')),
      findsOneWidget,
    );

    // Nowhere to go until there is a number.
    await tester.tap(find.byKey(const ValueKey<String>('onboarding-next')));
    await tester.pumpAndSettle();
    expect(find.text("What's your team number?"), findsOneWidget);

    // System back goes a page back instead of leaving.
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.text('Get started'), findsOneWidget);
  });

  testWidgets('onboarding creates a local team profile and opens home', (
    tester,
  ) async {
    await tester.pumpWidget(SolarApp(controller: await _buildTestController()));

    await tester.pump(const Duration(milliseconds: 1400));
    await _pumpUntilVisible(tester, find.text('Get started'));
    await _tapVisible(tester, find.text('Get started'));
    await tester.pumpAndSettle();

    await tester.enterText(
      find.descendant(
        of: find.byKey(const ValueKey<String>('onboarding-team')),
        matching: find.byType(TextField),
      ),
      '98601y',
    );
    await tester.pumpAndSettle();
    await _tapVisible(tester, find.text('Continue'));
    await tester.pumpAndSettle();
    expect(find.text("What's your name?"), findsOneWidget);
    await tester.enterText(
      find.byKey(const ValueKey<String>('onboarding-name')),
      'Bob',
    );
    await tester.pumpAndSettle();
    // A swipe works as well as the button.
    await tester.fling(
      find.text("What's your name?"),
      const Offset(-250, 0),
      1200,
    );
    await tester.pumpAndSettle();
    expect(find.text('Following any other teams?'), findsOneWidget);
    await _tapVisible(tester, find.text('Skip'));
    await tester.pumpAndSettle();
    expect(find.text('High school or middle school?'), findsOneWidget);
    await _tapVisible(
      tester,
      find.descendant(
        of: find.byKey(const ValueKey<String>('onboarding-delays')),
        matching: find.byType(Switch),
      ),
    );
    await tester.pumpAndSettle();
    await _tapVisible(tester, find.text('Continue'));
    await tester.pumpAndSettle();
    expect(find.text('Light or dark?'), findsOneWidget);
    await _tapVisible(tester, find.text('Done'));
    await _pumpUntilVisible(
      tester,
      find.byKey(const ValueKey<String>('home-menu-button')),
      timeout: const Duration(seconds: 15),
    );

    expect(find.byKey(const ValueKey<String>('home-greeting')), findsOneWidget);
    expect(find.textContaining(', Bob'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey<String>('home-menu-button')));
    await tester.pump();
    await _pumpUntilVisible(tester, find.byType(ProfileScreen));

    expect(find.text('98601Y'), findsWidgets);
    expect(find.text('Appearance'), findsOneWidget);
    // Nothing to sign out of on a phone-only profile, but it can be erased.
    expect(find.text('Sign out'), findsNothing);
    final delete = find.byKey(const ValueKey<String>('profile-delete'));
    await tester.scrollUntilVisible(
      delete,
      200,
      scrollable: find
          .descendant(
            of: find.byType(ProfileScreen),
            matching: find.byType(Scrollable),
          )
          .first,
    );
    // Turned on during onboarding, and shown on in Profile.
    final delays = tester.widget<Switch>(
      find.descendant(
        of: find.byKey(const ValueKey<String>('profile-adjust-delays')),
        matching: find.byType(Switch),
      ),
    );
    expect(delays.value, isTrue);
    await tester.ensureVisible(delete);
    await tester.pumpAndSettle();
    await tester.tap(delete);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey<String>('confirm-delete')));
    await tester.pumpAndSettle();
    expect(find.text('Get started'), findsOneWidget);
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

    expect(find.byKey(const ValueKey<String>('home-greeting')), findsOneWidget);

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

  for (final (name, size) in const <(String, Size)>[
    ('a small iPhone', Size(375, 667)),
    ('an iPhone', Size(402, 874)),
    ('an iPhone Duo', Size(669, 951)),
    ('an iPad', Size(1032, 1376)),
  ]) {
    testWidgets('the tools fit on $name', (tester) async {
      // The real letters: the test ones are twice as wide.
      final manrope = FontLoader('Manrope');
      for (final weight in const <int>[400, 500, 600, 700, 800]) {
        manrope.addFont(rootBundle.load('assets/fonts/Manrope-$weight.ttf'));
      }
      await tester.runAsync(manrope.load);
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(
        SolarApp(controller: await _buildSignedInController()),
      );
      await tester.pump(const Duration(milliseconds: 1400));
      final tools = find.byKey(const ValueKey<String>('nav-tools'));
      await _pumpUntilVisible(tester, tools);
      await tester.tap(tools);
      await tester.pumpAndSettle();
      final bar = tester.getTopLeft(find.byType(SolarBottomNavBar).last).dy;

      await tester.tap(find.text('Notes'));
      await tester.pumpAndSettle();
      expect(
        tester.getBottomLeft(find.byType(TextField).last).dy,
        lessThanOrEqualTo(bar),
        reason: 'the page does not scroll, so the notes must be in view',
      );

      await tester.tap(find.text('Score'));
      await tester.pumpAndSettle();
      final field = tester.getSize(find.bySemanticsLabel('Override field'));
      expect(field.width / field.height, closeTo(148 / 110, .01));
    });
  }

  testWidgets('pages open from the button and Home leaves deep ones', (
    tester,
  ) async {
    await tester.pumpWidget(
      SolarApp(controller: await _buildSignedInController()),
    );
    await tester.pump(const Duration(milliseconds: 1400));
    final button = find.byKey(const ValueKey<String>('home-menu-button'));
    await _pumpUntilVisible(tester, button);
    await tester.pumpAndSettle();
    final from = tester.getRect(button);
    final screen = tester.getRect(find.byType(MaterialApp));
    Rect window() => tester
        .widget<ClipPath>(find.byKey(const ValueKey<String>('unfold')).last)
        .clipper!
        .getClip(screen.size)
        .getBounds();
    await tester.tap(button);
    await tester.pump();
    await tester.pump();
    expect(window().center.dx, closeTo(from.center.dx, 6));
    expect(window().width, lessThan(80));
    await tester.pumpAndSettle();
    expect(find.byTooltip('Home').hitTestable(), findsNothing);

    await tester.scrollUntilVisible(
      find.text('Privacy policy'),
      300,
      scrollable: find.byType(Scrollable).last,
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Privacy policy'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Home').hitTestable());
    await tester.pumpAndSettle();
    expect(button.hitTestable(), findsOneWidget);
    expect(find.byTooltip('Back'), findsNothing);
  });

  testWidgets('only a pull past the top offers to refresh', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: SolarRefreshIndicator(
          indicatorKey: GlobalKey<RefreshIndicatorState>(),
          top: 40,
          onRefresh: () async {},
          child: ListView(
            physics: const BouncingScrollPhysics(
              parent: AlwaysScrollableScrollPhysics(),
            ),
            children: const <Widget>[SizedBox(height: 3000)],
          ),
        ),
      ),
    );
    final down = await tester.startGesture(const Offset(200, 400));
    await down.moveBy(const Offset(0, -40));
    await down.moveBy(const Offset(0, -60));
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('Pull to refresh'), findsNothing);
    await down.up();
    await tester.pumpAndSettle();

    await tester.drag(find.byType(ListView), const Offset(0, 400));
    await tester.pumpAndSettle();
    final pull = await tester.startGesture(const Offset(200, 200));
    await pull.moveBy(const Offset(0, 30));
    await pull.moveBy(const Offset(0, 40));
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('Pull to refresh'), findsOneWidget);
    await pull.up();
    await tester.pumpAndSettle();
  });

  testWidgets('swiping back shows the page underneath the whole way', (
    tester,
  ) async {
    await tester.pumpWidget(
      SolarApp(controller: await _buildSignedInController()),
    );
    await tester.pump(const Duration(milliseconds: 1400));
    final button = find.byKey(const ValueKey<String>('home-menu-button'));
    await _pumpUntilVisible(tester, button);
    await tester.pumpAndSettle();
    await tester.tap(button);
    await tester.pumpAndSettle();
    final page = find.byType(ProfileScreen);
    final width = tester.getSize(page).width;

    // Halfway: the page has moved with the finger and nothing it carries
    // covers the space it left.
    final finger = await tester.startGesture(const Offset(5, 300));
    await finger.moveBy(const Offset(40, 0));
    await tester.pump();
    await finger.moveBy(Offset(width / 2, 0));
    await tester.pump();
    final left = tester.getTopLeft(page).dx;
    expect(left, greaterThan(width * .4));
    expect(find.byKey(const ValueKey<String>('home-greeting')), findsOneWidget);
    final hit = tester.hitTestOnBinding(Offset(left / 2, 300));
    expect(
      hit.path.any(
        (entry) =>
            entry.target == tester.renderObject(find.byType(ProfileScreen)),
      ),
      isFalse,
    );
    for (final box in tester.renderObjectList<RenderBox>(
      find.ancestor(of: page, matching: find.byType(ClipPath)),
    )) {
      expect(box.localToGlobal(Offset.zero).dx, closeTo(left, .1));
    }

    // Back to the left and let go: it stays open, still a full page.
    await finger.moveBy(Offset(-width / 2, 0));
    await tester.pump();
    await finger.up();
    await tester.pumpAndSettle();
    expect(tester.getTopLeft(page).dx, 0);

    await tester.flingFrom(const Offset(5, 300), Offset(width * .6, 0), 1500);
    await tester.pumpAndSettle();
    expect(page, findsNothing);
  });

  testWidgets('only your own team page saves a team card', (tester) async {
    await tester.pumpWidget(
      SolarApp(controller: await _buildSignedInController()),
    );
    await tester.pump(const Duration(milliseconds: 1400));
    final hello = find.byKey(const ValueKey<String>('home-greeting'));
    await _pumpUntilVisible(tester, hello);
    await tester.pumpAndSettle();
    await tester.tap(hello);
    // Numbers may still be loading, so nothing settles.
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));
    final save = find.byKey(const ValueKey<String>('save-team-card'));
    expect(save, findsOneWidget);
    openSolarTeamProfileForReference(tester.element(save), teamNumber: '1698Z');
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));
    expect(find.text('1698Z'), findsWidgets);
    expect(save.hitTestable(), findsNothing);
  });

  testWidgets('search grows out of the bar on Events and folds back', (
    tester,
  ) async {
    await tester.pumpWidget(
      SolarApp(controller: await _buildSignedInController()),
    );
    await tester.pump(const Duration(milliseconds: 1400));
    await _pumpUntilVisible(
      tester,
      find.byKey(const ValueKey<String>('nav-calendar')),
    );
    await tester.tap(find.byKey(const ValueKey<String>('nav-calendar')));
    await tester.pumpAndSettle();
    final bar = find.byKey(const ValueKey<String>('events-search'));
    final from = tester.getRect(bar);
    final screen = tester.getRect(find.byType(MaterialApp));

    Rect window() => tester
        .widget<ClipPath>(find.byKey(const ValueKey<String>('unfold')))
        .clipper!
        .getClip(screen.size)
        .getBounds();
    await tester.tap(bar);
    await tester.pump();
    await tester.pump();
    expect(from.contains(window().center), isTrue);
    expect(window().height, lessThanOrEqualTo(from.height + 2));
    expect(window().width, closeTo(window().height, .1), reason: 'a circle');
    var last = window();
    for (var i = 0; i < 8; i++) {
      await tester.pump(const Duration(milliseconds: 50));
      expect(window().height, greaterThan(last.height));
      last = window();
    }
    await tester.pumpAndSettle();
    final open = window();
    for (final corner in <Offset>[
      screen.topLeft,
      screen.topRight,
      screen.bottomLeft,
      screen.bottomRight,
    ]) {
      expect(
        (corner - open.center).distance,
        lessThanOrEqualTo(open.width / 2 + .1),
      );
    }
    expect(tester.testTextInput.isVisible, isTrue);

    await tester.tap(find.byTooltip('Back').hitTestable());
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 160));
    expect(window().height, lessThan(open.height * .95));
    await tester.pumpAndSettle();
    expect(find.byType(SearchScreen), findsNothing);
    expect(bar.hitTestable(), findsOneWidget);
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
    expect(find.text('Timer').hitTestable(), findsOneWidget);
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
    expect(
      find.byKey(const ValueKey<String>('home-greeting')).hitTestable(),
      findsOneWidget,
    );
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
    expect(
      find.byKey(const ValueKey<String>('home-greeting')).hitTestable(),
      findsOneWidget,
    );
  });

  testWidgets('swiping home goes through followed teams and wraps', (
    tester,
  ) async {
    final controller = await _buildSignedInController();
    await controller.setFavoriteTeamNumbers(<String>['229V', '1698Z']);
    await tester.pumpWidget(SolarApp(controller: controller));
    await tester.pump(const Duration(milliseconds: 1400));
    await tester.pumpAndSettle();

    String shown() => tester
        .widget<Text>(find.byKey(const ValueKey<String>('home-team')))
        .data!;
    Future<void> swipe(double dx) async {
      await tester.fling(find.byType(PageView), Offset(dx, 0), 1200);
      await tester.pumpAndSettle();
    }

    expect(shown(), '98601Y');
    await swipe(-300);
    expect(shown(), '1698Z');
    await swipe(-300);
    expect(shown(), '229V');
    await swipe(-300);
    expect(shown(), '98601Y');
    // Right works from your own team too.
    await swipe(300);
    expect(shown(), '229V');

    // Unfollowing the team on screen lands back on your own.
    await controller.setFavoriteTeamNumbers(<String>['1698Z']);
    await tester.pumpAndSettle();
    expect(shown(), '98601Y');
    expect(
      find.byKey(const ValueKey<String>('home-greeting')).hitTestable(),
      findsOneWidget,
    );
  });

  test('deleting your data leaves nothing behind', () async {
    final repository = InMemoryAccountRepository();
    final cache = SolarDiskCacheStore.inMemory();
    final controller = AppSessionController(
      cacheStore: cache,
      repository: repository,
      teamDirectory: FakeTeamDirectoryService(
        teamsByNumber: const <String, TeamSummary>{},
      ),
    );
    await controller.initialize();
    await controller.createLocalAccount(teamNumber: '98601Y', fullName: 'Bob');
    await controller.setFavoriteTeamNumbers(<String>['229V']);
    await controller.completeOnboarding(
      themeModePreference: AppThemeModePreference.dark,
    );
    final email = controller.currentAccount!.normalizedEmail;
    expect(await repository.findByEmail(email), isNotNull);

    await controller.deleteAccount();

    expect(controller.currentAccount, isNull);
    expect(controller.favoriteTeamNumbers, isEmpty);
    expect(controller.themeModePreference, AppThemeModePreference.system);
    expect(await repository.findByEmail(email), isNull);
    final settings = await repository.loadSettings();
    expect(settings.hasCompletedOnboarding, isFalse);
    expect(settings.currentUserEmail, isNull);
    expect(settings.favoriteTeamNumbers, isEmpty);
    expect(
      await cache.readList<Map<String, dynamic>>(
        namespace: 'background_context',
        key: 'current',
        fromJson: (value) => value,
        allowExpired: true,
      ),
      isNull,
    );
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
