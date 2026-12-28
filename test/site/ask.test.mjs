import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// The search bar reads questions with rules; these are the ones people type most.
const context = vm.createContext({solarStats: {}, solarScouting: {}, solarTools: {}, solarLists: {}, solarMatchday: {}});
vm.runInContext(readFileSync(new URL('../../site/ask.js', import.meta.url), 'utf8'), context);
const {read, nearNumbers, nearNames, distance, nearby} = context.solarAsk;
const team = (teamNumber, teamName, rank, region = 'California', country = 'United States') => ({teamNumber, teamName, rank, region, country});
const board = new Map([team('1698Z', 'No Way', 29), team('1698V', 'Power Beans', 60), team('98601Y', 'Atlantis', 8), team('6210M', 'Meta Mafia', 3), team('77678A', 'Bulldogs', 12), team('2025X', 'Styrax', 40, 'Texas')].map((row) => [row.teamNumber, row]));
const event = (sku, name, region) => ({sku, name, start: '2027-01-09T05:00:00.000Z', end: '2027-01-09T05:00:00.000Z', location: {city: 'Somewhere', region, country: 'United States'}});
const calendar = [event('RE-1', 'Sunshine Showdown Signature Event', 'Florida'), event('RE-2', 'Lone Star Open', 'Texas')];
const ask = (query) => { const found = read(query, {board, calendar, own: '1698Z'}); return found && JSON.parse(JSON.stringify(found)); };

