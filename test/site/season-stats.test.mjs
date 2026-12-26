import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

// The site's scripts are plain classic scripts that share one global, like in the page.
const page = {console};
page.globalThis = page;
vm.createContext(page);
for (const name of ['stats.js', 'plots.js']) vm.runInContext(readFileSync(new URL('../../site/' + name, import.meta.url), 'utf8'), page);
const S = page.solarStats;

let nextId = 1;
const team = (number) => ({id: Number(number), number: String(number)});
function match(matchNumber, red, redScore, blueScore, blue, {round = 'qualification', forecast} = {}) {
  return {id: nextId++, round, matchNumber, instance: 1, completed: true, started: new Date(Date.UTC(2026, 9, 3, 9, matchNumber * 6)).toISOString(),
    alliances: [{color: 'red', score: redScore, teams: red.map(team)}, {color: 'blue', score: blueScore, teams: blue.map(team)}], forecast};
}
// What the official table would say: disqualified teams get nothing, and their opponents the win.
function standings(matches, out = new Map(), uncounted = new Map()) {
  const rows = new Map();
  for (const game of matches) for (const [own, other] of [[0, 1], [1, 0]]) for (const entry of game.alliances[own].teams) {
    if (uncounted.get(game.id)?.includes(entry.id)) continue;
    const row = rows.get(entry.id) || {team: entry, wins: 0, losses: 0, ties: 0, totalPoints: 0, highScore: 0};
    rows.set(entry.id, row);
    const gone = (id) => out.get(game.id)?.includes(id), mine = game.alliances[own].score, theirs = game.alliances[other].score;
    if (gone(entry.id)) { row.losses++; continue; }
    row.totalPoints += mine;
    row.highScore = Math.max(row.highScore, mine);
    if (mine > theirs || game.alliances[other].teams.some((rival) => gone(rival.id))) row.wins++;
    else if (mine < theirs) row.losses++; else row.ties++;
  }
  return [...rows.values()];
}
// Eight teams, eight matches, every score different enough to tell apart.
const schedule = () => [
  match(1, [1, 2], 91, 40, [3, 4]), match(2, [5, 6], 33, 72, [7, 8]), match(3, [1, 3], 58, 58, [5, 7]), match(4, [2, 4], 17, 64, [6, 8]),
  match(5, [1, 5], 103, 22, [4, 8]), match(6, [2, 7], 49, 81, [3, 6]), match(7, [1, 8], 76, 35, [2, 6]), match(8, [3, 5], 29, 44, [4, 7]),
];
const named = (found, matches) => matches.flatMap((game) => [...(found.get(game.id) || [])].map((id) => game.matchNumber + ':' + id)).sort();

test('nobody is called disqualified when the official table matches the scores', () => {
  const games = schedule();
  assert.equal(S.disqualifications(games, standings(games)).size, 0);
});

test('a disqualified robot is found from its missing points and the win its opponents got', () => {
  const games = schedule(), out = new Map([[games[4].id, [5]]]);
  assert.deepEqual(named(S.disqualifications(games, standings(games, out)), games), ['5:5']);
});

test('a tie turns into a win for the other side too', () => {
  const games = schedule(), out = new Map([[games[2].id, [3]]]);
  assert.deepEqual(named(S.disqualifications(games, standings(games, out)), games), ['3:3']);
});

test('a last match that does not count for a team is not mistaken for a disqualification', () => {
  const games = schedule(), uncounted = new Map([[games[7].id, [3]]]);
  assert.equal(S.disqualifications(games, standings(games, new Map(), uncounted)).size, 0);
});

test('an official table that cannot be explained is left alone', () => {
  const games = schedule(), rows = standings(games).map((row) => ({...row, wins: 0, losses: row.wins + row.losses + row.ties, ties: 0}));
  assert.equal(S.disqualifications(games, rows).size, 0);
});

