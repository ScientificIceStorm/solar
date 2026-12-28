import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

const app = readFileSync(new URL('../../site/app.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const tidy = new Function(app.slice(app.indexOf('function tidy('), app.indexOf('\nfunction api(')) + '\nreturn tidy;')();
const match = (round, scores, more = {}) => ({round, event: {id: 1, start: '2026-11-28'}, completed: false, started: null, scheduled: null, alliances: scores.map((score) => ({score})), ...more});

test('playoffs posted without a time count as played, after the last match that has one', () => {
  const {matches} = tidy({event: {id: 1}, matches: [match('qualification', [10, 20], {started: '2026-11-28T18:00:00Z', completed: true}), match('finals', [158, 85]), match('semifinals', [0, 0]), match('qualification', [5, 6]), match('semifinals', [-1, -1])]});
  assert.deepEqual(matches.map((row) => row.completed), [true, true, false, false, false]);
  assert.equal(matches[1].after, '2026-11-28T18:00:00Z');
  assert.equal(tidy({event: {id: 1}, matches: [match('finals', [1, 2])]}).matches[0].after, '2026-11-28');
});

test('a result posted twice is shown once, as the newer copy', () => {
  const copy = (id, red, more) => ({...match('qualification', [], {started: '2026-11-05T23:30:00Z', completed: true}), id, alliances: [{color: 'red', score: red, teams: [{number: '1A'}, {number: '2A'}]}, {color: 'blue', score: 46, teams: [{number: '3A'}]}], ...more});
  const {matches} = tidy({event: {id: 1}, matches: [copy(4, 81), copy(9, 81), copy(5, 80), copy(3, 81, {started: '2026-12-03T23:30:00Z'}), copy(1, 0, {completed: false}), copy(2, 0, {completed: false})]});
  assert.deepEqual(matches.map((row) => row.id), [9, 5, 3, 1, 2]);
});

test('a name that only repeats the number is left out', () => {
  assert.deepEqual(tidy({rows: [{teamNumber: '2052A', teamName: ' 2052a'}, {teamNumber: '1698Z', teamName: 'No Way'}]}).rows.map((row) => row.teamName), ['', 'No Way']);
  assert.equal(tidy({team: {number: '10B', teamName: '10B'}}).team.teamName, '');
  assert.equal(tidy(null), null);
});
