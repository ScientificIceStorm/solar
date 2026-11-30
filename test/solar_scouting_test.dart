import 'package:flutter_test/flutter_test.dart';
import 'package:solar_v6/src/ui/services/solar_scouting.dart';
import 'package:solar_v6/src/ui/widgets/scout_notes_view.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final scouting = SolarScouting.instance;

  tearDown(() => scouting.clearAll());

  test('notes are kept per event and listed newest event first', () {
    final older = scouting.noteFor(
      '1698z',
      1,
      eventName: 'Fall Classic',
      eventDate: DateTime(2026, 10, 1),
    );
    scouting.setText(older, 'Fast but tips');
    final newer = scouting.noteFor(
      '1698Z',
      2,
      eventName: 'State',
      eventDate: DateTime(2027, 3, 1),
    );
    scouting.toggleTag(newer, 'Strong auton');

    final notes = scouting.notesFor('1698Z');
    expect(notes.map((n) => n.eventName), <String>['State', 'Fall Classic']);
    expect(scouting.note('1698Z', 1)?.text, 'Fast but tips');
    expect(scoutNoteSummary(newer), 'Strong auton');
    expect(scoutNoteSummary(older), 'Fast but tips');
  });

  test('pick marks are per event and can be cleared', () {
    scouting.setPick(7, '2145v', PickMark.yes);
    scouting.setPick(7, '8737H', PickMark.unsure);
    scouting.setPick(8, '2145V', PickMark.no);
    expect(scouting.pick(7, '2145V'), PickMark.yes);
    expect(scouting.picks(7).length, 2);
    scouting.setPick(7, '8737H', null);
    expect(scouting.picks(7).keys, <String>['2145V']);
    scouting.clearPicks(7);
    expect(scouting.picks(7), isEmpty);
    expect(scouting.pick(8, '2145V'), PickMark.no);
  });
}
