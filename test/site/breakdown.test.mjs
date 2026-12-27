import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {console, document: {getElementById: () => null, addEventListener() {}}, solarScouting: {}};
page.globalThis = page;
vm.createContext(page);
const run = (name) => vm.runInContext(readFileSync(new URL('../../site/' + name, import.meta.url), 'utf8'), page);
vm.runInContext(readFileSync(new URL('../../site/stats.js', import.meta.url), 'utf8').replace('if (globalThis.document) wire(document);', ''), page);
run('plots.js');
page.$ = () => null;
run('tools.js');
const {breakdownRows} = page.solarTools, plain = (value) => JSON.parse(JSON.stringify(value));

test('a breakdown adds up to the score, row by row', () => {
  const rows = plain(breakdownRows({red: [2, 13, 2, 0], blue: [8, 8, 1, 12]}, [156, 140]));
  assert.deepEqual(rows.map((row) => row.name), ['Colored pins', 'Yellow pins', 'Parked in midfield', 'Alliance bonus']);
  assert.deepEqual([0, 1].map((side) => rows.reduce((sum, row) => sum + row.sides[side].points, 0)), [156, 140]);
  assert.deepEqual(rows[3].sides.map((side) => side.text), ['lost', 'won']);
});

test('pins share a row until their split is known', () => {
  const rows = plain(breakdownRows({red: [null, null, 2, 0], blue: [1, 12, 0, 12]}, [111, 137]));
  assert.deepEqual(rows.map((row) => row.name), ['Pins', 'Parked in midfield', 'Alliance bonus']);
  assert.deepEqual(rows[0].sides.map((side) => side.points), [95, 125]);
  assert.deepEqual(plain(breakdownRows({red: [null, null, null, 0], blue: [null, null, 0, 12]}, [111, 137]))[0].sides.map((side) => side.points), [null, 125]);
});

test('one that no longer fits the official score is not shown', () => {
  assert.equal(breakdownRows({red: [2, 13, 2, 0], blue: [8, 8, 1, 12]}, [156, 128]), null);
  assert.equal(breakdownRows({red: [null, null, 2, 12], blue: [null, null, 0, 0]}, [10, 50]), null);
  assert.equal(breakdownRows(null, [1, 2]), null);
});

// Every breakdown the site ships with.
test('the season’s saved breakdowns are whole', () => {
  const {season, events} = JSON.parse(readFileSync(new URL('../../site/data/breakdowns/204.json', import.meta.url), 'utf8'));
  assert.equal(season, 204);
  const rows = Object.values(events).flatMap((event) => Object.values(event));
  assert.ok(rows.length > 1000);
  for (const row of rows) {
    assert.equal(row.length, 11);
    assert.ok(row.slice(0, 8).every((value) => value === null || Number.isInteger(value) && value >= 0 && value <= 40), JSON.stringify(row));
    assert.match(row[8], /^[\w-]{11}$/);
    assert.ok(Number.isInteger(row[9]) && (row[10] === null || row[10] <= row[9]), JSON.stringify(row));
  }
});
