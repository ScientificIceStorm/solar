import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const store = new Map(), mean = (list) => list.reduce((sum, value) => sum + value, 0) / list.length;
const page = {localStorage: {getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value)}, solarStats: {mean, deviation: () => 1}, solarScouting: {}};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/practice.js', import.meta.url), 'utf8'), page);
const L = page.solarPractice, plain = (value) => JSON.parse(JSON.stringify(value)), run = (score, at = 1) => ({at, auto: false, score, who: ''});

test('runs come back as they were, and odd ones are left out', () => {
  L.save('vex', [{at: 5, auto: true, score: 90, who: ' Ana  B '}, {at: 'x', score: 5}, {at: 1, score: -2}, {at: 1, score: 5000}, null]);
  assert.deepEqual(plain(L.load('vex')), [{at: 5, auto: true, score: 90, who: 'Ana B'}]);
  store.set('solar-practice:ftc', '{');
  assert.deepEqual(plain(L.load('ftc')), []);
});
test('the last ten are compared with the ten before', () => {
  const all = L.sums([...Array.from({length: 10}, () => run(50)), ...Array.from({length: 10}, () => run(70))]);
  assert.deepEqual([all.runs, all.best, all.average, all.last, all.change], [20, 70, 60, 70, 20]);
  assert.equal(L.sums([run(50), run(60)]).change, null);
  assert.deepEqual([L.sums([]).best, L.sums([]).average], [null, null]);
});
test('the line follows the last five runs', () => {
  assert.deepEqual(plain(L.smooth([10, 20, 30, 40, 50, 60].map((score) => run(score)))), [10, 15, 20, 25, 30, 40]);
});
