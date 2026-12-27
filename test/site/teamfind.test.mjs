import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const page = {console, isFtc: (season) => season === 'ftc', isVex: (season) => season === 'vex', solarScouting: {whole: String}, solarStats: {},
  solarResearch: {STATS: {wins: ['Win rate', '', ({row}) => row.wins ?? null, String], adds: ['Points it adds', '', ({extra}) => extra?.adds, String], defense: ['Points allowed', '', ({row}) => row.against, String, true]}}};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/teamfind.js', import.meta.url), 'utf8'), page);
const F = page.solarTeamFind, team = (number, rank, wins, adds, against = 50) => ({number, row: {teamNumber: number, rank, wins, against, skill: {matches: 20}}, extra: adds === null ? undefined : {adds}});
const teams = [team('1A', 1, .8, 60), team('2B', 2, .596, 40.04), team('3C', 3, .4, 55), team('4D', 4, null, null)];

test('rules go into the address and come back', () => {
  const rules = [{key: 'wins', side: 'min', value: 60}, {key: 'adds', side: 'max', value: -4.5}, {key: 'rank', side: 'max', value: null}];
  assert.equal(F.pack(rules), 'wins~min~60_adds~max~-4.5');
  assert.deepEqual(JSON.parse(JSON.stringify(F.unpack('wins~min~60_adds~max~-4.5_bad~min~1_wins~over~2_wins~min~_constructor~min~3'))), rules.slice(0, 2));
  assert.equal(F.unpack(undefined).length, 0);
});
test('a team passes as its number is written, and one without the number does not', () => {
  const names = (rules) => Array.from(F.find(teams, rules, 'vex'), (row) => row.number).join();
  assert.equal(names([{key: 'wins', side: 'min', value: 60}]), '1A,2B');
  assert.equal(names([{key: 'adds', side: 'max', value: 40}]), '2B');
  assert.equal(names([{key: 'wins', side: 'max', value: 60}, {key: 'adds', side: 'min', value: 50}]), '3C');
  assert.equal(names([{key: 'wins', side: 'min', value: null}]), '1A,2B,3C,4D');
});
test('ideas take their limits from the season', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(F.idea([['adds', 'min', .5], ['wins', 'max', 1]], teams, 'vex'))), [{key: 'adds', side: 'min', value: 55}, {key: 'wins', side: 'max', value: 80}]);
});
