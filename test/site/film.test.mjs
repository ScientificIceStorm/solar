import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const parts = new Map(), kept = new Map();
const part = (name) => parts.get(name) || parts.set(name, {name, value: '', hidden: false, setAttribute(key, value) { this[key] = value; }}).get(name);
const page = {escape: String, document: {getElementById: part}, localStorage: {getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: (key) => kept.delete(key)}};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/film.js', import.meta.url), 'utf8'), page);
const F = page.solarFilm, plain = (value) => JSON.parse(JSON.stringify(value));
const played = [];
const match = (id) => ({id, sku: 'RE-1', name: 'Q' + id, event: 'Cup', season: 204, sides: new Map([['1A', 'red'], ['2B', 'blue']]), play: (entry) => { played.push(entry.id); F.open(match(entry.id)); }, seek: (at) => played.push('at ' + at)});

test('videos follow each other in the order they were played', () => {
  F.wire();
  F.place([{id: '3', time: 30}, {id: '1', time: 10}, {id: '2', time: 20}, {id: '2', time: 20}]);
  F.open(match('2'));
  assert.equal(part('filmSteps').hidden, false);
  part('filmNext').onclick();
  assert.deepEqual([played.at(-1), part('filmNext').disabled, part('filmBack').disabled], ['3', true, false]);
  F.go(1);
  assert.equal(played.length, 1);
  assert.deepEqual(plain(F.ordered([{id: 'b', time: 0}, {id: 'a', time: 5}])).map((entry) => entry.id), ['b', 'a']);
});
test('play all goes on once when a match is over', () => {
  F.open(match('1'));
  played.length = 0;
  F.tick(149); F.tick(151);
  assert.equal(played.length, 0);
  part('filmOn').onclick();
  F.tick(149); F.tick(150.2);
  assert.deepEqual(played, ['2']);
  // Jumping far ahead, to the results screen for one, does not leave the match.
  F.tick(100); F.tick(190);
  assert.deepEqual(played, ['2']);
  part('filmOn').onclick();
});
test('a note keeps the moment its first letter was typed', () => {
  F.open(match('1'));
  F.tick(43.6);
  const text = part('filmText');
  text.value = 'T'; text.oninput();
  F.tick(51);
  text.value = 'Tipped over'; text.oninput();
  part('filmTeam').value = '1A';
  part('filmForm').onsubmit({preventDefault() {}});
  assert.deepEqual(plain(F.load('RE-1').notes).map(({m, at, t, n}) => [m, at, t, n]), [['Q1', 44, '1A', 'Tipped over']]);
  assert.match(part('filmList').innerHTML, /0:44.*1A.*Tipped over/);
  const [{w}] = F.load('RE-1').notes;
  part('filmList').onclick({target: {closest: () => ({dataset: {away: String(w)}})}});
  assert.equal(kept.size, 0);
});
test('odd notes are dropped and the same note is not added twice', () => {
  const good = {id: '9', m: 'Q9', at: 5, t: '3C', n: 'Fast', w: 1}, book = {notes: []};
  assert.equal(F.join(book, {notes: [good, {...good, id: '<b>'}, {...good, n: ''}, {...good, at: 'x'}, null]}), 1);
  assert.equal(F.join(book, {notes: [good]}), 0);
  assert.equal(F.clean([{...good, t: '<img>'}])[0].t, '');
});
