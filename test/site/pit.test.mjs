import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const store = new Map(), page = {localStorage: {getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value))}};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/pit.js', import.meta.url), 'utf8'), page);
const P = page.solarPit, plain = (value) => JSON.parse(JSON.stringify(value));

test('each league starts with its usual lists, nothing ticked', () => {
  for (const league of ['vex', 'recf', 'ftc']) for (const [list, items] of Object.entries(P.load(league))) assert.deepEqual(plain(items), plain(P.USUAL[league][list]).map((text) => ({text, done: false})));
});
test('own items and ticks come back, an emptied list stays empty, and odd data is left out', () => {
  P.save('vex', {match: [{text: 'Tape', done: true}], pack: [], inspect: 'x'});
  assert.deepEqual(plain(P.load('vex').match), [{text: 'Tape', done: true}]);
  assert.deepEqual(plain(P.load('vex').pack), []);
  assert.equal(P.load('vex').inspect.length, P.USUAL.vex.inspect.length);
  store.set('solar-checklist:ftc', JSON.stringify({match: [null, {text: '  '}, {text: 'A'.repeat(200), done: 'yes'}]}));
  assert.deepEqual(plain(P.load('ftc').match), [{text: 'A'.repeat(80), done: false}]);
  store.set('solar-checklist:recf', '{');
  assert.ok(P.load('recf').match.length);
});
