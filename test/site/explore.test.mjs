import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const page = {console, isFtc: (season) => season >= 700000 && season < 800000, solarScouting: {one: String, whole: String, block: () => ''}};
page.globalThis = page;
vm.createContext(page);
for (const file of ['stats.js', 'explore.js']) vm.runInContext(readFileSync(new URL('../../site/' + file, import.meta.url), 'utf8'), page);
const E = page.solarExplore;

test('numbers that go together come first', () => {
  const board = new Map(), teams = new Map();
  for (let at = 1; at <= 40; at++) { board.set(String(at), {rank: at, score: 100 - at, averagePoints: 90 - at + (at % 5) * 6, combinedScore: 60 - at, driverScore: 30, programmingScore: 30 - at / 2}); teams.set(String(at), {adds: 50 - at, spread: at}); }
  const rows = E.related({board, teams, season: 204}, 'adds');
  assert.equal(rows.find((row) => row.key === 'solar').r.toFixed(3), '1.000');
  assert.equal(rows.find((row) => row.key === 'spread').r.toFixed(3), '-1.000');
  assert.ok(rows.at(-1).key === 'average' && rows.at(-1).r > .7 && rows.at(-1).r < 1);
  // A number that is the same for every team goes with nothing.
  assert.ok(!rows.some((row) => row.key === 'driver'));
  assert.ok(!E.related({board, teams, season: 702026}, 'adds').some((row) => row.key === 'skills'));
});
