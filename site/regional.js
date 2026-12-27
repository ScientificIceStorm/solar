// When regions meet. Most teams only play their neighbors, so a ranking says little about how strong one region is
// next to another. This counts the matches where a region has a robot on one side and none on the other.
globalThis.solarRegional = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting, LEAST = 20;
const empty = (name) => ({name, games: 0, wins: 0, losses: 0, ties: 0, known: 0, won: 0, expected: 0});
function add(row, result, chance) {
  row.games++;
  row[result === 1 ? 'wins' : result ? 'ties' : 'losses']++;
  if (chance !== null) { row.known++; row.won += result; row.expected += chance; }
}
// Region → its results against all others, and against each of them in [against].
function tally(list, placeOf) {
  const rows = new Map();
  for (const game of list) {
    const sides = [game.red, game.blue].map((teams) => teams.map(placeOf));
    if (sides.flat().some((name) => !name)) continue;
    const red = game.scores[0] > game.scores[1] ? 1 : game.scores[0] < game.scores[1] ? 0 : .5;
    [[0, red, game.chance], [1, 1 - red, game.chance === null ? null : 1 - game.chance]].forEach(([at, result, chance]) => {
      for (const name of new Set(sides[at])) {
        if (sides[1 - at].includes(name)) continue;
        const row = rows.get(name) || rows.set(name, {...empty(name), against: new Map(), list: []}).get(name);
        add(row, result, chance);
        row.list.push({game, result, chance});
        // A match between two regions has neither of them on both sides.
        for (const other of new Set(sides[1 - at])) if (!sides[at].includes(other)) add(row.against.get(other) || row.against.set(other, empty(other)).get(other), result, chance);
      }
    });
  }
  return rows;
}
const rate = (row) => (row.wins + row.ties / 2) / row.games, above = (row) => row.known ? row.won - row.expected : null;
const placeBy = (board, by) => (number) => { const row = board.get(number); return row ? by === 'country' ? row.country : row.eventRegion || row.region || row.country : ''; };
const kept = {};
// Counted once for each season and grouping.
async function results(season, board, by) {
  if (kept.board !== board || kept.by !== by) Object.assign(kept, {board, by, rows: globalThis.solarResearch.games(season).then((found) => found && tally(found.list, placeBy(board, by)))});
  return kept.rows;
}
const columns = (label) => [
  {key: 'name', label, text: true, className: 'region-name', format: (row) => globalThis.solarClubs.regionLink(row.name)}, {key: 'games', label: 'Matches', format: (row) => row.games.toLocaleString('en-US')},
  {key: 'record', label: 'Record', sort: rate, format: C.record}, {key: 'rate', label: 'Won', sort: rate, format: (row) => '<b>' + percent(rate(row)) + '</b>'},
  {key: 'expected', label: 'Predicted', title: 'How often the predictions expected it to win', sort: (row) => row.known ? row.expected / row.known : null, format: (row) => row.known ? percent(row.expected / row.known) : '—'},
  {key: 'above', label: 'Above predicted', title: 'Wins above what the predictions expected', sort: above, format: (row) => row.known ? C.signed(above(row)) : '—'}];
// Insights, Regions: every region with enough of these matches.
async function fill(holder, {season, board}, by) {
  const rows = [...(await results(season, board, by) || new Map()).values()].filter((row) => row.games >= LEAST);
  if (!holder?.isConnected) return;
  holder.innerHTML = rows.length < 3 ? '' : C.block(by === 'country' ? 'When countries meet' : 'When regions meet', 'Matches with a robot from there on one side only. At least ' + LEAST + '.',
    S.table(rows, columns(by === 'country' ? 'Country' : 'Region'), {id: 'regions-meet-' + by, sort: 'rate', down: true, limit: 15}));
}
// A region's own page: whom it met, and its least expected wins.
async function fillOne(holder, {season, board}, name, by) {
  const [rows, calendar] = await Promise.all([results(season, board, by), recentApi('events', {seasonId: season}, 10).catch(() => [])]), row = rows?.get(name);
  if (!holder?.isConnected || !row) return;
  const events = new Map((calendar || []).map((event) => [event.sku, event]));
  const best = row.list.filter((entry) => entry.result === 1 && entry.chance !== null && entry.chance < .5).sort((a, b) => a.chance - b.chance).slice(0, 6);
  holder.innerHTML = C.block('Against other ' + (by === 'country' ? 'countries' : 'regions'), C.record(row) + ' in all' + (row.known ? ', ' + C.one(Math.abs(above(row))) + (above(row) < 0 ? ' fewer' : ' more') + ' wins than predicted' : '') + '.', S.table([...row.against.values()], columns(by === 'country' ? 'Country' : 'Region'), {id: 'region-meets-' + season + name, sort: 'games', down: true, limit: 8})) +
    (best.length ? C.block('Least expected wins against them', '', '<ul class="match-lines wide">' + best.map(({game, chance}) => { const event = events.get(game.sku) || {name: game.sku}; return C.matchLine(S.played([globalThis.solarResearch.asMatch(game, event)])[0], season, percent(chance) + ' · ' + shortEvent(event.name)); }).join('') + '</ul>') : '');
}
return {tally, above, rate, fill, fillOne};
})();
