import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {isVex: (season) => season === 204, isFtc: (season) => season === 702026, isRecf: (season) => season === 902026, solarScouting: {}, solarLists: {levelOf: () => 'Tournament', regionOf: (event) => event.location.region}};
page.globalThis = page;
vm.createContext(page);
for (const file of ['stats.js', 'downloads.js']) vm.runInContext(readFileSync(new URL('../../site/' + file, import.meta.url), 'utf8'), page);
const D = page.solarDownloads, plain = (value) => JSON.parse(JSON.stringify(value));
const board = new Map([['2B', {teamNumber: '2B', rank: 2, region: 'Texas'}], ['1A', {teamNumber: '1A', rank: 1, eventRegion: 'Ohio', score: 91.26, skill: {rating: 20, wins: 5, losses: 1, draws: 0}, opr: 40, dpr: 10}]]);
const events = new Map([['E1', {sku: 'E1', name: 'Open', start: '2026-10-01T05:00:00Z', end: '2026-10-02T05:00:00Z', location: {region: 'Ohio', city: 'Troy'}}], ['E0', {sku: 'E0', name: 'Early', start: '2026-09-01T05:00:00Z', location: {region: 'Texas'}}]]);
const found = {list: [{sku: 'E1', name: 'Q1', red: ['1A', '2B'], blue: ['3C', '4D'], scores: [80, 40], chance: .7, at: Date.UTC(2026, 9, 1, 15, 5), playoff: false}]};

test('every row is as wide as its heading', () => {
  for (const season of [204, 702026]) for (const file of [D.teams({board, extras: new Map()}, season), D.matches({found, events, board}, season), D.eventRows({found, events}), D.awards({wins: {wins: [{sku: 'E1', day: '2026-10-02', title: 'Design Award', teams: ['1A'], spots: ['World Championship']}]}, events, board})])
    for (const row of file.rows) assert.equal(row.length, file.head.length);
});
test('teams go by rank and matches keep both sides', () => {
  assert.deepEqual(plain(D.teams({board}, 204).rows.map((row) => row[0])), ['1A', '2B']);
  const file = D.matches({found, events, board}, 204);
  assert.deepEqual(plain(file.rows[0]), ['E1', 'Open', 'Q1', '2026-10-01 15:05', 'no', '1A', '2B', '3C', '4D', 80, 40, 'red', .7]);
  assert.deepEqual(plain(file.region(file.rows[0])), ['Ohio', 'Texas', '']);
  assert.deepEqual(plain(D.eventRows({found, events}).rows.map((row) => [row[0], ...row.slice(-4)])), [['E0', '', '', '', ''], ['E1', 4, 1, 60, 80]]);
});
