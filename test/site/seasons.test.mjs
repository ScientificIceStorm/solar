import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const page = {console, solarScouting: {}};
page.globalThis = page;
vm.createContext(page);
for (const file of ['stats.js', 'seasons.js']) vm.runInContext(readFileSync(new URL('../../site/' + file, import.meta.url), 'utf8'), page);
const Y = page.solarSeasons, board = (rows) => new Map(rows.map(([number, rank, matches = 20]) => [number, {teamNumber: number, rank, skill: {matches}}]));

test('teams of both seasons and the places they won', () => {
  const rows = Y.pairs(board([['1A', 5], ['2B', 40], ['3C', 9, 2], ['4D', 1]]), board([['1A', 60], ['2B', 3], ['3C', 8], ['9Z', 90, 1]]));
  assert.deepEqual(Array.from(rows, (row) => [row.number, row.now?.rank ?? null, row.then.rank, row.change]), [['1A', 5, 60, 55], ['2B', 40, 3, -37], ['3C', null, 8, null]]);
  const found = Y.bands(rows);
  assert.deepEqual(Array.from(found, (row) => [row.from, row.teams, row.still, row.middle, row.top]), [[1, 2, 1, 40, 1], [51, 1, 1, 5, 1]]);
});
test('seasons are named by their years', () => {
  assert.equal(Y.shortSeason('VEX V5 Robotics Competition 2025-2026: Push Back'), '2025–26');
  assert.equal(Y.gameOf('VEX V5 Robotics Competition 2024-2025: High Stakes'), '2024–25 High Stakes');
});
