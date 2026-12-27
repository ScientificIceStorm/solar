import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const kept = new Map(), page = {solarScouting: {}, localStorage: {getItem: (key) => kept.get(key) ?? null}};
page.globalThis = page;
vm.createContext(page);
for (const name of ['stats.js', 'whowins.js']) vm.runInContext(readFileSync(new URL('../../site/' + name, import.meta.url), 'utf8'), page);
const W = page.solarWhoWins, plain = (value) => JSON.parse(JSON.stringify(value));
function season(rows) {
  const list = rows.map(([at, red, blue, scores, chance]) => ({at, red, blue, scores, chance})), byTeam = new Map();
  for (const game of list) for (const team of [...game.red, ...game.blue]) byTeam.set(team, [...byTeam.get(team) || [], game]);
  return {list, byTeam};
}

test('only matches played before count', () => {
  const found = season([[1, ['A', 'B'], ['C', 'D'], [50, 20], .5], [3, ['A', 'C'], ['B', 'D'], [10, 40], .6], [2, ['C', 'B'], ['A', 'D'], [30, 30], .4], [4, ['A', 'D'], ['B', 'C'], [99, 0], .7]]);
  assert.deepEqual(plain(W.before(found, 'A', found.list[1])), {number: 'A', matches: 2, wins: 1, losses: 0, ties: 1, average: 40, against: 25, last: ['W', 'T']});
  assert.equal(W.before(found, 'A', found.list[0]).matches, 0);
});
test('a question has a winner, a prediction, and teams with enough matches', () => {
  const rows = Array.from({length: 12}, (_, at) => [at + 1, ['A', 'B'], ['C', 'D'], [50 + at, 20], .9]);
  rows.push([20, ['A', 'B'], ['C', 'D'], [30, 30], .55], [21, ['A', 'B'], ['C', 'D'], [30, 31], .55], [22, ['A', 'E'], ['C', 'D'], [30, 31], .55], [23, ['A', 'B'], ['C', 'D'], [30, 31], null]);
  const found = season(rows);
  let seed = 3;
  const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let at = 0; at < 30; at++) assert.equal(W.draw(found, true, random).game.at, 21);
  for (let at = 0; at < 30; at++) assert.ok([7, 8, 9, 10, 11, 12, 21].includes(W.draw(found, false, random).game.at));
  assert.equal(W.draw(season([]), false), null);
});
test('you and Solar are counted on the same matches', () => {
  let record = W.load('vex:close');
  const upset = {scores: [10, 60], chance: .8}, usual = {scores: [70, 60], chance: .8};
  record = W.note(record, upset, 'blue');
  record = W.note(record, usual, 'red');
  record = W.note(record, usual, 'blue');
  assert.deepEqual(plain(record), {asked: 3, you: 2, solar: 2, run: 0, best: 2});
  kept.set('solar-calls:x', '{"asked":2,"you":9,"solar":-1}');
  assert.deepEqual(plain(W.load('x')), {asked: 2, you: 2, solar: 0, run: 0, best: 0});
});
