// Insights, Scoring: what changes from the first qualification match of an event to the last.
globalThis.solarEventFlow = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting, PARTS = 10;
// Every division with at least [least] qualification matches is cut into ten equal parts, in match order.
function parts(list, least = 20) {
  const groups = new Map(), rows = Array.from({length: PARTS}, () => ({matches: 0, points: 0, winning: 0, decided: 0, known: 0, favorites: 0}));
  for (const game of list) if (!game.playoff) { const key = game.sku + ' ' + game.division; (groups.get(key) || groups.set(key, []).get(key)).push([Number(/\d+/.exec(game.name)?.[0]), game]); }
  let events = 0;
  for (const group of groups.values()) {
    if (group.length < least) continue;
    events++;
    group.sort((a, b) => a[0] - b[0]).forEach(([, {scores: [red, blue], chance}], at) => {
      const row = rows[Math.floor(PARTS * at / group.length)];
      row.matches++; row.points += (red + blue) / 2;
      if (red === blue) return;
      row.decided++; row.winning += Math.max(red, blue);
      if (chance !== null && chance !== .5) { row.known++; if (chance > .5 === red > blue) row.favorites++; }
    });
  }
  return {events, rows};
}
const kept = {};
async function fill(holder, season) {
  if (kept.season !== season) Object.assign(kept, {season, found: globalThis.solarResearch.games(season).then((found) => found && parts(found.list))});
  const found = await kept.found;
  if (!holder?.isConnected || !found || found.events < 20) return;
  const P = S.plots, {rows} = found, average = rows.map((row) => row.points / row.matches), winning = rows.map((row) => row.winning / row.decided), favorite = rows.map((row) => 100 * row.favorites / row.known);
  const place = (at) => at ? at === PARTS - 1 ? 'Last tenth' : at * 10 + '% to ' + (at + 1) * 10 + '% of the way' : 'First tenth', x = {min: -.5, max: PARTS - .5, ticks: [[0, 'First matches'], [(PARTS - 1) / 2, 'Halfway'], [PARTS - 1, 'Last']]};
  const line = (values, tone, tip) => [{type: 'line', tone, points: values.map((value, at) => [at, value])}, {type: 'dots', size: 3, tone, data: values.map((value, at) => ({x: at, y: value, tip: place(at) + '\n' + tip(value, rows[at])}))}];
  const top = P.axisEnd(Math.max(...winning), 4), rise = 100 * (average.at(-1) / average[0] - 1);
  holder.innerHTML = '<div class="stat-pair">' + C.block('Scores through an event', (rise >= 0 ? '+' : '−') + Math.abs(rise).toFixed(0) + '% from the first qualification matches to the last, at ' + found.events.toLocaleString('en-US') + ' events.',
    P.figure({height: 260, label: 'Average score from the first to the last qualification matches of an event', x, y: {min: 0, max: top, unit: 'points'}, key: [['stroke', 'Winner'], ['stroke sun', 'Average']],
      layers: [...line(winning, '', (value, row) => 'Winner’s average ' + C.one(value) + '\n' + row.decided.toLocaleString('en-US') + ' matches'), ...line(average, 'sun', (value, row) => 'Average ' + C.one(value) + '\n' + row.matches.toLocaleString('en-US') + ' matches')], note: ''})) +
    C.block('Predictions through an event', 'How often the favorite won.', P.figure({height: 260, label: 'How often the favorite won, from the first to the last qualification matches of an event', x, y: {min: 40, max: 100, unit: '%'},
      layers: line(favorite, 'sun', (value, row) => 'Favorite won ' + value.toFixed(0) + '%\n' + row.known.toLocaleString('en-US') + ' matches'), note: ''})) + '</div>';
}
return {parts, fill};
})();