test('win chances are symmetric, rise with the rating and never claim to be certain', () => {
  const rated = (mean) => ({mean, uncertainty: 4});
  const even = S.winChance([rated(25), rated(25)], [rated(25), rated(25)]);
  const some = S.winChance([rated(30), rated(25)], [rated(25), rated(25)]);
  const huge = S.winChance([rated(80), rated(80)], [rated(5), rated(5)]);
  assert.ok(Math.abs(even - .5) < 1e-6);
  assert.ok(some > .55 && some < .75);
  assert.ok(huge > .9 && huge < .906);
  assert.ok(Math.abs(some + S.winChance([rated(25), rated(25)], [rated(30), rated(25)]) - 1) < 1e-6);
});

test('scoring counts for matches still to play, and never for finished ones', () => {
  const row = (opr, dpr, scoredMatches = 30) => ({skill: {mean: 25, uncertainty: 4, rating: 13}, opr, dpr, scoredMatches, averagePoints: 60});
  const board = new Map([['1', row(50, 20)], ['2', row(45, 25)], ['3', row(20, 35)], ['4', row(25, 30)], ['5', {skill: {mean: 25, uncertainty: 4}}]]);
  board.typical = S.typicalScore([...board.values()]);
  assert.equal(board.typical, 60);
  const teams = (...names) => names.map((name) => S.teamOf(board, name));
  const [strong, weak] = [teams('1', '2'), teams('3', '4')];
  const chance = S.winChance(strong, weak);
  assert.ok(chance > .7 && chance <= .95, String(chance));
  assert.ok(Math.abs(chance + S.winChance(weak, strong) - 1) < 1e-9);
  assert.ok(S.expectedScore(strong, weak, 60) > 80 && S.expectedScore(weak, strong, 60) < 60);
  // One team without scoring numbers: ratings alone, and no made-up score.
  assert.equal(S.expectedScore(teams('1', '5'), weak, 60), null);
  assert.ok(Math.abs(S.winChance(teams('1', '5'), weak) - .5) < 1e-6);
  const next = {completed: false, forecast: {red: .5}, alliances: [['red', '1', '2'], ['blue', '3', '4']].map(([color, ...names]) => ({color, teams: names.map((number) => ({number}))}))};
  assert.ok(S.redChance(next, board) > .7);
  assert.equal(S.redChance({...next, completed: true}, board), .5);
  assert.equal(S.redChance(next), .5);
});

test('a forecast sent with a match is made honest the same way', () => {
  const chance = (red) => S.redChance({forecast: {red}});
  assert.equal(chance(undefined), null);
  assert.equal(chance(.5), .5);
  assert.ok(Math.abs(chance(.95) - .845) < .01, String(chance(.95)));
  assert.ok(Math.abs(chance(.95) + chance(.05) - 1) < 1e-6);
});

test('0–0 is a match that was not played, and practice does not count', () => {
  const games = S.played([match(1, [1, 2], 0, 0, [3, 4]), match(2, [1, 2], 12, 0, [3, 4]), match(3, [1, 2], 50, 40, [3, 4], {round: 'practice'})]);
  assert.equal(games.length, 1);
  assert.equal(games[0].margin, 12);
});

test('Autonomous Win Points are what is left after wins and ties, and unknown for leagues', () => {
  const row = {wins: 5, losses: 2, ties: 1, wp: 14};
  assert.equal(S.autoWinPoints(row), 3);
  assert.equal(S.autoWinPoints(row, true), null);
});

test('a team without autonomous numbers is unknown, not zero', () => {
  assert.equal(S.autoShare(null, 1, 204), null);
  assert.equal(S.autoShare(0, 8, 204), 0);
  assert.equal(S.autoShare(48, 8, 204), .5);
});

test('axis steps are round numbers that reach past the data', () => {
  for (const [low, high] of [[0, 280], [0, 7], [-60, 240], [35, 98], [0, .9]]) {
    const {step} = S.plots.ticks(low, high, 5);
    const lead = step / 10 ** Math.floor(Math.log10(step) + 1e-9);
    assert.ok([1, 2, 2.5, 5].some((value) => Math.abs(value - lead) < 1e-6), 'step ' + step);
  }
});

