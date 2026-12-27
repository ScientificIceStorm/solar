// Before an event: the newest matches on video of every team that signed up, best team first. Shown under
// the Watch tab until the event is over.
globalThis.solarStudy = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting, MOST = 4, LOOKED = 60;
// The newest [MOST] of [games] with a place in a video; [matchOf] turns one into a match with its replay.
function filmed(games, matchOf, most = MOST) {
  const out = [];
  for (const game of [...games].sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, LOOKED)) { if (out.length === most) break; const match = matchOf(game); if (match.replay) out.push({game, match}); }
  return out;
}
async function open(holder, {event, roster, board, videos}) {
  const season = event.seasonId, key = roster.length + ' ' + (videos?.size || 0) + ' ' + (board?.size || 0);
  if (holder.studied === key) return;
  holder.studied = key;
  const [found, calendar] = await Promise.all([globalThis.solarResearch.games(season), recentApi('events', {seasonId: season}, 10).catch(() => [])]);
  if (!found || !holder.isConnected || holder.studied !== key) return;
  const events = new Map((calendar || []).map((row) => [row.sku, row])), made = new Map();
  const matchOf = (game) => {
    if (!made.has(game)) {
      const match = globalThis.solarResearch.asMatch(game, events.get(game.sku) || {name: game.sku}), list = game.sku === event.sku ? null : videos?.get(game.sku);
      if (list) match.replay = globalThis.solarWatch.places({}, [match], list)[match.id];
      made.set(game, match);
    }
    return made.get(game);
  };
  const rows = roster.map((team) => ({number: team.number, name: team.teamName || board?.get(team.number)?.teamName || '', rank: board?.get(team.number)?.rank || null, films: filmed(found.byTeam.get(team.number) || [], matchOf)})), some = rows.filter((row) => row.films.length);
  if (!some.length) { holder.replaceChildren(); return; }
  const film = ({game, match}, number) => {
    const {own, other, result} = globalThis.solarResearch.seenBy(game, number);
    return '<div class="study-match" data-open-match="' + rememberMatch(match, season) + '">' + replayButton(match) + '<span><b>' + escape(shortMatch(match)) + '</b> ' + own + '–' + other + (result === 'W' ? ' won' : result === 'L' ? ' lost' : ' tied') + '<small title="' + escape(events.get(game.sku)?.name || '') + '">' + escape(shortEvent(events.get(game.sku)?.name || game.sku)) + '</small></span></div>';
  };
  holder.innerHTML = C.block('Study the teams', some.length + ' of ' + rows.length + ' teams have matches on video', S.table(rows, [
    {key: 'number', label: 'Team', text: true, className: 'match-cell', format: (row) => teamLink(row.number, season) + '<small>' + (row.rank ? '<span class="study-rank">#' + row.rank.toLocaleString('en-US') + '</span>' : '') + escape(row.name) + '</small>'},
    {key: 'rank', label: 'Solar rank', low: true, sort: (row) => row.rank, format: (row) => row.rank ? '#' + row.rank.toLocaleString('en-US') : '—'},
    {key: 'films', label: 'Newest matches on video', text: true, className: 'study-cell', sort: (row) => -Math.max(0, ...row.films.map(({game}) => game.at ?? 0)), file: (row) => row.films.map(({match}) => match.replay).join(' '), format: (row) => row.films.length ? '<div class="study-list">' + row.films.map((one) => film(one, row.number)).join('') + '</div>' : '<span class="muted">None yet</span>'},
  ], {id: 'study-' + event.sku, sort: 'rank', limit: 20}));
}
return {open, filmed};
})();
