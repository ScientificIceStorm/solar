import assert from 'node:assert/strict';
import {test} from 'node:test';
import {regionFinder, unranked} from '../../scripts/find-teams.mjs';

test('only teams without a ranking are listed, once, in the order of their numbers', () => {
  const rows = unranked([{teamNumber: '30349', teamName: 'House Of Bots'}, {teamNumber: '8', teamName: '8'}, {teamNumber: '10B', teamName: 'Played'}, {teamNumber: '30349', teamName: 'House Of Bots'}], ['10B']);
  assert.deepEqual(rows.map((row) => [row.teamNumber, row.teamName]), [['8', ''], ['30349', 'House Of Bots']]);
});

test('a team that has not played gets the region of its club, its state or its city', () => {
  const team = (teamNumber, city, region, eventRegion, country = 'United States') => ({teamNumber, city, region, country, eventRegion});
  const regionOf = regionFinder([team('98601Y', 'Irvine', 'California', 'California - Region 4'), team('1698Z', 'San Jose', 'California', 'California - Region 2'), team('45133K', 'Hillsboro', 'Ohio', 'Ohio')]);
  assert.equal(regionOf(team('98601Q', 'San Jose', 'California')), 'California - Region 4');
  assert.equal(regionOf(team('5A', 'san jose', 'California')), 'California - Region 2');
  assert.equal(regionOf(team('6A', 'Dayton', 'Ohio')), 'Ohio');
  assert.equal(regionOf(team('7A', 'Fresno', 'California')), '');
  assert.equal(regionOf(team('8A', 'Tartu', '', '', 'Estonia')), 'Estonia');
});
