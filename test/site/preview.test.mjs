import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import worker from '../../site/_worker.js';

const index = readFileSync(new URL('../../site/index.html', import.meta.url), 'utf8');
const files = {
  'seasons.json': {seasons: [{id: 204, name: 'VEX V5 Robotics Competition 2026-2027: Override'}, {id: 197, name: 'VEX V5 Robotics Competition 2025-2026: Push Back'}]},
  'ratings/204/all.json': {columns: ['teamNumber', 'rank', 'teamName', 'city', 'region', 'combinedScore', 'averagePoints'], skill: ['mean', 'uncertainty', 'rating', 'wins', 'losses', 'draws', 'matches'], rows: [['1A', 1200, 'No "Way" [<b>]', 'San Jose', 'California', 256, 105.1, 48, 3, 37, 58, 12, 0, 70]]},
  'events/204.json': [{id: 1, sku: 'RE-V5RC-26-0001', name: 'Harbor: VEX V5 Robotics Competition Override High School', start: '2026-12-27T05:00:00.000Z', end: '2026-12-29T05:00:00.000Z', location: {city: 'Orlando', region: 'Florida', country: ''}}],
};
const ask = async (path, agent) => {
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => { const name = String(url).split('/solar-score-data/')[1]; return files[name] ? new Response(JSON.stringify(files[name])) : new Response('', {status: 404}); };
  try { return await (await worker.fetch(new Request('https://skyloft.tech' + path, {headers: {'User-Agent': agent}}), {ASSETS: {fetch: async () => new Response(index)}}, {waitUntil() {}})).text(); } finally { globalThis.fetch = real; }
};
const meta = (html, name) => new RegExp('(?:property|name)="' + name + '" content="([^"]*)"').exec(html)?.[1];

test('chat apps see which team a link is about', async () => {
  for (const path of ['/team/1A?season=204', '/team/1a']) {
    const html = await ask(path, 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)');
    assert.equal(meta(html, 'og:title'), '1A · No &quot;Way&quot; [&lt;b&gt;]');
    assert.equal(meta(html, 'og:description'), '#1,200 · 58–12 · 105 points a match · Skills 256 · San Jose, California');
    assert.match(html, /<title>1A · No /);
  }
});
test('and which event', async () => {
  const html = await ask('/event/RE-V5RC-26-0001', 'facebookexternalhit/1.1');
  assert.equal(meta(html, 'og:title'), 'Harbor High School');
  assert.equal(meta(html, 'og:description'), 'Dec 27 – Dec 29, 2026 · Orlando, Florida');
});
test('visitors and unknown links get the page as it is', async () => {
  assert.equal(await ask('/team/1A?season=204', 'Mozilla/5.0 (Windows NT 10.0) Chrome/140'), index);
  assert.equal(await ask('/event/RE-V5RC-26-9999', 'Discordbot/2.0'), index);
  assert.equal(meta(await ask('/team/9Z', 'Discordbot/2.0'), 'og:title'), '9Z');
});
