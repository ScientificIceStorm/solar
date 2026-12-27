import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {solarStats: {}, solarScouting: {}};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/study.js', import.meta.url), 'utf8'), page);

test('the newest matches with a video come first, and no more than asked for', () => {
  const games = [{at: 1, id: 'a'}, {at: 5, id: 'b'}, {at: 3, id: 'c'}, {at: 4, id: 'd'}, {at: null, id: 'e'}];
  const found = page.solarStudy.filmed(games, (game) => ({id: game.id, replay: game.id === 'b' ? undefined : 'x'}), 2);
  assert.deepEqual(Array.from(found, ({game}) => game.id), ['d', 'c']);
  assert.equal(games[0].id, 'a');
});
