import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/wall.js', import.meta.url), 'utf8'), page);
const {pickVideo, fill} = page.solarWall;

test('a running stream comes first, then the newest video that plays here', () => {
  const a = {id: 'a'}, b = {id: 'b', on: true}, c = {id: 'c'};
  assert.equal(pickVideo([a, b, c]), b);
  assert.equal(pickVideo([a, c], new Set(['c'])), a);
  assert.equal(pickVideo([a, c], new Set(['a', 'c'])), c);
  assert.equal(pickVideo([{}]), null);
});
test('screens keep what was asked for and are filled up with what is on', () => {
  const events = ['X', 'Y', 'Z', 'W'].map((sku) => ({sku}));
  assert.deepEqual(Array.from(fill(['Z', 'gone', 'Z'], events, 3)), ['Z', 'X', 'Y']);
  assert.deepEqual(Array.from(fill([], events, 2)), ['X', 'Y']);
});
