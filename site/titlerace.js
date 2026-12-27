// Event page, bracket tab, while the playoffs are on: each alliance's chance to win from here, with the
// matches played so far as they went and the ones still to come from the teams' strengths.
globalThis.solarTitleRace = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting;
// FTC: which alliance number plays first in which match.
const FIRST = {4: {1: [1, 4], 2: [2, 3]}, 6: {1: [4, 5], 2: [3, 6], 3: [1], 4: [2]}, 8: {1: [1, 8], 2: [4, 5], 3: [2, 7], 4: [3, 6]}};
const FINAL = {4: 6, 6: 10, 8: 14};
// The playoffs as posted: every alliance by its number and what each series came to. Null until every
// alliance is known, and when the numbers do not add up.
function read(matches) {
  const {parse} = globalThis.solarPlayoffs, games = [], sides = [];
  for (const match of matches || []) {
    const spot = parse(match.name || ''), red = match.alliances?.find((side) => side.color === 'red'), blue = match.alliances?.find((side) => side.color === 'blue');
    if (!spot || !red?.teams?.length || !blue?.teams?.length) continue;
    games.push({...spot, match, red: red.teams.map((team) => team.number), blue: blue.teams.map((team) => team.number), won: match.completed ? S.winnerOf(match)?.color || null : null, done: Boolean(match.completed)});
  }
  if (!games.length) return null;
  const double = games.some((game) => game.round === 'Playoff');
  // FTC calls the last two matches finals.
  games.sort((a, b) => b.spots - a.spots || a.at - b.at || (a.match.matchNumber || 0) - (b.match.matchNumber || 0));
  // A robot that breaks can be replaced, so an alliance is known by either of its teams.
  const sideOf = (teams, game, blue) => {
    let side = sides.find((side) => teams.some((team) => side.teams.includes(team)));
    if (!side) sides.push(side = {teams, first: game, blue});
    return side;
  };
  for (const game of games) { game.sides = [sideOf(game.red, game, 0), sideOf(game.blue, game, 1)]; if (game.sides[0] === game.sides[1]) return null; }
  const count = sides.length;
  for (const side of sides) side.seed = double ? FIRST[count]?.[side.first.at]?.[side.blue] : globalThis.solarMatchday.bracketOrder(side.first.spots)[2 * (side.first.at - 1) + side.blue];
  const alliances = [...sides].sort((a, b) => a.seed - b.seed);
  if (count < 2 || double && !FIRST[count] || alliances.some((side, at) => side.seed !== at + 1)) return null;
  const at = (side) => side.seed - 1, winner = (game) => game.won ? at(game.sides[game.won === 'red' ? 0 : 1]) : null;
  return {count, double, alliances: alliances.map(({teams, seed}) => ({teams, seed})), games: games.map((game) => ({round: game.round, at: game.at, spots: game.spots, done: game.done, pair: game.sides.map(at), winner: winner(game), name: game.match.name}))};
}
const twoWins = (chance, won, lost) => won >= 2 ? 1 : lost >= 2 ? 0 : chance * twoWins(chance, won + 1, lost) + (1 - chance) * twoWins(chance, won, lost + 1);
// Chances from here. [chance](a, b): how likely alliance a beats alliance b, both by place in the list.
// [long]: the final is best of three.
function odds(race, chance, long, games = race.games) {
  const M = globalThis.solarMatchday, played = games.filter((game) => game.winner !== null);
  if (race.double) {
    const known = [];
    let final = FINAL[race.count] - 1;
    for (const game of played) if (game.round === 'Final') known[final++] = game.winner; else known[game.at - 1] = game.winner;
    return M.doubleOdds(race.count, chance, known);
  }
  // One match, or best of three where a second one is posted. A tie is played again.
  const series = (a, b, more) => {
    const own = games.filter((game) => game.pair.includes(a) && game.pair.includes(b)), won = own.filter((game) => game.winner === a).length, lost = own.filter((game) => game.winner === b).length;
    return more || won !== lost && own.some((game) => !game.done) ? twoWins(chance(a, b), won, lost) : won === lost ? chance(a, b) : Number(won > lost);
  };
  return M.titleOdds(race.count, (a, b) => series(a, b, false), (a, b) => series(a, b, long));
}
const over = (rows) => rows.some((row) => row.title > 1 - 1e-9), whole = (rows) => Math.abs(rows.reduce((sum, row) => sum + row.title, 0) - 1) < 1e-6;
const ROUND = {QF: 'quarterfinals', SF: 'semifinals', Final: 'final'};
// Where an alliance is: out, or its next match.
function standing(race, at, title) {
  const own = race.games.filter((game) => game.pair.includes(at)), last = own.at(-1), next = own.find((game) => !game.done);
  if (title < 1e-9) return last?.round === 'Playoff' ? 'Out' : last ? 'Out in the ' + (ROUND[last.round] || 'round of ' + last.spots) : 'Out';
  return next ? 'Plays ' + next.name.replace(/^(QF|SF|R\d+) #(\d+)-\d+$/, '$1 $2').replace(/^Final #\d+-(\d+)$/, 'final $1') : 'Waiting';
}
// Every alliance with its chances while the playoffs are on, best first; null before and after.
function current(event, matches, {standings = [], board}) {
  if (!board?.size || !(Date.parse(event.end || event.start) > Date.now() - 2 * 864e5)) return null;
  const race = read(matches), M = globalThis.solarMatchday;
  if (!race) return null;
  const ftc = isFtc(event.seasonId), {chanceOf} = M.judge(standings, board, ftc), chance = (a, b) => chanceOf(race.alliances[a].teams, race.alliances[b].teams);
  // A second final says so too.
  const long = M.longFinal(event) || !race.double && race.games.filter((game) => game.round === 'Final').length > 1;
  const now = odds(race, chance, long), start = odds(race, chance, long, []);
  if (over(now) || !whole(now)) return null;
  return race.alliances.map((side, at) => ({...side, ...now[at], start: start[at].title, moved: now[at].title - start[at].title, where: standing(race, at, now[at].title)})).sort((a, b) => b.title - a.title || b.start - a.start);
}
function block(event, matches, {standings, board, mine}) {
  const rows = current(event, matches, {standings, board}), text = globalThis.solarMatchday.chanceText;
  if (!rows) return '';
  const best = Math.max(...rows.map((row) => row.title));
  const move = (row) => { const by = Math.round(100 * row.moved); return by ? '<span class="' + (by > 0 ? 'up' : 'down') + '">' + (by > 0 ? '▲ ' : '▼ ') + Math.abs(by) + '</span>' : '='; };
  return C.block('Title race', '', '<div class="table-wrap"><table class="planner title-race"><thead><tr><th scope="col">Seed</th><th scope="col">Alliance</th><th scope="col">Now</th><th scope="col" class="numeric">Final</th><th scope="col" class="numeric" title="Next to its chance before the playoffs, in percentage points">Change</th><th scope="col">Wins it all</th></tr></thead><tbody>' + rows.map((row) =>
    '<tr class="' + [row.teams.includes(mine) && 'own', row.title < 1e-9 && 'gone'].filter(Boolean).join(' ') + '"><td>' + row.seed + '</td><td>' + row.teams.map((number) => teamLink(number, event.seasonId)).join(' ') + '</td><td>' + row.where.replace(/^(Out)( in .+)$/, '$1<span class="hide-narrow">$2</span>').replace(/^Plays /, '<span class="hide-narrow">Plays </span>') + '</td><td class="numeric">' + (row.title < 1e-9 && row.final < 1e-9 ? '—' : row.final > 1 - 1e-9 ? 'In' : text(row.final)) + '</td><td class="numeric">' + move(row) + '</td>' +
    '<td class="title-odds">' + (row.title < 1e-9 ? '<b>—</b>' : '<i style="width:' + (62 * row.title / best).toFixed(1) + '%"></i><b>' + text(row.title) + '</b>') + '</td></tr>').join('') + '</tbody></table></div>');
}
return {read, odds, current, block, twoWins, standing};
})();
