import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const kept = new Map(), page = {TextEncoder, TextDecoder, btoa, atob, solarStats: {}, solarScouting: {}, localStorage: {getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value)}};
Object.assign(page, {isFtc: () => false, isRecf: () => false});
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/plans.js', import.meta.url), 'utf8'), page);
const P = page.solarPlans, plain = (value) => JSON.parse(JSON.stringify(value));

test('a plan comes back from its link as it was', () => {
  const plan = P.clean({name: 'Q12 “long” ✓', teams: ['1698z', '', '6210M', '98601Y'], sheets: {auto: {lines: [['red', .1, .2, .9, .2, .9, .8], ['white', .5, .5]], robots: [[.14, .38, 45], [.14, .62, 0], [.86, .38, 0], [.86, .62, 315]], notes: 'Go left'}, end: {notes: 'Park'}}}, 'vex');
  assert.deepEqual(plain(plan.teams), ['1698Z', '', '6210M', '98601Y']);
  const code = P.pack(plan);
  assert.match(code, /^[\w.~-]+$/);
  assert.deepEqual(plain(P.unpack(code, 'vex')), plain(plan));
});
test('broken links and broken storage do no harm', () => {
  for (const text of ['', 'x', 'a.b.c.d', undefined, P.pack(P.clean({}, 'vex')).slice(0, 30)]) assert.equal(P.unpack(text, 'vex'), null);
  const plan = P.clean({teams: [5, null, '<b>'], sheets: {auto: {lines: [['green', 0, 0], ['red', 1], ['red', 'a', 2], ['blue', 5, -3]], robots: [[1]]}}}, 'ftc');
  assert.deepEqual(plain(plan.sheets.auto.lines), [['blue', 1, 0]]);
  assert.deepEqual(plain(plan.sheets.auto.robots[0]), [.075, .28, 0]);
  assert.deepEqual(plain(plan.teams), ['5', '', 'B', '']);
});
test('a straight line needs only its ends', () => {
  assert.deepEqual(plain(P.simple(['red', 0, 0, .1, .1005, .2, .2, .3, .3, .3, .6])), ['red', 0, 0, .3, .3, .3, .6]);
  assert.deepEqual(plain(P.simple(['red', .4, .4])), ['red', .4, .4]);
});
test('the field drawn on before there were plans becomes the first one', () => {
  kept.set('solar-board-vex', JSON.stringify({sheets: {driver: {lines: [['yellow', .1, .1, .2, .3]], notes: 'Old'}}}));
  const book = P.load('vex');
  assert.equal(book.plans.length, 1);
  assert.equal(book.plans[0].sheets.driver.notes, 'Old');
  assert.equal(P.blank(book.plans[0]), false);
});
test('a match asks for its own plan once', () => {
  const book = P.load('recf'), args = ['1A', '-', '2B', '3C', 'Q7'];
  assert.equal(P.asked(book, [], 'recf'), false);
  assert.equal(P.asked(book, args, 'recf'), true);
  // The empty plan it replaced is gone.
  assert.equal(book.plans.length, 1);
  assert.equal(P.titleOf(book.plans[0]), 'Q7 · 1A vs 2B 3C');
  P.asked(book, args, 'recf');
  assert.equal(book.plans.length, 1);
  assert.equal(P.link(['1A', undefined, '2B', '3C'], 'Q7'), '/#tools/board/1A/-/2B/3C/Q7');
  P.asked(book, ['share', P.pack(book.plans[0])], 'recf');
  assert.equal(book.plans.length, 1);
});
test('a match finds its own plan, once there is something in it', () => {
  Object.assign(page.solarStats, {side: (match, color) => match.alliances.find((side) => side.color === color)});
  page.shortMatch = (match) => match.name;
  const match = {name: 'Q12', alliances: [{color: 'blue', teams: [{number: '6210M'}]}, {color: 'red', teams: [{number: '1698Z'}, {number: '10B'}]}]};
  assert.equal(P.linkFor(match), '/#tools/board/1698Z/10B/6210M/-/Q12');
  const planOf = (sheets) => P.clean({name: 'Q12', teams: ['1698Z', '10B', '6210M', ''], sheets}, 'vex');
  assert.equal(P.made(match, [planOf({})]), null);
  assert.deepEqual(plain(P.made(match, [planOf({auto: {notes: ' Go left '}})])), {notes: [['Autonomous', 'Go left']], drawn: false});
  assert.equal(P.made(match, [planOf({end: {lines: [['red', .1, .2, .3, .4]]}})]).drawn, true);
  assert.equal(P.made({...match, name: 'Q13'}, [planOf({auto: {notes: 'x'}})]), null);
});
