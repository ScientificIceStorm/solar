import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../../site/_worker.js';

async function ask(path, body) {
  const before = globalThis.fetch;
  globalThis.fetch = async () => Response.json(body);
  try { const response = await worker.fetch(new Request('https://solar.test' + path), {SOLAR_API_ORIGIN: 'https://solar-origin.example', SOLAR_ORIGIN_TOKEN: 'test'}, {waitUntil() {}}); return {response, text: await response.text()}; } finally { globalThis.fetch = before; }
}
const events = [
  {sku: 'RE-V5RC-26-4952', name: 'Sunshine Showdown, High School™', start: '2026-12-28T05:00:00.000Z', end: '2026-12-30T05:00:00.000Z', location: {venue: 'Hall; North', city: 'Orlando', region: 'Florida', country: 'United States'}},
  {sku: 'RE-V5RC-26-1', name: 'A League', start: '2026-10-03T04:00:00.000Z', end: '2027-02-06T05:00:00.000Z', location: {}},
];
test('a team’s events as a calendar to follow', async () => {
  const {response, text} = await ask('/api/calendar/1698z.ics?seasonId=204', {events});
  assert.equal(response.headers.get('Content-Type'), 'text/calendar; charset=utf-8');
  const flat = text.replace(/\r\n /g, '');
  assert.match(flat, /X-WR-CALNAME:1698Z events\r\n/);
  assert.match(flat, /DTSTART;VALUE=DATE:20261228\r\nDTEND;VALUE=DATE:20261231\r\nSUMMARY:Sunshine Showdown\\, High School\r\nLOCATION:Hall\\; North\\, Orlando\\, Florida\\, United States\r\n/);
  assert.match(flat, /DTSTART;VALUE=DATE:20261003\r\nDTEND;VALUE=DATE:20261004\r\nSUMMARY:A League \(until 2027-02-06\)/);
  assert.equal(flat.match(/BEGIN:VEVENT/g).length, 2);
  assert.ok(text.split('\r\n').every((line) => new TextEncoder().encode(line).length <= 75));
});
test('no calendar for nonsense, and none emptied by a failed answer', async () => {
  assert.equal((await ask('/api/calendar/a b.ics?seasonId=204', {events})).response.status, 404);
  assert.equal((await ask('/api/calendar/1698Z.ics', {events})).response.status, 404);
  assert.equal((await ask('/api/calendar/1698Z.ics?seasonId=204', {})).response.status, 503);
});
