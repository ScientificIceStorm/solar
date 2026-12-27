import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const store = new Map(), page = {localStorage: {getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value)}, solarStats: {mean: (list) => list.reduce((sum, value) => sum + value, 0) / list.length}, solarScouting: {}};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/scrimmage.js', import.meta.url), 'utf8'), page);
const G = page.solarScrimmage, plain = (value) => JSON.parse(JSON.stringify(value));

for (const [count, each] of [[4, 3], [5, 4], [6, 6], [8, 6], [13, 5], [24, 8], [40, 6]]) test(count + ' teams, ' + each + ' matches each', () => {
  const games = plain(G.schedule(count, each, 7)), played = new Array(count).fill(0), partners = new Map();
  assert.equal(games.length, Math.ceil(count * each / 4));
  for (const game of games) {
    assert.equal(new Set(game).size, 4, 'four different teams');
    for (const team of game) played[team]++;
    for (const pair of [game.slice(0, 2), game.slice(2)]) { const key = pair.sort((a, b) => a - b).join(); partners.set(key, (partners.get(key) || 0) + 1); }
  }
  assert.ok(played.every((times) => times === each || times === each + 1), String(played));
  assert.equal(played.reduce((sum, times) => sum + times, 0), games.length * 4);
  // Partners come round again only when there are not enough others.
  assert.ok(Math.max(...partners.values()) <= Math.ceil(each / (count - 1)) + 1, 'partners ' + Math.max(...partners.values()));
  if (count >= 13) assert.ok(Math.max(...partners.values()) === 1);
  if (count >= 13) for (let at = 1; at < games.length; at++) assert.ok(games[at].every((team) => !games[at - 1].includes(team)), 'rest after match ' + at);
  assert.deepEqual(plain(G.schedule(count, each, 7)), games, 'the same seed gives the same schedule');
});
test('fewer than four teams make no schedule, and names count once', () => {
  assert.deepEqual(plain(G.schedule(3, 6)), []);
  assert.deepEqual(plain(G.namesOf('1A\n1A, 2B;  \n3  C')), ['1A', '2B', '3 C']);
});
test('standings go by wins, and the points a team adds are found', () => {
  const worth = [40, 10, 25, 5, 30, 20, 15, 35], games = plain(G.schedule(8, 7, 3)).map((teams) => ({teams, score: [worth[teams[0]] + worth[teams[1]], worth[teams[2]] + worth[teams[3]]]}));
  const names = [...'ABCDEFGH'], rows = plain(G.standings(names, games));
  for (const row of rows) { assert.equal(row.wins + row.losses + row.ties, row.played); assert.ok(Math.abs(row.adds - worth[row.at]) < 3, row.name + ' ' + row.adds); }
  assert.ok(rows.every((row, at) => !at || rows[at - 1].share >= row.share));
  const none = plain(G.standings(names, [{teams: [0, 1, 2, 3], score: null}]));
  assert.ok(none.every((row) => row.played === 0 && row.adds === null));
});
test('odd saved data is left out', () => {
  store.set('solar-scrimmage', JSON.stringify({names: 'A', teams: ['A', 'B', 'C', 'D'], games: [{teams: [0, 1, 2, 9]}, {teams: [0, 1, 2, 3], typed: [5, 'x']}, null]}));
  assert.deepEqual(plain(G.load().games), [{teams: [0, 1, 2, 3], typed: [5, null]}]);
  store.set('solar-scrimmage', '{');
  assert.deepEqual(plain(G.load().games), []);
});
