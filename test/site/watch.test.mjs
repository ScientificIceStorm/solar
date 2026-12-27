import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const kept = {};
const page = {console, URL, URLSearchParams, solarStats: {}, isFtc: (season) => season === 702026, isRecf: (season) => season === 902026, localStorage: {getItem: (key) => kept[key] ?? null, setItem: (key, value) => { kept[key] = value; }}};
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
test('a short upload of one match opens at its beginning, and a longer stream covers a shorter one', () => {
  assert.deepEqual(at(W.places({}, [match(1, 10)], [{id: A, match: 1, placed: 1}])[1]), [A, 0]);
  const long = {id: A, official: true, clock: [time(0), time(0), time(60)]}, short = {id: B, official: true, clock: [time(5), time(5), time(30)]};
  assert.deepEqual(at(W.places({}, [match(1, 10)], [short, long])[1]), [A, 590]);
  assert.equal(W.places({}, [match(1, 10)], [short, {...long, clock: [time(6), time(6), time(60)]}])[1]?.includes(B) ?? false, false);
});
test('a stream that dropped out opens its matches earlier, never late', () => {
  const place = (gap, length, minute = 10) => at(W.places({}, [match(1, minute)], [{id: A, official: true, clock: [time(0), time(0), time(60)], gap, length}])[1])[1];
  assert.deepEqual([place(0, 3600), place(40, 3560), place(900, 2700), place(900, 2700, 50), place(-180, 3780)], [590, 550, 590, 2090, 770]);
});
test('a stream that begins during an event shows up with its matches placed', async () => {
  const now = Date.now(), iso = (hours) => new Date(now + hours * 36e5).toISOString(), event = {sku: 'RE-1', seasonId: 204, name: 'Town Open: High School', start: iso(-5), end: iso(5)};
  let videos = [{id: A, title: 'Town Open', at: iso(-48), start: iso(-2), end: null}, {id: B, title: 'Town VEX IQ', at: iso(-1), start: iso(-1), end: null}, {id: 'ccccccccccc', title: 'Middle School fields', at: iso(-1), start: iso(-1), end: null}, {id: 'ddddddddddd', title: 'Scheduled', at: iso(-1), start: null, end: null}];
  page.api = async () => ({videos});
  page.solarScouting = {seasonFile: async () => ({events: {}})};
  assert.equal(await W.lookLive(event), true);
  assert.equal(await W.lookLive(event), false);
  const found = (await W.load(204)).get('RE-1');
  assert.deepEqual(Array.from(found, (video) => video.id), [A]);
  assert.equal(found[0].on, true);
  assert.equal(at(W.places({}, [{id: 1, started: iso(-1), division: {id: 1}}], found)[1])[1], 3598);
  videos = [{...videos[0], end: iso(0)}];
  assert.equal(await W.lookLive(event), true);
  assert.equal((await W.load(204)).get('RE-1')[0].on, false);
  assert.equal(await W.lookLive({...event, start: iso(-200), end: iso(-100)}), false);
});
test('videos are named by what sets their titles apart', () => {
  const all = ['The Open 2026 Alliance Selection', 'The Open 2026 - Awards Ceremony', 'The Open 2026'].map((title) => ({title}));
  assert.deepEqual(all.map((video, index) => W.nameOf(video, index, all)), ['Alliance Selection', 'Awards Ceremony', 'Video 3']);
  const year = ['The Open', 'The Open 2026'].map((title) => ({title}));
  assert.deepEqual(year.map((video, index) => W.nameOf(video, index, year)), ['Video 1', 'Video 2']);
  const meets = ['Rio Meet 1', 'Rio MEET 3', 'Rio Meet #3'].map((title) => ({title}));
  assert.deepEqual(meets.map((video, index) => W.nameOf(video, index, meets)), ['Meet 1', 'Meet 3', 'Meet 3 (2)']);
});