const season = JSON.parse(readFileSync(new URL('../../site/data/trends/204.json', import.meta.url), 'utf8'));
const teams = JSON.parse(readFileSync(new URL('../../site/data/team-stats/204.json', import.meta.url), 'utf8'));

test('the season file agrees with itself', () => {
  const t = season.totals, add = (list) => list.reduce((total, value) => total + value, 0);
  assert.equal(t.red + t.blue + t.ties, t.matches);
  assert.equal(t.qualifications + t.eliminations, t.matches);
  assert.equal(add(season.calibration.map((row) => row.matches)), t.forecast);
  assert.equal(add(season.calibration.map((row) => row.won)), t.favorites);
  assert.equal(add(season.histogram.winning), t.matches - t.ties);
  assert.equal(Object.keys(teams.teams).length, t.teams);
  assert.equal(Object.keys(season.events).length, t.events);
});

test('the season’s forecasts come true about as often as they say', () => {
  for (const {from, matches, won} of season.calibration) {
    if (matches < 500) continue;
    assert.ok(Math.abs(100 * won / matches - (from + 2.5)) < 3, from + '%: ' + (100 * won / matches).toFixed(1));
  }
});

test('a table file quotes commas and never lets a cell run as a formula', () => {
  assert.equal(S.csv([['Team', 'Name'], ['1A', 'Gears, Inc "B"'], ['2B', '=1+1'], ['3C', '-Synt4x'], ['4D', '-2.1'], ['5E', '+3%']]),
    'Team,Name\r\n1A,"Gears, Inc ""B"""\r\n2B,\'=1+1\r\n3C,\'-Synt4x\r\n4D,-2.1\r\n5E,+3%\r\n');
});

test('a countdown reads like a person would say it', () => {
  page.solarScouting = {}; page.solarTools = {};
  vm.runInContext(readFileSync(new URL('../../site/matchday.js', import.meta.url), 'utf8'), page);
  const {until, teamMatches} = page.solarMatchday, now = Date.UTC(2026, 9, 3, 9), at = (minutes) => until(now + minutes * 60000, now);
  assert.deepEqual([at(0), at(12), at(60), at(125), at(1440), at(2 * 1440), at(-10), at(-300)],
    ['now', 'in 12 min', 'in 1 h', 'in 2 h 5 min', 'in 1 day', 'in 2 days', 'due 10 min ago', 'due earlier']);
  assert.equal(until(NaN), '');
  // The same match, seen from either side.
  const game = match(4, [1, 2], 30, 50, [3, 4], {forecast: {red: .5}});
  const [red] = teamMatches([game], '1'), [blue] = teamMatches([game], '4');
  assert.deepEqual([red.own, red.other, red.partners.join(), red.rivals.join()], [30, 50, '2', '3,4']);
  assert.deepEqual([blue.own, blue.other, blue.partners.join(), blue.rivals.join()], [50, 30, '3', '1,2']);
  assert.ok(Math.abs(red.chance + blue.chance - 1) < 1e-9);
});

test('playoff odds add up, and the bracket keeps the top seeds apart', () => {
  const {titleOdds, bracketOrder, allianceCount, selection} = page.solarMatchday, total = (list, key) => list.reduce((sum, row) => sum + row[key], 0);
  assert.deepEqual([...bracketOrder(8)], [1, 8, 4, 5, 2, 7, 3, 6]);
  assert.deepEqual([90, 32, 28, 20, 13].map(allianceCount), [16, 16, 12, 8, 6]);
  for (const count of [2, 5, 8, 12, 16]) {
    const even = titleOdds(count, () => .5);
    assert.ok(Math.abs(total(even, 'title') - 1) < 1e-9 && Math.abs(total(even, 'final') - 2) < 1e-9);
    if (count >= 4) assert.ok(Math.abs(total(even, 'semis') - 4) < 1e-9);
  }
  // With 12 alliances the first four skip a round, so an even match gives them twice the chance.
  const twelve = titleOdds(12, () => .5);
  assert.deepEqual([twelve[0].title, twelve[11].title], [.125, .0625]);
  assert.equal(titleOdds(8, (a, b) => a < b ? 1 : 0)[0].title, 1);
  const strength = (team) => ({A: 1, B: 2, C: 9, D: 3, E: 4, F: 5})[team];
  const plan = (picks) => selection(['A', 'B', 'C', 'D', 'E', 'F'], 3, picks, strength).alliances.map((row) => row.captain + row.partner).join();
  assert.equal(plan({}), 'AC,BF,DE');
  assert.equal(plan({A: 'B'}), 'AB,CF,DE');
  assert.equal(plan({A: 'B', B: 'C', C: 'D'}), 'AB,CD,EF');
});

