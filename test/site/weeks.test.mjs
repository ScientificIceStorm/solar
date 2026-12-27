import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {solarScouting: {}};
page.globalThis = page;
vm.createContext(page);
for (const name of ['stats.js', 'weeks.js']) vm.runInContext(readFileSync(new URL('../../site/' + name, import.meta.url), 'utf8'), page);
const W = page.solarWeeks, game = (at, red, blue, scores, chance = null, sku = 'E1') => ({sku, name: 'Q1', red, blue, scores, chance, at: at && Date.parse(at)});

test('a weekend stays in one week, also late on a western Sunday', () => {
  assert.equal(W.mondayOf(Date.parse('2026-12-19T18:00:00Z')), '2026-12-14');
  assert.equal(W.mondayOf(Date.parse('2026-12-21T01:30:00Z')), '2026-12-14');
  assert.equal(W.mondayOf(Date.parse('2026-12-21T17:00:00Z')), '2026-12-21');
  assert.deepEqual([W.named('2026-12-14'), W.named('2026-11-30')], ['Dec 14 – 20', 'Nov 30 – Dec 6']);
});
test('a match without a time counts on its event’s first day', () => {
  const weeks = W.split([game('2026-12-19T18:00:00Z', ['1A'], ['2B'], [1, 2]), game(null, ['1A'], ['2B'], [3, 4], null, 'E2'), game(null, ['1A'], ['2B'], [3, 4], null, 'E3')], (sku) => sku === 'E2' ? Date.parse('2026-12-07T00:00:00Z') : 0);
  assert.deepEqual(Array.from(weeks, ([key, games]) => [key, games.length]), [['2026-12-07', 1], ['2026-12-14', 1]]);
  assert.equal(W.latest(weeks), '2026-12-14');
});
test('a week’s sums: records, wins above expected, upsets', () => {
  const games = [game('2026-12-19T18:00:00Z', ['1A', '3C'], ['2B', '4D'], [50, 40], .25), game('2026-12-19T19:00:00Z', ['2B', '3C'], ['1A', '4D'], [30, 30], .6)], {teams, average, high} = W.sums(games);
  assert.deepEqual([average, high, teams.size], [37.5, 50, 4]);
  const own = teams.get('1A');
  assert.deepEqual([own.wins, own.ties, own.average], [1, 1, 40]);
  assert.ok(Math.abs(own.above - (1.5 - .25 - .4)) < 1e-9);
  assert.deepEqual(Array.from(W.upsets(games), (one) => one.odds), [.25]);
});
