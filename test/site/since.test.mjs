import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {console};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/since.js', import.meta.url), 'utf8'), page);
const {visit, changes, joined} = page.solarSince, plain = (value) => JSON.parse(JSON.stringify(value)), HOUR = 36e5;
const team = (r, w, l, s = 0) => ({r, w, l, t: 0, s});

test('the first visit has nothing to compare, and a reload keeps the same news', () => {
  const first = visit(null, {a: 1}, 0);
  assert.equal(first.base, null);
  const next = visit(first, {a: 2}, 10 * HOUR);
  assert.deepEqual(plain([next.base, next.from]), [{a: 1}, 0]);
  const reload = visit(next, {a: 3}, 11 * HOUR);
  assert.deepEqual(plain([reload.base, reload.from]), [{a: 1}, 0]);
  const later = visit(reload, {a: 4}, 20 * HOUR);
  assert.deepEqual(plain([later.base, later.from]), [{a: 3}, 11 * HOUR]);
});
test('only teams with something new are listed, new matches first', () => {
  const rows = changes({teams: {A: team(40, 5, 1), B: team(9, 3, 3), C: team(7, 1, 1, 90), D: team(3, 4, 0), F: team(8, 4, 2)}}, {teams: {A: team(12, 5, 1), B: team(20, 6, 4), C: team(7, 1, 1, 120), D: team(2, 4, 0), E: team(1, 1, 0), F: team(8, 3, 2)}});
  assert.deepEqual(plain(rows.map((row) => [row.number, row.wins, row.losses, row.moved, row.skills])), [['C', 0, 0, 0, 30], ['B', 3, 1, -11, 0], ['A', 0, 0, 28, 0]]);
});
test('who signed up is told only for the same event', () => {
  assert.deepEqual(plain(joined({next: {sku: 'X', teams: ['1A', '2B']}}, {next: {sku: 'X', teams: ['2B', '3C']}})), {came: ['3C'], left: ['1A']});
  assert.deepEqual(plain(joined({next: {sku: 'X', teams: ['1A']}}, {next: {sku: 'Y', teams: ['3C']}})), {came: [], left: []});
});
