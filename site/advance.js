// FTC: the points that decide who moves on from a qualifier, league tournament or championship (Competition
// Manual, section 4). Shown on an event's Advancement tab and in the Tools calculator.
globalThis.solarAdvance = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting;
const PLACE = [40, 20, 10, 5], INSPIRE = [60, 30, 15], JUDGED = [12, 6, 3], ALPHA = 1.07;
const JUDGE = /^(Think|Connect|Reach|Sustain|Design|Innovate|Control|Judges’ Choice) Award/;
const erf = (value) => { let sum = value, term = value; for (let at = 1; at < 80; at++) { term *= -value * value / at; sum += term / (2 * at + 1); } return 2 / Math.sqrt(Math.PI) * sum; };
function inverse(value) { let low = -3, high = 3; for (let at = 0; at < 50; at++) { const middle = (low + high) / 2; if (erf(middle) < value) low = middle; else high = middle; } return (low + high) / 2; }
const TOP = 7 / inverse(1 / ALPHA);
// Points for finishing qualification matches at [rank] of [teams]: 16 for the first, fewer along a bell curve.
const rankPoints = (rank, teams) => rank >= 1 && rank <= teams ? Math.max(2, Math.ceil(inverse((teams - 2 * rank + 2) / (ALPHA * teams)) * TOP + 9 - 1e-9)) : 0;
const alliancePoints = (seed) => seed >= 1 && seed <= 20 ? 21 - seed : 0;
const placePoints = (place) => PLACE[place - 1] || 0;
function awardPoints(title) {
  const place = Number(/, (\d)(?:st|nd|rd) place$/.exec(title)?.[1] || 1) - 1;
  return /^Inspire Award/.test(title) ? INSPIRE[place] || 0 : JUDGE.test(title) ? JUDGED[place] || 0 : 0;
}
// Where every alliance finished: double elimination, so whoever went out later finished higher.
function places(matches, standings, awards = []) {
  const games = S.played(matches).filter(({match}) => S.isElimination(match)), teams = S.alliances(games, standings), found = new Map(), key = (side) => side.teams.map((team) => team.number).sort().join(' ');
  const last = new Map(), losses = new Map();
  games.forEach((game, at) => { for (const side of [game.red, game.blue]) last.set(key(side), at); const lost = game.winner && (game.winner === game.red ? game.blue : game.red); if (lost) losses.set(key(lost), (losses.get(key(lost)) || 0) + 1); });
  const named = (title) => awards.find((award) => award.title === title)?.recipients || [], of = (row) => [...row.teams].sort().join(' ');
  const champion = teams.find((row) => row.teams.some((number) => named('Winning Alliance').includes(number))), out = teams.filter((row) => row !== champion && (champion || losses.get(of(row)) >= 2)).sort((a, b) => last.get(of(b)) - last.get(of(a)));
  const left = teams.length - out.length;
  // One alliance still standing has won it.
  if (left === 1 && teams.length > 1) found.set(of(champion || teams.find((row) => !out.includes(row))), 1);
  out.forEach((row, at) => found.set(of(row), left + at + 1));
  return teams.map((row) => ({teams: row.teams, seed: row.seed, place: found.get(of(row)) || null}));
}
// One row for each team, in the order they would be picked to move on.
function rows({standings, matches, awards = []}) {
  const ranked = standings.filter((row) => row.rank > 0), sides = places(matches, standings, awards), won = new Map();
  for (const award of awards) { const points = awardPoints(award.title); if (points) for (const name of award.recipients || []) if (!(won.get(name)?.points >= points)) won.set(name, {points, title: award.title}); }
  return ranked.map((row) => {
    const number = row.team.number, side = sides.find((own) => own.teams.includes(number)), prize = won.get(number);
    const entry = {number, rank: row.rank, seed: side?.seed ?? null, place: side?.place ?? null, award: prize?.title || '', quals: rankPoints(row.rank, ranked.length), alliance: alliancePoints(side?.seed), playoffs: placePoints(side?.place), judged: prize?.points || 0, average: row.averagePoints || 0};
    return {...entry, total: entry.quals + entry.alliance + entry.playoffs + entry.judged};
  }).sort((a, b) => b.total - a.total || b.judged - a.judged || b.playoffs - a.playoffs || b.alliance - a.alliance || b.quals - a.quals || b.average - a.average).map((entry, at) => ({...entry, order: at + 1}));
}
const nth = (place) => place + (place % 10 === 1 && place !== 11 ? 'st' : place % 10 === 2 && place !== 12 ? 'nd' : place % 10 === 3 && place !== 13 ? 'rd' : 'th');
const points = (key, label, title, note) => ({key, label, title, format: (row) => (row[key] || '—') + (note(row) ? '<small>' + escape(note(row)) + '</small>' : '')});
function table(event, data, board) {
  const list = rows(data);
  if (!list.length) return '<p class="status">Points appear once teams are ranked.</p>';
  const some = (key) => list.some((row) => row[key]);
  return S.table(list.map((row) => ({...row, name: board?.get(row.number)?.teamName || ''})), [
    {key: 'order', label: '', low: true, className: 'rank', format: (row) => String(row.order)},
    {key: 'number', label: 'Team', text: true, className: 'stat-team', format: (row) => teamLink(row.number, event.seasonId) + '<small>' + escape(row.name) + '</small>'},
    {key: 'total', label: 'Points', format: (row) => '<b>' + row.total + '</b>'}, points('quals', 'Qualification', 'From 16 for the first rank down', (row) => nth(row.rank)),
    ...(some('alliance') ? [points('alliance', 'Alliance', '21 minus the alliance number', (row) => row.seed ? 'Alliance ' + row.seed : '')] : []),
    ...(some('playoffs') ? [points('playoffs', 'Playoffs', '40, 20, 10 and 5 for the first four', (row) => row.place ? nth(row.place) : '')] : []),
    ...(some('judged') ? [points('judged', 'Award', 'Inspire 60, 30 or 15; other judged awards 12, 6 or 3', (row) => row.award)] : []),
  ], {id: 'advance-' + event.sku, sort: 'order'});
}
// Leagues' meets and scrimmages advance nobody.
const counts = (event) => isFtc(event.seasonId) && event.divisions?.length < 2 && !/^league meet|scrimmage|off.?season|non.?advancement|world/i.test(event.kind || 'scrimmage');

