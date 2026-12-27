// Insights, Weeks tab: what happened in one week of the season. Who won, the best scores, the biggest upsets
// and the teams that did better than their matches gave them.
globalThis.solarWeeks = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting, DAY = 864e5, WEST = 8 * 36e5;
const count = (value) => Number(value || 0).toLocaleString('en-US');
// The Monday of a time's week. A Sunday evening on the west coast still belongs to its weekend.
function mondayOf(time) {
  const day = Math.floor((time - WEST) / DAY);
  return new Date((day - (day + 3) % 7) * DAY).toISOString().slice(0, 10);
}
function split(list, startOf) {
  const weeks = new Map();
  for (const game of list) {
    const at = game.at ?? startOf(game.sku);
    if (!at) continue;
    const key = game.at ? mondayOf(at) : mondayOf(at + WEST);
    (weeks.get(key) || weeks.set(key, []).get(key)).push(at === game.at ? game : {...game, at});
  }
  return new Map([...weeks].sort(([a], [b]) => a < b ? -1 : 1));
}
// The newest week with a fair number of matches, or the newest one.
const latest = (weeks) => [...weeks].filter(([, games]) => games.length >= 100).at(-1)?.[0] || [...weeks.keys()].at(-1);
function sums(games) {
  const teams = new Map(), scores = games.flatMap((game) => game.scores), told = games.filter((game) => game.chance !== null && game.chance !== .5 && game.scores[0] !== game.scores[1]);
  for (const game of games) for (const [side, own, foe] of [['red', 0, 1], ['blue', 1, 0]]) for (const number of game[side]) {
    const row = teams.get(number) || teams.set(number, {number, wins: 0, losses: 0, ties: 0, expected: 0, told: 0, points: 0}).get(number), gap = game.scores[own] - game.scores[foe];
    row[gap > 0 ? 'wins' : gap < 0 ? 'losses' : 'ties']++;
    row.points += game.scores[own];
    if (game.chance !== null) { row.told++; row.expected += own ? 1 - game.chance : game.chance; }
  }
  for (const row of teams.values()) { row.played = row.wins + row.losses + row.ties; row.above = row.told === row.played ? row.wins + row.ties / 2 - row.expected : null; row.average = row.points / row.played; }
  return {teams, events: new Set(games.map((game) => game.sku)), average: S.mean(scores), high: Math.max(...scores), margin: S.median(games.map((game) => Math.abs(game.scores[0] - game.scores[1]))),
    favorites: told.length >= 20 ? told.filter((game) => (game.chance > .5) === (game.scores[0] > game.scores[1])).length / told.length : null};
}
const upsets = (games) => games.map((game) => ({...game, redChance: game.chance, odds: game.chance === null || game.scores[0] === game.scores[1] ? 1 : game.scores[0] > game.scores[1] ? game.chance : 1 - game.chance})).filter((game) => game.odds < .5).sort((a, b) => a.odds - b.odds || Math.max(...b.scores) - Math.max(...a.scores));
const short = (time, more) => !more ? S.shortDay(time) : new Date(time).toLocaleDateString('en-US', {month: 'short', day: 'numeric', timeZone: 'UTC', ...more});
function named(key) {
  const from = Date.parse(key), to = from + 6 * DAY;
  return short(from) + ' – ' + (new Date(from).getUTCMonth() === new Date(to).getUTCMonth() ? new Date(to).getUTCDate() : short(to));
}
const kept = new Map();
const kinds = (kind) => '<span class="picks week-kind" role="group" aria-label="View">' + [['', 'One week'], ['race', 'The race']].map(([key, name]) => '<button type="button" data-week-kind="' + key + '" aria-pressed="' + (key === kind) + '">' + name + '</button>').join('') + '</span>';
async function tab(body, state, helpers) {
  const {eventRows, recordList, teamList} = helpers, {season} = state;
  const turn = (event) => {
    const button = event.target.closest('[data-week-kind]');
    if (!button || button.getAttribute('aria-pressed') === 'true') return Boolean(button);
    state.args = button.dataset.weekKind ? [button.dataset.weekKind] : [];
    history.replaceState(history.state, '', '/#insights/weeks' + (state.args[0] ? '/race' : ''));
    routed = location.href;
    body.innerHTML = '';
    body.onchange = body.onclick = null;
    tab(body, state, helpers);
    return true;
  };
  if (state.args[0] === 'race') { body.onclick = turn; return globalThis.solarRace.tab(body, state, (kind, picks = '') => '<div class="week-head race-head">' + picks + kinds(kind) + '</div>'); }
  if (state.trends === undefined || state.calendar === undefined || !kept.has(season)) {
    body.innerHTML = '<div class="stats">' + '<span><i class="sk"></i><i class="sk sk-big"></i></span>'.repeat(6) + '</div>' + skeletonTable(['', '', '', ''], 6);
    if (state.trends === undefined || state.calendar === undefined) return;
    const found = await globalThis.solarResearch.games(season);
    if (found) { const starts = new Map((state.calendar || []).map((event) => [event.sku, Date.parse(event.start) || 0])); kept.set(season, split(found.list, (sku) => starts.get(sku))); }
    if (!body.isConnected || state.tab !== 'weeks') return;
  }
  const weeks = kept.get(season);
  if (!weeks?.size) { body.innerHTML = '<p class="status">Every match is available from the 2026–2027 season on.</p>'; return; }
  // Weeks still to come follow the played ones.
  const today = mondayOf(Date.now()), coming = globalThis.solarAhead.weeks(state.calendar || [], today).filter((key) => key > latest(weeks)), keys = [...[...weeks.keys()].filter((key) => !coming.includes(key)), ...coming], rows = state.trends ? eventRows(state.trends, state.calendar) : [], names = new Map((state.calendar || []).map((event) => [event.sku, event.name])), {board} = state;
  const rankOf = (number) => board?.get(number)?.rank > 0 ? board.get(number).rank : Infinity, nameOf = (number) => board?.get(number)?.teamName || '';
  const head = (key, at) => '<div class="week-head"><button type="button" class="round-button" data-week="' + (keys[at - 1] || '') + '" aria-label="Week before"' + (at ? '' : ' disabled') + '>‹</button><label><span class="visually-hidden">Week</span><select data-week-pick>' + [...keys].reverse().map((week) => '<option value="' + week + '"' + (week === key ? ' selected' : '') + '>' + named(week) + '</option>').join('') +
    '</select></label><button type="button" class="round-button" data-week="' + (keys[at + 1] || '') + '" aria-label="Week after"' + (at < keys.length - 1 ? '' : ' disabled') + '>›</button>' + kinds('') + '</div>';
  function draw(moved) {
    const asked = Date.parse(state.args[0] || ''), day = state.args[0] === 'next' ? coming[0] : Number.isFinite(asked) ? mondayOf(asked + WEST) : '', key = keys.includes(day) ? day : latest(weeks), at = keys.indexOf(key);
    const ahead = (started) => globalThis.solarAhead.draw(body.querySelector(started ? '.week-ahead' : '.week-body'), {season, key, calendar: state.calendar || [], board, started});
    if (coming.includes(key) && !weeks.has(key)) { body.innerHTML = head(key, at) + '<div class="week-body stats-page' + (moved ? ' event-section-enter' : '') + '"></div>'; ahead(false); return; }
    const games = weeks.get(key), now = sums(games), before = at > 0 && weeks.get(keys[at - 1]).length >= 100 ? sums(weeks.get(keys[at - 1])) : null;
    const entry = (game) => ({...game, score: game.scores, event: names.get(game.sku) || game.sku, match: game.name.replace(/^Q(?=\d)/, 'Qualifier #')}), all = [...now.teams.values()];
    // An event counts in the week that holds its last match.
    const ends = new Map();
    for (const [week, played] of weeks) for (const game of played) if (!(ends.get(game.sku) > week)) ends.set(game.sku, week);
    const won = rows.filter((row) => row.champions.length && ends.get(row.sku) === key && row.level !== 'Scrimmage').sort((a, b) => (b.strength ?? -99) - (a.strength ?? -99));
    const winners = (list) => list.map((row) => '<li><span>' + row.champions.map((team) => teamLink(team, season)).join(' ') + '</span><small>' + eventLink(row.sku, row.name, season) + '</small><b>' + (row.teams ? row.teams + '<i> teams</i>' : '') + '</b></li>').join('');
    const best = all.filter((row) => row.above !== null && row.played >= 5 && row.above > 0).sort((a, b) => b.above - a.above).slice(0, 10), clean = all.filter((row) => row.wins >= 6 && !row.losses).sort((a, b) => b.wins - a.wins || rankOf(a.number) - rankOf(b.number)).slice(0, 10);
    const high = [...games].sort((a, b) => Math.max(...b.scores) - Math.max(...a.scores) || (a.at ?? 0) - (b.at ?? 0)).slice(0, 15).map(entry), shocks = upsets(games).slice(0, 15).map(entry), finals = games.filter((game) => /^Final/.test(game.name) && Math.abs(game.scores[0] - game.scores[1]) <= 10).sort((a, b) => Math.abs(a.scores[0] - a.scores[1]) - Math.abs(b.scores[0] - b.scores[1]) || Math.max(...b.scores) - Math.max(...a.scores)).slice(0, 15).map(entry);
    const change = before ? now.average - before.average : null;
    body.innerHTML = head(key, at) + '<div class="week-body stats-page' + (moved ? ' event-section-enter' : '') + '"><div class="stats stat-tiles">' +
      C.tile('Events', count(now.events.size)) + C.tile('Matches', count(games.length)) + C.tile('Teams', count(now.teams.size)) + C.tile('Average score', C.one(now.average), change === null ? '' : 'Next to it: the change from the week before', change === null ? '' : C.signed(change)) + C.tile('Highest score', C.whole(now.high)) + C.tile('Usual margin', C.whole(now.margin)) + (now.favorites === null ? '' : C.tile('Favorite won', Math.round(100 * now.favorites) + '%')) + '</div>' +
      '<div class="insight-columns">' + (won.length ? C.block('Champions', '', '<ol class="team-list events">' + winners(won.slice(0, 10)) + '</ol>' + (won.length > 10 ? '<details class="record-more"><summary>Show ' + (won.length - 10) + ' more</summary><ol class="team-list events">' + winners(won.slice(10)) + '</ol></details>' : '')) : '') +
      (best.length ? C.block('Best weeks', 'Wins more than expected', teamList(best.map((row) => ({...row, name: nameOf(row.number)})), season, (row) => C.signed(row.above), (row) => C.record(row) + (row.name ? ' · ' + escape(row.name) : ''))) : '') +
      (clean.length ? C.block('Unbeaten', '', teamList(clean, season, (row) => C.record(row), (row) => escape(nameOf(row.number)) + (rankOf(row.number) < Infinity ? ' · #' + count(rankOf(row.number)) : ''))) : '') + '</div><div class="insight-columns">' +
      C.block('Highest scores', '', recordList(high, season, (game) => Math.max(...game.scores))) + (shocks.length ? C.block('Biggest upsets', 'The winner’s chance before the match', recordList(shocks, season, (game) => Math.max(1, Math.round(100 * game.odds)) + '%')) : '') +
      (finals.length ? C.block('Closest finals', '', recordList(finals, season, (game) => { const gap = Math.abs(game.scores[0] - game.scores[1]); return gap ? 'by ' + gap : 'Tie'; })) : '') + '</div><div class="week-ahead"></div></div>';
    if (coming.includes(key)) ahead(true);
  }
  const go = (week) => { state.args = [week]; history.replaceState(history.state, '', '/#insights/weeks/' + week); routed = location.href; draw(true); };
  body.onchange = (event) => { if (event.target.matches('[data-week-pick]')) go(event.target.value); };
  body.onclick = (event) => {
    if (turn(event)) return;
    const button = event.target.closest('[data-week]');
    if (!button?.dataset.week) return;
    const label = button.getAttribute('aria-label');
    go(button.dataset.week);
    body.querySelector('[aria-label="' + label + '"]')?.focus({preventScroll: true});
  };
  draw();
}
return {tab, mondayOf, split, latest, sums, upsets, named};
})();
