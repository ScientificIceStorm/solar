import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {solarScouting: {}, solarStats: {}};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/race.js', import.meta.url), 'utf8'), page);
const R = page.solarRace, step = (at, value) => ({at, value});
const paths = new Map([['A', [step(1, 5), step(2, 9), step(8, 1)]], ['B', [step(1, 4), step(3, 6)]], ['C', [step(9, 50)]], ['D', [step(1, 1), step(12, 8)]]]);
const weeks = R.standings(paths, [5, 10, 15]), plain = (ranks) => Object.fromEntries(ranks);

test('each week knows only what was played by then, and two events are needed', () => {
  assert.deepEqual(plain(weeks[0]), {A: 1, B: 2});
  assert.deepEqual(plain(weeks[1]), {B: 1, A: 2});
  assert.deepEqual(plain(weeks[2]), {D: 1, B: 2, A: 3});
});
test('time at the top and the climbs', () => {
  assert.deepEqual(Array.from(R.held(weeks, 1), ([number, times]) => number + times), ['A1', 'B1', 'D1']);
  assert.deepEqual(Array.from(R.held(weeks, 2), ([number, times]) => number + times), ['B3', 'A2', 'D1']);
  assert.deepEqual(Array.from(R.climbs(weeks, 1), (row) => row.number), []);
  assert.deepEqual(Array.from(R.climbs(weeks.slice(0, 2), 1), (row) => [row.number, row.from, row.rank].join()), ['B,2,1']);
});
test('places go down the page, evenly at the top', () => {
  assert.equal(R.height(1, 10, 900), 0);
  assert.ok(Math.abs(R.height(3, 10, 900) - 2 * R.height(2, 10, 900)) < 1e-9);
  assert.equal(R.height(900, 10, 900), 1);
  for (let rank = 1; rank < 900; rank++) assert.ok(R.height(rank + 1, 10, 900) > R.height(rank, 10, 900));
});
