import assert from 'node:assert/strict';
import {test} from 'node:test';
import {eventVideos, nameFit, shownEvent} from '../../scripts/find-linked-streams.mjs';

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
