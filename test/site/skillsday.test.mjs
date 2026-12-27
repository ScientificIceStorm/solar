import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {solarStats: {}, solarScouting: {}};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/skillsday.js', import.meta.url), 'utf8'), page);
const {rowsOf, toPass} = page.solarSkillsDay, plain = (value) => JSON.parse(JSON.stringify(value));
const run = (number, type, score, rank, attempts = 1) => ({team: {number}, type, score, rank, attempts});

test('one row a team, in the order the event ranks them', () => {
  const rows = rowsOf([run('B', 'driver', 50, 2), run('A', 'driver', 60, 1, 3), run('A', 'programming', 40, 1, 2), run('B', 'programming', 30, 2), run('C', 'driver', 80, 3), {type: 'driver', score: 9}, run('D', 'other', 5, 1)]);
  assert.deepEqual(plain(rows.map((row) => [row.number, row.score, row.tries])), [['A', 100, 5], ['B', 80, 2], ['C', 80, 1]]);
});
test('what it takes to pass the teams above', () => {
  const rows = [['A', 100], ['B', 90], ['E', 90], ['C', 80], ['D', 70]].map(([number, score], at) => ({number, score, rank: at + 1}));
  assert.deepEqual(plain(toPass(rows, 'D').map((row) => [row.number, row.needs])), [['C', 11], ['B', 21], ['A', 31]]);
  assert.equal(toPass(rows, 'A').length, 0);
  assert.equal(toPass(rows, 'X').length, 0);
});
