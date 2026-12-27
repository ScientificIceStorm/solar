// Tools: call the winner of a real match from what was known before it, and see whether you do better than
// Solar's own prediction. Everything shown is worked out from the matches played earlier in the season.
globalThis.solarWhoWins = (() => {
const C = globalThis.solarScouting, S = globalThis.solarStats, KEY = 'solar-calls:';
const PAST = 6;
// What [number] had done before [game]: its record, average score, average score against, and last five.
function before(found, number, game) {
  const past = (found.byTeam.get(number) || []).filter((other) => other !== game && other.at !== null && other.at < game.at).sort((a, b) => a.at - b.at);
  const seen = past.map((other) => { const [own, rival] = other.red.includes(number) ? other.scores : [other.scores[1], other.scores[0]]; return {own, rival, result: own > rival ? 'W' : own < rival ? 'L' : 'T'}; }), times = (result) => seen.filter((row) => row.result === result).length;
  return {number, matches: seen.length, wins: times('W'), losses: times('L'), ties: times('T'), average: S.mean(seen.map((row) => row.own)), against: S.mean(seen.map((row) => row.rival)), last: seen.slice(-5).map((row) => row.result)};
}
// Matches with a winner, a prediction that takes a side, and teams that had played enough to judge.
const fair = (game, close) => game.at !== null && game.chance !== null && game.chance !== .5 && game.scores[0] !== game.scores[1] && (!close || Math.abs(game.chance - .5) <= .15);
function draw(found, close, random = Math.random) {
  for (let attempt = 0; attempt < 4000 && found.list.length; attempt++) {
    const game = found.list[Math.floor(random() * found.list.length)];
    if (!fair(game, close)) continue;
    const teams = {red: game.red.map((number) => before(found, number, game)), blue: game.blue.map((number) => before(found, number, game))};
    if ([...teams.red, ...teams.blue].every((team) => team.matches >= PAST)) return {game, teams};
  }
  return null;
}
const winner = (game) => game.scores[0] > game.scores[1] ? 'red' : 'blue', favorite = (game) => game.chance > .5 ? 'red' : 'blue';
const blank = () => ({asked: 0, you: 0, solar: 0, run: 0, best: 0});
function load(key) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY + key) || 'null'); } catch {}
  const whole = (value, most = Infinity) => Number.isInteger(value) && value >= 0 ? Math.min(value, most) : 0, asked = whole(saved?.asked);
  return {asked, you: whole(saved?.you, asked), solar: whole(saved?.solar, asked), run: whole(saved?.run, asked), best: whole(saved?.best, asked)};
}
function note(record, game, said) {
  const good = said === winner(game), run = good ? record.run + 1 : 0;
  return {asked: record.asked + 1, you: record.you + (good ? 1 : 0), solar: record.solar + (favorite(game) === winner(game) ? 1 : 0), run, best: Math.max(record.best, run)};
}

