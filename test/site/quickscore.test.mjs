import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const kept = new Map(), page = {solarScouting: {}, solarStats: {}, localStorage: {getItem: (key) => kept.get(key) ?? null}};
page.globalThis = page;
vm.createContext(page);
for (const name of ['scoring.js', 'quickscore.js']) vm.runInContext(readFileSync(new URL('../../site/' + name, import.meta.url), 'utf8'), page);
const Q = page.solarQuickScore, plain = (value) => JSON.parse(JSON.stringify(value));
// The same numbers every time.
const dice = (seed) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

for (const league of ['vex', 'recf', 'ftc']) test(league + ': the lines add up to the score, and close fields are close', () => {
  const random = dice(7);
  let close = 0;
  for (let at = 0; at < 200; at++) {
    const field = Q.round(league, 'lead', random), {red, blue} = Q.GAMES[league].totals(field), rows = Q.GAMES[league].rows(field);
    assert.equal(rows.reduce((sum, row) => sum + row[2], 0), red);
    assert.equal(rows.reduce((sum, row) => sum + row[3], 0), blue);
    close += Math.abs(red - blue) <= 30;
    assert.ok(Q.right(league, 'score', field, {red, blue}) && !Q.right(league, 'score', field, {red: red + 1, blue}));
    assert.equal(['red', 'tie', 'blue'].filter((side) => Q.right(league, 'lead', field, side)).length, 1);
  }
  assert.ok(close > 195, close + ' close');
});
test('runs, best runs and times', () => {
  let record = Q.load('vex', 'lead');
  for (const [good, seconds] of [[true, 4], [true, 6.04], [false, 2], [true, 900]]) record = Q.note(record, good, seconds);
  assert.deepEqual(plain(record), {asked: 4, right: 3, run: 1, best: 2, times: [4, 6]});
  kept.set('solar-quick:vex:lead', JSON.stringify({asked: 2, right: 9, run: -1, best: 'x', times: [1, 'a', -3]}));
  assert.deepEqual(plain(Q.load('vex', 'lead')), {asked: 2, right: 2, run: 0, best: 0, times: [1]});
});
