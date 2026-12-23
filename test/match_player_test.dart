import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:solar_v6/src/app/app_session_controller.dart';
import 'package:solar_v6/src/app/solar_app_scope.dart';
import 'package:solar_v6/src/models/robot_events_models.dart';
import 'package:solar_v6/src/ui/services/in_memory_account_repository.dart';
import 'package:solar_v6/src/ui/services/skyloft_stream_marks.dart';
import 'package:solar_v6/src/ui/services/solar_disk_cache_store.dart';
import 'package:solar_v6/src/ui/services/team_directory_service.dart';
import 'package:solar_v6/src/ui/widgets/solar_player.dart';

void main() {
  const sku = 'RE-V5RC-26-0001';
  final event = EventSummary.fromJson(<String, dynamic>{
    'id': 9,
    'sku': sku,
    'name': 'Spooktacular',
    'divisions': <Object>[
      <String, Object>{'id': 1, 'name': 'Division 1'},
    ],
  });
  late _Engine engine;

  Future<void> open(WidgetTester tester, {int division = 1}) async {
    tester.view
      ..devicePixelRatio = 1
      ..physicalSize = const Size(402, 874);
    addTearDown(tester.view.reset);
    SolarVideoEngine.create = () => engine = _Engine();
    SkyloftStreamMarks.instance.remember(
      sku,
      EventStreamMarks(
        matches: <int, StreamMark>{
          for (final (id, video, at) in <(int, String, int)>[
            (1, 'aaaaaaaaaaa', 100),
            (2, 'aaaaaaaaaaa', 400),
            (3, 'aaaaaaaaaaa', 650),
            (4, 'bbbbbbbbbbb', 50),
          ])
            id: StreamMark(
              videoId: video,
              seconds: at,
              verified: true,
              division: division,
            ),
        },
      ),
    );
    final controller = _Matches();
    addTearDown(controller.dispose);
    await tester.pumpWidget(
      SolarAppScope(
        controller: controller,
        child: MaterialApp(
          home: SolarPlayerPage(
            videoId: 'aaaaaaaaaaa',
            start: 400,
            title: 'Event stream',
            event: event,
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));
    engine.report(position: 400, duration: 2000, playing: true);
    await tester.pumpAndSettle();
  }

  testWidgets('skips by 5 and 10, and pauses', (tester) async {
    await open(tester);
    expect(engine.loads, <(String, int)>[('aaaaaaaaaaa', 400)]);
    await tester.tap(find.text('+10'));
    await tester.tap(find.text('+5'));
    await tester.tap(find.text('−5'));
    await tester.tap(find.text('−10'));
    expect(engine.seeks, <double>[410, 415, 410, 400]);
    await tester.tap(find.byKey(const ValueKey<String>('player-play')));
    await tester.pumpAndSettle();
    expect(engine.playing, isFalse);
    expect(find.byTooltip('Play'), findsOneWidget);
  });

  testWidgets('the title follows the video, and the scrubber the match', (
    tester,
  ) async {
    await open(tester);
    Slider slider() => tester.widget<Slider>(find.byType(Slider));
    expect(find.text('Q2'), findsOneWidget);
    expect((slider().min, slider().max), (400, 650));

    engine.report(position: 700);
    await tester.pumpAndSettle();
    expect(find.text('Q3'), findsOneWidget);
    expect((slider().min, slider().max), (650, 1250));

    engine.report(position: 120);
    await tester.pumpAndSettle();
    await tester.tapAt(tester.getCenter(find.byType(Slider)));
    await tester.pumpAndSettle();
    expect(engine.seeks.last, closeTo(250, 5));
    expect(find.text('Q1'), findsOneWidget);
  });

  testWidgets('the menu hops within a video and to another one', (
    tester,
  ) async {
    await open(tester);
    await tester.tap(find.text('Q2'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Q3'));
    await tester.pumpAndSettle();
    expect(engine.seeks, <double>[650]);
    expect(engine.loads.length, 1);
    expect(find.text('Q3'), findsOneWidget);

    await tester.tap(find.text('Q3'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Q4'));
    await tester.pumpAndSettle();
    expect(engine.loads.last, ('bbbbbbbbbbb', 50));
    expect(find.text('Q4'), findsOneWidget);
  });

  testWidgets('the menu finds a match by its number or a team', (tester) async {
    await open(tester);
    await tester.tap(find.text('Q2'));
    await tester.pumpAndSettle();
    final field = find.byKey(const ValueKey<String>('player-search'));
    final list = find.descendant(
      of: find.byType(BottomSheet),
      matching: find.byType(ListView),
    );
    Finder row(String label) =>
        find.descendant(of: list, matching: find.text(label));
    for (final (typed, found) in <(String, String)>[
      ('3', 'Q3'),
      ('q4', 'Q4'),
      ('100a', 'Q1'),
    ]) {
      await tester.enterText(field, typed);
      await tester.pumpAndSettle();
      expect(row(found), findsOneWidget, reason: typed);
      expect(
        tester.widget<ListView>(list).childrenDelegate.estimatedChildCount,
        1,
        reason: typed,
      );
    }
    await tester.enterText(field, '9999');
    await tester.pumpAndSettle();
    expect(find.text('No match or team "9999" in this video.'), findsOneWidget);
    await tester.enterText(field, 'Q3');
    await tester.pumpAndSettle();
    await tester.tap(row('Q3'));
    await tester.pumpAndSettle();
    expect(engine.seeks, <double>[650]);
  });

  testWidgets('fits full screen on its side and on the smallest phone', (
    tester,
  ) async {
    await open(tester);
    tester.view.physicalSize = const Size(667, 375);
    await tester.pumpAndSettle();
    expect(find.byTooltip('Leave full screen'), findsOneWidget);
    expect(find.byTooltip('Full screen'), findsNothing);
    expect(engine.loads.length, 1, reason: 'turning keeps the video going');
    tester.view.physicalSize = const Size(320, 568);
    await tester.pumpAndSettle();
    expect(find.byTooltip('Full screen'), findsOneWidget);
  });

  testWidgets('says so when the video is not allowed here', (tester) async {
    await open(tester);
    engine
      ..failed = true
      ..report();
    await tester.pumpAndSettle();
    expect(find.text('Open in YouTube'), findsOneWidget);
  });
}

class _Engine extends SolarVideoEngine {
  final List<(String, int)> loads = <(String, int)>[];
  final List<double> seeks = <double>[];

  void report({double? position, double? duration, bool? playing}) {
    ready = true;
    this.position = position ?? this.position;
    this.duration = duration ?? this.duration;
    this.playing = playing ?? this.playing;
    notifyListeners();
  }

  @override
  Widget get view => const SizedBox.expand();

  @override
  void load(String videoId, int seconds) {
    loads.add((videoId, seconds));
    position = seconds.toDouble();
    notifyListeners();
  }

  @override
  void seek(double seconds) {
    seeks.add(seconds);
    report(position: seconds);
  }

  @override
  void play() => report(playing: true);

  @override
  void pause() => report(playing: false);
}

class _Matches extends AppSessionController {
  _Matches()
    : super(
        repository: InMemoryAccountRepository(),
        teamDirectory: FakeTeamDirectoryService(teamsByNumber: {}),
        cacheStore: SolarDiskCacheStore.inMemory(),
      );

  @override
  Future<List<MatchSummary>> fetchDivisionMatches({
    required int eventId,
    required int divisionId,
    bool force = false,
  }) async => <MatchSummary>[
    for (var i = 1; i <= 5; i++)
      MatchSummary.fromJson(<String, dynamic>{
        'id': i,
        'round': 2,
        'instance': 1,
        'matchnum': i,
        'name': 'Qualifier #$i',
        'division': <String, Object>{'id': 1, 'name': 'Division 1'},
        'alliances': <Object>[
          for (final color in <String>['red', 'blue'])
            <String, Object>{
              'color': color,
              'score': 10,
              'teams': <Object>[
                <String, Object>{
                  'team': <String, Object>{'id': i, 'name': '${i}00A'},
                },
              ],
            },
        ],
      }),
  ];
}
