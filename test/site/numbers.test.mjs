import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {solarScouting: {}};
page.globalThis = page;
vm.createContext(page);
for (const file of ['stats.js', 'numbers.js']) vm.runInContext(readFileSync(new URL('../../site/' + file, import.meta.url), 'utf8'), page);
const {marks, ahead} = page.solarNumbers, teams = Array.from({length: 100}, (_, at) => ({value: at + 1}));

test('what the better half, quarter, tenth and hundredth reach', () => {
  const {half, quarter, tenth, hundredth} = marks(teams, (team) => team.value, false);
  assert.deepEqual([half, quarter, tenth, hundredth], [51, 76, 91, 100]);
  const low = marks(teams, (team) => team.value, true);
  assert.deepEqual([low.half, low.quarter, low.tenth, low.hundredth], [50, 25, 10, 1]);
  assert.equal(marks(teams.slice(0, 19), (team) => team.value, false), null);
});
test('the share of the others a team is ahead of', () => {
  const values = teams.map((team) => team.value);
  assert.equal(ahead(values, 100, false), 1);
  assert.equal(ahead(values, 1, false), 0);
  assert.equal(ahead(values, 1, true), 1);
  assert.equal(ahead([5, 5, 5], 5, false), .5);
});
