import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {console, localStorage: {getItem: () => null, setItem() {}}, escape: String, isVex: () => true, isFtc: () => false, isRecf: () => false, setTimeout};
page.globalThis = page;
vm.createContext(page);
const load = (name) => vm.runInContext(readFileSync(new URL('../../site/' + name, import.meta.url), 'utf8'), page);
load('stats.js');
page.solarScouting = {};
load('tools.js');
const board = new Map(Array.from({length: 40}, (_, at) => [(at % 4 ? 100 + at : 77) + (at % 4 ? 'A' : 'ABCDEFGHIJ'[at / 4]), at + 1]).map(([teamNumber, rank]) => [teamNumber, {teamNumber, rank, region: rank % 2 ? 'Ohio' : 'Utah'}]));
const lists = (number) => Object.fromEntries(Array.from(page.solarTools.rivals(number, board), ([title, rows]) => [title, Array.from(rows, (row) => row.rank)]));

test('rivals: around it, its region and its club, never itself', () => {
  const found = lists('77C');
  assert.deepEqual(found['Around it in the ranking'], [6, 7, 8, 10, 11, 12]);
  assert.deepEqual(found['Best in Ohio'], [1, 3, 5, 7, 11, 13]);
  assert.deepEqual(found['Same club'], [1, 5, 13, 17, 21, 25]);
});
test('rivals at the ends of the list and without a team', () => {
  assert.deepEqual(lists('77A')['Around it in the ranking'], [2, 3, 4, 5, 6, 7]);
  assert.deepEqual(lists('139A')['Around it in the ranking'], [34, 35, 36, 37, 38, 39]);
  assert.equal(lists(undefined)['Best of the season'].length, 12);
});
