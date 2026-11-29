import 'package:flutter_test/flutter_test.dart';
import 'package:solar_v6/src/ui/services/skyloft_event_info.dart';

void main() {
  test('agenda splits times from text, even with no space after PM', () {
    final lines = parseAgenda(
      'High School\nThursday, October 8th\n4:30 PMEarly Inspection Begins\n'
      'Friday, October 9th\n7:30 AM\n Doors Open\n9:00 - 10:00 am Skills',
    );
    expect(lines.first.heading, isTrue);
    final rows = lines.where((l) => !l.heading).toList();
    expect(rows[0].time, '4:30 PM');
    expect(rows[0].text, 'Early Inspection Begins');
    expect(rows[1].time, '7:30 AM');
    expect(rows[1].text, 'Doors Open');
    expect(rows[2].time, '9:00 - 10:00 am');
    expect(rows[2].text, 'Skills');
  });

  test(
    'YouTube ids and start times come out of watch, live and embed links',
    () {
      expect(
        youTubeId('https://youtube.com/live/dejfCm5zZVg?feature=share'),
        'dejfCm5zZVg',
      );
      expect(
        youTubeId(
          'https://www.youtube-nocookie.com/embed/aPlgfR1hr7M?start=293',
        ),
        'aPlgfR1hr7M',
      );
      expect(youTubeId('https://www.youtube.com/@roboticsisez'), isNull);
      expect(
        youTubeStart(
          'https://www.youtube-nocookie.com/embed/x?start=293&autoplay=1',
        ),
        293,
      );
      expect(youTubeStart('https://youtu.be/x?t=1h2m3s'), 3723);
    },
  );

  test('streams come out of the organizer text, labelled by day', () {
    final info = SkyloftEvents.instance.parseInfo(<String, Object?>{
      'webcasts': <String>[],
      'sections': <Object?>[
        <String, Object?>{
          'title': 'Webcast',
          'text':
              'The 2026 One World VEX MS Signature Event is LIVE!\n'
              'DAY 1 | Sunday, November 22\n'
              'Opening Ceremony & Qualifications (from 1:00 PM PT)\n'
              'https://youtube.com/live/6vnt5INpgP8\n \n'
              'DAY 2 | Monday, November 23\n'
              'Qualification Matches All Day (from 8:00 AM PT)\n'
              'https://youtube.com/live/HqRgRiswI_oHosted by the Robolabs',
          'links': <Object?>[
            <String, String>{'url': 'https://youtube.com/live/HqRgRiswI_oHosted'},
          ],
        },
      ],
    });
    expect(info.streams.length, 2);
    expect(info.streams[0].label, 'DAY 1 · Sunday, November 22');
    expect(info.streams[1].day, 2);
    expect(youTubeId(info.streams[1].url), 'HqRgRiswI_o');

    final start = DateTime(2026, 11, 22, 9);
    expect(
      youTubeId(info.streamFor(eventStart: start, at: DateTime(2026, 11, 23, 10))!.url),
      'HqRgRiswI_o',
    );
    expect(
      youTubeId(info.streamFor(eventStart: start, at: DateTime(2026, 11, 22, 14))!.url),
      '6vnt5INpgP8',
    );
  });
}
