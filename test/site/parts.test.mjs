import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {console, isRecf: () => false, isFtc: (season) => season === 702026};
page.globalThis = page;
vm.createContext(page);
for (const name of ['stats.js', 'plots.js', 'parts.js']) vm.runInContext(readFileSync(new URL('../../site/' + name, import.meta.url), 'utf8'), page);
const P = page.solarParts, plain = (value) => JSON.parse(JSON.stringify(value)), near = (a, b, gap = 1e-6) => assert.ok(Math.abs(a - b) < gap, a + ' is not ' + b);
const teams = (...numbers) => numbers.map((number) => ({id: number, number: String(number)}));

test('VEX parts add up to the official score or are left out', () => {
  const match = {id: 7, completed: true, alliances: [{color: 'red', score: 130, teams: teams(1, 2)}, {color: 'blue', score: 65, teams: teams(3, 4)}]};
  assert.deepEqual(plain(P.of(match, 204, {7: [null, null, 1, 12, 5, 4, 0, 0]})), {red: {pins: 110, park: 8, bonus: 12, parked: 1}, blue: {pins: 65, park: 0, bonus: 0, parked: 0}});
  assert.equal(P.of(match, 204, {7: [null, null, 1, 12, 5, 4, 1, 0]}), null, '57 points cannot be pins');
  assert.equal(P.of(match, 204, {7: [null, null, null, 12, 5, 4, 0, 0]}), null);
  assert.equal(P.of(match, 204, undefined), null);
});
test('FTC parts come from the posted details and add up', () => {
  const side = (color, numbers) => ({color, score: 173, teams: teams(...numbers), parts: {auto: 31, driver: 142, penalty: 0}, detail: [[1, 20, 6, 6, 132, 0, 0, 0, 0], [[1, 1, 1], [1, 0, 1]]]});
  const match = {id: 1, completed: true, alliances: [side('red', [1, 2]), side('blue', [3, 4])]}, {red} = P.of(match, 702026);
  assert.deepEqual([red.leave, red.autoHive, red.hive, red.park, red.tips], [11, 20, 132, 10, 6]);
  const rows = plain(P.ftcRows(match));
  assert.equal(rows.reduce((sum, row) => sum + row.sides[0].points, 0), 173);
  assert.equal(rows.find((row) => row.name === 'Parked').sides[0].count, 2);
  assert.deepEqual(plain(P.robotShares([[['1', '2'], red.robots], [['1', '3'], [[0, 0, 1], [1, 1, 1]]]]).get('1')), {left: .5, autoPark: .5, parked: 1});
});
test('what a team adds is found from alliances, and little evidence stays near the usual', () => {
  const worth = [40, 10, 20, 30, 25, 5], rows = [];
  for (let a = 0; a < 6; a++) for (let b = a + 1; b < 6; b++) for (let again = 0; again < 40; again++) rows.push({teams: [String(a), String(b)], value: worth[a] + worth[b]});
  const found = P.shares(rows);
  worth.forEach((value, index) => near(found.get(String(index)), value, .2));
  const thin = P.shares([{teams: ['x', 'y'], value: 100}, {teams: ['z', 'w'], value: 0}]);
  assert.ok(thin.get('x') < 50 && thin.get('x') > 25);
});
