import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {solarStats: {}, solarScouting: {}};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/chain.js', import.meta.url), 'utf8'), page);
function season(rows) {
  const list = rows.map(([red, blue, a, b]) => ({red: red.split(' '), blue: blue.split(' '), scores: [a, b]})), byTeam = new Map();
  for (const game of list) for (const team of [...game.red, ...game.blue]) byTeam.set(team, [...byTeam.get(team) || [], game]);
  return {list, byTeam};
}
test('the shortest row of wins, by the clearest of them', () => {
  const found = season([['A X', 'B Y', 50, 40], ['C Z', 'A W', 10, 90], ['B Q', 'D V', 30, 20], ['C U', 'D T', 5, 60], ['T S', 'C R', 9, 9], ['D P', 'B O', 20, 80], ['A N', 'B M', 90, 1]]);
  const names = (from, to) => page.solarChain.chain(found, from, to)?.map((step) => step.winner + '>' + step.loser).join(' ') ?? null;
  assert.equal(names('A', 'B'), 'A>B');
  assert.equal(page.solarChain.chain(found, 'A', 'B')[0].game.scores[0], 90);
  assert.equal(names('A', 'D'), 'A>B B>D');
  assert.equal(names('C', 'A'), null);
  assert.equal(names('A', 'A'), '');
  assert.equal(names('T', 'C'), 'T>C');
});
