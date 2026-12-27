import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const kept = new Map(), page = {console, TextEncoder, URL, setTimeout, localStorage: {getItem: (key) => kept.get(key) ?? null, setItem() {}}, isFtc: () => false, isRecf: () => false, isVex: () => true, solarScouting: {}};
page.globalThis = page;
vm.createContext(page);
for (const name of ['stats.js', 'tools.js', 'matchday.js', 'draft.js']) vm.runInContext(readFileSync(new URL('../../site/' + name, import.meta.url), 'utf8'), page);
const D = page.solarDraft, plain = (value) => JSON.parse(JSON.stringify(value));
const ranked = Array.from({length: 24}, (_, at) => 'T' + (at + 1)), strength = (number) => number === 'T20' ? 100 : 30 - Number(number.slice(1));
const real = [['T1', 'T20'], ['T2', 'T3'], ['T4', 'T9'], ['T5', 'T6']].map((teams) => ({teams}));

test('only whole events with playoffs and enough teams', () => {
  const game = (sku, at, playoff = false, division = 1) => ({sku, playoff, division, red: ['A' + at, 'B' + at], blue: ['C' + at, 'D' + at]});
  const list = [...[0, 1, 2, 3, 4, 5].flatMap((at) => [game('full', at, false, 37), game('noPlayoffs', at), game('split', at, true, 1 + at % 2)]), game('full', 0, true, 37), game('small', 0, true)];
  assert.deepEqual(plain(D.events({list})), ['full']);
  assert.equal(D.events(null).length, 0);
});
test('the captain sees who is still free, and their real partner is among them', () => {
  const asked = D.question(ranked, real, strength, () => .3);
  assert.deepEqual([asked.seat, asked.captain, asked.real, asked.count], [1, 'T2', 'T3', 4]);
  assert.deepEqual(plain(asked.taken), [['T1', 'T20']]);
  assert.equal(asked.offered.length, 12);
  assert.ok(asked.offered.includes('T3') && !['T1', 'T2', 'T20'].some((team) => asked.offered.includes(team)));
  assert.equal(D.question(ranked, real.slice(0, 3), strength), null);
  assert.equal(D.question(ranked, [...real, {teams: ['T7', 'X']}], strength), null);
});
test('the strongest partner gives the best chance', () => {
  const asked = D.question(ranked, real, strength, () => 0), power = (row) => strength(row.captain) + strength(row.partner);
  const list = D.answers(asked, strength, (alliances) => page.solarMatchday.titleOdds(alliances.length, (a, b) => 1 / (1 + Math.exp((power(alliances[b]) - power(alliances[a])) / 10))));
  assert.equal(list[0].number, 'T20');
  assert.equal(list.length, 12);
  assert.ok(list.every((row, at) => !at || row.title <= list[at - 1].title));
});
test('a broken record starts again', () => {
  for (const text of ['x', '{"asked":-2}', '{"asked":2.5}']) { kept.set('solar-draft:vex', text); assert.deepEqual(plain(D.load('vex')), {asked: 0, points: 0, best: 0}); }
  kept.set('solar-draft:vex', '{"asked":3,"points":9,"best":1}');
  assert.deepEqual(plain(D.load('vex')), {asked: 3, points: 3, best: 1});
});
