import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../../site/_worker.js';

const data = {
  standings: [{rank: 1, team: {number: '1A'}, wins: 3, losses: 1, ties: 0, wp: 6, ap: 8, sp: 90, highScore: 120, averagePoints: 81.333333, opr: 40.127, dpr: -2.5, ccwm: 42.627, skill: {rating: 12.3456}}],
  matches: [
    {round: 'qualification', instance: 1, matchNumber: 4, scheduled: '2026-12-28T14:15:00.000Z', field: '=1+1, "A"', completed: true, alliances: [{color: 'blue', score: 20, teams: [{number: '3C'}, {number: '4D'}]}, {color: 'red', score: 50, teams: [{number: '1A'}, {number: '2B'}]}]},
    {round: 'finals', instance: 1, matchNumber: 2, scheduled: null, field: '', completed: false, alliances: [{color: 'blue', score: 0, teams: [{number: '3C'}]}, {color: 'red', score: 0, teams: [{number: '1A'}, {number: '2B'}]}]},
  ],
};
async function ask(path) {
  const before = globalThis.fetch, asked = [];
  globalThis.fetch = async (url) => { asked.push(String(url)); return Response.json(data); };
  try {
    const response = await worker.fetch(new Request('https://solar.test' + path), {SOLAR_API_ORIGIN: 'https://solar-origin.example', SOLAR_ORIGIN_TOKEN: 'test'}, {waitUntil() {}});
    return {response, asked, text: await response.text()};
  } finally { globalThis.fetch = before; }
}

test('standings as a table', async () => {
  const {response, asked, text} = await ask('/api/sheet/standings.csv?sku=RE-V5RC-26-4557&division=2');
  assert.equal(response.headers.get('Content-Type'), 'text/csv; charset=utf-8');
  assert.match(asked[0], /\/api\/event\?sku=RE-V5RC-26-4557&division=2$/);
  assert.equal(text.split('\r\n')[1], '1,1A,3,1,0,6,8,90,120,81.33,40.13,-2.5,42.63,12.35');
});
test('matches as a table, with nothing a spreadsheet would run', async () => {
  const {text} = await ask('/api/sheet/matches.csv?sku=RE-V5RC-26-4557');
  assert.deepEqual(text.split('\r\n').slice(1, 3), ['Q4,2026-12-28 14:15,"\'=1+1, ""A""",1A,2B,3C,4D,50,20,red', 'F 1-2,,,1A,2B,3C,,,,']);
});
test('only tables that exist', async () => {
  for (const path of ['/api/sheet/teams.csv?sku=RE-V5RC-26-4557', '/api/sheet/standings.csv', '/api/sheet/standings.csv?sku=RE-V5RC-26-4557&division=x']) assert.equal((await ask(path)).response.status, 404);
});
