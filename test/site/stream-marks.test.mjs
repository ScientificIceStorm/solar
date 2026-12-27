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

test('score breakdowns are kept with the marks, and odd ones refused', async () => {
  const env = {MATCHES: kv(), STREAM_MARKS_TOKEN: 'secret'}, row = {red: [2, 13, 2, 0], blue: [null, null, 1, 12], video: 'aPlgfR1hr7M', shown: 700, end: 480};
  assert.equal((await post(env, {...marks, breakdowns: {152689259: {...row, extra: 'x'}}})).status, 200);
  assert.deepEqual((await (await call(env, '/api/stream-marks?sku=RE-V5RC-26-4212')).json()).breakdowns, {152689259: row});
  for (const wrong of [{...row, red: [1, 2, 3]}, {...row, blue: [1, 2, 3, 'x']}, {...row, red: [1, 2, 3, 400]}, {...row, video: 'notlisted00'}]) {
    assert.equal((await post(env, {...marks, breakdowns: {1: wrong}})).status, 400, JSON.stringify(wrong));
  }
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

// A stand-in for the D1 database with just the statements the worker runs.
function d1() {
  const marks = new Map();
  let status = null;
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    async run() {
      if (sql.startsWith('INSERT INTO stream_marks')) {
        const [sku, body, matches, videos, live, title, updated] = args;
        marks.set(sku, {sku, body, matches, videos, live, title, updated});
      } else if (sql.startsWith('INSERT INTO stream_status')) {
        status = {body: args[0], at: args[1]};
      } else throw new Error('unexpected ' + sql);
      return {success: true};
    },
    async first() {
      if (sql.startsWith('SELECT body FROM stream_marks')) return marks.get(args[0]) ?? null;
      if (sql.startsWith('SELECT body, at FROM stream_status')) return status;
      throw new Error('unexpected ' + sql);
    },
    async all() {
      if (sql.startsWith('SELECT sku, matches')) return {results: [...marks.values()].filter((row) => row.matches > 0)};
      throw new Error('unexpected ' + sql);
    },
  });
  return {marks, prepare: (sql) => statement(sql)};
}

test('with the database, marks, the event list and the status are kept there', async () => {
  const kvStore = kv();
  const env = {STREAM_DB: d1(), MATCHES: kvStore, STREAM_MARKS_TOKEN: 'secret'};
  assert.equal((await post(env, marks)).status, 200);
  assert.equal(kvStore.store.size, 0);
  const body = await (await call(env, '/api/stream-marks?sku=RE-V5RC-26-4212')).json();
  assert.equal(body.matches['152689259'].t, 333);
  const index = await (await call(env, '/api/stream-marks')).json();
  assert.deepEqual(index.events['RE-V5RC-26-4212'],
    {matches: 1, videos: 1, live: false, title: 'Centennial', updated: '2026-12-19T00:00:00+00:00'});
  assert.equal(index.status, null);

  const report = {working: [{state: 'indexing', sku: 'RE-V5RC-26-4212', video: 'aPlgfR1hr7M', title: 'Centennial', detail: '40%'}],
    events: 91, checked: 12, lastSearch: '2026-12-19T22:00:00Z'};
  const statusPost = (token) => call(env, '/api/stream-marks/status', {
    method: 'POST', headers: {Authorization: 'Bearer ' + token}, body: JSON.stringify(report)});
  assert.equal((await statusPost('wrong')).status, 401);
  assert.equal((await statusPost('secret')).status, 200);
  const status = (await (await call(env, '/api/stream-marks/status')).json()).status;
  assert.equal(status.working[0].state, 'indexing');
  assert.equal(status.events, 91);
  assert.ok(status.at > 0);
});

test('a status with an unknown state is refused', async () => {
  const env = {STREAM_DB: d1(), STREAM_MARKS_TOKEN: 'secret'};
  const response = await call(env, '/api/stream-marks/status', {
    method: 'POST', headers: {Authorization: 'Bearer secret'},
    body: JSON.stringify({working: [{state: 'hacking'}]})});
  assert.equal(response.status, 400);
});

test('marks published before the database are still served from KV', async () => {
  const kvStore = kv();
  await post({MATCHES: kvStore, STREAM_MARKS_TOKEN: 'secret'}, marks);
  const env = {STREAM_DB: d1(), MATCHES: kvStore};
  const body = await (await call(env, '/api/stream-marks?sku=RE-V5RC-26-4212')).json();
  assert.equal(body.matches['152689259'].t, 333);
});
