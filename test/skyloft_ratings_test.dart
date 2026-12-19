import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:solar_v6/src/ui/services/skyloft_ratings.dart';
import 'package:solar_v6/src/ui/services/solar_disk_cache_store.dart';

void main() {
  test(
    'Solar scores recover after an empty refresh and reopen offline',
    () async {
      final cache = SolarDiskCacheStore.inMemory();
      var updating = true;
      var requests = 0;
      final client = MockClient((_) async {
        requests++;
        return http.Response(
          jsonEncode({
            'updating': updating,
            'rows': updating
                ? []
                : [
                    {'teamNumber': '24B', 'rank': 1, 'score': 96.5},
                  ],
          }),
          200,
        );
      });
      addTearDown(client.close);
      final ratings = SkyloftRatings(client: client, cacheStore: cache);
      await expectLater(ratings.board(204, 'All'), throwsStateError);
      updating = false;
      expect((await ratings.board(204, 'All')).single.score, 96.5);
      updating = true;
      expect((await ratings.board(204, 'All', force: true)).single.rank, 1);
      final reopened = SkyloftRatings(client: client, cacheStore: cache);
      expect((await reopened.cachedBoard(204, 'All')).single.teamNumber, '24B');
      expect((await reopened.board(204, 'All')).single.score, 96.5);
      expect(requests, 3);
    },
  );
}
