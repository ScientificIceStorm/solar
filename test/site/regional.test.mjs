import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {solarStats: {}, solarScouting: {}};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/regional.js', import.meta.url), 'utf8'), page);
const {tally, above, rate} = page.solarRegional, places = {A: 'Ohio', B: 'Ohio', C: 'Texas', D: 'Texas', E: 'Utah'};
const game = (red, blue, a, b, chance = null) => ({red: [...red], blue: [...blue], scores: [a, b], chance});

test('only matches with a region on one side count for it', () => {
  const rows = tally([game('AB', 'CD', 50, 40, .6), game('AC', 'BD', 90, 10, .9), game('AE', 'CD', 20, 20, .5), game('AC', 'BE', 10, 30, .7)], (number) => places[number]);
  const seen = (name) => { const {games, wins, losses, ties} = rows.get(name); return [games, wins, losses, ties]; };
  assert.deepEqual(seen('Ohio'), [2, 1, 0, 1]);
  assert.deepEqual(seen('Texas'), [3, 0, 2, 1]);
  assert.deepEqual(seen('Utah'), [2, 1, 0, 1]);
  assert.ok(Math.abs(above(rows.get('Ohio')) - .4) < 1e-9);
  assert.equal(rate(rows.get('Ohio')), .75);
  assert.equal(rows.get('Texas').against.get('Ohio').games, 2);
  assert.equal(rows.get('Texas').against.get('Utah').losses, 1);
});
test('two regions meet only when each is on its own side', () => {
  const rows = tally([game('AC', 'DE', 9, 5)], (number) => places[number]);
  assert.equal(rows.get('Ohio').against.get('Utah').wins, 1);
  assert.equal(rows.get('Ohio').against.get('Texas'), undefined);
});
test('a team from nowhere known leaves the match out, and no prediction leaves the comparison out', () => {
  const rows = tally([game('AB', 'CX', 5, 9, .5), game('AB', 'CD', 9, 5)], (number) => places[number] || '');
  assert.equal(rows.get('Ohio').games, 1);
  assert.equal(above(rows.get('Ohio')), null);
});