const MODES = [['close', 'Close calls'], ['any', 'Any match'], ['live', 'Live event']];
const modeBar = (mode) => '<span class="picks" role="group" aria-label="Which matches">' + MODES.map(([key, name]) => '<button type="button" data-mode="' + key + '" aria-pressed="' + (key === mode) + '">' + name + '</button>').join('') + '</span>';
const place = (path) => { history.replaceState(history.state, '', '/#tools/calls' + path); routed = location.href; };
let chosen = 'close';
// Matches of an event that is on, in calls.js.
function live(body, league, season, sku) {
  chosen = 'live';
  body.dataset.mode = 'live';
  globalThis.solarCalls.open(body, (more) => '<div class="tool-bar">' + modeBar('live') + more + '</div>', season, sku && String(sku).toUpperCase(), (mode) => { chosen = mode; place(''); open(body, league, season); });
}
async function open(body, league, season, args = []) {
  if (chosen === 'live' || args.length) { live(body, league, season, args[0]); return; }
  body.dataset.mode = 'past';
  let mode = chosen, record = load(league + ':' + mode), now, said = null, videos;
  body.onchange = null;
  body.innerHTML = skeletonTable(['', '', '', '', ''], 5);
  const [found, board, calendar] = await Promise.all([globalThis.solarResearch.games(season), C.seasonBoard(season), recentApi('events', {seasonId: season}, 10).catch(() => [])]);
  if (!body.isConnected || body.dataset.mode !== 'past') return;
  const events = new Map((calendar || []).map((event) => [event.sku, event]));
  if (league !== 'recf') globalThis.solarWatch.load(season).then((list) => { videos = list; }, () => {});
  const store = () => { try { localStorage.setItem(KEY + league + ':' + mode, JSON.stringify(record)); } catch {} };
  const next = () => { now = found && draw(found, mode === 'close'); said = null; show(); };
  const share = (part) => record.asked ? Math.round(100 * part / record.asked) + '%' : '—';
  const table = (side) => '<section class="call-side ' + side + '"><h3 class="' + side + '">' + (side === 'red' ? 'Red' : 'Blue') + '</h3>' + now.teams[side].map((team) => '<div class="call-team"><p>' + (said ? teamLink(team.number, season) : '<b>' + escape(team.number) + '</b>') + '<small>' + escape(board?.get(team.number)?.teamName || '') + '</small></p><dl><div><dt>Record</dt><dd>' + C.record(team) + '</dd></div><div><dt>Average</dt><dd>' + C.one(team.average) + '</dd></div><div><dt>Against</dt><dd>' + C.one(team.against) + '</dd></div><div><dt>Last ' + team.last.length + '</dt><dd class="call-last" aria-label="' + team.last.join(' ') + '">' + team.last.map((result) => '<i class="' + ({W: 'won', L: 'lost', T: 'tied'})[result] + '">' + result + '</i>').join('') + '</dd></div></dl></div>').join('') + '</section>';
  function show() {
    const bar = '<div class="tool-bar">' + modeBar(mode) + '<span class="tool-actions"><button type="button" class="quiet-button" data-fresh' + (record.asked ? '' : ' disabled') + '>Start over</button></span></div>';
    if (!now) { body.innerHTML = bar + '<p class="status">' + (found ? 'Not enough matches yet this season.' : 'The season’s matches could not load.') + '</p>'; return; }
    const {game} = now, event = events.get(game.sku), won = winner(game), day = new Date(game.at).toLocaleDateString('en-US', {month: 'short', day: 'numeric'}), name = event ? shortEvent(event.name) : '';
    const match = said && globalThis.solarResearch.asMatch(game, event || {name: game.sku}), list = said && videos?.get?.(game.sku);
    if (list) match.replay = globalThis.solarWatch.places({}, [match], list)[match.id];
    body.innerHTML = bar + '<div class="who-wins"><p class="call-where">' + (game.playoff ? 'Playoff match' : 'Qualification match') + (name ? ' at ' + (said ? eventLink(game.sku, name, season) : escape(name)) : '') + ', ' + day + '</p><div class="call-sides">' + table('red') + table('blue') + '</div>' +
      (said ? '<div class="call-answer event-section-enter"><p class="tool-score"><b class="red">' + game.scores[0] + '</b><i>–</i><b class="blue">' + game.scores[1] + '</b></p><p class="quick-said ' + (said === won ? 'good' : 'bad') + '" role="status"><b>' + (said === won ? 'Right' : 'Not this time') + '</b></p>' + globalThis.solarTools.chanceBar(game.chance, 'Red', 'Blue') + '<p class="call-solar">Solar ' + (favorite(game) === won ? 'had it right' : 'got it wrong') + ((favorite(game) === won) === (said === won) ? ' too' : '') + '</p><p class="call-next"><button type="button" class="solid-button" data-next>Next match</button>' + replayButton(match) + '</p></div>' :
        '<div class="call-ask"><h2>Who wins?</h2><div class="quick-answers two"><button type="button" class="red" data-say="red">Red</button><button type="button" class="blue" data-say="blue">Blue</button></div></div>') + '</div>' +
      (record.asked ? '<div class="stats stat-tiles">' + C.tile('You', share(record.you), '', record.you + ' of ' + record.asked) + C.tile('Solar', share(record.solar), '', record.solar + ' of ' + record.asked) + C.tile('In a row', String(record.run)) + C.tile('Best run', String(record.best)) + '</div>' : '');
  }
  body.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.say && !said) { said = button.dataset.say; record = note(record, now.game, said); store(); show(); body.querySelector('[data-next]').focus({preventScroll: true}); }
    else if (button.matches('[data-next]')) { next(); body.querySelector('[data-say]')?.focus({preventScroll: true}); }
    else if (button.dataset.mode) { if (button.dataset.mode === mode) return; if (button.dataset.mode === 'live') { live(body, league, season); return; } mode = chosen = button.dataset.mode; record = load(league + ':' + mode); next(); }
    else if (button.matches('[data-fresh]')) { record = blank(); store(); next(); }
  };
  next();
}
return {open, before, draw, note, load, winner};
})();
