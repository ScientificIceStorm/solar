import 'package:flutter_test/flutter_test.dart';
import 'package:solar_v6/src/ui/services/skyloft_stream_marks.dart';

void main() {
  test('stream marks read the published event', () {
    final marks = EventStreamMarks.fromJson(<String, Object?>{
      'videos': <String, Object?>{
        'aPlgfR1hr7M': <String, Object?>{'live': false},
        'LIVEvideo01': <String, Object?>{'live': true},
      },
      'matches': <String, Object?>{
        '152689259': <String, Object?>{
          'video': 'aPlgfR1hr7M',
          't': 3725,
          'verified': true,
          'how': 'auto',
        },
        '152689260': <String, Object?>{
          'video': 'LIVEvideo01',
          't': 333,
          'verified': false,
          'how': 'estimate',
        },
        '152689258': <String, Object?>{
          'video': 'aPlgfR1hr7M',
          't': 0,
          'verified': true,
          'partial': true,
        },
        'bad': <String, Object?>{'video': 'aPlgfR1hr7M', 't': 4},
        '1': <String, Object?>{'video': 'short', 't': 4},
        '2': <String, Object?>{'video': 'aPlgfR1hr7M', 't': -1},
      },
    });
    expect(
      marks.matches.keys,
      unorderedEquals(<int>[152689259, 152689260, 152689258]),
    );
    final first = marks.matches[152689259]!;
    expect(first.verified, isTrue);
    expect(first.clock, '1:02:05');
    expect(
      first.url.toString(),
      'https://www.youtube.com/watch?v=aPlgfR1hr7M&t=3725s',
    );
    final second = marks.matches[152689260]!;
    expect(second.verified, isFalse);
    expect(second.live, isTrue);
    expect(second.clock, '5:33');
    expect(marks.matches[152689258]!.partial, isTrue);
    expect(
      marks.matches[152689258]!.url.queryParameters.containsKey('t'),
      isFalse,
    );
    expect(marks.liveVideoId, 'LIVEvideo01');
  });

  test('anything else reads as no marks', () {
    expect(EventStreamMarks.fromJson(null).matches, isEmpty);
    expect(EventStreamMarks.fromJson(<Object?>[]).matches, isEmpty);
    expect(EventStreamMarks.fromJson(<String, Object?>{}).liveVideoId, isNull);
  });

  test('the list of events with match jumps', () {
    expect(
      SkyloftStreamMarks.skusWithJumps(<String, Object?>{
        'events': <String, Object?>{
          'RE-V5RC-26-4212': <String, Object?>{'matches': 75, 'live': false},
          'junk': 3,
        },
      }),
      <String>{'RE-V5RC-26-4212'},
    );
    expect(SkyloftStreamMarks.skusWithJumps('nope'), isEmpty);
    expect(SkyloftStreamMarks.skusWithJumps(<String, Object?>{}), isEmpty);
  });
}
