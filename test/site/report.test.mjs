import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {console, isFtc: () => false, isRecf: () => false, isVex: () => true, dateRange: () => 'Nov 1', locationText: () => 'Ohio', shortEvent: (name) => name, escape: (value) => String(value).replace(/[&<>"]/g, (mark) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[mark])};
page.globalThis = page;
vm.createContext(page);
for (const name of ['stats.js', 'report.js']) vm.runInContext(readFileSync(new URL('../../site/' + name, import.meta.url), 'utf8'), page);
const R = page.solarReport;
const team = (number) => ({id: Number.parseInt(number, 10), number}), side = (color, teams, score) => ({color, score, teams: teams.map(team)});
const match = (id, name, round, red, blue, scores) => ({id, name, round, completed: true, scheduled: new Date(Date.UTC(2026, 10, 1, 12, id)).toISOString(), alliances: [side('red', red, scores[0]), side('blue', blue, scores[1])]});
const matches = [match(1, 'Qualifier #1', 'qualification', ['1A', '2B'], ['3C', '4D'], [80, 40]), match(2, 'Qualifier #2', 'qualification', ['3C', '2B'], ['1A', '4D'], [70, 50]), match(3, 'Final #1-1', 'finals', ['1A', '2B'], ['3C', '4D'], [90, 60])];
const standings = ['1A', '2B', '3C', '4D'].map((number, at) => ({team: team(number), rank: at + 1, wins: 1, losses: 1, ties: 0, opr: 40 - at}));
const own = [[0, 'red', '2B', ['3C', '4D'], 80, 40], [1, 'blue', '4D', ['3C', '2B'], 50, 70], [2, 'red', '2B', ['3C', '4D'], 90, 60]].map(([at, color, partner, rivals, mine, other]) => ({match: matches[at], color, partners: [partner], rivals, own: mine, other, done: true}));

test('the notebook report holds the whole event and escapes names', () => {
  const html = R.eventHtml({event: {name: 'Fall <b>Open</b>', seasonId: 204}, matches, standings, board: new Map([['2B', {teamName: 'Nuts & Bolts'}]]), skills: [{team: team('1A'), type: 'driver', score: 60}, {team: team('1A'), type: 'driver', score: 45}, {team: team('1A'), type: 'programming', score: 30}],
    awards: [{title: 'Tournament Champions (V5)', recipients: ['1A', '2B']}, {title: 'Design Award', recipients: ['3C']}]}, own, '1A');
  for (const part of ['1st of 4', '1–1', 'Champion, alliance 1', '73.3 (event 65.0)', '90 (driver 60, autonomous 30)', '40.0 (1st)', 'Nuts &amp; Bolts', 'Fall &lt;b&gt;Open', '<td>Lost</td>'.slice(4, 8)]) assert.ok(html.includes(part), part);
  assert.ok(!html.includes('Design Award'));
  assert.equal(html.split('<tr><td>').length - 1, 3);
});
test('a team that missed the playoffs is told so, and nothing is said before them', () => {
  assert.equal(R.playoffText(matches, standings, '9Z'), 'Not in the playoffs');
  assert.equal(R.playoffText(matches.slice(0, 2), standings, '1A'), '');
});
test('a team sheet counts each event and escapes what teams wrote', () => {
  Object.assign(page, {shortMatch: (one) => one.name, autoWord: () => 'Autonomous', solarScouting: {ratedParts: () => [{label: 'Scoring', share: .9, text: '40.0', rank: 3}], autoText: String},
    solarScout: {eventsWith: () => [{season: 204, last: 5, row: {notes: ['Drops <pins>']}}]}});
  const html = R.teamHtml({team: {number: '1A', teamName: 'A & B', organization: 'School', location: {}}, season: 204, matches: matches.map((one) => ({...one, event: {id: 7, name: 'Fall Open'}})), board: new Map([['1A', {rank: 12, opr: 40, dpr: 20}]]), teams: null});
  for (const part of ['#12', 'A &amp; B', 'Drops &lt;pins&gt;', '<td>Fall Open</td><td>2–1</td><td>73.3</td><td>90</td>', 'left:90.0%']) assert.ok(html.includes(part), part);
  assert.ok(!html.includes('Last 10<'));
});
test('the summary for a chat', () => {
  const text = R.eventText({event: {name: 'Fall Open', seasonId: 204}, matches, standings, board: new Map([['1A', {teamName: 'Gulls'}]]), skills: [{team: team('1A'), type: 'driver', score: 60}], awards: [{title: 'Design Award', recipients: ['1A']}]}, own, '1A', 'https://skyloft.tech/x');
  assert.deepEqual(text.split('\n'), ['1A Gulls at Fall Open, Nov 1', 'Qualification rank: 1st of 4', 'Record: 1–1', 'Playoffs: Champion, alliance 1, with 2B', 'Average score: 73.3 (event 65.0)', 'Best score: 90', 'Skills: 60 (driver 60, autonomous 0)', 'Awards: Design Award', 'https://skyloft.tech/x']);
});
test('the matches still to play as text for a chat', () => {
  const left = [{match: {name: 'Q7'}, color: 'red', partners: ['2B'], rivals: ['3C', '4D'], chance: .614, time: null}, {match: {name: 'Q19'}, color: 'blue', partners: [], rivals: ['5E'], chance: null, time: null}];
  assert.equal(R.scheduleText({name: 'Fall Open'}, left, '1A', 'https://solar.test/x'), '1A at Fall Open\nQ7, red with 2B, against 3C 4D, 61% to win\nQ19, blue, against 5E\nhttps://solar.test/x');
});
