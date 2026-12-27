import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {solarStats: {}, solarScouting: {}};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/eventflow.js', import.meta.url), 'utf8'), page);
const {parts} = page.solarEventFlow;

test('an event is cut into ten parts in match order, each division on its own', () => {
  // Written out of order: match 10 comes after match 9, not after match 1.
  const games = Array.from({length: 20}, (_, at) => ({sku: 'A', division: 1, name: 'Q' + (at + 1), scores: [at + 1, 0], chance: at < 10 ? .8 : .3})).reverse();
  const {events, rows} = parts([...games, {sku: 'A', division: 1, name: 'F 1-1', playoff: true, scores: [999, 0], chance: null}, {sku: 'A', division: 2, name: 'Q1', scores: [999, 0], chance: null}, {sku: 'B', division: 1, name: 'Q1', scores: [999, 0], chance: null}]);
  assert.equal(events, 1);
  assert.deepEqual(Array.from(rows, (row) => [row.matches, row.winning, row.favorites]), Array.from({length: 10}, (_, at) => [2, 4 * at + 3, at < 5 ? 2 : 0]));
});
test('ties and even matches have no favorite', () => {
  const {rows} = parts(Array.from({length: 20}, (_, at) => ({sku: 'A', division: 1, name: 'Q' + (at + 1), scores: at % 2 ? [5, 5] : [9, 1], chance: at % 4 ? .7 : .5})));
  assert.equal(rows.reduce((sum, row) => sum + row.decided, 0), 10);
  assert.equal(rows.reduce((sum, row) => sum + row.known, 0), 5);
});
