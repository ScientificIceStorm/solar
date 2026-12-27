import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const kept = new Map(), page = {localStorage: {getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value)}};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/batteries.js', import.meta.url), 'utf8'), page);
const B = page.solarBatteries, own = (name, state, since = 0, uses = 0) => ({name, state, since, uses});

test('a battery going in pushes the one before it out', () => {
  const list = B.move([own('1', 'robot', 5, 1), own('2', 'ready'), own('3', 'charging', 7)], 1, 'robot', 100);
  assert.deepEqual(Array.from(list, (item) => [item.state, item.since, item.uses]), [['empty', 100, 1], ['robot', 100, 1], ['charging', 7, 0]]);
  // Pressing the same thing again changes nothing.
  assert.equal(B.move(list, 1, 'robot', 200), list);
});
test('the next one is charged, used least and waiting longest', () => {
  assert.equal(B.next([own('1', 'ready', 5, 2), own('2', 'ready', 9, 1), own('3', 'ready', 8, 1), own('4', 'charging', 1)]).name, '3');
  assert.equal(B.next([own('1', 'empty'), own('2', 'charging', 9), own('3', 'charging', 4)]).name, '3');
  assert.equal(B.next([own('1', 'empty'), own('2', 'robot')]), null);
});
test('odd saved batteries are left out, and an empty list stays empty', () => {
  kept.set('solar-batteries:vex', JSON.stringify([own('A', 'ready', 'x', -4), own('', 'ready'), own('B', 'toString'), null, own('C', 'charging', 3, 2)]));
  assert.deepEqual(JSON.parse(JSON.stringify(B.load('vex'))), [own('A', 'ready'), own('C', 'charging', 3, 2)]);
  kept.set('solar-batteries:ftc', '[]');
  assert.equal(B.load('ftc').length, 0);
  assert.equal(B.load('recf').length, 4);
});
test('times in words', () => assert.deepEqual([0, 59, 60, 125, 1500, 3000].map((minutes) => B.long(minutes * 6e4)), ['just now', '59 min', '1 h', '2 h 5 min', '1 day', '2 days']));
