import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const kept = {};
const page = {console, URL, URLSearchParams, solarStats: {}, localStorage: {getItem: (key) => kept[key] ?? null, setItem: (key, value) => { kept[key] = value; }}};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/watch.js', import.meta.url), 'utf8'), page);
const W = page.solarWatch;

const A = 'aaaaaaaaaaa', B = 'bbbbbbbbbbb', time = (minute) => Date.UTC(2026, 11, 5, 17, minute) / 1000;
const match = (id, minute, division = 1) => ({id, started: new Date(time(minute) * 1000).toISOString(), division: {id: division}});
const at = (address) => { const place = W.placeOf(address); return place && [place.id, place.at]; };

test('a video with a clock places every match, ten seconds early', () => {
  const matches = [match(1, 10), match(2, 20)], places = W.places({}, matches, [{id: A, clock: [time(0), time(10), time(20)]}]);
  assert.deepEqual([at(places[1]), at(places[2])], [[A, 590], [A, 1190]]);
});
test('the clock corrects a server link and leaves overlay readings alone', () => {
  const link = (second) => 'https://www.youtube-nocookie.com/embed/' + A + '?start=' + second + '&autoplay=1', matches = [match(1, 10), match(2, 20)];
  const places = W.places({1: link(557), 2: link(1157)}, matches, [{id: A, clock: [time(0), time(10), time(20)]}], {2: {video: A, t: 1195}});
  assert.deepEqual([at(places[1]), at(places[2])], [[A, 590], [A, 1157]]);
});
test('a match two videos could show is not guessed, and divisions stay apart', () => {
  const both = [{id: A, clock: [time(0), time(10), time(20)]}, {id: B, clock: [time(0), time(10), time(20)]}];
  assert.equal(W.places({}, [match(1, 10)], both)[1], undefined);
  assert.deepEqual(at(W.places({}, [match(1, 10, 2)], [{...both[0], divs: [1]}, {...both[1], divs: [2]}])[1]), [B, 590]);
});
test('matches long before or after what a video shows are left out', () => {
  const video = {id: A, clock: [time(0), time(10), time(20)]};
  assert.equal(W.places({}, [match(1, 120)], [video])[1], undefined);
  assert.equal(W.places({}, [match(1, 21)], [{...video, official: true}])[1], undefined);
});
test('one match lined up by hand places the others', () => {
  const matches = [match(1, 10), match(2, 20)];
  W.lineUp(A, matches[0], 300);
  assert.deepEqual([at(W.places({}, matches, [{id: A}])[1]), at(W.places({}, matches, [{id: A}])[2])], [[A, 296], [A, 896]]);
  W.lineUp(A);
  assert.deepEqual({...W.places({}, matches, [{id: A}])}, {});
});
