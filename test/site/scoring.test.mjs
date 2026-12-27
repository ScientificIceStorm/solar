import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const context = vm.createContext({});
vm.runInContext(readFileSync(new URL('../../site/scoring.js', import.meta.url), 'utf8'), context);
const G = context.solarScoring, plain = (value) => JSON.parse(JSON.stringify(value));
const field = (goals, more = {}) => { const made = G.emptyField(); for (const [at, halves] of Object.entries(goals)) made.goals[at] = halves; return Object.assign(made, more, {toggles: {...made.toggles, ...more.toggles}, parked: {...made.parked, ...more.parked}}); };

test('Override: colored halves 5, owned yellow 10, midfield 8, autonomous 12 or 6', () => {
  const now = field({0: 'rry', 4: 'yyr', 5: 'b'}, {toggles: {far: 'blue'}, parked: {red: 2, blue: 1}, bonus: 'red'});
  const {red, blue} = G.vexMatch(now);
  assert.deepEqual(plain(red), {pins: 3, yellow: 2, parked: 2, bonus: 12, total: 15 + 20 + 16 + 12});
  assert.deepEqual(plain(blue), {pins: 1, yellow: 1, parked: 1, bonus: 0, total: 5 + 10 + 8});
  assert.equal(G.vexMatch(field({}, {bonus: 'tie'})).blue.total, 6);
  assert.equal(G.vexMatch(field({4: 'yy'}, {parked: {red: 1, blue: 1}})).red.total, 8, 'nobody owns the midfield when it is even');
});
test('Override: the autonomous win point looks at the own side of the line only', () => {
  const now = field({5: 'rry', 7: 'rrr', 1: 'rrrr'}, {toggles: {left: 'red'}});
  const result = G.vexAuto(now);
  assert.equal(result.red.halves, 6);
  assert.equal(result.red.goals, 2);
  assert.equal(result.red.winPoint, true);
  assert.equal(result.bonus, 'red');
  assert.equal(G.vexAuto(now, true).red.winPoint, false, 'signature events ask for seven halves on three goals');
  assert.equal(G.vexAuto(field({5: 'rrr', 7: 'rrr'}, {touching: {red: true, blue: false}})).red.winPoint, false);
  assert.equal(G.vexAuto(field({5: 'rrr', 7: 'rrr'}, {foul: {red: true, blue: false}})).bonus, 'blue');
  assert.equal(G.vexAuto(field({4: 'yyy'}, {parked: {red: 2, blue: 0}})).red.total, 0, 'the midfield has no owner in autonomous');
  assert.equal(G.vexAuto(field({})).bonus, 'tie');
});
test('Override Skills: a color counts in its own quadrants and the midfield', () => {
  const now = field({7: 'rby', 1: 'rby', 4: 'rby'}, {toggles: {near: 'red', far: 'red'}, parked: {red: 1}});
  assert.deepEqual(plain(G.vexSkills(now)), {pins: 4, yellow: 2, parked: 1, total: 20 + 20 + 8});
});
test('Override: moves are worth what the rules say, and say when they win', () => {
  const now = field({0: 'yyb', 5: 'r'}, {toggles: {far: 'blue'}}), {behind, moves} = G.vexMoves(now, 'red');
  assert.equal(behind, 20);
  assert.deepEqual(plain(moves[0]), {text: 'Turn the far toggle to red', gain: 40, wins: true, ties: false});
  for (const move of moves) assert.ok(move.gain > 0);
});
test('Override: a field survives a trip through a link', () => {
  const now = field({0: 'rry', 8: 'b'}, {toggles: {far: 'blue', near: 'red'}, parked: {red: 2, blue: 1}, bonus: 'tie', touching: {red: true, blue: false}, foul: {red: false, blue: true}});
  assert.deepEqual(plain(G.openField(G.packField(now))), plain(now));
  assert.equal(G.openField('nonsense'), null);
  assert.equal(G.openField(''), null);
});
test('Pinnacle: the manual’s own examples', () => {
  const state = G.emptyPinnacle();
  state.blue.stacks.push({cups: 6, cap: true, super: false});
  state.red.stacks.push({cups: 5, cap: true, super: true});
  assert.equal(G.pinnacle(state).blue.total, 22);
  assert.equal(G.pinnacle(state).red.total, 38);
  state.center = {cups: 5, top: 'red'};
  assert.equal(G.pinnacle(state).red.total, 88);
  state.center.top = null;
  Object.assign(state.red, {rollers: 1, parked: 1});
  assert.equal(G.pinnacle(state).red.total, 38 + 6 + 21);
  assert.equal(G.pinnacle(state).red.endgame, true);
  state.red.floor = 1;
  assert.equal(G.pinnacle(state).red.floor, 0, 'one cup is no stack');
});
test('BIOBUZZ: two sides of a real match (Australia Championship, match 2)', () => {
  const state = G.emptyHive();
  Object.assign(state.red, {leave: 1, autoPark: 2, autoTips: 2, tips: 5, cells: 7, garden: 1, park: 2, majors: 1});
  Object.assign(state.blue, {leave: 2, autoPark: 1, tips: 2, cells: 4, garden: 3, park: 2, majors: 1});
  const {red, blue} = G.biobuzz(state);
  assert.deepEqual([red.auto, red.driver, red.penalty, red.total], [53, 125, 20, 198]);
  assert.deepEqual([blue.auto, blue.driver, blue.penalty, blue.total], [11, 61, 20, 92]);
  assert.deepEqual([red.swarm, red.first, red.second, red.points], [true, true, true, 6]);
  assert.deepEqual([blue.swarm, blue.first, blue.points], [true, false, 1]);
});
