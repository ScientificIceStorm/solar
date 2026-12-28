import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const kept = new Map(), page = {localStorage: {getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: (key) => kept.delete(key)}};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/judging.js', import.meta.url), 'utf8'), page);
const J = page.solarJudging, plain = (value) => JSON.parse(JSON.stringify(value));

test('the rubrics add up to what VEX and the RECF give points for', () => {
  assert.equal(J.tally('vex', {}).of, 64);
  assert.deepEqual(plain(J.tally('vex', {}).parts.map((part) => part.of)), [16, 12, 16, 12, 8]);
  assert.equal(J.tally('recf', {}).of, 55);
  for (const league of ['vex', 'recf']) {
    const list = J.criteria(league);
    assert.equal(new Set(list.map(({id}) => id)).size, list.length);
    for (const {id, levels} of list) assert.equal(levels.length, J.RULES[league].bands.length, id);
  }
});

test('the weakest parts come first, with what full points ask for', () => {
  const now = J.tally('vex', {find: 4, who: 1, plan: 3, data: 2});
  assert.deepEqual([now.total, now.done, now.all], [10, 4, 16]);
  assert.deepEqual(plain(now.next.map(({id}) => id)), ['who', 'data', 'plan']);
  assert.equal(now.next[0].better, 'Team number, and every entry is signed by whoever wrote it');
  // 4 and 5 points are the same, best level in the RECF's rubric.
  assert.deepEqual(plain(J.tally('recf', {goal: 4, ideas: 3}).next.map(({id}) => id)), ['ideas']);
});

test('what was kept is read back without anything that does not belong', () => {
  J.store('vex', {marks: {find: 3, who: 9, other: 2}, past: [[1, 40], ['x', 2]]});
  assert.deepEqual(plain(J.load('vex')), {marks: {find: 3}, past: [[1, 40]]});
  J.store('ftc', {marks: {think0: 1, think7: 1}, past: []});
  assert.deepEqual(plain(J.load('ftc').marks), {think0: 1});
  J.store('ftc', {marks: {}, past: []});
  assert.equal(kept.has('solar-judging:ftc'), false);
});
