import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {console, Intl};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/agenda.js', import.meta.url), 'utf8'), page);
const A = page.solarAgenda;
const florida = {city: 'Orlando', region: 'Florida', country: 'United States', longitude: -81.4, latitude: 28.4};
const event = (start, end = start, location = florida) => ({sku: 'X', start: start + 'T05:00:00.000Z', end: end + 'T05:00:00.000Z', location});
const what = (state) => state && (state.over ? 'over' : state.now || '> ' + state.next + ' ' + new Date(state.at).toISOString().slice(5, 16));

test('a three-day agenda without am or pm says what is on, and what comes next overnight', () => {
  const three = event('2026-12-27', '2026-12-29'), text = 'Sunday\n5:00 Doors Open\nCheck-in, Inspections, and Skills and Practice Fields open.\n9:00 Doors Close\nMonday\n7:30 Doors Open\n8:30 Opening Ceremony and Drivers Meeting\n9:15 Qualification Matches Begin\n12:15 Lunch (Skills and Judging Closed)\n1:30 Qualification Matches Resume\n6:35 Qualification Matches End - Skills Closed\n7:00 Doors / Pits closed\n*Interviews all day\nTuesday\n9:00 Qualifications Matches Resume\n10:30 Qualifications Matches End / Skills End\n11:00 Alliance selection\n12:00 Lunch / practice fields open for qualified teams\n1:00 Elimination Matches Begin (Some Awards will be presented)\n3:00 Elimination Matches End\n3:30 Final Awards\n4:30 Doors Close';
  const at = (day, clock) => what(A.during(three, text, Date.parse(`2026-12-${day}T${clock}:00-05:00`)));
  assert.equal(at(27, '12:00'), '> Check-in 12-27T22:00');
  assert.equal(at(27, '17:30'), 'Check-in');
  assert.equal(at(27, '22:00'), '> Qualifiers 12-28T14:15');
  assert.deepEqual(['08:45', '11:00', '12:30', '15:00'].map((clock) => at(28, clock)), ['Opening ceremony', 'Qualifiers', 'Lunch', 'Qualifiers']);
  assert.deepEqual(['10:45', '11:10', '12:10', '14:00', '15:40', '17:00'].map((clock) => at(29, clock)), ['> Alliance selection 12-29T16:00', 'Alliance selection', 'Lunch', 'Eliminations', 'Awards', 'over']);
});
test('the whole agenda as days, with what is over and what is on', () => {
  const three = event('2026-12-27', '2026-12-28'), text = 'Sunday\n5:00 PM Check-in\n9:00 PM Doors Close\nMonday\n8:30 AM Opening Ceremony\n9:15 AM Qualification Matches\n12:15 PM Lunch';
  const days = (clock) => JSON.parse(JSON.stringify(A.plan(three, text, Date.parse(clock))));
  assert.deepEqual(days('2026-12-27T10:00:00-05:00').map((day) => day.items.map((item) => item.text)), [['Check-in'], ['Opening Ceremony', 'Qualification Matches', 'Lunch']]);
  assert.deepEqual(days('2026-12-28T10:00:00-05:00').map((day) => day.items.map((item) => item.on ? 'on' : item.past ? 'past' : '')), [['past'], ['past', 'on', '']]);
  assert.equal(new Date(days('2026-12-28T10:00:00-05:00')[1].at).toISOString(), '2026-12-28T13:30:00.000Z');
  assert.deepEqual(days('2026-12-28T20:00:00-05:00')[1].items.map((item) => item.on), [false, false, false]);
  assert.equal(A.schedule(three, 'To be announced'), '');
});
test('times beside, above and below what they are for, in any clock', () => {
  const one = event('2027-01-16'), at = (text, clock, where = one) => what(A.during(where, text, A.moment(Date.UTC(2027, 0, 16), clock * 60, A.zoneOf(where.location))));
  assert.equal(at('8:00 AM - 9:00 AM Check-in\n9:15 - 11:30 - Qualifying Matches\n11:30 - 12:30 - Lunch\n1:00 - 3:00 - Elimination Matches', 14), 'Eliminations');
  assert.equal(at('From\nTo\n8:30 AM\n9.00 AM\nInspection\n10:00 AM\n1:00 PM\nQualifying Rounds + Robot Skills\n1:00 PM\n1:40 PM\nLunch', 12), 'Qualifiers');
  assert.equal(at('Check-in: 8:00 AM - 9:00 AM\nQualification matches: 9:30 AM - 12:00 PM\nLunch: 12:00 PM', 10), 'Qualifiers');
  assert.equal(at('08:30\u2060–\u206010:30\nTeam Check-in\n10:45\u2060–\u206011:15\nOpening Ceremony\n13:30\u2060–\u206014:45\nQualification Matches & Judging', 14), 'Qualifiers');
  // "12:00 AM" for lunch, and skills that open in the middle of the matches.
  assert.equal(at('9:00 AM Qualification Matches\n10:00 Skills Field Opens\n12:00 AM - 12:30 PM Lunch\n12:30 PM Qualification Matches', 11), 'Qualifiers');
  assert.equal(at('9:00 AM Qualification Matches\n10:00 Skills Field Opens\n12:00 AM - 12:30 PM Lunch\n12:30 PM Qualification Matches', 12.2), 'Lunch');
});
test('an agenda that cannot be read for sure says nothing', () => {
  const one = event('2027-01-16'), two = event('2027-01-16', '2027-01-17');
  assert.equal(A.during(one, 'This agenda is TBD. We will update soon.'), null);
  assert.equal(A.during(one, 'Event runs 9AM-8:30PM. Teams will sign up for a block.'), null);
  // Two days and no word which is which.
  assert.equal(A.during(two, '8:00 AM Check-in\n9:00 AM Qualification Matches\n12:00 PM Lunch\n1:00 PM Finals'), null);
  assert.equal(A.during({...one, location: {country: 'Nowhere'}}, '8:00 AM Check-in\n9:00 AM Qualification Matches\n12:00 PM Lunch'), null);
});
test('every place has its own clock', () => {
  const zone = (region, longitude, latitude = 40) => A.zoneOf({country: 'United States', region, longitude, latitude});
  assert.deepEqual([zone('Florida', -81), zone('Florida', -87), zone('Tennessee', -86.8), zone('Tennessee', -84), zone('Indiana', -86.1), zone('Indiana', -87.3), zone('Texas', -97), zone('Texas', -106.4), zone('Idaho', -116.2, 43.6), zone('Idaho', -116.8, 47.7), zone('Arizona', -112)],
    ['America/New_York', 'America/Chicago', 'America/Chicago', 'America/New_York', 'America/New_York', 'America/Chicago', 'America/Chicago', 'America/Denver', 'America/Denver', 'America/Los_Angeles', 'America/Phoenix']);
  assert.equal(A.zoneOf({country: 'China', region: 'Shanghai'}), 'Asia/Shanghai');
  assert.equal(new Date(A.moment(Date.UTC(2027, 2, 14), 9 * 60, 'America/New_York')).toISOString(), '2027-03-14T13:00:00.000Z');
  assert.equal(A.dayOf({start: '2026-12-27T05:00Z', end: '2026-12-29T05:00Z'}, new Date(2026, 11, 28, 9)), 'Day 2 of 3');
  assert.equal(A.dayOf({start: '2026-12-27T05:00Z', end: '2026-12-27T05:00Z'}, new Date(2026, 11, 27, 9)), 'Today');
});
test('every zone in the list is a real one', () => {
  const zones = new Set([...readFileSync(new URL('../../site/agenda.js', import.meta.url), 'utf8').matchAll(/'((?:America|Asia|Europe|Africa|Pacific|Australia)\/[\w/]+)'/g)].map((found) => found[1]));
  for (const zone of zones) assert.doesNotThrow(() => new Intl.DateTimeFormat('en-US', {timeZone: zone}), zone);
});
