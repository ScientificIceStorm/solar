import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {solarScouting: {}, solarStats: {}};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/grid.js', import.meta.url), 'utf8'), page);
const G = page.solarGrid, plain = (value) => JSON.parse(JSON.stringify(value));
const list = [
  {red: ['A', 'B'], blue: ['C', 'X'], scores: [50, 20]},
  {red: ['C', 'D'], blue: ['A', 'Y'], scores: [30, 30]},
  {red: ['A', 'X'], blue: ['C', 'B'], scores: [10, 90]},
  {red: ['X', 'Y'], blue: ['A', 'Z'], scores: [10, 90]},
];

test('against each other: both sides of the table agree', () => {
  const found = G.tally(list, ['A', 'B', 'C']);
  assert.deepEqual(plain(found.get('A|C')), {wins: 1, losses: 1, ties: 1});
  assert.deepEqual(plain(found.get('C|A')), {wins: 1, losses: 1, ties: 1});
  assert.deepEqual(plain(found.get('A|B')), {wins: 0, losses: 1, ties: 0});
  assert.deepEqual(plain(found.get('B|C')), {wins: 1, losses: 0, ties: 0});
  assert.equal(found.has('A|X'), false);
  assert.deepEqual(plain(G.whole(found, 'A', ['A', 'B', 'C'])), {wins: 1, losses: 2, ties: 1});
  assert.equal(G.share(found.get('A|C')), .5);
});
test('as partners: only matches on the same side', () => {
  const found = G.tally(list, ['A', 'B', 'C', 'D'], true);
  assert.deepEqual([...found.keys()].sort(), ['A|B', 'B|A', 'B|C', 'C|B', 'C|D', 'D|C']);
  assert.deepEqual(plain(found.get('C|D')), {wins: 0, losses: 0, ties: 1});
});
test('many wins weigh more than one', () => {
  const of = (wins, losses) => G.weight({wins, losses, ties: 0});
  assert.ok(of(1, 0) < of(2, 0) && of(2, 0) < of(6, 0) && of(6, 0) < 1);
  assert.equal(of(3, 3), 0);
  assert.equal(of(0, 2), of(2, 0));
});
