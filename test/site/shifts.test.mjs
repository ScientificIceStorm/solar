import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {console};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/shifts.js', import.meta.url), 'utf8'), page);
const {assign, namesOf} = page.solarShifts, plain = (value) => JSON.parse(JSON.stringify(value));
// A schedule of 40 matches in which 20 teams play 8 times each.
const teams = Array.from({length: 20}, (_, at) => 100 + at + 'A'), STEP = [1, 3, 7, 9, 11, 13, 17, 19];
// Each round of 5 matches has every team once, in another order.
const games = Array.from({length: 40}, (_, match) => ({robots: [0, 1, 2, 3].map((seat) => teams[((match % 5 * 4 + seat) * STEP[Math.floor(match / 5)] + Math.floor(match / 5)) % 20])}));
const counts = (values) => values.reduce((all, value) => all.set(value, (all.get(value) || 0) + 1), new Map());

test('names are read one to a line, once each', () => {
  assert.deepEqual(plain(namesOf(' Ana\nBen, Ana;\n\n Caro ')), ['Ana', 'Ben', 'Caro']);
  assert.equal(namesOf(Array.from({length: 60}, (_, at) => 'n' + at).join('\n')).length, 24);
});
for (const size of [1, 2, 3, 4, 5, 7, 9]) test(size + ' scouts: one robot each, work shared evenly', () => {
  const names = Array.from({length: size}, (_, at) => 'S' + at), plan = assign(games, names, {length: 6}), jobs = plan.flatMap((game) => game.jobs);
  for (const {jobs: own, robots} of plan) {
    assert.equal(own.length, Math.min(size, new Set(robots).size, robots.length));
    assert.equal(new Set(own.map((job) => job.scout)).size, own.length);
    assert.ok(own.every((job) => robots.includes(job.robot)));
  }
  const work = [...counts(jobs.map((job) => job.scout)).values()];
  assert.equal(work.length, size);
  assert.ok(Math.max(...work) - Math.min(...work) <= 6, String(work));
  const seen = [...counts(jobs.map((job) => job.robot)).values()];
  assert.equal(seen.length, 20, 'every team is watched');
  assert.ok(Math.max(...seen) - Math.min(...seen) <= 3, String(seen));
});
test('your own robot is left out and shifts last as long as asked', () => {
  const plan = assign(games, ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'], {length: 5, own: '100A'});
  assert.ok(plan.every((game) => game.jobs.every((job) => job.robot !== '100A')));
  const crew = (at) => new Set(plan.slice(at, at + 5).flatMap((game) => game.jobs.map((job) => job.scout)));
  assert.equal(crew(0).size, 4);
  assert.ok([...crew(5)].every((name) => !crew(0).has(name)), 'the second shift is the other four');
  assert.deepEqual(plain(assign([{robots: ['100A']}], ['A'], {own: '100A'})[0].jobs), []);
});
test('the made-up schedule is even', () => { assert.deepEqual([...new Set(counts(games.flatMap((game) => game.robots)).values())], [8]); });
test('the team guide lists every team by number, with the best ten marked', () => {
  Object.assign(page, {isRecf: () => false, escape: String, shortEvent: String, solarScouting: {one: (value) => value.toFixed(1), autoText: (value) => value + '%'}});
  const rows = Array.from({length: 12}, (_, at) => ({number: 12 - at + 'A', team: {teamName: 'T'}, row: at === 11 ? undefined : {rank: at + 1, averagePoints: 50, combinedScore: 90, driverScore: 60, programmingScore: 30, skill: {matches: 9, wins: 6, losses: 3}}, extra: {high: 120, adds: 40, autoPoints: 50, titles: 1}}));
  const html = page.solarShifts.guide({seasonId: 204, name: 'Cup'}, rows, '5A');
  assert.deepEqual([...html.matchAll(/<b>(\d+)A<\/b>/g)].map((found) => Number(found[1])), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.equal(html.match(/class="best"/g).length, 10);
  assert.equal(html.match(/class="own"/g).length, 1);
  assert.match(html, /6–3/);
  assert.match(html, /90 <small>60\+30<\/small>/);
});
