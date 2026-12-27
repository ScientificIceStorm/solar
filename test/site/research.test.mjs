import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const store = new Map(), localStorage = {getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)), removeItem: (key) => store.delete(key), key: (at) => [...store.keys()][at] ?? null, get length() { return store.size; }};
const page = {console, TextEncoder, TextDecoder, btoa, atob, localStorage, escape: String, solarScouting: {}, solarLists: {}, isVex: (season) => season < 9999, isRecf: (season) => season === 902026, isFtc: (season) => season === 702026, document: undefined};
page.globalThis = page;
vm.createContext(page);
for (const name of ['stats.js', 'scout.js', 'tools.js', 'research.js']) vm.runInContext(readFileSync(new URL('../../site/' + name, import.meta.url), 'utf8'), page);
const R = page.solarResearch, plain = (value) => JSON.parse(JSON.stringify(value));
const file = {season: 204, teams: ['1A', '2B', '3C', '4D', '5E'], events: {
  'RE-V5RC-26-0001': [['Q1', [0, 1], [2, 3], 60, 40, null, 1000, 1700000000], ['Q2', [2, 0], [1, 3], 20, 90, 70, 1, 360], ['Final #1-1', [0, 1], [2, 3], 50, 50, 55, 8, null, 2]],
  'RE-V5RC-26-0002': [['Q1', [4, 2], [0, 3], 10, 12, 80, 2000, 1700900000]]}};

