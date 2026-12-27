import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';
import {awardRows, pack, plainTitle, unpack, waiting} from '../../scripts/find-awards.mjs';

const page = {console, isFtc: (season) => season === 702026, isRecf: (season) => season === 902026};
page.globalThis = page;
vm.createContext(page);
for (const name of ['stats.js', 'awards.js']) vm.runInContext(readFileSync(new URL('../../site/' + name, import.meta.url), 'utf8'), page);
const A = page.solarAwards;

test('award names read plainly, and people are never kept', () => {
  assert.equal(plainTitle('Excellence Award - High School (VRC/VEXU/VAIRC)'), 'Excellence Award, High School');
  assert.equal(plainTitle('Tournament Champions (V5)'), 'Tournament Champions');
  assert.equal(plainTitle('Excellence Award (Middle School)'), 'Excellence Award, Middle School');
  assert.deepEqual(awardRows([{title: 'Design Award (V5)', recipients: ['1a', '1A', 'Jordan Smith'], qualifications: ['spot at State']}, {title: 'Volunteer of the Year', recipients: ['Sam Lee']}, {title: 'Empty', recipients: []}]), [['Design Award', ['1A'], ['State']]]);
});
test('a season file reads back the way it was written', () => {
  const events = {'RE-2': {day: '2026-11-02', rows: [['Tournament Champions', ['1A', '2B'], ['State', 'Worlds']], ['Design Award', ['3C'], []]]}, 'RE-1': {day: '2026-10-02', rows: [['Tournament Champions', ['2B'], []]]}};
  assert.deepEqual(unpack(JSON.parse(JSON.stringify(pack(204, events, {})))), events);
});
test('only finished events without awards are asked about, not every time', () => {
  const now = Date.UTC(2026, 11, 20, 12), today = Math.floor(now / 864e5), event = (sku, end) => ({sku, start: end, end}), asks = (known, asked) => waiting([event('OLD', '2026-10-01T04:00:00Z'), event('NEW', '2026-12-12T04:00:00Z'), event('SOON', '2027-01-10T04:00:00Z')], known, asked, now).map(({sku}) => sku).join();
  assert.equal(asks({}, {}), 'NEW,OLD');
  assert.equal(asks({OLD: {}}, {}), 'NEW');
  assert.equal(asks({}, {OLD: today - 3, NEW: today}), '');
  assert.equal(asks({}, {OLD: today - 3, NEW: today - 1}), 'NEW');
});
test('wins are counted by kind for each team, and a spot once', () => {
  const file = pack(204, {'RE-1': {day: '2026-10-02', rows: [['Tournament Champions', ['1A', '2B'], ['State']], ['Excellence Award, High School', ['1A'], ['State']], ['Robot Skills Champion', ['2B'], []], ['Robot Skills 2nd Place', ['1A'], []]]}, 'RE-2': {day: '2026-11-02', rows: [['Judges Award', ['1A'], []]]}}, {});
  const {wins, events} = A.open(file, 204), rows = new Map(A.byTeam(wins).map((row) => [row.number, row])), one = rows.get('1A');
  assert.deepEqual([events, one.all, one.champion, one.top, one.judged, one.other, one.last.sku], [2, 4, 1, 1, 1, 1, 'RE-2']);
  assert.equal(rows.get('2B').skills, 1);
  assert.deepEqual([...A.spotRows(wins)].map((row) => row.number + row.win.title).sort(), ['1ATournament Champions', '2BTournament Champions']);
  assert.deepEqual([A.kindOf('Inspire Award', 702026), A.kindOf('Inspire Award', 204), A.kindOf('Winning Alliance', 702026), A.kindOf('Dean’s List Semi-Finalist', 702026)], ['top', 'judged', 'champion', 'judged']);
});
test('the line for leftover spots skips qualified teams and other regions', () => {
  const row = (teamNumber, rank, combinedScore, eventRegion = 'Indiana') => ({teamNumber, rank, combinedScore, eventRegion});
  assert.deepEqual([...A.inLine([row('C', 9, 80), row('A', 2, 200), row('B', 5, 150), row('D', 6, 140, 'Ohio'), row('E', 20, 0)], 'Indiana', new Map([['A', []]]))].map((entry) => entry.line + entry.number), ['1B', '2C']);
});

test('your place in line, and the points that pass the next team', () => {
  const own = (number, score, region = 'Indiana') => ({teamNumber: number, rank: 1000 - score, combinedScore: score, eventRegion: region});
  const rows = [own('A', 200), own('B', 150), own('C', 120), own('D', 120), own('E', 90), own('F', 300, 'Ohio')], spots = new Map([['A', []]]);
  const found = A.placeInLine(rows, 'D', spots);
  assert.deepEqual([found.place, found.of, found.ahead.number, found.points], [3, 4, 'B', 31]);
  assert.equal(A.placeInLine(rows, 'B', spots).ahead, null);
  assert.equal(A.placeInLine(rows, 'A', spots), null);
  assert.equal(A.placeInLine(rows, 'Z', spots), null);
});
test('a region’s qualified teams are the field of its championship, grades apart', () => {
  const asked = [], page = {solarStats: {}, solarScouting: {}, isFtc: () => false, isRecf: () => false, solarMatchday: {outlook: (event, numbers) => { asked.push(Array.from(numbers)); return new Map(); }, outlookBlock: (event, rows, board, mine, title) => title + ';'}};
  page.globalThis = page;
  vm.createContext(page);
  vm.runInContext(readFileSync(new URL('../../site/awards.js', import.meta.url), 'utf8'), page);
  const board = new Map(), spots = new Map();
  for (let at = 0; at < 30; at++) { board.set('H' + at, {eventRegion: at < 14 ? 'Ohio' : 'Utah', grade: 'High School'}); spots.set('H' + at, [{spot: at === 0 ? 'World Championship' : 'Event Region Championship'}]); }
  for (let at = 0; at < 5; at++) { board.set('M' + at, {eventRegion: 'Ohio', grade: 'Middle School'}); spots.set('M' + at, [{spot: 'Event Region Championship'}]); }
  assert.equal(page.solarAwards.forecast({spots}, 'Ohio', board, 204), 'If the championship were today, high school;');
  assert.equal(asked[0].length, 13);
  assert.equal(page.solarAwards.forecast({spots}, 'Iowa', board, 204), '');
});
