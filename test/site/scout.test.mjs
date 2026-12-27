import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {console, TextEncoder, TextDecoder, btoa, atob, solarScouting: {}, isRecf: (season) => season === 902026, isFtc: (season) => season === 702026};
page.globalThis = page;
vm.createContext(page);
for (const name of ['stats.js', 'scout.js']) vm.runInContext(readFileSync(new URL('../../site/' + name, import.meta.url), 'utf8'), page);
const T = page.solarScout, plain = (value) => JSON.parse(JSON.stringify(value)), empty = () => ({entries: {}, robots: {}});
const entry = (at, v, more = {}) => ({at, m: 'Q1', v, x: [], n: '', ...more});

test('scouting averages count only what was noted', () => {
  const book = {entries: {'1:98601Y': entry(10, {p: 4, y: 2, k: 1, d: 3}), '2:98601Y': entry(20, {p: 2, ap: 1, k: 0}, {x: [1], n: 'Tipped at the end', m: 'Q2'}), '2:10B': entry(20, {y: 1})}, robots: {'10B': {at: 5, can: [0], n: 'Fast'}}};
  const rows = T.summary(book, 'vex'), own = rows.get('98601Y');
  assert.equal(own.matches, 2);
  assert.equal(own.points, ((4 * 5 + 2 * 10 + 8) + (2 * 5 + 5)) / 2);
  assert.deepEqual([own.p, own.y, own.k, own.d, own.t], [3, 2, .5, 3, null]);
  assert.deepEqual(plain(own.notes), ['Q2: Tipped at the end']);
  assert.deepEqual(plain(rows.get('10B').notes), ['Fast']);
});
test('a shared link carries notes over and the newer one stays', () => {
  const theirs = {entries: {'1:98601Y': entry(30, {p: 5}), '3:1698Z': entry(30, {p: 1}, {n: 'Gut — schnell ✓'})}, robots: {}}, mine = {entries: {'1:98601Y': entry(40, {p: 9})}, robots: {}};
  assert.equal(T.join(mine, T.unpack(T.pack(theirs)), 'vex'), 1);
  assert.equal(mine.entries['1:98601Y'].v.p, 9);
  assert.equal(mine.entries['3:1698Z'].n, 'Gut — schnell ✓');
});
test('a link with anything else in it adds nothing', () => {
  const bad = {entries: {'1:<b>': entry(1, {p: 1}), '1:10B': entry(1, {p: -4, zz: 3, d: 9}), '2:10B': entry('x', {p: 1}), '3:10B': {at: 1, v: null, x: [99, 'a'], n: 7}, 'a b:10B': entry(1, {p: 1})}, robots: {'10B': {at: 1, can: [99], n: 4}, '<i>': {at: 1, can: [1], n: ''}}};
  for (const data of [bad, null, 7, [], {entries: [1], robots: 'x'}]) { const book = empty(); assert.equal(T.join(book, data, 'vex'), 0); assert.deepEqual(plain(book), empty()); }
  assert.equal(T.unpack('%%%'), null);
});
test('notes cut in pieces add up to the same notes', () => {
  const book = {entries: {}, robots: {}}, back = {entries: {}, robots: {}}, Scout = page.solarScout;
  for (let at = 0; at < 30; at++) book.entries['q' + at + ':' + (100 + at) + 'A'] = {at: 1000 + at, m: 'Q' + at, v: {}, x: [], n: 'Note number ' + at};
  book.robots['5A'] = {at: 5, can: [0], n: 'Fast'};
  const parts = Scout.pieces(book);
  assert.ok(parts.length > 3 && parts.every((part) => part.length <= 380));
  parts.reverse().forEach((part) => Scout.join(back, Scout.unpack(part), 'vex'));
  assert.deepEqual([Object.keys(back.entries).length, back.entries['q7:107A'].n, back.robots['5A'].n], [30, 'Note number 7', 'Fast']);
  assert.equal(Scout.pieces({entries: {}, robots: {}}).length, 0);
});
