import assert from 'node:assert/strict';
import {test} from 'node:test';
import {eventVideos, nameFit, searchedEvent, shownEvent} from '../../scripts/find-linked-streams.mjs';
import {joined} from '../../scripts/find-streams.mjs';

const at = (minute) => new Date(Date.UTC(2026, 11, 5, 14, minute)).toISOString();
const page = (name, count = 12) => ({event: {sku: name, name, start: '2026-12-05T05:00:00Z', end: '2026-12-05T05:00:00Z'}, divisions: [{id: 1, name: 'Default', matches: Array.from({length: count}, (_, index) => ({id: index + 1, completed: true, started: at(30 + 7 * index), division: {id: 1}}))}]});

test('a channel with several events a day gives each stream to the one its title names', () => {
  const events = ['Powhatan Qualifier I', 'Powhatan Qualifier II', 'Washington DC Qualifier I'].map((name) => ({page: page(name), own: true, holds: true})), shown = (title, together = true) => shownEvent(title, events, together)?.event.name ?? null;
  assert.equal(shown('2026 Powhatan Qualifier I'), 'Powhatan Qualifier I');
  assert.equal(shown('2026 Powhatan Qualifier II'), 'Powhatan Qualifier II');
  assert.equal(shown('2026 Washington DC Qualifier I'), 'Washington DC Qualifier I');
  assert.equal(shown('2026 Manassas Qualifier'), null);
  assert.equal(shown('Seminário TELECOM'), null);
  assert.equal(shown('FLL Powhatan Qualifier I'), null);
  assert.equal(nameFit('FTC Iowa Iris League Meet', 'Iris Ames'), .5);
});
test('the only event on a channel that day may have a plain title', () => {
  const only = [{page: page('Whitewater RoboRage'), own: true, holds: true}];
  assert.ok(shownEvent('FTC live stream', only, false));
  assert.equal(shownEvent('FTC live stream', only, true), null);
  assert.equal(shownEvent('FTC live stream', [{...only[0], own: false}], false), null);
  assert.equal(shownEvent('FTC live stream', [{...only[0], holds: false}], false), null);
});
test('matches are placed by the clock, and streams of other days are left out', () => {
  const event = page('Whitewater RoboRage'), known = {aaaaaaaaaaa: {start: at(0), end: at(200), title: 'All day', plays: true, length: 200 * 60}, bbbbbbbbbbb: {start: '2025-12-05T14:00:00Z', end: '2025-12-05T20:00:00Z', title: 'Last year', plays: true, length: 21600}, ccccccccccc: {start: at(60), end: at(150), title: 'Second camera', plays: true, length: 90 * 60}};
  const found = eventVideos(event, ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc'], [], known);
  assert.deepEqual(found.map((video) => [video.id, video.placed]), [['aaaaaaaaaaa', 12], ['ccccccccccc', 0]]);
  assert.equal(found[0].clock[1], Date.parse(at(0)) / 1000);
});
test('a searched stream goes to the event it is named after, and only while its matches were played', () => {
  const near = (name, city, region) => { const one = page(name); one.event.location = {city, region}; return one; };
  const events = [near('CTEEA Masuk HS Qualifier', 'Monroe', 'Connecticut'), near('Zinnia Iowa City', 'Iowa City', 'Iowa'), near('West Michigan Meet 4', 'Grand Rapids', 'Michigan'), near('West Michigan Meet 5', 'Grand Rapids', 'Michigan')];
  const show = (title, more = {}, by = '', kind = 'recf') => searchedEvent({title, by, start: at(0), end: at(200), ...more}, events, new Map(), kind)?.event.name ?? null;
  assert.equal(show('CTEEA RECF Masuk High School Pinnacle Qualifier'), 'CTEEA Masuk HS Qualifier');
  assert.equal(show('CTEEA RECF Masuk High School Pinnacle Qualifier', {start: '2026-12-04T14:00:00Z', end: '2026-12-04T20:00:00Z'}), null);
  assert.equal(show('VEX V5 Masuk Qualifier CTEEA'), null);
  assert.equal(show('Masuk robotics 2025 CTEEA'), null);
  assert.equal(show('BIOBUZZ Masuk CTEEA Qualifier'), null);
  // A state's name says little about which of its events this is.
  assert.equal(show('FTC Iowa Milkweed League Meet 3', {}, 'FTC Iowa', 'ftc'), null);
  assert.equal(show('West Michigan FTC League Meet 5', {}, 'Grand Rapids robots', 'ftc'), 'West Michigan Meet 5');
});
test('two lists of a season become one, and nothing found is lost', () => {
  const online = {generated: '2026-12-27T09:00Z', channels: ['b'], swept: {'1.0': 2}, events: {A: [{id: 'one', placed: 5}], B: [{id: 'two', placed: 3}]}}, home = {generated: '2026-12-26T09:00Z', channels: ['a'], pages: {'/x': 'a'}, events: {A: [{id: 'one', placed: 9}, {id: 'three', placed: 1}], C: [{id: 'four'}]}};
  const both = joined(online, home);
  assert.deepEqual(Object.fromEntries(Object.entries(both.events).map(([sku, list]) => [sku, list.map(({id, placed}) => id + (placed || ''))])), {A: ['one9', 'three1'], B: ['two3'], C: ['four']});
  assert.deepEqual([both.channels, both.pages, both.generated], [['a', 'b'], {'/x': 'a'}, online.generated]);
  assert.equal(joined(null, home), home); assert.deepEqual(joined(null, null), {});
});
