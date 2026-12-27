import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const kept = {};
const page = {console, localStorage: {getItem: (key) => kept[key] ?? null, setItem: (key, value) => { kept[key] = value; }}, solarScouting: {}, solarScoring: {PIN: 5, YELLOW: 10, PARK: 8}};
page.globalThis = page;
vm.createContext(page);
for (const file of ['stats.js', 'runplan.js']) vm.runInContext(readFileSync(new URL('../../site/' + file, import.meta.url), 'utf8'), page);
const R = page.solarRunPlan, task = (points, seconds, most = null, works = 100) => ({name: '', points, seconds, most, works});
// Every way to fill the time, tried one by one.
function every(tasks, seconds) {
  if (!tasks.length) return 0;
  const [first, ...rest] = tasks;
  let top = 0;
  for (let times = 0; times <= (first.most ?? 99) && times * first.seconds <= seconds + 1e-9; times++) top = Math.max(top, times * first.points * first.works / 100 + every(rest, seconds - times * first.seconds));
  return top;
}
test('the best mix is the same as trying every one', () => {
  let seed = 7;
  const next = (most) => (seed = seed * 16807 % 2147483647) % most;
  for (let round = 0; round < 60; round++) {
    const tasks = Array.from({length: 1 + next(4)}, () => task(1 + next(20), (10 + next(90)) / 10, next(2) ? 1 + next(5) : null, 50 + next(51))), seconds = 15 + next(20), found = R.best(tasks, seconds);
    assert.ok(Math.abs(found.points - every(tasks, seconds)) < 1e-6);
    const used = tasks.reduce((sum, row, at) => sum + row.seconds * found.times[at], 0), total = tasks.reduce((sum, row, at) => sum + row.points * row.works / 100 * found.times[at], 0);
    assert.ok(used <= seconds + 1e-6 && Math.abs(used - found.used) < .051 && Math.abs(total - found.points) < 1e-6);
    tasks.forEach((row, at) => assert.ok(found.times[at] <= (row.most ?? 99)));
  }
});
test('time saved is worth points', () => {
  const tasks = [task(10, 6), task(8, 4, 1)];
  assert.deepEqual(Array.from(R.best(tasks, 64).times), [10, 1]);
  assert.equal(R.best(tasks, 64).points, 108);
  assert.deepEqual(Array.from(R.faster(tasks, 64)), [20, 0]);
  assert.equal(R.best([], 60).points, 0);
});
test('a broken list never breaks the page', () => {
  kept['solar-run-plan:vex'] = JSON.stringify({tasks: [{name: 'A', points: 'x', seconds: -3, works: 900}, null]});
  assert.deepEqual(JSON.parse(JSON.stringify(R.load('vex').tasks)), [{name: 'A', points: 0, seconds: .5, most: null, works: 100}, {name: '', points: 0, seconds: 5, most: null, works: 100}]);
  kept['solar-run-plan:vex'] = 'nonsense';
  assert.equal(R.load('vex').tasks.length, 3);
});
