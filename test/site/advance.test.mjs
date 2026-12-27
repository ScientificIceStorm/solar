import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';
import {advanceTotals} from '../../scripts/season-parts.mjs';

const page = {console, isFtc: (season) => season === 702026, isRecf: () => false, isVex: () => false};
page.globalThis = page;
vm.createContext(page);
for (const name of ['stats.js', 'advance.js']) vm.runInContext(readFileSync(new URL('../../site/' + name, import.meta.url), 'utf8'), page);
const A = page.solarAdvance;

// Table 4-3 of the 2026-2027 Competition Manual: 28 teams.
test('qualification points match the manual’s own example', () => {
  const said = {1: 16, 2: 15, 3: 14, 4: 14, 12: 10, 13: 10, 14: 10, 25: 6, 26: 5, 27: 5, 28: 4};
  for (const [rank, points] of Object.entries(said)) assert.equal(A.rankPoints(Number(rank), 28), points, 'rank ' + rank);
  assert.equal(A.rankPoints(29, 28), 0);
});
test('alliances, places and awards are worth what the manual says', () => {
  assert.deepEqual([A.alliancePoints(3), A.alliancePoints(null), A.placePoints(1), A.placePoints(4), A.placePoints(5)], [18, 0, 40, 5, 0]);
  assert.deepEqual(['Inspire Award', 'Inspire Award, 3rd place', 'Control Award', 'Think Award, 2nd place', 'Judges’ Choice Award', 'Dean’s List Finalist', 'Winning Alliance', 'Compass Award'].map(A.awardPoints), [60, 15, 12, 6, 12, 0, 0, 0]);
});
const team = (number) => ({id: Number(number), number}), side = (color, teams, score) => ({color, score, teams: teams.map(team)});
const game = (id, name, round, red, blue, scores) => ({id, name, round, completed: true, scheduled: new Date(Date.UTC(2026, 10, 1, 12, id)).toISOString(), alliances: [side('red', red, scores[0]), side('blue', blue, scores[1])]});
const one = ['1', '8'], two = ['2', '7'], three = ['3', '6'], four = ['4', '5'];
// Four alliances, double elimination: 1 beats everyone, 3 comes back through the lower bracket and loses the final.
const matches = [game(1, 'Playoff #1', 'semifinals', one, four, [90, 50]), game(2, 'Playoff #2', 'semifinals', two, three, [80, 60]), game(3, 'Playoff #3', 'semifinals', four, three, [40, 70]),
  game(4, 'Playoff #4', 'semifinals', one, two, [95, 85]), game(5, 'Playoff #5', 'semifinals', three, two, [88, 70]), game(6, 'Final #1-1', 'finals', one, three, [99, 60])];
const standings = Array.from({length: 11}, (_, at) => ({team: team(String(at + 1)), rank: at + 1, averagePoints: 100 - at}));

test('places follow who was knocked out when', () => {
  const place = (list) => Object.fromEntries(A.places(list, standings).map((row) => [row.teams[0], [row.seed, row.place]]));
  assert.deepEqual({...place(matches)}, {1: [1, 1], 2: [2, 3], 3: [3, 2], 4: [4, 4]});
  // Before the final only the two that are out have a place.
  assert.deepEqual({...place(matches.slice(0, 5))}, {1: [1, null], 2: [2, 3], 3: [3, null], 4: [4, 4]});
});
test('a team’s best judged award counts, and totals sort with the manual’s tiebreaks', () => {
  const rows = A.rows({standings, matches, awards: [{title: 'Inspire Award', recipients: ['11']}, {title: 'Design Award, 2nd place', recipients: ['11']}, {title: 'Dean’s List Finalist', recipients: ['5']}]});
  const at = (number) => rows.find((row) => row.number === number);
  assert.equal(at('11').total, A.rankPoints(11, 11) + 60);
  assert.equal(at('1').total, 16 + 20 + 40);
  assert.equal(at('5').judged, 0);
  assert.deepEqual([...rows.map((row) => row.total)], [...rows.map((row) => row.total)].sort((a, b) => b - a));
  const totals = advanceTotals({kind: 'Qualifier', event: {seasonId: 702026, divisions: [{id: 1}]}, divisions: [{matches, standings}], awards: [{title: 'Inspire Award', recipients: ['11']}, {title: 'Winning Alliance', recipients: one}, {title: 'Finalist Alliance', recipients: three}]});
  assert.equal(totals[0], 11);
  assert.equal(totals[1], 76);
  assert.equal(advanceTotals({kind: 'League meet', event: {seasonId: 702026, divisions: [{id: 1}]}, divisions: [{matches, standings}], awards: [1, 2, 3]}), null);
});
test('a total is placed among events of a similar size only', () => {
  const events = Array.from({length: 10}, () => [30, 90, 80, 70, 60]).concat([[12, 10, 5]]);
  assert.equal(A.usual(75, 28, events).middle, 3);
  assert.equal(A.usual(75, 12, events), null);
});
