import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

// Days are counted where the visitor is, which may be a day behind UTC.
const day = (away) => { const now = new Date(); return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + away, 5)).toISOString(); };
const event = (sku, from, to = from) => ({sku, name: sku, start: day(from), end: day(to)});
async function next(coming, all) {
  const quiet = () => {}, page = {escape: String, addEventListener: quiet, document: {addEventListener: quiet, documentElement: {addEventListener: quiet}}, solarStats: {}, solarScouting: {}, solarTools: {}, solarMatchday: {},
    recentApi: async (_, query) => { const list = query.upcoming ? coming : all; if (!list) throw new Error('offline'); return {events: list}; }};
  page.globalThis = page;
  vm.createContext(page);
  vm.runInContext(readFileSync(new URL('../../site/lists.js', import.meta.url), 'utf8'), page);
  const found = await page.solarLists.nextEvents(204, '1698Z');
  return found && Array.from(found, (item) => item.sku);
}

test('an event under way comes before the next one, and finished ones are left out', async () => {
  assert.deepEqual(await next([event('later', 20), event('soon', 5)], [event('done', -9), event('now', -1, 1), event('soon', 5)]), ['now', 'soon', 'later']);
});
test('a league that runs for months does not hide the next event', async () => {
  assert.deepEqual(await next([event('soon', 5)], [event('league', -20, 60)]), ['soon', 'league']);
});
test('one list is enough, and none means it could not load', async () => {
  assert.deepEqual(await next(null, [event('now', 0)]), ['now']);
  assert.deepEqual(await next([event('soon', 5)], null), ['soon']);
  assert.equal(await next(null, null), null);
});
