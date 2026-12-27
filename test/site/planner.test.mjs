import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {TextEncoder, TextDecoder, btoa, atob, solarStats: {sum: (list) => list.reduce((sum, value) => sum + value, 0)}, solarScouting: {}};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/planner.js', import.meta.url), 'utf8'), page);
const P = page.solarPaths, plain = (value) => JSON.parse(JSON.stringify(value)), pace = {speed: 40, spin: 180};
const route = P.clean({points: [{x: 0, y: 0}, {x: 0, y: 40}, {x: 40, y: 40, note: 'Score'}, {x: 0, y: 40, back: true}]});

test('distances, turns and time add up', () => {
  const way = P.legs(route, pace);
  assert.deepEqual([way.first, way.away, way.turned], [0, 120, 90]);
  assert.deepEqual(plain(way.list.map((leg) => [leg.turn, leg.heading])), [[0, 0], [90, 90], [0, 90]]);
  assert.equal(way.seconds, 3.5);
  assert.equal(P.legs({...route, start: 270}, pace).list[0].turn, 90);
});
test('the robot turns on the spot, then drives', () => {
  const way = P.legs(route, pace), at = (seconds) => plain(P.poseAt(way, route.points, seconds, pace));
  assert.deepEqual(at(.5), {x: 0, y: 20, heading: 0});
  assert.deepEqual(at(1.25), {x: 0, y: 40, heading: 45});
  assert.deepEqual(at(2), {x: 20, y: 40, heading: 90});
  assert.deepEqual(at(9), {x: 0, y: 40, heading: 90});
});
test('the other alliance and the mirror are the same drive', () => {
  for (const flip of [P.otherSide, P.mirrored]) {
    const way = P.legs(flip({...route, start: 0}), pace);
    assert.deepEqual([way.away, way.seconds], [120, 3.5]);
    assert.deepEqual(plain(P.clean(flip(flip({...route, start: 30})))), plain({...route, start: 30}));
  }
});
test('the route as LemLib and as Road Runner', () => {
  const lemlib = P.code(route, pace, 'vex').split('\n'), runner = P.code(route, pace, 'ftc');
  assert.equal(lemlib[2], '    chassis.setPose(0, 0, 0);');
  assert.equal(lemlib[4], '    chassis.turnToPoint(40, 40, 1100);');
  assert.equal(lemlib[5], '    chassis.moveToPoint(40, 40, 1800); // Score');
  assert.equal(lemlib[6], '    chassis.moveToPoint(0, 40, 1800, {.forwards = false});');
  assert.ok(runner.includes('new Pose2d(0, 0, Math.toRadians(90))') && runner.includes('.turnTo(Math.toRadians(0))\n    .strafeTo(new Vector2d(40, 40)) // Score'));
  assert.equal(P.code(P.clean({points: [{x: 1, y: 1}]}), pace, 'vex'), '');
});
test('odd saved routes are cleaned', () => {
  assert.deepEqual(plain(P.clean({points: [{x: 900, y: 'a'}, {x: 900, y: 3.3}], start: -90})), {points: [{x: 70, y: 3.5, back: false, note: ''}], start: 270});
  assert.deepEqual(plain(P.clean(null)), {points: [], start: null});
});
test('a route in a link comes back the same, and nonsense does not', () => {
  const route = P.clean({start: 90, points: [{x: -60, y: 10}, {x: -20.5, y: 12, back: true, note: 'Drop “two” ✓'}]});
  assert.deepEqual(plain(P.unpack(P.pack(route))), plain(route));
  for (const text of ['', '%%', btoa('[1,2]'), btoa('{"a":1}'), btoa('[null,["x",1]]')]) assert.equal(P.unpack(text), null);
});
