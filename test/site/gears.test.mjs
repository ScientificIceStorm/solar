import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const kept = new Map(), page = {solarScouting: {}, solarStats: {}, localStorage: {getItem: (key) => kept.get(key) ?? null}};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/gears.js', import.meta.url), 'utf8'), page);
const G = page.solarGears, V5 = G.motorsOf('vex'), near = (a, b, by = .01) => assert.ok(Math.abs(a - b) <= by * Math.abs(b), a + ' is not ' + b);

test('a drivetrain that VEX teams know: blue motors, 36 to 48 on 3.25 inch wheels', () => {
  const {turns, speed, push} = G.drive(V5, {motor: 2, count: 6, from: 36, to: 48, wheel: 3.25});
  assert.equal(turns, 450);
  near(speed, 76.6);
  // 0.35 Nm × 6 × 48/36 at 1.625 inches: 67.8 N, 15.3 lb.
  near(push, 15.25);
  // Gears swap speed for force: the two multiply to the same.
  const slow = G.drive(V5, {motor: 2, count: 6, from: 36, to: 72, wheel: 3.25});
  near(slow.speed * slow.push, speed * push);
});
test('an arm slows under its load and stalls above its limit', () => {
  const own = {motor: 0, count: 1, from: 12, to: 60, length: 10, load: 0}, free = G.arm(V5, own);
  assert.equal(free.turns, 20);
  near(free.quarter, .75);
  near(free.most, 2.1 * 5 / .254 / 4.448);
  near(G.arm(V5, {...own, load: free.most / 2}).quarter, 1.5);
  assert.equal(G.arm(V5, {...own, load: free.most * 1.1}).quarter, null);
});
test('the list keeps to useful speeds and always has the chosen one', () => {
  const chosen = {motor: 0, count: 4, from: 36, to: 84, wheel: 4}, rows = G.others(V5, chosen, 'vex');
  assert.ok(rows.length > 10 && rows.some((row) => row.motor === 0 && row.to === 84 && row.from === 36));
  assert.ok(rows.every((row, at) => !at || row.speed >= rows[at - 1].speed));
});
test('odd saved numbers fall back to the usual ones', () => {
  kept.set('solar-gears:vex', JSON.stringify({kind: 'arm', drive: {motor: 99, count: 'x', from: 60, wheel: 0}}));
  const state = G.load('recf');
  assert.deepEqual([state.kind, state.drive.motor, state.drive.count, state.drive.from, state.drive.wheel], ['arm', 2, 6, 60, 3.25]);
});
