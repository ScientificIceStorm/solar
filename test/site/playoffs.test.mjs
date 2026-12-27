import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const order = (size) => { let list = [1]; while (list.length < size) { const next = list.length * 2 + 1; list = list.flatMap((seed) => [seed, next - seed]); } return list; };
const page = {solarStats: {}, solarScouting: {}, solarMatchday: {bracketOrder: order}};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/playoffs.js', import.meta.url), 'utf8'), page);
const P = page.solarPlayoffs, plain = (value) => JSON.parse(JSON.stringify(value));
const game = (name, red, blue, first) => ({sku: 'A', division: 1, playoff: true, name, red: [red + 'A', red + 'B'], blue: [blue + 'A', blue + 'B'], scores: first === 'tie' ? [5, 5] : first ? [9, 1] : [1, 9]});

test('an eight-alliance bracket gives every alliance its number', () => {
  const [one] = P.brackets([game('Final #1-1', 'one', 'six', false), game('QF #1-1', 'one', 'eight', true), game('QF #2-1', 'four', 'five', false), game('QF #3-1', 'two', 'seven', true), game('QF #4-1', 'three', 'six', false), game('SF #1-1', 'one', 'five', true), game('SF #2-1', 'two', 'six', false)]);
  assert.equal(one.count, 8);
  assert.deepEqual(plain(one.sides.filter((side) => side.reached === 2)).map((side) => [side.seed, side.won]).sort(), [[1, false], [6, true]]);
  assert.deepEqual(plain(one.pairs).map((pair) => [...pair.seeds, pair.won]).sort(), [[1, 8, 1], [2, 7, 1], [3, 6, 0], [4, 5, 0]]);
});
test('alliances that skip the first round are the best numbers', () => {
  const [one] = P.brackets([game('QF #2-1', 'four', 'five', true), game('QF #3-1', 'two', 'seven', true), game('QF #4-1', 'three', 'six', true), game('SF #1-1', 'one', 'four', true), game('SF #2-1', 'two', 'three', true), game('Final #1-1', 'one', 'two', true)]);
  assert.deepEqual([one.count, one.sides.find((side) => side.won).seed, one.pairs.length], [7, 1, 3]);
});
test('double elimination with six alliances', () => {
  const [one] = P.brackets([game('Playoff #1', 'four', 'five', true), game('Playoff #2', 'three', 'six', true), game('Playoff #3', 'one', 'four', true), game('Playoff #4', 'two', 'three', true), game('Final #1-1', 'one', 'two', false), game('Final #1-2', 'one', 'two', false)]);
  assert.equal(one.sides.find((side) => side.won).seed, 2);
  const {events, rows} = P.byNumber([one, one], 6);
  assert.deepEqual([events, rows[1].won, rows[0].final, rows[5].final], [2, 2, 2, 0]);
});
test('what a qualifying record was worth', () => {
  const qual = (red, blue) => ({sku: 'A', division: 1, playoff: false, name: 'Q1', red, blue, scores: [9, 1]});
  const teams = 'abcdefgh'.split(''), quals = [qual(['a', 'b'], ['c', 'd']), qual(['e', 'f'], ['g', 'h']), qual(['a', 'c'], ['e', 'g'])];
  const final = {sku: 'A', division: 1, playoff: true, name: 'Final #1-1', red: ['a', 'e'], blue: ['b', 'f'], scores: [1, 9]};
  const all = P.runs([...quals, final]);
  assert.deepEqual(plain(all.map((run) => [run.wins, run.losses, run.in, run.won])), [[2, 0, true, false], [1, 0, true, true], [1, 1, false, false], [0, 1, false, false], [1, 1, true, false], [1, 0, true, true], [0, 2, false, false], [0, 1, false, false]]);
  assert.equal(teams.length, all[0].field);
  assert.equal(P.runs(quals).length, 0);
  assert.deepEqual(plain(P.byRecord(Array.from({length: 6}, (_, at) => ({wins: 5, losses: 1, ties: 0, played: 6, field: 30, in: at > 0, final: at > 3, won: at > 4})), 6, 'm')), [{wins: 5, losses: 1, teams: 6, in: 5, final: 2, won: 1}]);
});
test('unfinished and odd brackets are left out', () => {
  assert.equal(P.brackets([game('SF #1-1', 'one', 'four', true), game('SF #2-1', 'two', 'three', true)]).length, 0);
  assert.equal(P.brackets([game('SF #2-1', 'two', 'three', true), game('Final #1-1', 'two', 'nine', true)]).length, 0);
  assert.equal(P.brackets([game('Final #1-1', 'one', 'two', 'tie')]).length, 0);
});
