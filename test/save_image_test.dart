import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:solar_v6/src/models/robot_events_models.dart';
import 'package:solar_v6/src/ui/widgets/solar_kit.dart';
import 'package:solar_v6/src/ui/widgets/solar_match_row.dart';
import 'package:solar_v6/src/ui/widgets/solar_save.dart';

void main() {
  final saved = <(String, Uint8List)>[];

  setUp(() {
    saved.clear();
    SolarSave.deliver = (png, name, _) async => saved.add((name, png));
  });

  /// Taps [what] and lets frames and pictures through until one is saved.
  Future<ui.Image> save(WidgetTester tester, Finder what) async {
    late ui.Image image;
    await tester.runAsync(() async {
      await tester.tap(what);
      for (var i = 0; i < 100 && saved.isEmpty; i++) {
        await tester.pump(const Duration(milliseconds: 20));
        await Future<void>.delayed(const Duration(milliseconds: 10));
      }
      final codec = await ui.instantiateImageCodec(saved.single.$2);
      image = (await codec.getNextFrame()).image;
    });
    await tester.pumpAndSettle();
    return image;
  }

  testWidgets('a team saves its schedule at one event', (tester) async {
    MatchSummary match(int event, int number) =>
        MatchSummary.fromJson(<String, dynamic>{
          'id': event * 100 + number,
          'event': <String, Object>{'id': event, 'name': 'Event $event'},
          'round': 2,
          'instance': 1,
          'matchnum': number,
          'started': '2026-11-1${event}T10:0$number:00-08:00',
          'alliances': <Object>[
            for (final (color, team, score) in <(String, String, int)>[
              ('red', '98601B', 20),
              ('blue', '1698Z', 10),
            ])
              <String, Object>{
                'color': color,
                'score': score,
                'teams': <Object>[
                  <String, Object>{
                    'team': <String, Object>{'id': 1, 'name': team},
                  },
                ],
              },
          ],
        });
    await tester.pumpWidget(
      MaterialApp(
        home: SolarPage(
          child: SingleChildScrollView(
            child: SolarMatchesByEvent(
              matches: <MatchSummary>[
                for (var i = 1; i < 6; i++) ...<MatchSummary>[
                  match(1, i),
                  match(2, i),
                ],
              ],
              highlightTeamNumber: '98601B',
              onTapMatch: (_) {},
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    // Only the open event has the button.
    expect(find.byTooltip('Save this schedule as an image'), findsOneWidget);
    final image = await save(
      tester,
      find.byTooltip('Save this schedule as an image'),
    );
    expect(saved.single.$1, 'SolarScout-98601B-Event-2');
    expect(image.width, 1206);
    expect(find.byType(SolarScheduleCard), findsNothing);
    expect(find.byType(SolarMatchRow), findsNWidgets(5));
  });
}
