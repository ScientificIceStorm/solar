import assert from 'node:assert/strict';
import {test} from 'node:test';

import worker from '../../site/_worker.js';

const ask = (env) => worker.fetch(new Request('https://skyloft.tech/api/map-config'), env, {});

// The map moved to Mapbox: the worker hands out the deployment's public token and nothing else.
test('the worker serves only a public Mapbox token', async () => {
  for (const env of [{}, {MAPBOX_PUBLIC_TOKEN: 'sk.secret'}]) {
    const response = await ask(env);
    assert.equal(response.status, 503);
    assert.ok(!(await response.text()).includes('sk.secret'));
  }
  assert.deepEqual(await (await ask({MAPBOX_PUBLIC_TOKEN: 'pk.public'})).json(), {token: 'pk.public'});
});
