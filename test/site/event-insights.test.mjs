import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {console};
page.globalThis = page;
vm.createContext(page);
for (const name of ['stats.js', 'plots.js', 'scouting.js', 'explore.js']) vm.runInContext(readFileSync(new URL('../../site/' + name, import.meta.url), 'utf8'), page);
const C = page.solarScouting, X = page.solarExplore, near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' is not ' + b);

const team = (number) => ({id: number, number: String(number)});
const game = (matchNumber, red, redScore, blueScore, blue) => ({match: {round: 'qualification', matchNumber, started: new Date(Date.UTC(2026, 9, 3, 9, matchNumber)).toISOString()}, red: {teams: red.map(team), score: redScore}, blue: {teams: blue.map(team), score: blueScore}});

test('schedule luck adds what partners bring and takes off what opponents bring', () => {
  // Twelve teams worth 0, 10, … 110 points: 55 is usual.
  const standings = Array.from({length: 12}, (_, index) => ({team: team(index), opr: index * 10})), games = [];
  for (let at = 0; at < 3; at++) games.push(game(at, [0, 11], 1, 1, [1, 2]));
  const rows = C.scheduleLuck(games, standings), zero = rows.find((row) => row.number === '0');
  near(zero.partners, 55);
  near(zero.opponents, (10 - 55) + (20 - 55));
  near(zero.luck, 55 + 80);
  assert.equal(rows[0].number, '0');
});
test('growth compares halves and takes off what the event gained', () => {
  const games = [];
  for (let at = 0; at < 6; at++) games.push(game(at, [1, 2], at < 3 ? 50 : 90, at < 3 ? 50 : 70, [3, 4]));
  const {drift, rows} = C.growth(games);
  near(drift, 30);
  near(rows.find((row) => row.number === '1').gain, 10);
  near(rows.find((row) => row.number === '3').gain, -10);
});
test('minutes behind schedule, in the order played', () => {
  const row = (id, scheduled, started) => ({id, scheduled: '2026-10-03T09:' + scheduled + ':00Z', ...(started && {started: '2026-10-03T09:' + started + ':00Z'})});
  const rows = C.lateness([row(2, '10', '14'), row(1, '05', '04'), row(3, '15')]);
  assert.deepEqual(JSON.parse(JSON.stringify(rows.map((entry) => [entry.match.id, entry.late]))), [[1, -1], [2, 4]]);
});
test('the pattern line and its strength', () => {
  const line = X.fit([{x: 1, y: 3}, {x: 2, y: 5}, {x: 3, y: 7}]);
  near(line.slope, 2); near(line.at(10), 21); near(line.r, 1);
  assert.equal(X.fit([{x: 1, y: 1}, {x: 1, y: 2}]), null);
});
test('teams like one team are the ones with the closest numbers', () => {
  const board = new Map(), teams = new Map();
  for (let at = 0; at < 40; at++) { board.set('T' + at, {rank: at + 1, averagePoints: at, averageConceded: 50, skill: {matches: 10, wins: at / 5, draws: 0}}); teams.set('T' + at, {adds: at, spread: 5 + at / 10}); }
  assert.deepEqual([...X.alike('T20', board, teams, 2).map((row) => row.number)].sort(), ['T19', 'T21']);
});
test('matches worth seeing are strong and open, and still to come', () => {
  const board = new Map([['A', 90], ['B', 88], ['C', 86], ['D', 84], ['E', 40], ['F', 42]].map(([number, score]) => [number, {score}])), now = Date.parse('2026-12-28T12:00:00Z');
  const match = (id, red, blue, redChance, more = {}) => ({id, round: 'qualification', redChance, scheduled: '2026-12-28T14:00:00Z', alliances: [['red', red], ['blue', blue]].map(([color, teams]) => ({color, teams: teams.map((number) => ({number}))})), ...more});
  const rows = C.worthSeeing([match(1, ['A', 'B'], ['E', 'F'], .95), match(2, ['A', 'D'], ['B', 'C'], .5), match(3, ['A', 'B'], ['C', 'D'], .9), match(4, ['A', 'C'], ['B', 'D'], .55, {completed: true}), match(5, ['A', 'C'], ['B', 'D'], .5, {scheduled: '2026-12-27T14:00:00Z'}), match(6, ['E', 'F'], ['C', 'X'], .5), match(7, ['E', 'F'], ['C', 'D'], .3)], board, 8, now);
  assert.deepEqual(Array.from(rows, (row) => row.match.id), [2, 7]);
  assert.equal(C.worthSeeing([], board).length, 0);
});
