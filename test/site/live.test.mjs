import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {console, isFtc: () => false, isRecf: () => false, isVex: () => true};
page.globalThis = page;
vm.createContext(page);
for (const name of ['stats.js', 'live.js']) vm.runInContext(readFileSync(new URL('../../site/' + name, import.meta.url), 'utf8'), page);
const L = page.solarLive, now = Date.UTC(2026, 11, 27, 8), HOUR = 36e5;
const match = (number, hours, done, round = 'qualification') => ({name: 'Q' + number, round, matchNumber: number, completed: done, scheduled: new Date(now + hours * HOUR).toISOString(), alliances: ['red', 'blue'].map((color) => ({color, score: done ? 10 : -1, teams: []}))});
const event = (sku, start, end = start, name = 'A Tournament') => ({sku, name, start: start + 'T05:00:00.000Z', end: end + 'T05:00:00.000Z'});

test('only events of today and yesterday are looked at, favorites and big ones first', () => {
  const list = [event('OLD', '2026-12-24'), event('YESTERDAY', '2026-12-26'), event('LEAGUE', '2026-10-03', '2027-01-09'), event('BIG', '2026-12-27', '2026-12-29', 'Sunshine Signature Event'), event('MINE', '2026-12-26', '2026-12-27'), event('GONE', '2026-12-27', '2026-12-27', 'CANCELLED - Open'), event('NEXT', '2026-12-31')];
  assert.deepEqual([...L.candidates(list, now, ['MINE'])].map(({sku}) => sku), ['MINE', 'BIG']);
  // Ten in the evening in California is already six o'clock the next day in this calendar.
  assert.ok(L.candidates(list, now - 2 * HOUR).some(({sku}) => sku === 'YESTERDAY'));
});
test('an event stands at its newest result, with what comes next', () => {
  const list = [match(3, .2, false), match(1, -.4, true), match(4, .4, false), match(2, -.1, true)], found = L.standing(list, now);
  assert.deepEqual([found.played, found.total, [...found.latest].map(({name}) => name).join(), [...found.next].map(({name}) => name).join()], [2, 4, 'Q2,Q1', 'Q3,Q4']);
});
test('nothing is said to be on without a result, or hours after the last one', () => {
  assert.equal(L.standing([match(1, .2, false)], now), null);
  assert.equal(L.standing([match(1, -6, true), match(2, -5, true)], now), null);
  assert.equal(L.standing([match(1, -14, true), match(2, 9, false)], now), null);
});
test('playoffs are named instead of counted, and a finished final ends it', () => {
  assert.deepEqual((({stage, played, over}) => [stage, played, over])(L.standing([match(1, -3, true), match(1, -.2, true, 'semifinals'), match(1, .1, false, 'finals')], now)), ['finals', null, false]);
  assert.equal(L.standing([match(1, -3, true), match(1, -.2, true, 'finals')], now).over, true);
});