test('the short file unfolds to whole matches', () => {
  const {list, byTeam} = R.unfold(file);
  assert.equal(list.length, 4);
  assert.deepEqual(plain(list[1]), {sku: 'RE-V5RC-26-0001', name: 'Q2', red: ['3C', '1A'], blue: ['2B', '4D'], scores: [20, 90], chance: .7, id: 1001, at: 1700000360000, division: 1, playoff: false});
  assert.deepEqual([list[2].id, list[2].at, list[2].division, list[2].playoff], [1009, null, 2, true]);
  assert.equal(byTeam.get('1A').length, 4);
  assert.equal(byTeam.get('5E').length, 1);
});
test('a search finds a team, its partner and its opponent', () => {
  const found = R.unfold(file), names = (wants) => plain(R.search(found, wants).map((game) => game.id));
  assert.deepEqual(names({}), [1000, 1001, 1009, 2000]);
  assert.deepEqual(names({team: '1A', mate: '2B'}), [1000, 1009]);
  assert.deepEqual(names({team: '1A', rival: '2B'}), [1001]);
  assert.deepEqual(names({team: '1A', result: 'won'}), [1000, 2000]);
  assert.deepEqual(names({team: '1A', result: 'lost'}), [1001]);
  assert.deepEqual(names({result: 'upset'}), [1001, 2000]);
  assert.deepEqual(names({result: 'tie'}), [1009]);
  assert.deepEqual(names({round: 'playoffs'}), [1009]);
  assert.deepEqual(names({least: 60}), [1000, 1001]);
  assert.deepEqual(names({team: '9Z'}), []);
  assert.deepEqual(names({video: true}), []);
});
test('a match counts by the best team on the other side', () => {
  const board = new Map([['3C', {rank: 40}], ['4D', {rank: 900}], ['5E', {rank: 7000}]]), game = (rivals, result, chance) => ({rivals, result, chance, own: 10, other: 5});
  const faced = R.faced([game(['3C', '4D'], 'W', .3), game(['4D', '5E'], 'L', .8), game(['5E', '8H'], 'T', .5), game(['8H'], 'W', null)], board);
  assert.deepEqual(plain(faced.rows.map(({from, wins, losses, ties}) => [from, wins, losses, ties])), [[1, 1, 0, 0], [501, 0, 1, 0], [2001, 1, 0, 1]]);
  assert.deepEqual(plain([faced.ahead, faced.behind]), [{wins: 0, losses: 1, ties: 0}, {wins: 1, losses: 0, ties: 0}]);
});
test('shared opponents are the ones every team has met', () => {
  const rows = R.shared(R.unfold(file), ['1A', '2B']);
  assert.deepEqual(plain(rows.map((row) => row.number)).sort(), ['3C', '4D']);
  assert.deepEqual(plain(rows.find((row) => row.number === '4D').sides.map(({wins, losses, ties}) => [wins, losses, ties])), [[1, 1, 1], [1, 0, 1]]);
});
test('an own ranking weighs places, and lower counts as better where it should', () => {
  const team = (number, adds, conceded) => ({number, row: {averageConceded: conceded, rank: 1}, extra: {adds}}), rows = [team('1A', 10, 90), team('2B', 20, 50), team('3C', 30, 10), team('4D', null, 10)];
  assert.deepEqual(plain(R.weigh(rows, {adds: 3}, 204).map((row) => row.number)), ['3C', '2B', '1A']);
  const both = R.weigh(rows, {adds: 1, defense: 1}, 204);
  assert.deepEqual([both[0].number, both[0].place, both.length], ['3C', 1, 4]);
  assert.ok(both[0].points > 70 && both[0].points <= 100);
  assert.deepEqual(plain(R.weigh(rows, {}, 204)), []);
});
test('a shared ranking link keeps only what it may hold', () => {
  assert.deepEqual(plain(R.readWeights(R.packWeights({adds: 3, wins: 0, steady: 1}))), {adds: 3, steady: 1});
  for (const bad of ['', '<b>3', 'adds9', 'constructor1', 'toString2']) assert.equal(R.readWeights(bad), null, bad);
});
test('the notebook joins every event, and a copy brings it back', () => {
  store.clear();
  store.set('solar-scout:RE-V5RC-26-0001', JSON.stringify({name: 'First', season: 204, entries: {'1:1A': {at: 10, m: 'Q1', v: {p: 4}, x: [1], n: 'Quick'}}, robots: {'1A': {at: 12, can: [0], n: 'Six motors'}}}));
  store.set('solar-scout:RE-V5RC-26-0002', JSON.stringify({name: 'Second', season: 204, entries: {'5:1A': {at: 30, m: 'Q9', v: {p: 2}, x: [], n: ''}}, robots: {}}));
  store.set('solar-scout:FTC2026AB', JSON.stringify({name: 'Other', season: 702026, entries: {}, robots: {'1A': {at: 1, can: [], n: 'No'}}}));
  store.set('solar-picks:RE-V5RC-26-0002', JSON.stringify({mine: '9Z', marks: {'2B': 'want'}, notes: {'2B': 'Ask about auto'}}));
  const rows = R.written(204), own = rows.get('1A');
  assert.deepEqual([...rows.keys()].sort(), ['1A', '2B']);
  assert.deepEqual([own.matches, own.average, own.events.size, own.last], [2, 15, 2, 30000]);
  assert.deepEqual(plain(own.notes.map((note) => note.text)), ['Q1: Quick', 'Six motors']);
  const kept = plain(R.copy());
  assert.equal(R.take(kept), 0, 'nothing new on the same device');
  store.clear();
  assert.equal(R.take(kept), 3);
  assert.equal(R.written(204).get('1A').matches, 2);
  assert.equal(R.written(204).get('2B').notes[0].text, 'Ask about auto');
  assert.equal(R.take({books: {'../x': {notes: 'a'}, 'RE-1': 7}, picks: {'RE-2': 9}}), 0);
});
test('pairs count only matches on the same side', () => {
  const found = R.unfold(file), rows = R.pairs(found), total = found.list.reduce((sum, game) => sum + [game.red, game.blue].reduce((own, side) => own + side.length * (side.length - 1) / 2, 0), 0);
  assert.equal(rows.reduce((sum, row) => sum + row.played, 0), total);
  for (const row of rows) {
    const [a, b] = row.teams, same = R.search(found, {team: a, mate: b}).map((game) => R.seenBy(game, a));
    assert.deepEqual([row.played, row.wins, row.losses], [same.length, same.filter((game) => game.result === 'W').length, same.filter((game) => game.result === 'L').length]);
  }
  assert.ok(R.pairs(found, {team: '1A'}).every((row) => row.teams[0] === '1A'));
});
test('a past season is summed up without practice, and an empty one is null', () => {
  const match = (id, round, red, blue, sku = 1) => ({id, name: round + id, round, instance: 1, matchNumber: id, completed: true, event: {id: sku}, alliances: [{color: 'red', score: red, teams: [{id: 1, number: '1A'}, {id: 2, number: '2B'}]}, {color: 'blue', score: blue, teams: [{id: 3, number: '3C'}, {id: 4, number: '4D'}]}]});
  const past = plain(R.pastSummary({matches: [match(1, 'practice', 9, 1), match(2, 'qualification', 30, 10), match(3, 'qualification', 5, 10), match(4, 'finals', 40, 20), match(5, 'qualification', 10, 10, 2)]}, '1A'));
  assert.deepEqual([past.wins, past.losses, past.ties, past.events, past.titles, past.elims.wins], [2, 1, 1, 2, 1, 1]);
  assert.equal(R.pastSummary({matches: []}, '1A'), null);
  assert.equal(R.pastSummary(null, '1A'), null);
});
test('team numbers are found in whatever was pasted', () => {
  const known = new Map([['1698V', {}], ['11A', {}], ['254', {}]]);
  assert.deepEqual(plain(R.numbersIn('1. 1698v Power Beans\n2) 11A, 1698V; rank 3\t98601Y', known)), ['1698V', '11A', '98601Y']);
  assert.deepEqual(plain(R.numbersIn('Team 254 and 12', known)), ['254']);
  assert.deepEqual(plain(R.numbersIn('', known)), []);
  assert.equal(R.numbersIn(Array.from({length: 300}, (_, at) => 1000 + at).join()).length, 120);
});

