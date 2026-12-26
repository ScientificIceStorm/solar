import assert from 'node:assert/strict';
import {afterEach, test} from 'node:test';

import worker from '../../site/_worker.js';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; delete globalThis.caches; });

// Asks the worker for [path] with a copy saved [age] seconds ago and a data service that answers
// with [origin]. Returns the response body.
async function ask(path, age, origin, headers = {}) {
  globalThis.caches = {default: {
    match: async () => new Response(JSON.stringify({score: 'saved'}),
      {headers: {'X-Solar-Cached-At': String(Date.now() - age * 1000), ...headers}}),
    put: async () => {},
  }};
  globalThis.fetch = async (url) => new URL(url).hostname === 'raw.githubusercontent.com'
    ? new Response(null, {status: 404}) : origin();
  const pending = [];
  const response = await worker.fetch(new Request('https://skyloft.tech' + path),
    {SOLAR_API_ORIGIN: 'https://api.example', SOLAR_ORIGIN_TOKEN: 'token'},
    {waitUntil: (work) => pending.push(work)});
  return (await response.json()).score;
}

const fresh = () => Response.json({score: 'new'}, {headers: {'Cache-Control': 'public, max-age=5'}});
const down = () => new Response('', {status: 503});

test('old team and event results are refreshed before answering', async () => {
  assert.equal(await ask('/api/team?seasonId=1&number=1A', 3600, fresh), 'new');
  assert.equal(await ask('/api/event?sku=RE-V5RC-26-0001', 3600, fresh), 'new');
});

test('the saved copy covers a failing data service', async () => {
  assert.equal(await ask('/api/team?seasonId=1&number=1A', 3600, down), 'saved');
  assert.equal(await ask('/api/team?seasonId=1&number=1A', 30, down, {'X-Solar-Live': '1'}), 'saved');
});

test('recent copies and other lists answer at once', async () => {
  assert.equal(await ask('/api/team?seasonId=1&number=1A', 30, fresh), 'saved');
  assert.equal(await ask('/api/events?seasonId=1', 3600, fresh), 'saved');
});

test('live results older than five seconds are refreshed', async () => {
  assert.equal(await ask('/api/team?seasonId=1&number=1A', 6, fresh, {'X-Solar-Live': '1'}), 'new');
});

test('an unexpected worker failure answers with a readable error', async () => {
  globalThis.caches = undefined;
  const response = await worker.fetch(new Request('https://skyloft.tech/api/scoutvision/matches'),
    {MATCHES: {list: async () => { throw new Error('storage down'); }}}, {waitUntil: () => {}});
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /temporarily unavailable/);
});

test('published rankings and calendars work without a Railway origin', async () => {
  const paths = [
    ['/api/seasons', 'seasons.json'],
    ['/api/openskill?seasonId=204&gradeLevel=All', 'openskill/204/all.json'],
    ['/api/openskill?seasonId=204&gradeLevel=High+School', 'openskill/204/high-school.json'],
    ['/api/ratings?seasonId=204&gradeLevel=All', 'ratings/204/all.json'],
    ['/api/skills?seasonId=204&gradeLevel=Middle+School', 'skills/204/middle-school.json'],
    ['/api/events?seasonId=204', 'events/204.json'],
  ];
  for (const [requestPath, snapshotPath] of paths) {
    globalThis.fetch = async (url, options) => {
      assert.equal(url.href, 'https://raw.githubusercontent.com/ScientificIceStorm/solar/solar-score-data/' + snapshotPath);
      assert.equal(options.headers, undefined);
      return new Response('{"snapshot":true}');
    };
    const response = await worker.fetch(new Request('https://skyloft.tech' + requestPath),
      {SOLAR_API_ORIGIN: 'https://api.example', SOLAR_ORIGIN_TOKEN: 'private'},
      {waitUntil: () => {}});
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('X-Solar-Data-Source'), 'scheduled-snapshot');
    assert.deepEqual(await response.json(), {snapshot: true});
  }
});

test('test uploads are left out of the match list, real matches stay', async () => {
  globalThis.caches = undefined;
  const row = (r, at, mid = 7, o = null) => ({metadata: {id: r, r, ev: 'Test Valley Open', at, mid, o}});
  const keys = [row('RATE LIMIT TEST — delete', '5'), row('"><svg onload=alert(2)>', '4'), row('Qualifier #2', '3'), row('Final #1-1', '2', null, [80, 113]), row('Q-4', '1', null), {}];
  const response = await worker.fetch(new Request('https://skyloft.tech/api/scoutvision/matches'),
    {MATCHES: {list: async () => ({keys})}}, {waitUntil: () => {}});
  assert.deepEqual((await response.json()).matches.map((match) => match.r), ['Qualifier #2', 'Final #1-1']);
});

test('an event that is on gets the newest videos of the channels that film it', async () => {
  const feed = '<feed><author><name>Dawgs &amp; Co</name></author><entry><yt:videoId>AAAAAAAAAAA</yt:videoId><title>Day 1</title><published>' + new Date().toISOString() + '</published></entry><entry><yt:videoId>BBBBBBBBBBB</yt:videoId><title>Old</title><published>2020-01-01T00:00:00Z</published></entry></feed>';
  const asked = [];
  globalThis.fetch = async (url) => {
    const address = new URL(url); asked.push(address.hostname);
    if (address.hostname === 'raw.githubusercontent.com') return Response.json({filming: {'RE-V5RC-26-0001': ['UC' + 'a'.repeat(22), 'not a channel']}});
    if (address.hostname === 'www.youtube.com') return new Response(feed);
    return Response.json({items: [{id: 'AAAAAAAAAAA', liveStreamingDetails: {actualStartTime: '2026-12-27T14:00:00Z'}}]});
  };
  const live = async (query, env = {}) => { const response = await worker.fetch(new Request('https://skyloft.tech/api/live?' + query), env, {waitUntil() {}}); return [response.status, (await response.json()).videos]; };
  const [status, videos] = await live('sku=RE-V5RC-26-0001&seasonId=204');
  assert.equal(status, 200);
  assert.deepEqual(videos.map(({id, by, start}) => [id, by, start]), [['AAAAAAAAAAA', 'Dawgs & Co', undefined]]);
  assert.equal(asked.filter((host) => host === 'www.youtube.com').length, 1);
  assert.equal((await live('sku=RE-V5RC-26-0001&seasonId=204', {YOUTUBE_API_KEY: 'k'}))[1][0].start, '2026-12-27T14:00:00Z');
  assert.deepEqual((await live('sku=RE-V5RC-26-0002&seasonId=204'))[1], []);
  assert.equal((await live('sku=../x&seasonId=204'))[0], 400);
});
