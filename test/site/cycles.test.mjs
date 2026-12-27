import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const kept = {};
const page = {localStorage: {getItem: (key) => kept[key] ?? null, setItem: (key, value) => { kept[key] = value; }}, solarScouting: {}};
page.globalThis = page;
vm.createContext(page);
for (const file of ['stats.js', 'cycles.js']) vm.runInContext(readFileSync(new URL('../../site/' + file, import.meta.url), 'utf8'), page);
const R = page.solarCycles;

test('how many trips fit, and whether the driver sped up', () => {
  const all = R.sums([12, 11, 10, 10, 9, 8], 105);
  assert.equal(all.average, 10);
  assert.equal(all.fit, 10);
  assert.equal(all.best, 8);
  assert.equal(all.change, -2);
  assert.equal(R.sums([10.5], 105).fit, 10);
  assert.equal(R.sums([10], 105).spread, null);
  assert.equal(R.sums([], 105).average, null);
});
test('times are easy to read', () => assert.deepEqual([R.secs(9.04), R.secs(61.5), R.secs(120), R.secs(null)], ['9.0 s', '1:01.5', '2:00.0', '—']));
test('a broken list never breaks the page', () => {
  kept['solar-cycles:vex'] = JSON.stringify([null, {at: 1, laps: [5, -1, 'x', 9000]}, {at: 2, laps: []}, {at: 'no', laps: [1]}]);
  assert.deepEqual(JSON.parse(JSON.stringify(R.load('vex'))), [{at: 1, what: '', who: '', laps: [5]}]);
  kept['solar-cycles:vex'] = 'nonsense';
  assert.equal(R.load('vex').length, 0);
});
