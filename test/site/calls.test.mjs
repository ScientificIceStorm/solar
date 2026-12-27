import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const page = {console, solarScouting: {}};
page.globalThis = page;
vm.createContext(page);
for (const file of ['stats.js', 'calls.js']) vm.runInContext(readFileSync(new URL('../../site/' + file, import.meta.url), 'utf8'), page);
const L = page.solarCalls;
const match = (id, red, blue, completed = true) => ({id, round: 'qualification', matchNumber: id, completed, alliances: [{color: 'red', score: red, teams: [{number: '1A'}]}, {color: 'blue', score: blue, teams: [{number: '2B'}]}]});

test('calls against the results, next to Solar', () => {
  const sum = L.settle({1: {said: 'red', solar: 'red'}, 2: {said: 'red', solar: 'blue'}, 3: {said: 'blue', solar: 'red'}, 4: {said: 'red', solar: null}, 5: {said: 'red', solar: 'red'}, 6: {said: 'red', solar: 'red'}},
    [match(1, 50, 20), match(2, 50, 20), match(3, 50, 20), match(4, 10, 20), match(5, 30, 30), match(6, 0, 0, false), match(7, 9, 1)]);
  assert.deepEqual([sum.asked, sum.you, sum.both, sum.yours, sum.solar, sum.apart, sum.won, sum.waiting, sum.rows.length], [4, 2, 3, 2, 2, 2, 1, 1, 5]);
});
test('only events around today', () => {
  const now = Date.parse('2026-12-28T15:00:00Z'), event = (sku, start, end, name = 'Open') => ({sku, name, start, end});
  const near = L.onNow([event('A', '2026-12-28T05:00:00Z', '2026-12-29T05:00:00Z'), event('B', '2026-12-29T05:00:00Z', '2026-12-29T05:00:00Z'), event('C', '2027-01-04T05:00:00Z', '2027-01-04T05:00:00Z'), event('D', '2026-12-20T05:00:00Z', '2026-12-20T05:00:00Z'), event('E', '2026-12-28T05:00:00Z', '2026-12-28T05:00:00Z', 'Cancelled Open')], now);
  assert.deepEqual(Array.from(near, (one) => one.sku), ['A', 'B']);
});
test('a match that has started cannot be called', () => {
  assert.equal(L.begun({completed: false, started: null, scheduled: '2026-01-01T00:00:00Z'}, Date.parse('2026-02-01T00:00:00Z')), false);
  assert.equal(L.begun({completed: false, started: '2026-01-01T00:00:00Z'}, Date.parse('2026-02-01T00:00:00Z')), true);
});
