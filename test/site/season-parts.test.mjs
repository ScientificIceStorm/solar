import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {gamesOf, summarize} from '../../scripts/season-parts.mjs';

const match = (id, red, blue) => ({id, round: 'qualification', completed: true, alliances: [{color: 'red', score: red, teams: []}, {color: 'blue', score: blue, teams: []}]});
test('parts are read off the screen numbers and compared between winners and losers', () => {
  // [pins, yellow, parked, bonus] for red, then blue.
  const file = {1: [null, null, 2, 12, null, null, 0, 0], 2: [null, null, 0, 0, null, null, 1, 12], 3: [null, null, 1, 6, null, null, 1, 6], 4: [null, null, null, null, null, null, 1, 0]};
  const games = gamesOf([match(1, 78, 40), match(2, 60, 45), match(3, 34, 34), match(4, 20, 18)], 204, file), out = summarize(games, 'vex');
  assert.deepEqual([out.matches, out.decided, out.keys.join()], [3, 2, 'pins,park,bonus']);
  assert.deepEqual([out.winners, out.losers], [[55, 8, 6], [32.5, 4, 6]]);
  assert.deepEqual(out.edges.map((edge) => [edge.key, edge.uneven, edge.won]), [['pins', 2, 2], ['park', 2, 1], ['bonus', 2, 1]]);
});
test('the season files hold what the Insights page reads', () => {
  for (const [season, league] of [[204, 'vex'], [702026, 'ftc']]) {
    const file = JSON.parse(readFileSync(new URL('../../site/data/parts/' + season + '.json', import.meta.url), 'utf8'));
    assert.ok(file.matches > 1000, league);
    for (const edge of file.edges) assert.ok(edge.won <= edge.uneven && edge.uneven <= file.decided);
    for (const band of file.bands) { const total = band.parts.reduce((sum, value) => sum + value, 0); assert.ok(total >= band.from - 1 && total <= band.to + 1, league + ' ' + band.from + ': ' + total); }
  }
});
