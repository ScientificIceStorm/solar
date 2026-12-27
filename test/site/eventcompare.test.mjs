import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const page = {console, URL, URLSearchParams, localStorage: {getItem: () => null, setItem() {}}, solarScouting: {}};
page.globalThis = page;
vm.createContext(page);
for (const file of ['stats.js', 'eventcompare.js']) vm.runInContext(readFileSync(new URL('../../site/' + file, import.meta.url), 'utf8'), page);
const {found, field, shared} = page.solarEventCompare, day = (days) => new Date(Date.now() + days * 864e5).toISOString();
const event = (sku, name, days, city = 'Orlando', region = 'Florida') => ({sku, name, start: day(days), end: day(days), location: {city, region, country: 'United States'}});

test('events are found by name, city or state, the coming ones first', () => {
  const calendar = [event('A', 'Sunshine Showdown', -40), event('B', 'Sunshine Showdown', 20), event('C', 'Québec Open', 5, 'Québec', 'Quebec'), event('D', 'CANCELLED: Sunshine Cup', 3)];
  const skus = (text, taken) => Array.from(found(calendar, text, taken), (one) => one.sku);
  assert.deepEqual(skus('sunshine'), ['B', 'A']);
  assert.deepEqual(skus('show florida', ['B']), ['A']);
  assert.deepEqual([skus('quebec'), skus('a'), skus('')], [['C'], [], []]);
});
test('a field in numbers', () => {
  const board = new Map(Array.from({length: 12}, (_, at) => [String(at + 1), {teamNumber: String(at + 1), rank: (at + 1) * 20, score: 90 - at, combinedScore: at * 10}]));
  const row = field([...board.keys(), 'NEW'], board);
  assert.deepEqual([row.teams, row.top, row.median, row.skills, row.strength], [13, 5, 130, 110, 85.5]);
  assert.deepEqual(Array.from(row.best, (team) => team.number), ['1', '2', '3']);
  assert.deepEqual([field([], board).strength, field([], board).median], [null, null]);
});
test('teams going to more than one', () => {
  const board = new Map([['1A', {rank: 9}], ['2B', {rank: 3}], ['3C', {rank: 1}]]);
  assert.deepEqual(Array.from(shared([['1A', '2B', '2B'], ['1A', '2B', '3C'], ['1A']], board), (row) => row.number + row.events.length), ['1A3', '2B2']);
  assert.equal(shared([['1A'], undefined], board).length, 0);
});
