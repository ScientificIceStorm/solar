import assert from 'node:assert/strict';
import {test} from 'node:test';

import worker from '../../site/_worker.js';

function kv() {
  const store = new Map();
  return {
    store,
    get: async (key) => store.get(key) ?? null,
    put: async (key, value) => { store.set(key, value); },
  };
}

const marks = {
  sku: 'RE-V5RC-26-4212',
  eventId: 64212,
  generated: '2026-12-19T00:00:00+00:00',
  videos: {aPlgfR1hr7M: {title: 'Centennial', broadcastStart: 1793463281, duration: 1791, live: false}},
  matches: {
    152689259: {video: 'aPlgfR1hr7M', t: 333, verified: true, how: 'auto', division: 1, teams: 4},
    152689260: {video: 'aPlgfR1hr7M', t: 526, verified: false, how: 'estimate', division: 1},
  },
};

const call = (env, path, init = {}) =>
  worker.fetch(new Request('https://skyloft.tech' + path, init), env, {waitUntil() {}});

const post = (env, body, token = 'secret') => call(env, '/api/stream-marks', {
  method: 'POST',
  headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
  body: JSON.stringify(body),
});

test('published marks are served for the event', async () => {
  const env = {MATCHES: kv(), STREAM_MARKS_TOKEN: 'secret'};
  const saved = await post(env, marks);
  assert.equal(saved.status, 200);
  const response = await call(env, '/api/stream-marks?sku=RE-V5RC-26-4212');
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.matches['152689259'],
    {video: 'aPlgfR1hr7M', t: 333, verified: true, how: 'auto', division: 1});
  assert.equal(body.matches['152689260'].verified, false);
  assert.equal(body.videos.aPlgfR1hr7M.duration, 1791);
});

test('an event with nothing published answers with no marks', async () => {
  const env = {MATCHES: kv(), STREAM_MARKS_TOKEN: 'secret'};
  const body = await (await call(env, '/api/stream-marks?sku=RE-V5RC-26-0001')).json();
  assert.deepEqual(body.matches, {});
});

test('publishing needs the token', async () => {
  const env = {MATCHES: kv(), STREAM_MARKS_TOKEN: 'secret'};
  assert.equal((await post(env, marks, 'wrong')).status, 401);
  assert.equal((await post({MATCHES: kv()}, marks, '')).status, 401);
  assert.equal(env.MATCHES.store.size, 0);
});

test('malformed marks are refused', async () => {
  const env = {MATCHES: kv(), STREAM_MARKS_TOKEN: 'secret'};
  const bad = [
    {...marks, sku: 'nope'},
    {...marks, matches: {1: {video: 'notlisted00', t: 1, verified: true, how: 'auto'}}},
    {...marks, matches: {1: {video: 'aPlgfR1hr7M', t: -4, verified: true, how: 'auto'}}},
    {...marks, matches: {1: {video: 'aPlgfR1hr7M', t: 4, verified: 'yes', how: 'auto'}}},
    {...marks, matches: {x: {video: 'aPlgfR1hr7M', t: 4, verified: true, how: 'auto'}}},
    {...marks, videos: {'bad id': {}}},
  ];
  for (const body of bad) assert.equal((await post(env, body)).status, 400, JSON.stringify(body));
  assert.equal((await call(env, '/api/stream-marks?sku=x')).status, 400);
});

test('the list of events with match jumps follows what is published', async () => {
  const env = {MATCHES: kv(), STREAM_MARKS_TOKEN: 'secret'};
  const index = async () => (await (await call(env, '/api/stream-marks')).json()).events;
  assert.deepEqual(await index(), {});
  await post(env, marks);
  assert.deepEqual(await index(), {'RE-V5RC-26-4212':
    {matches: 1, videos: 1, live: false, title: 'Centennial', updated: '2026-12-19T00:00:00+00:00'}});
  // Only estimates: nothing to jump to with certainty, so not listed.
  await post(env, {...marks, matches: {152689260: marks.matches[152689260]}});
  assert.deepEqual(await index(), {});
  await post(env, {...marks, sku: 'RE-V5RC-26-0002'});
  assert.deepEqual(Object.keys(await index()), ['RE-V5RC-26-0002']);
});
