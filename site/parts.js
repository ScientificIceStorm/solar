// Where points come from. FTC posts what every part of a match was worth; for VEX it is read off the results
// screen in the recordings (breakdowns/<season>.json) and only used when it adds up to the official score.
globalThis.solarParts = (() => {
const S = globalThis.solarStats;
// [key, label, note]
const PARTS = {
  vex: [['pins', 'Pins'], ['park', 'Midfield parking'], ['bonus', 'Autonomous bonus']],
  ftc: [['leave', 'Leaving and parking, autonomous'], ['autoHive', 'Hive, autonomous'], ['hive', 'Hive'], ['flower', 'Flowers'], ['garden', 'Garden'], ['park', 'Parking'], ['fouls', 'Opponents’ fouls']],
};
const leagueOf = (season) => isFtc(season) ? 'ftc' : isRecf(season) ? 'recf' : 'vex';
// One side's points by part, with [tips] and what each robot did for FTC. Null when it is not known.
function sideParts(side, saved, league) {
  if (league === 'ftc') {
    if (!side?.parts || !side.detail) return null;
    const [[autoTips, autoHive, tips, , hive, flower, garden, minors, majors], robots] = side.detail;
    return {leave: side.parts.auto - autoHive, autoHive, hive, flower, garden, park: side.parts.driver - hive - flower - garden, fouls: side.parts.penalty, autoTips, tips, given: 0, minors, majors, robots};
  }
  if (league !== 'vex' || !saved || saved[2] === null || saved[3] === null) return null;
  const pins = side.score - 8 * saved[2] - saved[3];
  return pins < 0 || pins % 5 ? null : {pins, park: 8 * saved[2], bonus: saved[3], parked: saved[2]};
}
// Both sides of a match, or null. [file]: the event's entry in the season's breakdown file, for VEX.
function of(match, season, file) {
  const league = leagueOf(season), saved = file?.[match.id], red = S.side(match, 'red'), blue = S.side(match, 'blue');
  if (!match.completed || !red || !blue) return null;
  const sides = {red: sideParts(red, saved?.slice(0, 4), league), blue: sideParts(blue, saved?.slice(4, 8), league)};
  return sides.red && sides.blue ? sides : null;
}

// What each team adds to a number only known for whole alliances: least squares over its matches, pulled toward
// the usual robot, so two or three matches never make a team look extreme. [rows]: {teams, value}.
function shares(rows, pull = 1) {
  const numbers = [...new Set(rows.flatMap((row) => row.teams))], at = new Map(numbers.map((number, index) => [number, index])), size = numbers.length;
  const slots = S.sum(rows.map((row) => row.teams.length)), usual = slots ? S.sum(rows.map((row) => row.value)) / slots : 0;
  const matrix = Array.from({length: size}, (_, i) => { const line = new Float64Array(size + 1); line[i] = pull; return line; });
  for (const {teams, value} of rows) for (const one of teams) {
    const line = matrix[at.get(one)];
    for (const two of teams) line[at.get(two)]++;
    line[size] += value - usual * teams.length;
  }
  // Symmetric and positive, so plain elimination needs no row swaps.
  for (let i = 0; i < size; i++) for (let j = i + 1; j < size; j++) {
    const factor = matrix[j][i] / matrix[i][i];
    if (factor) for (let k = i; k <= size; k++) matrix[j][k] -= factor * matrix[i][k];
  }
  const out = new Float64Array(size);
  for (let i = size - 1; i >= 0; i--) { let rest = matrix[i][size]; for (let k = i + 1; k < size; k++) rest -= matrix[i][k] * out[k]; out[i] = rest / matrix[i][i]; }
  return new Map(numbers.map((number, index) => [number, usual + out[index]]));
}

// Two bars for every part: [first] and [second] are lists of sides.
const versus = (first, second, names, league) => bars([first, second].map((sides) => PARTS[league].map(([key]) => S.mean(sides.map((side) => side[key])))), names, league);
function bars(means, names, league) {
  const rows = PARTS[league].map(([, label], at) => ({label, values: means.map((list) => list[at])})).filter(({values}) => values.some((value) => value >= .05)), most = Math.max(...rows.flatMap((row) => row.values));
  const totals = means.map((list) => S.sum(list));
  return '<div class="part-key"><span><i></i>' + names[0] + '</span><span><i class="second"></i>' + names[1] + '</span></div><table class="part-rows"><tbody>' + rows.map(({label, values}) => '<tr><th scope="row">' + label + '</th><td class="part-bars">' +
    values.map((value, index) => '<i' + (index ? ' class="second"' : '') + ' style="width:' + (100 * value / most).toFixed(2) + '%"></i>').join('') + '</td>' + values.map((value) => '<td>' + value.toFixed(1) + '</td>').join('') + '</tr>').join('') +
    '</tbody><tfoot><tr><th scope="row">Total</th><td></td>' + totals.map((value) => '<td>' + value.toFixed(1) + '</td>').join('') + '</tr></tfoot></table>';
}
const share = (value) => Math.round(100 * Math.max(0, Math.min(1, value))) + '%';
// The parts of an event: winners next to losers, and what each team brings.
function eventBlock(event, games, file) {
  const C = globalThis.solarScouting, season = event.seasonId, league = leagueOf(season), known = games.map((game) => ({game, parts: of(game.match, season, file)})).filter((row) => row.parts);
  if (!PARTS[league] || known.length < 10) return '';
  const decided = known.filter(({game}) => game.winner), won = [], lost = [];
  for (const {game, parts} of decided) (game.winner === game.red ? [[won, parts.red], [lost, parts.blue]] : [[won, parts.blue], [lost, parts.red]]).forEach(([list, side]) => list.push(side));
  const sides = known.flatMap(({game, parts}) => ['red', 'blue'].map((color) => ({teams: game[color].teams.map((team) => team.number), side: parts[color], other: parts[color === 'red' ? 'blue' : 'red']}))).filter((row) => row.teams.length > 1);
  const played = new Map();
  for (const {teams} of sides) for (const number of teams) played.set(number, (played.get(number) || 0) + 1);
  const number = (key, label, title, by, format = C.one) => ({key, label, title, by, format: (row) => row[key] === null ? '—' : format(row[key])});
  const columns = league === 'vex' ? [number('pins', 'Pins', 'Points in pins it adds to its alliance', ({side}) => side.pins), number('park', 'Midfield', 'How often it ends in the midfield, worked out from its alliances', ({side}) => side.parked, share)] :
    [number('autoHive', 'Auto hive', 'Hive points it adds in autonomous', ({side}) => side.autoHive), number('tips', 'Tips', 'Hive tips it adds while driving', ({side}) => side.tips), number('hive', 'Hive', 'Hive points it adds while driving', ({side}) => side.hive),
      number('flower', 'Flowers', 'Flower points it adds', ({side}) => side.flower), number('garden', 'Garden', 'Garden points it adds', ({side}) => side.garden), number('fouls', 'Fouls', 'Points its fouls give to the other alliance', ({other}) => other.fouls)];
  const found = columns.map(({key, by}) => [key, shares(sides.map((row) => ({teams: row.teams, value: by(row)})))]);
  // Leaving and parking are posted for each robot, so those are plain counts.
  const robots = league === 'ftc' ? robotShares(known.flatMap(({game, parts}) => ['red', 'blue'].map((color) => [game[color].teams.map((team) => team.number), parts[color].robots]))) : null;
  const rows = [...played].filter(([, matches]) => matches >= 3).map(([own, matches]) => ({number: own, matches, ...Object.fromEntries(found.map(([key, values]) => [key, values.get(own) ?? null])), ...robots?.get(own)}));
  const used = columns.filter(({key}) => rows.some((row) => Math.abs(row[key]) >= .1));
  const each = robots ? [['left', 'Leaves', 'Left the start in autonomous'], ['autoPark', 'Auto park', 'Parked in autonomous'], ['parked', 'Parks', 'Parked at the end']].map(([key, label, title]) => ({key, label, title, format: (row) => Number.isFinite(row[key]) ? share(row[key]) : '—'})) : [];
  const came = won.length >= 8 ? C.block('Where the points came from', '', versus(won, lost, ['Winners', 'Losers'], league) + (known.length < games.length ? '<p class="stat-note">' + known.length + ' of ' + games.length + ' matches</p>' : '')) : '';
  const adds = rows.length >= 6 ? C.block('What each team adds', '', S.table(rows, [C.teamColumn(season), {key: 'matches', label: 'Matches', format: (row) => String(row.matches)}, ...used.map(({by, ...column}) => column), ...each], {id: 'parts-' + event.sku, sort: league === 'vex' ? 'pins' : 'hive', down: true, limit: league === 'vex' ? 8 : 12})) : '';
  // Two columns of numbers do not need a whole page.
  return league === 'vex' && came && adds ? '<div class="stat-pair">' + came + adds + '</div>' : came + adds;
}
// [[numbers, [[left, autoPark, parked], …]], …] → number → how often it did each.
function robotShares(list) {
  const teams = new Map();
  for (const [numbers, robots] of list) numbers.forEach((number, index) => { if (robots?.[index]) teams.set(number, [...teams.get(number) || [], robots[index]]); });
  return new Map([...teams].map(([number, rows]) => [number, Object.fromEntries(['left', 'autoPark', 'parked'].map((key, at) => [key, S.mean(rows.map((row) => row[at]))]))]));
}
// A team's season: its alliances next to the ones it faced. [files]: event id → its breakdown entries, for VEX.
function teamBlock(number, season, matches, files) {
  const C = globalThis.solarScouting, league = leagueOf(season), own = [], other = [], robots = [];
  if (!PARTS[league]) return '';
  for (const match of matches) {
    const parts = of(match, season, files?.(match));
    if (!parts) continue;
    const color = S.side(match, 'red').teams.some((team) => team.number === number) ? 'red' : 'blue';
    own.push(parts[color]); other.push(parts[color === 'red' ? 'blue' : 'red']);
    if (league === 'ftc') robots.push([S.side(match, color).teams.map((team) => team.number), parts[color].robots]);
  }
  if (own.length < 4) return '';
  const did = robotShares(robots).get(number), tile = (label, value, title) => C.tile(label, value, title);
  return C.block('How its alliances score', '', versus(own, other, [escape(number), 'Opponents'], league) + (did ? '<div class="stats stat-tiles part-tiles">' + tile('Leaves the start', share(did.left)) + tile('Parks in autonomous', share(did.autoPark)) + tile('Parks at the end', share(did.parked)) +
    tile('Hive tips', C.one(S.mean(own.map((side) => side.autoTips + side.tips))), 'Its alliance, per match') + tile('Opponents’ fouls', C.one(S.mean(own.map((side) => side.fouls))), 'Points per match from the other alliance’s fouls') + '</div>' : '') + '<p class="stat-note">' + own.length + ' matches</p>');
}
// FTC's score table for one match (tools.js).
function ftcRows(match) {
  const sides = [S.side(match, 'red'), S.side(match, 'blue')], parts = sides.map((side) => sideParts(side, null, 'ftc'));
  if (!parts.every(Boolean)) return null;
  const row = (name, each, value, count) => ({name, each, sides: parts.map((side, index) => ({count: count ? count(side, index) : null, points: value(side)}))});
  const robots = (at) => (side) => S.sum((side.robots || []).map((robot) => robot[at]));
  return [row('Leaving and parking', 'autonomous', (side) => side.leave), row('Hive tips', 'autonomous', (side) => side.autoHive, (side) => side.autoTips), row('Hive tips', 'driving', (side) => side.hive, (side) => side.tips),
    row('Flowers', '', (side) => side.flower), row('Garden', '', (side) => side.garden), row('Parked', '5 each', (side) => side.park, robots(2)), row('Opponents’ fouls', '', (side) => side.fouls, (side) => side.minors + side.majors)];
}
// The whole season (scripts/season-parts.mjs): winners next to losers, how often having more of something wins,
// and what scores of each size are made of.
function seasonBlock(file, season) {
  const C = globalThis.solarScouting, league = leagueOf(season), parts = PARTS[league];
  if (!parts || !file?.edges || file.keys.join() !== parts.map(([key]) => key).join()) return '';
  const label = (key) => parts.find(([own]) => own === key)[1], edges = file.edges.filter((edge) => edge.uneven >= 100).map((edge) => ({...edge, share: edge.won / edge.uneven})).sort((a, b) => b.share - a.share);
  const matter = parts.map((_, at) => at).filter((at) => file.bands.some((band) => band.parts[at] >= .5)), head = (name) => '<th scope="col">' + name + '</th>';
  return '<div class="stat-pair">' + C.block('Where the points came from', '', bars([file.winners, file.losers], ['Winners', 'Losers'], league) + '<p class="stat-note">' + file.matches.toLocaleString('en-US') + ' matches at ' + file.events + ' events</p>') +
    C.block('How often the side with more won', '', '<table class="part-rows part-wins"><tbody>' + edges.map((edge) => '<tr title="' + edge.won.toLocaleString('en-US') + ' of ' + edge.uneven.toLocaleString('en-US') + ' matches where one side had more"><th scope="row">' + label(edge.key) + '</th><td class="part-bars"><i style="width:' + (100 * edge.share).toFixed(1) + '%"></i></td><td>' + Math.round(100 * edge.share) + '%</td></tr>').join('') + '</tbody></table>') + '</div>' +
    C.block('What scores are made of', 'Average points from each part.', '<div class="table-wrap"><table class="part-bands"><thead><tr>' + head('Score') + matter.map((at) => head(parts[at][1])).join('') + head('Alliances') + '</tr></thead><tbody>' +
      file.bands.map((band) => { const most = Math.max(...matter.map((at) => band.parts[at])); return '<tr><th scope="row">' + band.from + '–' + band.to + '</th>' + matter.map((at) => '<td' + (band.parts[at] === most ? ' class="most"' : '') + '>' + band.parts[at].toFixed(1) + '</td>').join('') + '<td>' + band.sides.toLocaleString('en-US') + '</td></tr>'; }).join('') + '</tbody></table></div>');
}
return {of, shares, seasonBlock, eventBlock, teamBlock, ftcRows, robotShares, PARTS};
})();
