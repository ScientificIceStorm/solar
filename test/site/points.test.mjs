import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {};
page.globalThis = page;
vm.createContext(page);
for (const name of ['scoring.js', 'points.js']) vm.runInContext(readFileSync(new URL('../../site/' + name, import.meta.url), 'utf8'), page);
const {solarPoints: P, solarScoring: G} = page, worth = (league, name) => P.SHEETS[league].points.find((row) => row[1] === name)[3];

test('the sheet says what the calculators count: VEX', () => {
  const total = (edit) => { const field = G.emptyField(); edit(field); return G.vexMatch(field).red.total; };
  assert.equal(total((field) => { field.goals[5] = 'r'; }), worth('vex', 'Red or blue half you can see'));
  assert.equal(total((field) => { field.goals[5] = 'y'; field.toggles.left = 'red'; }), worth('vex', 'Yellow half'));
  assert.equal(total((field) => { field.parked.red = 1; }), worth('vex', 'Robot in the midfield at the end'));
  assert.equal(total((field) => { field.bonus = 'red'; }), worth('vex', 'Winning autonomous'));
  const needs = G.vexAuto(G.emptyField()).need, big = G.vexAuto(G.emptyField(), true).need, [[, small], [, large]] = P.SHEETS.vex.tasks;
  assert.deepEqual([parseInt(small[0]), parseInt(small[1]), parseInt(large[0]), parseInt(large[1])], [needs.halves, needs.goals, big.halves, big.goals]);
});
test('the sheet says what the calculators count: RECF', () => {
  const total = (edit) => { const state = G.emptyPinnacle(); edit(state); return G.pinnacle(state).red.total; };
  assert.equal(total((state) => { state.goals[0].cups = 1; }), worth('recf', 'Cup on your own goal'));
  assert.equal(total((state) => { state.goals[0] = {cups: 1, top: 'r', foe: false}; }), worth('recf', 'Cup on your own goal') + worth('recf', 'Your color on top of your own goal'));
  assert.equal(total((state) => { state.goals[4] = {cups: 1, top: 'r', foe: false}; }), worth('recf', 'Cup on a neutral goal'));
  assert.equal(total((state) => { state.goals[6] = {cups: 1, top: 'r', foe: false}; }), worth('recf', 'Cup on the center goal'));
  assert.equal(total((state) => { state.floor.red = 2; }), 2 * worth('recf', 'Cup in a stack on the floor'));
  assert.equal(total((state) => { state.rollers[0] = 'red'; }), worth('recf', 'Roller in your color'));
  assert.equal(total((state) => { state.parked[0] = true; }), worth('recf', 'Robot parked at its loader'));
});
test('the sheet says what the calculators count: FTC', () => {
  const total = (edit) => { const state = G.emptyHive(); edit(state); return G.biobuzz(state).red.total; };
  for (const [name, edit] of [['Hive tip', (s) => { s.red.tips = 1; }], ['Ball left in the hive', (s) => { s.red.cells = 1; }], ['Ball in your garden', (s) => { s.red.garden = 1; }], ['Robot parked', (s) => { s.red.park = 1; }], ['Robot that left the wall', (s) => { s.red.leave = 1; }], ['Minor foul by the other side', (s) => { s.blue.minors = 1; }], ['Major foul by the other side', (s) => { s.blue.majors = 1; }]]) assert.equal(total(edit), worth('ftc', name), name);
  assert.equal(total((s) => { s.flowers[0] = 'yr'; }), 2 * worth('ftc', 'Every ball in a flower') + worth('ftc', 'Lowest nectar in a flower'));
});
test('every picture is there', () => {
  for (const sheet of Object.values(P.SHEETS)) for (const [picture] of sheet.points) if (picture) assert.ok(existsSync(new URL('../../site/field/' + picture + '.webp', import.meta.url)), picture);
});
