// Tools, Research: two teams that may never have met, joined by real results. A beat B, B beat C, C beat D.
globalThis.solarChain = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting;
// The shortest row of wins from one team to another: [{winner, loser, game}], [] for the same team, null when
// there is none. Among equally short ones each step takes the clearest win.
function chain(found, from, to) {
  if (from === to) return [];
  const came = new Map([[from, null]]);
  let level = [from];
  while (level.length && !came.has(to)) {
    const next = new Map();
    for (const winner of level) for (const game of found.byTeam.get(winner) || []) {
      const side = game.red.includes(winner) ? 0 : 1, gap = game.scores[side] - game.scores[1 - side];
      if (gap <= 0) continue;
      for (const loser of side ? game.red : game.blue) if (!came.has(loser) && !(next.get(loser)?.gap >= gap)) next.set(loser, {winner, loser, game, gap});
    }
    for (const [loser, step] of next) came.set(loser, step);
    level = [...next.keys()];
  }
  if (!came.has(to)) return null;
  const steps = [];
  for (let step = came.get(to); step; step = came.get(step.winner)) steps.unshift({winner: step.winner, loser: step.loser, game: step.game});
  return steps;
}
const tidy = (value) => String(value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12), chosen = {season: 0, a: '', b: ''};
function open(body, season, args = []) {
  const T = globalThis.solarTools, R = globalThis.solarResearch;
  if (chosen.season !== season) Object.assign(chosen, {season, a: '', b: ''});
  if (args.length) { chosen.a = tidy(args[0]); chosen.b = tidy(args[1]); }
  body.innerHTML = '<div class="research"><div class="chain-teams"></div><div class="research-found">' + skeletonTable(['', '', '', ''], 6) + '</div></div>';
  const top = body.querySelector('.chain-teams'), out = body.querySelector('.research-found');
  let found, board, events = new Map(), videos;
  const line = ({game}) => {
    const event = events.get(game.sku);
    const match = R.asMatch(game, events.get(game.sku) || {name: game.sku}), list = videos?.get(game.sku);
    if (list) match.replay = globalThis.solarWatch.places({}, [match], list)[match.id];
    return '<span>beat' + (event ? ', at ' + eventLink(game.sku, shortEvent(event.name), season) : '') + (game.at ? ', ' + C.monthDay(game.at) : '') + '</span><ul class="match-lines">' + C.matchLine(S.played([match])[0], season) + '</ul>';
  };
  const named = (number) => teamLink(number, season) + '<small>' + escape(board.get(number)?.teamName || '') + (board.get(number)?.rank ? ' · #' + board.get(number).rank.toLocaleString('en-US') : '') + '</small>';
  const part = (from, to) => {
    const steps = chain(found, from, to);
    return '<section class="stat-block"><h2>' + escape(from) + ' over ' + escape(to) + '</h2>' + (!steps ? '<p class="status">No row of wins leads there yet.</p>' : '<ol class="win-chain">' + steps.map((step) => '<li><p>' + named(step.winner) + '</p>' + line(step) + '</li>').join('') + '<li><p>' + named(to) + '</p></li></ol>') + '</section>';
  };
  function show() {
    top.innerHTML = '<div class="named-field"><small>From</small>' + T.field('a', chosen.a, board, 'First team') + '</div><button type="button" class="quiet-button" data-swap>Swap</button><div class="named-field"><small>To</small>' + T.field('b', chosen.b, board, 'Second team') + '</div><button type="button" class="quiet-button" data-share>Share</button>';
    T.wireFields(top, board, (slot, value) => { chosen[slot] = tidy(value); document.activeElement?.blur(); history.replaceState(history.state, '', '/#tools/chain/' + [chosen.a, chosen.b].map((number) => encodeURIComponent(number || '-')).join('/')); routed = location.href; show(); });
    const missing = [chosen.a, chosen.b].find((number) => number && !found.byTeam.has(number));
    out.innerHTML = !chosen.a || !chosen.b || chosen.a === chosen.b ? '<p class="status">Choose two teams.</p>' : missing ? '<p class="status">' + escape(missing) + ' has no matches this season.</p>' : '<div class="insight-columns two event-section-enter">' + part(chosen.a, chosen.b) + part(chosen.b, chosen.a) + '</div>';
  }
  Promise.all([R.games(season), C.seasonBoard(season), recentApi('events', {seasonId: season}, 10).catch(() => [])]).then(([games, ranks, calendar]) => {
    if (!body.isConnected || body.dataset.tool !== 'chain') return;
    [found, board] = [games, ranks];
    if (!found?.list.length || !board?.size) { out.innerHTML = '<p class="status">Every match is available from the 2026–2027 season on.</p>'; return; }
    events = new Map((calendar || []).map((event) => [event.sku, event]));
    const best = [...board.values()].filter((row) => row.rank > 0).sort((a, b) => a.rank - b.rank).map((row) => row.teamNumber), mine = globalThis.solarProfile?.team;
    chosen.a ||= found.byTeam.has(mine) ? mine : best[9] || best[1];
    // The best team it has a row of wins to: in FTC most teams have only met teams from nearby.
    chosen.b ||= best.slice(0, 60).find((number) => number !== chosen.a && chain(found, chosen.a, number)) || best.find((number) => number !== chosen.a) || '';
    show();
    if (!isRecf(season)) globalThis.solarWatch.load(season).then((list) => { videos = list; if (body.isConnected && body.dataset.tool === 'chain' && !top.contains(document.activeElement)) show(); }, () => {});
  });
  body.onclick = (event) => {
    if (event.target.closest('[data-swap]')) { [chosen.a, chosen.b] = [chosen.b, chosen.a]; show(); return; }
    const share = event.target.closest('[data-share]');
    if (share) shareLink(share, location.origin + '/#tools/chain/' + encodeURIComponent(chosen.a) + '/' + encodeURIComponent(chosen.b), chosen.a + ' over ' + chosen.b);
  };
}
return {open, chain};
})();