test('when a team is taken, the free teams most like it come first', () => {
  const row = (number, overallShare, scoringShare, mark = '') => ({number, overallShare, scoringShare, defenseShare: null, autoShare: null, steadyShare: null, skillsShare: null, mark});
  const rows = [row('1A', .9, .9, 'taken'), row('2B', .85, .9), row('3C', .5, .5), row('4D', .9, .9, 'no'), row('5E', .9, .9), row('6F', .9, null)];
  const saved = {mine: '5E', wants: {overall: 2, scoring: 2, defense: 1, auto: 0, steady: 0, skills: 0}};
  assert.deepEqual(Array.from(page.solarTools.standIns(rows, '1A', saved), (entry) => entry.number), ['2B', '3C']);
  assert.equal(page.solarTools.standIns(rows, '9Z', saved).length, 0);
});
test('the newest event of a team, and how far it got there', () => {
  const day = 1700000000000, game = (sku, name, red, blue, scores, at = day) => ({sku, name, red, blue, scores, at, playoff: !/^Q\d/.test(name)});
  const list = [game('A', 'Q1', ['1A', '2B'], ['3C', '4D'], [9, 5]), game('B', 'Q1', ['1A', '3C'], ['2B', '4D'], [1, 5], day + 5), game('B', 'SF #1-1', ['1A', '2B'], ['5E', '6F'], [3, 2], null), game('B', 'Final #1-1', ['1A', '2B'], ['7G', '8H'], [3, 2], null), game('B', 'Final #1-2', ['1A', '2B'], ['7G', '8H'], [3, 3], null)], byTeam = new Map();
  for (const one of list) for (const team of [...one.red, ...one.blue]) byTeam.set(team, [...(byTeam.get(team) || []), one]);
  const at = (team) => { const row = R.lastEvent({list, byTeam}, team); return row && [row.sku, row.wins, row.losses, row.ties, row.finish]; };
  assert.deepEqual(plain(at('1A')), ['B', 2, 1, 1, 'Champion']);
  assert.deepEqual(plain(at('4D')), ['B', 1, 0, 0, 'Not picked']);
  assert.equal(at('9Z'), null);
});
test('rivals are the teams on the other side, the one ahead first', () => {
  const found = R.unfold(file), rows = R.pairs(found, {against: true}), total = found.list.reduce((sum, game) => sum + game.red.length * game.blue.length, 0);
  assert.equal(rows.reduce((sum, row) => sum + row.played, 0), total);
  for (const row of rows) {
    const [a, b] = row.teams, met = R.search(found, {team: a, rival: b}).map((game) => R.seenBy(game, a));
    assert.ok(row.wins >= row.losses);
    assert.deepEqual([row.played, row.wins, row.losses], [met.length, met.filter((game) => game.result === 'W').length, met.filter((game) => game.result === 'L').length]);
    assert.ok(Math.abs(row.average - met.reduce((sum, game) => sum + game.own, 0) / met.length) < 1e-9);
  }
});
