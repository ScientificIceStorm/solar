import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const page = {console, performance, URL, TextEncoder, setTimeout, localStorage: {getItem: () => null, setItem() {}}, isVex: () => true, isFtc: () => false, isRecf: () => false, solarScouting: {}};
page.globalThis = page;
vm.createContext(page);
for (const file of ['stats.js', 'tools.js', 'matchday.js', 'playoffs.js', 'titlerace.js']) vm.runInContext(readFileSync(new URL('../../site/' + file, import.meta.url), 'utf8'), page);
const T = page.solarTitleRace, near = (value, wanted) => assert.ok(Math.abs(value - wanted) < 1e-9, value + ' is not ' + wanted);
const game = (name, red, blue, scores) => ({name, round: /^Final/.test(name) ? 'finals' : 'semifinals', matchNumber: Number(name.split('-')[1]) || 1, completed: Boolean(scores),
  alliances: [{color: 'red', score: scores?.[0] ?? 0, teams: red.split(' ').map((number) => ({number}))}, {color: 'blue', score: scores?.[1] ?? 0, teams: blue.split(' ').map((number) => ({number}))}]});
const titles = (matches, long = false) => { const race = T.read(matches); return Array.from(T.odds(race, () => .5, long), (row) => row.title); };

test('played matches count as they went, the rest by chance', () => {
  const semis = [game('SF #1-1', '1A 1B', '4A 4B', [10, 50]), game('SF #2-1', '2A 2B', '3A 3B')];
  assert.deepEqual(titles(semis), [0, .25, .25, .5]);
  assert.deepEqual(titles([semis[0], game('SF #2-1', '2A 2B', '3A 3B', [70, 20]), game('Final #1-1', '4A 4B', '2A 2B', [30, 20])]), [0, 0, 0, 1]);
  assert.equal(T.standing(T.read(semis), 1, .25), 'Plays SF 2');
  assert.equal(T.standing(T.read(semis), 0, 0), 'Out in the semifinals');
});
test('a best of three goes on after one win, and a tie is played again', () => {
  const semis = [game('SF #1-1', '1A 1B', '4A 4B', [50, 10]), game('SF #2-1', '2A 2B', '3A 3B', [50, 10])];
  assert.deepEqual(titles([...semis, game('Final #1-1', '1A 1B', '2A 2B', [40, 20])], true), [.75, .25, 0, 0]);
  assert.deepEqual(titles([...semis, game('Final #1-1', '1A 1B', '2A 2B', [40, 40])]), [.5, .5, 0, 0]);
});
test('a stand-in keeps the alliance, and a bracket with a gap is not guessed', () => {
  assert.equal(T.read([game('SF #1-1', '1A 1B', '4A 4B', [50, 10]), game('SF #2-1', '2A 2B', '3A 3B', [50, 10]), game('Final #1-1', '1A 9Z', '2A 2B')]).count, 4);
  assert.equal(T.read([game('QF #2-1', '4A 4B', '5A 5B', [50, 10])]), null);
  assert.equal(T.read([]), null);
});
test('double elimination: one loss is not the end', () => {
  const first = [game('Playoff #1', '1A 1B', '4A 4B', [10, 50]), game('Playoff #2', '2A 2B', '3A 3B')], race = T.read(first), rows = T.odds(race, () => .5, false);
  assert.equal(race.double, true);
  assert.ok(rows[0].title > 0 && rows[3].title > rows[0].title);
  near(rows.reduce((sum, row) => sum + row.title, 0), 1);
});
