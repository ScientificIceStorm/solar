import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {console};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/indexing.js', import.meta.url), 'utf8'), page);
const {rows, health} = page.solarIndexing, now = Date.parse('2026-12-27T12:00Z');
const event = (sku, start, name = sku) => ({sku, name, start: start + 'T05:00Z', end: start + 'T05:00Z'});

test('every played event is ready, being read, waiting for its times, or without video', () => {
  const calendar = [event('READY', '2026-12-01'), event('READING', '2026-12-02'), event('FOUND', '2026-12-03'), event('NONE', '2026-12-04'), event('GONE', '2026-12-05'), event('LATER', '2027-01-05'), event('OFF', '2026-12-06', 'Canceled: Off'), event('EMPTY', '2026-12-07'), event('READER', '2026-12-08')];
  const list = rows({calendar, videos: {READY: [{id: 'a', placed: 40}, {id: 'b', placed: 45}], FOUND: [{id: 'c'}], GONE: [{id: 'd', placed: 9, gone: true}]}, played: new Map(['READY', 'READING', 'FOUND', 'NONE', 'GONE', 'OFF', 'READER'].map((sku) => [sku, 80])),
    marks: {READER: {matches: 70, videos: 2}}, working: [{state: 'indexing', sku: 'READING', detail: 'Q12'}, {state: 'queued', sku: 'NONE'}]}, now);
  assert.deepEqual(list.map(({event: {sku}, state, placed, videos}) => [sku, state, placed, videos].join(' ')), ['READER ready 70 2', 'GONE none 0 0', 'NONE none 0 0', 'FOUND found 0 1', 'READING reading 0 0', 'READY ready 80 2']);
});
test('one plain line says what the reader is doing', () => {
  const say = (status) => health(status && {at: now - 2e4, working: [], ...status}, now);
  assert.equal(say(null).on, false);
  assert.match(say({at: now - 6e5}).say, /^The video reader is off\. It last ran Dec 27 at /);
  assert.match(say({paused: 3600}).say, /^YouTube asked the video reader to slow down\. It starts again at \d/);
  assert.equal(say({working: [{state: 'indexing'}, {state: 'live'}, {state: 'queued'}]}).say, 'Reading 2 videos now, 1 waiting.');
  assert.deepEqual({...say({})}, {on: true, say: 'Caught up. Watching for new videos.'});
});