test('a shared pick list survives the trip, and anything odd in a link is dropped', () => {
  Object.assign(page, {TextEncoder, TextDecoder, btoa, atob});
  vm.runInContext(readFileSync(new URL('../../site/tools.js', import.meta.url), 'utf8'), page);
  const {packPicks, unpackPicks} = page.solarTools, plain = (value) => JSON.parse(JSON.stringify(value));
  const wants = {overall: 3, scoring: 0, defense: 1, auto: 1, steady: 1, skills: 1};
  const saved = {mine: '1698Z', wants, marks: {'2982X': 'want', '7983C': 'taken'}, notes: {'2982X': 'Fast goals – très bien 机器人'}};
  const text = packPicks({...saved, hide: true});
  assert.match(text, /^[\w-]+$/);
  assert.deepEqual(plain(unpackPicks(text)), saved);
  const odd = plain(unpackPicks(packPicks({mine: '<b>', wants: {overall: 99}, marks: {'1A': 'evil', '<img>': 'want', '2B': 'no'}, notes: {'3C': 'x'.repeat(500), '4D': {}}})));
  assert.deepEqual([odd.mine, odd.wants.overall, odd.marks, odd.notes['3C'].length, odd.notes['4D']], ['', 2, {'2B': 'no'}, 160, undefined]);
  assert.equal(unpackPicks('not a list'), null);
});

test('a calendar file covers whole days and keeps every line short', () => {
  const file = page.solarMatchday.calendarFile({sku: 'RE-V5RC-26-1', name: 'Sunshine; Showdown, 第十七届VEX机器人竞赛BDS锦标赛厦门站 with a very long name indeed', start: '2026-12-27T05:00:00.000Z', end: '2026-12-29T05:00:00.000Z', location: {city: 'Orlando', region: 'Florida'}}, 'https://skyloft.tech/event/RE-V5RC-26-1');
  assert.match(file, /DTSTART;VALUE=DATE:20261227\r\nDTEND;VALUE=DATE:20261230\r\n/);
  assert.match(file, /SUMMARY:Sunshine\\; Showdown\\, /);
  assert.match(file, /LOCATION:Orlando\\, Florida\r\n/);
  assert.ok(file.split('\r\n').every((line) => new TextEncoder().encode(line).length <= 75));
});

test('a match that was skipped does not stay the next one', () => {
  const {nextMatch} = page.solarMatchday, row = (id, done) => ({id, done});
  assert.equal(nextMatch([row(1, true), row(2, false), row(3, true), row(4, false), row(5, false)]).id, 4);
  assert.equal(nextMatch([row(1, true), row(2, false), row(3, true)]).id, 2);
  assert.equal(nextMatch([row(1, true)]), undefined);
});

test('the odds of winning an event favor strong teams and always count two winners', () => {
  const {titleChances} = page.solarMatchday;
  const teams = Array.from({length: 24}, (_, at) => ({number: 'T' + at, mean: at ? 25 : 45, uncertainty: 3}));
  const chance = titleChances(teams), rest = [...chance.values()].slice(1);
  assert.ok(Math.abs([...chance.values()].reduce((sum, value) => sum + value, 0) - 2) < 1e-9);
  assert.ok(chance.get('T0') > .4 && Math.max(...rest) < .2, String(chance.get('T0')));
  // The same teams always give the same answer.
  assert.deepEqual([...titleChances(teams.map((team) => ({...team, extra: 1})))], [...chance]);
});
