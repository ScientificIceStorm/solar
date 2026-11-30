import 'package:flutter_test/flutter_test.dart';
import 'package:solar_v6/src/ui/widgets/solar_kit.dart';

void main() {
  test('award names drop the program suffix', () {
    expect(
      solarAwardName('Tournament Champions (VRC/VEXU/VAIRC)'),
      'Tournament Champions',
    );
    expect(
      solarAwardName('Excellence Award - High School (VRC/VEXU/VAIRC)'),
      'Excellence Award - High School',
    );
    expect(solarAwardName('Judges Award'), 'Judges Award');
  });
}
