import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {console, performance, TextEncoder, URL, setTimeout, localStorage: {getItem: () => null, setItem() {}}, isVex: (season) => season === 204, isFtc: (season) => season === 702026, isRecf: (season) => season === 902026,
  escape: (text) => String(text ?? '').replace(/[&<>"]/g, (mark) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[mark]), percent: (value) => Math.round(100 * value) + '%'};
page.globalThis = page;
vm.createContext(page);
const load = (name) => vm.runInContext(readFileSync(new URL('../../site/' + name, import.meta.url), 'utf8'), page);
load('stats.js');
page.solarScouting = {one: (value) => Number.isFinite(value) ? value.toFixed(1) : '—', whole: (value) => Number.isFinite(value) ? String(value) : '—', record: (row) => row.wins + '–' + row.losses, autoText: (value) => value ?? '—', block: () => '', tile: () => ''};
load('tools.js'); load('matchday.js');
const {matchesFile, sheetsHtml, restBefore, teamMatches} = page.solarMatchday, {stakes} = page.solarTools;

const numbers = ['1A', '2B', '3C', '4D', '5E', '6F', '7G', '8H'], team = (number) => ({id: numbers.indexOf(number) + 1, number});
let id = 0;
const game = (red, blue, score, hour = 9) => ({id: ++id, name: 'Qualifier #' + id, round: 'qualification', instance: 1, matchNumber: id, field: 'Field 1', scheduled: new Date(Date.UTC(2027, 0, 9, hour, id * 6)).toISOString(), completed: Boolean(score),
  alliances: [{color: 'red', score: score?.[0] ?? -1, teams: red.map(team)}, {color: 'blue', score: score?.[1] ?? -1, teams: blue.map(team)}]});
const played = [game(['1A', '2B'], ['3C', '4D'], [80, 40]), game(['5E', '6F'], ['7G', '8H'], [70, 60]), game(['1A', '3C'], ['5E', '7G'], [50, 90])];
const left = [game(['1A', '6F'], ['2B', '8H']), game(['5E', '4D'], ['7G', '3C']), game(['1A', '8H'], ['4D', '2B'])];
const row = (number, wins, losses, rank) => ({team: team(number), rank, wins, losses, ties: 0, wp: 2 * wins, ap: 0, sp: 60, averagePoints: 60, totalPoints: 120});
const standings = [row('5E', 2, 0, 1), row('1A', 1, 1, 2), row('7G', 1, 1, 3), row('2B', 1, 0, 4), row('6F', 1, 0, 5), row('3C', 0, 2, 6), row('4D', 0, 1, 7), row('8H', 0, 1, 8)];

test('winning your own match always helps, and rooting picks the side that helps', () => {
  const found = stakes([...played, ...left], standings, '1A', 204), own = found.filter((entry) => entry.own);
  assert.equal(own.length, 2);
  for (const entry of own) { assert.equal(entry.better, entry.own); assert.ok(entry.swing > .5); }
  for (const entry of found) assert.equal(entry.better, entry.red < entry.blue ? 'red' : 'blue');
  assert.equal(stakes(played, standings, '1A', 204).length, 0);
  assert.equal(stakes([...played, ...left], standings, 'ZZ', 204).length, 0);
});
test('what if: winning everything beats the prediction, losing everything is worse', () => {
  const all = [...played, ...left], own = left.filter((match) => match.alliances.some((side) => side.teams.some((entry) => entry.number === '1A')));
  const place = (set) => page.solarTools.simulate(all, standings, {season: 204, set}).find((entry) => entry.number === '1A');
  const usual = place(), win = place(new Map(own.map((match) => [String(match.id), 'red']))), lose = place(new Map(own.map((match) => [String(match.id), 'blue'])));
  assert.ok(win.place < usual.place && usual.place < lose.place);
  assert.ok(Math.abs(usual.shares.reduce((sum, value) => sum + value, 0) - 1) < 1e-9);
});
test('own matches go in the calendar with their time, field and a reminder', () => {
  const rows = teamMatches(left, '1A', null), file = matchesFile({sku: 'RE-1', location: {venue: 'North, Gym', city: 'Troy'}}, rows, '1A', 'https://skyloft.tech/event/RE-1#myteam'), whole = file.replaceAll('\r\n ', '');
  assert.equal(whole.match(/BEGIN:VEVENT/g).length, 2);
  assert.equal(whole.match(/TRIGGER:-PT10M/g).length, 2);
  assert.match(whole, /DTSTART:20270109T092400Z/);
  assert.match(whole, /SUMMARY:Qualifier #4 Red with 6F/);
  assert.match(whole, /LOCATION:Field 1\\, North\\, Gym\\, Troy/);
  assert.ok(file.split('\r\n').every((line) => new TextEncoder().encode(line).length <= 75));
});
test('a break is only counted between matches of one day', () => {
  const at = (...times) => times.map((time) => ({time}));
  assert.equal(restBefore(at(0, 45 * 60000), 1), 45);
  assert.equal(restBefore(at(0, 45 * 60000), 0), null);
  assert.equal(restBefore(at(0, 20 * 36e5), 1), null);
});
test('a match sheet lists all four robots with your notes', () => {
  const rows = teamMatches(left, '1A', null).slice(0, 1), html = sheetsHtml({event: {sku: 'RE-1', seasonId: 204}, standings, board: null, teams: null, roster: []}, rows, '1A', {notes: {'8H': 'tips <over>'}});
  assert.deepEqual([...html.matchAll(/<b>(\d[A-Z])<\/b>/g)].map(([, number]) => number), ['1A', '6F', '2B', '8H']);
  assert.match(html, /tips &lt;over&gt;/);
});

test('FTC double elimination: chances add up and match playing it out', () => {
  const M = page.solarMatchday;
  for (const count of [2, 4, 6, 8]) {
    const even = M.doubleOdds(count, () => .5), total = (key) => even.reduce((sum, row) => sum + row[key], 0);
    assert.ok(Math.abs(total('title') - 1) < 1e-6, count + ' title');
    assert.ok(Math.abs(total('final') - 2) < 1e-6, count + ' final');
    assert.ok(Math.abs(total('semis') - Math.min(4, count)) < 1e-6, count + ' top four');
  }
  // The favorite always wins: seeds finish in order, and one lost match does not end it.
  const sure = M.doubleOdds(4, (a, b) => a < b ? 1 : 0);
  assert.deepEqual([...sure].map((row) => [row.semis, row.final, row.title].map(Math.round).join('')), ['111', '110', '100', '100']);
  // The unbeaten finalist needs one win, the other two.
  assert.ok(Math.abs(M.doubleOdds(2, () => .7)[0].title - .784) < 1e-9);
  assert.deepEqual([9, 14, 30, 45].map((teams) => M.allianceCount(teams, true)), [2, 4, 6, 8]);
});
test('playing out an FTC event keeps its totals', () => {
  const teams = Array.from({length: 24}, (_, at) => ({number: String(at + 1), value: 1 - at / 12, doubt: .05})), rows = [...page.solarMatchday.playOut(teams, 400, page.solarMatchday.RULES.ftc).values()], total = (key) => rows.reduce((sum, row) => sum + row[key], 0);
  assert.deepEqual(['title', 'final', 'semis', 'picked'].map((key) => Math.round(total(key))), [2, 4, 8, 12]);
  assert.ok(rows[0].title > rows[12].title);
});

test('the expected ranking puts every team in once, and stays empty when there is too little to go on', () => {
  const roster = Array.from({length: 16}, (_, at) => ({number: at + 1 + 'A'})), teams = new Map(roster.map(({number}, at) => [number, {value: 60 - 3 * at, doubt: 1, strength: (60 - 3 * at) / 10}]));
  const board = new Map(roster.map(({number}) => [number, {skill: {matches: 20}}]));
  board.form = {teams, usual: 60};
  const found = page.solarMatchday.guessedRanking({seasonId: 204, name: 'A Tournament', start: '2027-01-09'}, roster, board);
  if (found.length) {
    assert.equal(new Set(found.map((row) => row.team.number)).size, 16);
    assert.deepEqual(Array.from(found, (row) => row.rank), roster.map((_, at) => at + 1));
  }
  assert.equal(found.length, 16);
  assert.equal(page.solarMatchday.guessedRanking({seasonId: 204, name: 'A Tournament', start: '2027-01-09'}, roster.slice(0, 6), board).length, 0);
});
test('the teams already played: with and against, and the last match', () => {
  const found = page.solarMatchday.met([...played, ...left], '1A', ['1A', '2B', '3C', '5E']);
  assert.deepEqual(Array.from(found.keys()), ['2B', '3C', '5E']);
  assert.deepEqual(Array.from(found.get('3C').with), [0, 1]);
  assert.deepEqual(Array.from(found.get('3C').against), [1, 0]);
  assert.equal(found.get('3C').last, played[2]);
  assert.deepEqual([found.get('3C').own, found.get('3C').other], [50, 90]);
});
test('the odds do not depend on the order of the team list', () => {
  const list = Array.from({length: 16}, (_, at) => at + 1 + 'A'), board = new Map(list.map((number) => [number, {teamNumber: number, skill: {matches: 10}}]));
  board.form = {teams: new Map(list.map((number, at) => [number, {value: 40 - at, doubt: 9, matches: 10, last: 0}]))};
  const event = {seasonId: 204, name: 'A Tournament', start: '2027-01-09'}, [one, two] = [list, [...list].reverse()].map((numbers) => page.solarMatchday.outlook(event, numbers, board));
  for (const number of list) assert.equal(one.get(number).title, two.get(number).title);
});
test('when to watch a team before facing it', () => {
  const see = (number, match) => Array.from(page.solarMatchday.seeBefore([...played, ...left], number, match, '1A'));
  assert.deepEqual(see('4D', left[2]), [left[1]]);
  assert.deepEqual(see('2B', left[2]), []);
  assert.deepEqual(see('6F', left[0]), []);
});
test('odds worked out a little at a time are the same odds', async () => {
  const {playOut, playOutSoon, RULES} = page.solarMatchday, teams = Array.from({length: 30}, (_, at) => ({number: String(at + 1), value: 1 - at / 15, doubt: .05}));
  for (const rules of [RULES.vex, RULES.ftc]) {
    const plain = (rows) => JSON.stringify([...rows].map(([number, {partners, ...row}]) => [number, row, partners()]));
    // Other names, so that the second one is not the saved answer of the first.
    const soon = await playOutSoon(teams, 501, rules);
    assert.equal(plain(playOut(teams.map((team) => ({...team, number: team.number + 'x'})), 501, rules)).replaceAll('x"', '"'), plain(soon));
  }
});
