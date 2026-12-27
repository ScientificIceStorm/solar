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
test('how teams stand for the Excellence Award', () => {
  const standings = 'ABCDEFGHIJ'.split('').map((number, at) => ({team: {number}, rank: at + 1})), {excellence} = page.solarSkillsDay;
  const skills = [run('A', 'driver', 50, 2), run('A', 'programming', 10, 2), run('B', 'driver', 60, 1), run('B', 'programming', 40, 1), run('C', 'driver', 55, 3), run('D', 'driver', 5, 4), run('D', 'programming', 0, 4)];
  const rows = plain(excellence(standings, skills));
  assert.deepEqual(rows.slice(0, 2).map((row) => [row.number, row.matches, row.skills, row.auto, row.weakest]), [['B', 2, 1, 1, .2], ['A', 1, 2, 2, .2]].sort((a, b) => a[1] - b[1]));
  // No autonomous run, one worth nothing, and no run at all.
  for (const number of ['C', 'D', 'E']) assert.equal(rows.find((row) => row.number === number).weakest, null);
  assert.equal(excellence(standings.slice(0, 5), skills).length, 0);
  assert.equal(excellence(standings, []).length, 0);
});