test('two teams are compared, however it is written', () => {
  for (const query of ['compare 1698z and 98601y', '1698Z vs 98601Y', '1698z 98601y', 'is 1698z better than 98601y?', 'comapre 1698z and 98601 y']) {
    const found = ask(query);
    assert.equal(found.kind, 'compare', query);
    assert.deepEqual(found.teams, ['1698Z', '98601Y'], query);
  }
  assert.deepEqual(ask('compare meta mafia and bulldogs').teams, ['6210M', '77678A']);
});
test('four teams make a match, two on one side make an alliance', () => {
  const match = ask('1698z 98601y vs 6210m 77678a');
  assert.deepEqual([match.kind, match.red, match.blue], ['match', ['1698Z', '98601Y'], ['6210M', '77678A']]);
  assert.equal(ask('1698z and 98601y together').kind, 'together');
});
test('misspelled teams are understood and said out loud', () => {
  assert.deepEqual([...nearNumbers('9860ly', board)], ['98601Y']);
  assert.deepEqual([...nearNumbers('1698q', board)], ['1698Z', '1698V']);
  assert.deepEqual([...nearNames('meta mafa', board)], ['6210M']);
  const found = ask('compare meta mafa and buldogs');
  assert.deepEqual(found.teams, ['6210M', '77678A']);
  assert.equal(found.fixed.length, 2);
  assert.equal(distance('mafia', 'maifa'), 1);
});
test('questions about one team', () => {
  assert.equal(ask('1698z next event').topic, 'next');
  assert.equal(ask('98601y skills').metric, 'skills');
  assert.equal(ask('how many points does 98601y score').metric, 'average');
  assert.equal(ask('how good is my team').team, '1698Z');
  assert.equal(ask('bulldogs').team, '77678A');
});
test('rankings and events with places and dates', () => {
  const best = ask('best autonomous in texas');
  assert.deepEqual([best.kind, best.metric, best.place.name], ['ranking', 'auto', 'Texas']);
  assert.equal(ask('top 5 skills in california').most, 5);
  assert.equal(ask('best defense in ca').place.name, 'California');
  assert.equal(ask('events this weekend').when.name, 'this weekend');
  assert.equal(ask('events in florida').place.name, 'Florida');
  assert.equal(ask('who will win sunshine showdown').event.sku, 'RE-1');
  assert.deepEqual([ask('will bulldogs win sunshine showdown').kind, ask('will bulldogs win sunshine showdown').team], ['outlook', '77678A']);
});
test('an event in the years before', () => {
  const kind = (query) => { const found = ask(query); return found && [found.kind, found.event?.sku]; };
  for (const query of ['who won sunshine showdown last year', 'sunshine showdown history', 'past winners of sunshine showdown', 'who won sunshine showdown']) assert.deepEqual(kind(query), ['past', 'RE-1'], query);
  assert.deepEqual(kind('who will win sunshine showdown'), ['winner', 'RE-1']);
  assert.notEqual(ask('98601y last year')?.kind, 'past');
  const two = [event('RE-8', 'Kalahari Classic Middle School', 'Ohio'), event('RE-9', 'Kalahari Classic High School', 'Ohio')], pick = (query) => read(query, {board, calendar: two, own: ''}).event.sku;
  assert.deepEqual([pick('who will win kalahari classic high school'), pick('who won kalahari classic middle school last year')], ['RE-9', 'RE-8']);
});
test('videos can be asked for', () => {
  assert.deepEqual([ask('watch sunshine showdown').kind, ask('sunshine showdown livestream').event.sku], ['watch', 'RE-1']);
  assert.deepEqual([ask('livestreams').kind, ask('livestreams').event], ['watch', null]);
  assert.equal(ask('1698z').kind, 'team');
  const played = {...event('RE-3', 'Lone Star League', 'Texas'), start: '2026-01-09T05:00:00.000Z', end: '2026-01-10T05:00:00.000Z'};
  const videos = new Map([['RE-3', [{id: 'a'}]]]), found = (known) => read('watch lone star', {board, calendar: [...calendar, played], own: '', videos: known}).event.sku;
  assert.deepEqual([found(videos), found(null)], ['RE-3', 'RE-2']);
});
test('names alone stay an ordinary search', () => {
  for (const query of ['sunshine showdown', 'lone star', 'skills', 'predictor', 'robotics']) assert.equal(ask(query), null, query);
});
test('nearby events are sorted by distance', () => {
  const soon = new Date(Date.now() + 5 * 864e5).toISOString(), at = (name, latitude, longitude) => ({name, start: soon, end: soon, location: {latitude, longitude}});
  context.solarStats.eventGrade = () => 'Blended';
  const found = nearby([at('far', 40.7, -74), at('second', 34.05, -118.24), at('first', 33.68, -117.8)], {latitude: 33.7, longitude: -117.8, country: 'United States'});
  assert.deepEqual([...found].map((row) => row.name), ['first', 'second']);
  assert.match(found[1].away, /miles$/);
});
test('two regions are compared', () => {
  const names = (query) => { const found = ask(query); return found?.kind === 'regions' ? found.places.map((place) => place.name) : found?.kind; };
  for (const query of ['texas vs california', 'compare TX and CA', 'is Texas better than California', 'teams from texas against california', 'texs vs californa']) assert.deepEqual(names(query), ['Texas', 'California'], query);
  assert.equal(names('texas vs texas'), undefined);
  assert.equal(names('1698z vs 98601y'), 'compare');
  assert.equal(names('best teams in texas'), 'ranking');
});
test('what a word means, a place in the ranking and one team’s losses', () => {
  const kinds = (query) => { const found = ask(query); return found && [found.kind, found.team, found.seat, found.want, found.topic, found.metric, found.event?.sku, found.place?.name, found.term?.[1]].filter(Boolean).join(' '); };
  for (const [query, wanted] of [['what is opr', 'meaning OPR'], ['what does CCWM mean?', 'meaning CCWM'], ['what is a solar score', 'meaning Solar score'], ['who is number 1', 'seat 1'], ['who is ranked 5th', null], ['number 3 in texas', 'seat 3 Texas'], ['5th place', 'seat 5'],
    ['when is sunshine showdown', 'info RE-1'], ['where is the lone star open', 'info RE-2'], ['best teams at sunshine showdown', 'field RE-1'], ['who is going to lone star open', 'field RE-2'], ['what rank is 1698z in california', 'placed 1698Z rank California'], ['our rank in our region', 'placed 1698Z rank California'],
    ['when did 1698z last lose', 'games 1698Z lost'], ['who has beaten 1698z', 'games 1698Z lost'], ['1698z biggest win', 'games 1698Z biggest'], ['best wins of 1698z', 'games 1698Z best'], ['teams like 1698z', 'similar 1698Z'], ['who should 1698z pick', 'team 1698Z partners'], ['how many events has 1698z won', 'team 1698Z titles'],
    ['undefeated teams in texas', 'unbeaten Texas'], ['teams that have not lost', 'unbeaten'], ['average score', 'season'], ['is 1698z going to worlds', 'path 1698Z'], ['has 1698z qualified', 'path 1698Z'], ['how long is autonomous', 'points'], ['what is on now', 'events']]) if (wanted) assert.equal(kinds(query), wanted, query);
  assert.equal(ask('who will win sunshine showdown').kind, 'winner');
  assert.equal(ask('best teams in texas').kind, 'ranking');
});
test('last weekend is over, this weekend is not', () => {
  const [past, next] = ['who won last weekend', 'events this weekend'].map((query) => ask(query).when);
  assert.ok(past.to < Date.now() / 864e5 && past.from === past.to - 2 && next.to >= Math.floor(Date.now() / 864e5) - 1 && past.to < next.to);
});
