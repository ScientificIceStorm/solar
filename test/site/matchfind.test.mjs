import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const page = {shortMatch: (match) => match.name, escape: String};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/matchfind.js', import.meta.url), 'utf8'), page);
const {finds, upNext, bar} = page.solarMatchFind;
const game = (id, red, blue, minute, completed, round = 'qualification') => ({id, name: 'Q' + id, round, completed, scheduled: new Date(minute * 6e4).toISOString(), alliances: [{teams: red.map((number) => ({number}))}, {teams: blue.map((number) => ({number}))}]});
const list = [game(1, ['1698A', '10B'], ['98601Y', '2C'], 10, true), game(2, ['1698Z', '3D'], ['4E', '5F'], 20, false), game(3, ['2C', '3D'], ['1698A', '5F'], 30, true), game(4, ['4E', '10B'], ['6G', '2C'], 40, false), game(12, ['4E', '3D'], ['6G', '98601Y'], 50, false)];
const ids = (text, nameOf) => { const found = finds(list, text, nameOf); return found && Array.from(found); };

test('finds matches by team, by name and by match', () => {
  assert.equal(ids('  '), null);
  assert.deepEqual(ids('1698'), ['1', '2', '3']);
  assert.deepEqual(ids('1698z'), ['2']);
  assert.deepEqual(ids('q1'), ['1']);
  assert.deepEqual(ids('korr', (number) => number === '6G' ? 'Korrupt' : ''), ['4', '12']);
  assert.deepEqual(ids('nobody'), []);
});
test('up next is the first match after the last one played', () => {
  assert.equal(upNext(list).id, 4);
  assert.equal(upNext(list.map((match) => ({...match, completed: false}))), null);
  assert.equal(upNext(list.map((match) => ({...match, completed: true}))), null);
  const final = (id, completed) => ({...game(id, ['1A'], ['2B'], 60, completed, 'semifinals'), scheduled: null, ...(completed ? {started: new Date(36e5).toISOString()} : {})});
  assert.equal(upNext([...list.map((match) => ({...match, completed: true})), final(20, true), final(21, false), final(22, false)]).id, 21);
  assert.ok(!bar('E', null, '').includes('data-up-next') && bar('E', list[3], '').includes('Up next: Q4'));
});
