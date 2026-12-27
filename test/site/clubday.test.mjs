import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {solarStats: {}, solarScouting: {}};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/clubday.js', import.meta.url), 'utf8'), page);
const minute = 6e4, row = (id, time, color, done = false) => ({match: {id}, time: time * minute, color, partners: [], rivals: [], chance: .5, done});

test('every match once, with the ones a club plays against itself or at the same time', () => {
  const list = page.solarClubDay.plan(new Map([['1A', [row(1, 0, 'red', true), row(2, 10, 'red'), row(4, 40, 'red')]], ['1B', [row(2, 10, 'blue'), row(3, 14, 'red'), row(5, 46, 'blue')]]]));
  assert.deepEqual(JSON.parse(JSON.stringify(list.map((entry) => [entry.match.id, entry.own.length, entry.meet, entry.clash]))), [[2, 2, true, true], [4, 1, false, false], [3, 1, false, true], [5, 1, false, false]]);
  assert.equal(page.solarClubDay.plan(new Map([['1A', [row(1, NaN, 'red'), row(2, NaN, 'red')]]])).filter((entry) => entry.clash).length, 0);
});
