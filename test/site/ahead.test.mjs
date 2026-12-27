import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {solarScouting: {}, solarLists: {levelOf: (event) => event.kind}};
page.globalThis = page;
vm.createContext(page);
for (const file of ['stats.js', 'ahead.js']) vm.runInContext(readFileSync(new URL('../../site/' + file, import.meta.url), 'utf8'), page);
const A = page.solarAhead, event = (sku, start, end = start, kind = 'Tournament', name = sku) => ({sku, name, kind, start: start + 'T05:00:00.000Z', end: end + 'T05:00:00.000Z'});
const calendar = [event('A', '2027-01-09'), event('B', '2027-01-03', '2027-01-05', 'Signature'), event('C', '2027-01-06', '2027-01-06', 'Tournament', 'CANCELLED: C'), event('D', '2026-10-01', '2027-03-01', 'League'), event('E', '2027-01-22')];

test('a week holds every event on in it, the big ones first', () => {
  assert.deepEqual(Array.from(A.during(calendar, '2027-01-04'), (row) => row.sku), ['B', 'A']);
  assert.deepEqual(Array.from(A.during(calendar, '2026-12-28'), (row) => row.sku), ['B']);
  assert.deepEqual(Array.from(A.weeks(calendar, '2026-12-28')), ['2026-12-28', '2027-01-04', '2027-01-18']);
});
test('the field is its ten best teams, and every team lists where it goes', () => {
  const board = new Map(Array.from({length: 14}, (_, at) => [String(at), {score: 100 - at, rank: at + 1}])), numbers = [...board.keys()];
  assert.equal(A.strength(numbers, board), 95.5);
  assert.equal(A.strength(numbers.slice(0, 5), board), null);
  const teams = A.going([{event: 'x', numbers: ['3', '1', 'new']}, {event: 'y', numbers: ['1']}, {event: 'z', numbers: null}], board);
  assert.deepEqual(Array.from(teams, (team) => team.number + ':' + Array.from(team.events).join('')), ['1:xy', '3:x']);
});
