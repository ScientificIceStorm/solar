import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {solarStats: {}, URLSearchParams};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/bigscreen.js', import.meta.url), 'utf8'), page);
const match = (round, matchNumber, completed, more) => ({round, matchNumber, instance: 1, completed, alliances: [{teams: [{number: '1A'}]}], ...more}), names = (list) => [...list].map((one) => one.round[0] + one.matchNumber);

test('what is next follows the last scored match, and practice is left out', () => {
  const {left, done} = page.solarBigScreen.order([match('finals', 1, false), match('qualification', 3, false), match('qualification', 1, true), match('practice', 1, false), match('qualification', 2, true)]);
  assert.deepEqual(names(left), ['q3', 'f1']);
  assert.deepEqual(names(done), ['q2', 'q1']);
});
test('a match skipped long ago is not next, one just skipped is', () => {
  const list = Array.from({length: 12}, (_, at) => match('qualification', at + 1, at < 10 && at !== 1 && at !== 8));
  assert.deepEqual(names(page.solarBigScreen.order(list).left), ['q9', 'q11', 'q12']);
});
test('playoff matches still to come have no time, and follow the ones played', () => {
  const quals = Array.from({length: 6}, (_, at) => match('qualification', at + 1, true));
  const round = Array.from({length: 8}, (_, at) => match('round16', 1, at < 5, {instance: at + 1, scheduled: null, started: at < 5 ? '2026-12-29T15:0' + at + ':00Z' : null})), next = [match('quarterfinals', 1, false, {scheduled: null})];
  const {left} = page.solarBigScreen.order([...next, ...round, ...quals]);
  assert.deepEqual([...left].map((one) => one.round + one.instance), ['round166', 'round167', 'round168', 'quarterfinals1']);
});
test('without a schedule there is nothing left', () => {
  const {left, done} = page.solarBigScreen.order([match('qualification', 1, false, {alliances: [{teams: []}]})]);
  assert.deepEqual([left.length, done.length], [0, 0]);
});