// ---- Tools: the calculator ----
const KEY = 'solar-calculator-advance';
const start = () => ({teams: 28, rank: 8, seed: 0, place: 0, award: ''});
const AWARDS = [['', 'None'], ['Inspire Award', 'Inspire 1st'], ['Inspire Award, 2nd place', 'Inspire 2nd'], ['Inspire Award, 3rd place', 'Inspire 3rd'], ['Think Award', 'Other 1st'], ['Think Award, 2nd place', 'Other 2nd'], ['Think Award, 3rd place', 'Other 3rd']];
const alliancesFor = (teams) => teams <= 10 ? 2 : teams <= 20 ? 4 : teams <= 40 ? 6 : 8;
// How high [total] would have finished at this season's qualifiers of about this size.
function usual(total, teams, events) {
  const near = (events || []).filter(([size]) => Math.abs(size - teams) <= Math.max(4, teams * .2));
  if (near.length < 8) return null;
  const spots = near.map(([, ...totals]) => 1 + totals.filter((other) => other > total).length).sort((a, b) => a - b);
  return {events: near.length, middle: Math.round(S.quantile(spots, .5)), low: Math.round(S.quantile(spots, .1)), high: Math.round(S.quantile(spots, .9)), most: near[0].length - 1};
}
function calculator(body, season) {
  let state = {...start(), ...(() => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } })()}, events;
  C.seasonFile('parts', season).then((file) => { events = file?.advance; if (body.isConnected) result(); });
  const range = (key, label, most, text) => '<label class="tool-range"><span>' + label + '<b data-shown="' + key + '">' + text + '</b></span><input type="range" name="' + key + '" min="' + (key === 'teams' ? 5 : 1) + '" max="' + most + '" value="' + state[key] + '"></label>';
  const picks = (key, label, options) => '<div class="tool-row"><span>' + label + '</span><span class="picks" role="group" aria-label="' + label + '">' + options.map(([value, name]) => '<button type="button" data-choose="' + key + '" data-value="' + escape(value) + '" aria-pressed="' + (String(state[key]) === String(value)) + '">' + name + '</button>').join('') + '</span></div>';
  function result() {
    const quals = rankPoints(state.rank, state.teams), alliance = alliancePoints(state.seed), playoffs = state.seed ? placePoints(state.place) : 0, judged = awardPoints(state.award), total = quals + alliance + playoffs + judged, place = usual(total, state.teams, events);
    body.querySelector('.advance-total').innerHTML = '<p class="tool-score"><b>' + total + '</b></p>' + (place ? '<p class="tool-note">' + (place.middle > place.most ? 'Usually below ' + nth(place.most) : 'Usually ' + nth(place.middle) + (place.low < place.high ? ', from ' + nth(place.low) + ' to ' + (place.high > place.most ? 'below ' + nth(place.most) : nth(place.high)) : '')) + ' <span class="muted">(' + place.events + ' events this size)</span></p>' : '') +
      '<ol class="team-list moves">' + [['Qualification', quals], ['Alliance', alliance], ['Playoffs', playoffs], ['Award', judged]].map(([name, value]) => '<li><span>' + name + '</span><b>' + value + '</b></li>').join('') + '</ol>';
  }
  function draw() {
    const most = alliancesFor(state.teams);
    state.rank = Math.min(state.rank, state.teams); if (state.seed > most) state.seed = 0; if (state.place > most) state.place = 0;
    body.innerHTML = '<div class="tool-bar"><span></span><span class="tool-actions"><button type="button" class="quiet-button" data-clear>Clear</button></span></div><div class="tool-play counting"><div class="advance-form">' + range('teams', 'Teams', 64, state.teams) + range('rank', 'Qualification rank', state.teams, state.rank) +
      picks('seed', 'Alliance', [[0, 'None'], ...Array.from({length: most}, (_, at) => [at + 1, at + 1])]) + (state.seed ? picks('place', 'Playoffs', [[0, most > 4 ? '5th or lower' : 'Not yet'], ...Array.from({length: Math.min(4, most)}, (_, at) => [at + 1, nth(at + 1)])]) : '') + picks('award', 'Judged award', AWARDS) + '</div><div class="tool-column sticky advance-total" aria-live="polite"></div></div>';
    result();
  }
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} };
  body.oninput = (event) => {
    const {name} = event.target;
    if (!['teams', 'rank'].includes(name)) return;
    state[name] = Number(event.target.value);
    body.querySelector('[data-shown="' + name + '"]').textContent = state[name];
    if (name === 'teams') { const rank = body.querySelector('[name=rank]'); rank.max = state.teams; if (state.rank > state.teams) { state.rank = state.teams; body.querySelector('[data-shown=rank]').textContent = state.rank; } }
    store(); result();
  };
  body.onchange = (event) => { if (event.target.name === 'teams') { draw(); body.querySelector('[name=teams]').focus({preventScroll: true}); } };
  body.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.matches('[data-clear]')) state = start();
    else if (button.dataset.choose) state[button.dataset.choose] = button.dataset.choose === 'award' ? button.dataset.value : Number(button.dataset.value);
    else return;
    const again = button.dataset.choose && '[data-choose="' + button.dataset.choose + '"][data-value="' + button.dataset.value + '"]';
    store(); draw();
    if (again) body.querySelector(again)?.focus({preventScroll: true});
  };
  body.onkeydown = null;
  draw();
}
return {rankPoints, alliancePoints, placePoints, awardPoints, places, rows, table, counts, usual, calculator};
})();
