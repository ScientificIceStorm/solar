import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {console};
page.globalThis = page;
vm.createContext(page);
for (const name of ['stats.js', 'months.js']) vm.runInContext(readFileSync(new URL('../../site/' + name, import.meta.url), 'utf8'), page);
const {daysOf, weeksOf} = page.solarMonths, day = (text) => Date.parse(text) / 864e5;

test('months start on Monday and cover every day once', () => {
  for (const [year, month, weeks] of [[2026, 11, 5], [2027, 1, 4], [2026, 7, 6], [2028, 1, 5]]) {
    const days = [...weeksOf(year, month)].flatMap((week) => [...week]), count = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    assert.equal(days.length, 7 * weeks);
    assert.equal(new Date(days[0] * 864e5).getUTCDay(), 1);
    assert.equal(days.filter((at) => new Date(at * 864e5).getUTCMonth() === month).length, count);
  }
});
test('an event shows on each of its days, a long league only on its first', () => {
  const days = daysOf([{sku: 'A', name: 'Winter Tournament', start: '2026-12-04T05:00:00Z', end: '2026-12-06T05:00:00Z'}, {sku: 'B', name: 'City League', start: '2026-12-04T05:00:00Z', end: '2027-02-06T05:00:00Z'},
    {sku: 'C', name: 'Big Signature Event', start: '2026-12-05T05:00:00Z', end: '2026-12-05T05:00:00Z'}, {sku: 'D', name: 'CANCELED: Other Signature Event', start: '2026-12-05T05:00:00Z', end: null}, {sku: 'E', name: 'No date', start: null}]);
  const at = (text) => (days.get(day(text)) || []).map((event) => event.sku).join('');
  assert.deepEqual([at('2026-12-04'), at('2026-12-05'), at('2026-12-06'), at('2026-12-07')], ['AB', 'CAD', 'A', '']);
});
