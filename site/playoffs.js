// Insights, Playoffs tab: how far each alliance number gets. A bracket is always filled the same way, so the
// name of an alliance's first match says which number it was.
globalThis.solarPlayoffs = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting;
const SPOTS = {QF: 8, SF: 4, Final: 2}, DOUBLE = {4: {1: [1, 4], 2: [2, 3]}, 6: {1: [4, 5], 2: [3, 6], 3: [1], 4: [2]}};
const order = (size) => globalThis.solarMatchday.bracketOrder(size), percent = (part, whole) => whole ? Math.round(100 * part / whole) + '%' : '—';
function parse(name) {
  const knock = /^(R\d+|QF|SF|Final) #(\d+)-\d+$/.exec(name);
  if (knock) return {round: knock[1], spots: SPOTS[knock[1]] || Number(knock[1].slice(1)), at: Number(knock[2])};
  const double = /^Playoff #(\d+)/.exec(name);
  return double ? {round: 'Playoff', spots: 3, at: Number(double[1])} : null;
}
// One bracket from its matches, or null when it was not played to the end or its numbers do not add up.
// [{seed, reached: spots left in the last round it played (2 is the final), won}] and the first-round pairs.
function bracket(games) {
  const played = games.map((game) => ({...game, ...parse(game.name)})).filter((game) => game.round), sides = [];
  const double = played.some((game) => game.round === 'Playoff');
  // A robot that breaks can be replaced, so an alliance is known by either of its teams.
  const sideOf = (teams, match, blue) => {
    let side = sides.find((side) => teams.some((team) => side.teams.has(team)));
    if (!side) sides.push(side = {teams: new Set(), first: match, blue, reached: Infinity, finals: 0});
    teams.forEach((team) => side.teams.add(team));
    side.reached = Math.min(side.reached, match.spots);
    return side;
  };
  played.sort((a, b) => b.spots - a.spots || a.at - b.at);
  const pairs = new Map();
  for (const game of played) {
    const red = sideOf(game.red, game, 0), blue = sideOf(game.blue, game, 1), won = game.scores[0] > game.scores[1] ? red : game.scores[0] < game.scores[1] ? blue : null;
    if (red === blue) return null;
    if (game.round === 'Final') { if (won) won.finals++; }
    if (red.first === game && blue.first === game) pairs.set(game.round + game.at, {red, blue, games: []});
    const pair = pairs.get(game.round + game.at);
    if (pair && won) pair.games.push(won);
  }
  for (const side of sides) side.seed = double ? DOUBLE[sides.length]?.[side.first.at]?.[side.blue] : order(side.first.spots)[2 * (side.first.at - 1) + side.blue];
  const seeds = sides.map((side) => side.seed).sort((a, b) => a - b), finalists = sides.filter((side) => side.reached === 2), best = [...finalists].sort((a, b) => b.finals - a.finals);
  if (sides.length < 2 || seeds.some((seed, at) => seed !== at + 1) || finalists.length !== 2 || best[0].finals === best[1].finals) return null;
  return {count: sides.length, double, sides: sides.map((side) => ({seed: side.seed, reached: side.reached, won: side === best[0]})), long: best[0].finals + best[1].finals > 2,
    pairs: [...pairs.values()].map((pair) => { const better = pair.red.seed < pair.blue.seed ? pair.red : pair.blue, other = better === pair.red ? pair.blue : pair.red, wins = pair.games.filter((side) => side === better).length; return {seeds: [better.seed, other.seed], won: 2 * wins > pair.games.length ? 1 : 2 * wins < pair.games.length ? 0 : null}; }).filter((pair) => pair.won !== null)};
}
function brackets(list) {
  const groups = new Map();
  for (const game of list) if (game.playoff) { const key = game.sku + ' ' + game.division; (groups.get(key) || groups.set(key, []).get(key)).push(game); }
  return [...groups.values()].map(bracket).filter(Boolean);
}
// What became of each alliance number in brackets of [count] alliances.
function byNumber(all, count) {
  const own = all.filter((one) => one.count === count);
  return {events: own.length, rows: Array.from({length: count}, (_, at) => { const sides = own.map((one) => one.sides.find((side) => side.seed === at + 1)); return {seed: at + 1, semis: sides.filter((side) => side.reached <= 4).length, final: sides.filter((side) => side.reached === 2).length, won: sides.filter((side) => side.won).length}; }),
    pairs: [...own.flatMap((one) => one.pairs).reduce((found, pair) => { const key = pair.seeds.join(), row = found.get(key) || found.set(key, {seeds: pair.seeds, played: 0, won: 0}).get(key); row.played++; row.won += pair.won; return found; }, new Map()).values()].sort((a, b) => a.seeds[0] - b.seeds[0])};
}
const kept = new Map();
let size;
async function tab(body, state) {
  const {season} = state;
  if (!kept.has(season)) {
    body.innerHTML = skeletonTable(['', '', '', '', ''], 8);
    const found = await globalThis.solarResearch.games(season);
    if (found) kept.set(season, brackets(found.list));
    if (!body.isConnected || state.tab !== 'playoffs') return;
  }
  const all = kept.get(season);
  if (!all?.length) { body.innerHTML = '<p class="status">' + (all ? 'No playoffs have been played yet.' : 'Playoff statistics are available from the 2026–2027 season on.') + '</p>'; return; }
  const sizes = [...all.reduce((counts, one) => counts.set(one.count, (counts.get(one.count) || 0) + 1), new Map())].filter(([count, events]) => count >= 4 && events >= 5).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const draw = () => {
    const chosen = sizes.some(([count]) => count === size) ? size : sizes[0]?.[0] ?? all[0].count, {events, rows, pairs} = byNumber(all, chosen), most = Math.max(1, ...rows.map((row) => row.won)), double = all.find((one) => one.count === chosen)?.double, top = (last) => all.filter((one) => one.sides.some((side) => side.won && side.seed <= last)).length;
    const bar = (value, full) => '<span class="seed-bar"><i style="width:' + (100 * value / full).toFixed(1) + '%"></i></span>';
    body.innerHTML = '<div class="stats stat-tiles">' + C.tile('Playoffs counted', all.length.toLocaleString('en-US')) + C.tile('Alliance 1 won', percent(top(1), all.length)) + C.tile('Alliance 1 or 2 won', percent(top(2), all.length)) + C.tile('Alliance 5 or lower won', percent(all.filter((one) => one.count > 4 && one.sides.some((side) => side.won && side.seed > 4)).length, all.filter((one) => one.count > 4).length), 'Share of playoffs with more than four alliances won by alliance 5 or lower') + '</div>' +
      (sizes.length > 1 ? '<span class="picks" role="group" aria-label="Alliances in the playoffs">' + [...sizes].sort((a, b) => b[0] - a[0]).map(([count]) => '<button type="button" data-bracket="' + count + '" aria-pressed="' + (count === chosen) + '">' + count + ' alliances</button>').join('') + '</span>' : '') +
      '<div class="seed-columns">' + C.block('How far each alliance gets', '', '<div class="table-wrap"><table class="seed-table"><thead><tr><th scope="col">Alliance</th>' + (double || chosen <= 4 ? '' : '<th scope="col" class="numeric">Semifinals</th>') + '<th scope="col" class="numeric">Final</th><th scope="col">Won it all</th></tr></thead><tbody>' +
        rows.map((row) => '<tr><th scope="row">' + row.seed + '</th>' + (double || chosen <= 4 ? '' : '<td class="numeric">' + percent(row.semis, events) + '</td>') + '<td class="numeric">' + percent(row.final, events) + '</td><td><div class="seed-won">' + bar(row.won, most) + '<b>' + percent(row.won, events) + '</b></div></td></tr>').join('') + '</tbody></table></div><p class="stat-note">' + events.toLocaleString('en-US') + ' playoffs with ' + chosen + ' alliances</p>') +
      (pairs.length ? C.block('First matches', '', '<div class="table-wrap"><table class="seed-table"><thead><tr><th scope="col">Alliances</th><th scope="col">Lower number won</th></tr></thead><tbody>' + pairs.map((pair) => '<tr><th scope="row">' + pair.seeds.join(' <small>vs</small> ') + '</th><td><div class="seed-won">' + bar(pair.won, pair.played) + '<b>' + percent(pair.won, pair.played) + '</b></div></td></tr>').join('') + '</tbody></table></div>') : '') + '</div>';
  };
  body.onclick = (event) => { const button = event.target.closest('[data-bracket]'); if (button) { size = Number(button.dataset.bracket); draw(); } };
  draw();
}
return {tab, brackets, bracket, byNumber, parse};
})();
