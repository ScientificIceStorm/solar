import assert from 'node:assert/strict';
import {test} from 'node:test';

import worker from '../../site/_worker.js';

test('a pending event refresh keeps the last match schedule at the edge', async (t) => {
  const cached = {matches: [{id: 12, completed: true}]};
  const pending = {matches: [], partial: true, matchesStale: true};
  const originCalls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    originCalls.push(url.pathname);
    return Response.json(pending, {
      headers: {
        'Cache-Control': 'no-store',
        'X-Solar-Live': '1',
        'X-Solar-Matches-Pending': '1',
      },
    });
  });
  globalThis.caches = {default: {
    match: async () => Response.json(cached, {
      headers: {
        'X-Solar-Cached-At': String(Date.now() - 60_000),
        'X-Solar-Live': '1',
      },
    }),
    put: async () => assert.fail('A pending response was cached'),
  }};
  t.after(() => { delete globalThis.caches; });
  const tasks = [];
  const response = await worker.fetch(
    new Request('https://skyloft.tech/api/event?sku=RE-V5RC-26-5371'),
    {SOLAR_API_ORIGIN: 'https://solar-origin.example', SOLAR_ORIGIN_TOKEN: 'test'},
    {waitUntil: (task) => tasks.push(task)},
  );
  await Promise.all(tasks);
  assert.deepEqual(await response.json(), cached);
  assert.equal(response.headers.get('X-Solar-Saved-Results'), '1');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(originCalls, ['/api/event']);
});
