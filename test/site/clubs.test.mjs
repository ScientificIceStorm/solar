import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {console, isFtc: () => false, isRecf: () => false, isVex: () => true};
page.globalThis = page;
vm.createContext(page);
for (const name of ['stats.js', 'clubs.js']) vm.runInContext(readFileSync(new URL('../../site/' + name, import.meta.url), 'utf8'), page);
const C = page.solarClubs;
const team = (teamNumber, rank, score, more = {}) => ({teamNumber, rank, score, skill: {wins: 6, losses: 2, draws: 0, matches: 8}, ...more});

test('a club is the teams that share a number', () => {
  assert.deepEqual(['98601A', '10b', '123AB', '18359', 'ABC', ''].map((number) => C.clubOf(number)), ['98601', '10', '123', null, null, null]);
  const board = new Map([team('98601A', 9, 80), team('98601Y', 1, 96), team('986A', 3, 90), team('55B', 4, 70), team('55C', 5, 60, {skill: {matches: 0}})].map((row) => [row.teamNumber, row]));
  // One team, or one that has not played, does not make a club.
  assert.deepEqual([...C.clubs(board).keys()], ['98601']);
});
test('a club counts all its teams and is ranked by its two best', () => {
  const list = [team('1C', 700, 40, {combinedScore: 90}), team('1A', 2, 90, {combinedScore: 120}), team('1B', 30, 80)];
  const all = C.totals(list, new Map([['1A', {titles: 2}], ['1B', {titles: 1}]]), new Map([['1A', 4], ['1C', 1]]));
  assert.deepEqual([all.best.teamNumber, all.two, all.teams, all.top, all.wins, all.losses, all.skills, all.titles, all.awards], ['1A', 85, 3, 2, 18, 6, 120, 3, 5]);
  // The name most of its teams carry; teams without one do not count.
  assert.equal(C.nameOf([{organization: 'Troy'}, {}, {organization: 'Troy'}, {organization: 'Troy High'}]), 'Troy');
});
test('the search knows clubs and regions', () => {
  const board = new Map([team('98601A', 9, 80, {organization: 'Troy High', eventRegion: 'California - Region 4', country: 'United States'}), team('98601Y', 1, 96, {organization: 'Troy High', eventRegion: 'California - Region 4', country: 'United States'})].map((row) => [row.teamNumber, row]));
  const found = (text) => [...C.find(text, board, 204)].map((row) => row.href);
  assert.deepEqual(['98601', 'club 98601', 'troy', '986', 'united'].map((text) => found(text).join()), ['/#insights/clubs/98601', '/#insights/clubs/98601', '/#insights/clubs/98601', '', '/#insights/regions/United%20States']);
  assert.deepEqual(found('california'), ['/#insights/regions/California%20-%20Region%204']);
});
test('the next events of a club, each once with its teams', () => {
  const event = (sku, start) => ({sku, name: sku, start});
  const rows = [...C.goingTo([{number: '1A', events: [event('B', '2027-02-01'), event('A', '2027-01-05')]}, {number: '1B', events: [event('B', '2027-02-01')]}, {number: '1C', events: null}])];
  assert.deepEqual(rows.map((row) => row.event.sku + ' ' + [...row.numbers].join()), ['A 1A', 'B 1A,1B']);
});
