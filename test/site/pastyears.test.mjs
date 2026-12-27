import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const page = {console, URL, URLSearchParams, localStorage: {getItem: () => null, setItem() {}}, solarScouting: {}};
page.globalThis = page;
vm.createContext(page);
for (const file of ['stats.js', 'pastyears.js']) vm.runInContext(readFileSync(new URL('../../site/' + file, import.meta.url), 'utf8'), page);
const {same, summary, gameOf} = page.solarPastYears;
const event = (name, start, city = 'Orlando', country = 'United States') => ({name, start, location: {city, country}});
const others = Array.from({length: 30}, (_, at) => event('Town ' + at + ' Robotics Classic: High School', '2025-12-' + String(1 + at % 28).padStart(2, '0'), 'Town' + at));

test('finds the same event a year earlier, whatever the season called it', () => {
  const past = [...others, event('Sunshine Showdown VEX V5RC Push Back Signature Event: High School', '2025-12-26'), event('Sunshine Showdown VEX V5RC Push Back Signature Event: Middle School', '2025-12-26'), event('CANCELED: Sunshine Showdown: High School', '2025-12-27')];
  assert.equal(same(event('Sunshine Showdown VEX V5 Robotics Competition Override Signature Event: High School', '2026-12-27'), past).name, past[30].name);
  assert.equal(same(event('Sunshine Showdown Signature Event: Middle School', '2026-12-27'), past).name, past[31].name);
});
test('leaves out events that only sound alike', () => {
  const past = [...others, event('Sunshine Showdown: High School', '2025-06-10'), event('Sunshine Showdown Skills Only: High School', '2025-12-26'), event('Sunshine Showdown: High School', '2025-12-26', 'Sydney', 'Australia')];
  assert.equal(same(event('Sunshine Showdown: High School', '2026-12-27'), past), null);
  assert.equal(same(event('A Brand New Event', '2026-12-27'), past), null);
});
test('a year in short: who won, and how far every team got', () => {
  const game = (round, red, blue, scores, more = {}) => ({round, completed: true, name: round, started: '2025-12-28T10:00:00Z', alliances: [{color: 'red', score: scores[0], teams: red.map((number) => ({number}))}, {color: 'blue', score: scores[1], teams: blue.map((number) => ({number}))}], ...more});
  const data = {event: {divisions: [{id: 1}]}, standings: ['1A', '2B', '3C', '4D', '5E'].map((number, at) => ({rank: at + 1, team: {number}})), matches: [game('qualification', ['1A', '5E'], ['2B', '3C'], [90, 20]), game('finals', ['1A', '3C'], ['2B', '4D'], [70, 60])]};
  const found = summary([data]);
  assert.deepEqual([Array.from(found.champions), Array.from(found.finalists), found.high, found.teams.size], [['1A', '3C'], ['2B', '4D'], 90, 5]);
  assert.deepEqual([found.teams.get('3C').finish, found.teams.get('3C').seed, found.teams.get('5E').finish], ['Champions', 3, '']);
  // Two divisions: their winners, until the finals between them are known.
  const second = {division: {id: 2, name: 'Treats'}, standings: [], matches: [game('finals', ['6F', '7G'], ['8H', '9I'], [50, 40])]}, two = [{...data, division: {id: 1, name: 'Sweets'}}, second];
  assert.deepEqual([Array.from(summary(two).champions), Array.from(summary(two).winners, (row) => row.division + row.teams[0]), summary(two).teams.get('1A').finish], [[], ['Sweets1A', 'Treats6F'], 'Division champions']);
  const all = summary([...two, {division: {id: 100, name: 'Overall Finals'}, matches: [game('finals', ['1A', '3C'], ['6F', '7G'], [30, 44])]}]);
  assert.deepEqual([Array.from(all.champions), Array.from(all.finalists), all.teams.get('6F').finish, all.teams.get('1A').finish, all.teams.size], [['6F', '7G'], ['1A', '3C'], 'Champions', 'Finalists', 9]);
  assert.equal(summary([{matches: []}]), null);
  assert.equal(gameOf('VEX V5 Robotics Competition 2025-2026: Push Back'), '2025\u201326 Push Back');
});
