// Research tools on the Tools page: every match of the season, a ranking by your own weights, events still
// to come with who is going, and everything you have written down. Links and requests come from app.js.
globalThis.solarResearch = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting, {one, whole, signed, tile, block, record} = C;
const percent = (value) => Math.round(100 * value) + '%';
const DAY = 864e5, count = (value) => Number(value || 0).toLocaleString('en-US'), tidy = (value) => String(value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
const leagueOf = (season) => isFtc(season) ? 'ftc' : isRecf(season) ? 'recf' : 'vex';
const status = (text) => '<p class="status">' + text + '</p>';
const read = (key, usual) => { try { return {...usual, ...JSON.parse(localStorage.getItem(key) || '{}')}; } catch { return {...usual}; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
const options = (entries, chosen) => entries.map(([key, name]) => '<option value="' + escape(key) + '"' + (String(key) === String(chosen) ? ' selected' : '') + '>' + escape(name) + '</option>').join('');
const pick = (name, label, entries, chosen) => '<div class="explore-pick"><small>' + label + '</small><select data-choose="' + name + '" aria-label="' + label + '">' + options(entries, chosen) + '</select></div>';
const place = (...parts) => { history.replaceState(history.state, '', '/#tools/' + parts.map(encodeURIComponent).join('/')); routed = location.href; };

// ---- Every match of the season ----
const ROUNDS = [[/^Q\d/, 'qualification'], [/^QF/, 'quarterfinals'], [/^SF/, 'semifinals'], [/^F/, 'finals'], [/^R16/, 'round16'], [/^R32/, 'round32']];
// The file keeps teams as places in one list, and counts match numbers and start times on from the match
// before (_packedMatches in bin/solar_trends.dart).
function unfold(file) {
  const list = [], byTeam = new Map();
  for (const [sku, rows] of Object.entries(file?.events || {})) {
    let id = 0, second = 0;
    for (const [name, red, blue, redScore, blueScore, chance, next, later, division = 1] of rows) {
      id += next;
      if (later !== null) second += later;
      const game = {sku, name, red: red.map((at) => file.teams[at]), blue: blue.map((at) => file.teams[at]), scores: [redScore, blueScore], chance: chance === null ? null : chance / 100, id, at: later === null ? null : second * 1000, division,
        playoff: !/^Q\d/.test(name)};
      list.push(game);
      for (const team of [...game.red, ...game.blue]) (byTeam.get(team) || byTeam.set(team, []).get(team)).push(game);
    }
  }
  return {list, byTeam};
}
const files = new Map();
function games(season) {
  const key = Number(season);
  if (!files.has(key)) files.set(key, C.seasonFile('matches', season).then((file) => file?.events ? unfold(file) : null).catch(() => null).then((found) => { if (!found) setTimeout(() => files.delete(key), 30000); return found; }));
  return files.get(key);
}
// The match as the match window and the videos want it.
function asMatch(game, event) {
  const side = (color, teams, score) => ({color, score, teams: teams.map((number) => ({id: number, number}))});
  return {id: game.id, name: game.name.replace(/^Q(?=\d)/, 'Qualifier #'), round: ROUNDS.find(([test]) => test.test(game.name))?.[1] || 'round16', completed: true, division: {id: game.division}, event: {...event, sku: game.sku},
    started: game.at ? new Date(game.at).toISOString() : null, alliances: [side('red', game.red, game.scores[0]), side('blue', game.blue, game.scores[1])], redChance: game.chance};
}
// How a match went for [team], and the chance its side had.
function seenBy(game, team) {
  const red = game.red.includes(team), [own, other] = red ? game.scores : [game.scores[1], game.scores[0]];
  return {red, own, other, result: own > other ? 'W' : own < other ? 'L' : 'T', chance: game.chance === null ? null : red ? game.chance : 1 - game.chance, partners: (red ? game.red : game.blue).filter((number) => number !== team), rivals: red ? game.blue : game.red};
}

// ---- Match finder ----
const RESULTS = {'': ['Any result', () => true], upset: ['Upsets', (game) => game.chance !== null && game.chance !== .5 && game.scores[0] !== game.scores[1] && (game.chance > .5) !== (game.scores[0] > game.scores[1])], close: ['Decided by 10 or fewer', (game) => Math.abs(game.scores[0] - game.scores[1]) <= 10], tie: ['Ties', (game) => game.scores[0] === game.scores[1]],
  won: ['Wins', (game, team) => seenBy(game, team).result === 'W'], lost: ['Losses', (game, team) => seenBy(game, team).result === 'L']};
const winnerChance = (game) => game.chance === null || game.scores[0] === game.scores[1] ? null : game.scores[0] > game.scores[1] ? game.chance : 1 - game.chance;
const ORDERS = {newest: ['Newest', (a, b) => (b.at ?? 0) - (a.at ?? 0)], high: ['Highest score', (a, b) => Math.max(...b.scores) - Math.max(...a.scores)], total: ['Most points in all', (a, b) => b.scores[0] + b.scores[1] - a.scores[0] - a.scores[1]], close: ['Closest', (a, b) => Math.abs(a.scores[0] - a.scores[1]) - Math.abs(b.scores[0] - b.scores[1]) || Math.max(...b.scores) - Math.max(...a.scores)],
  margin: ['Biggest win', (a, b) => Math.abs(b.scores[0] - b.scores[1]) - Math.abs(a.scores[0] - a.scores[1])], upset: ['Least expected', (a, b) => (winnerChance(a) ?? 2) - (winnerChance(b) ?? 2)]};
const seek = {team: '', mate: '', rival: '', result: '', round: '', order: 'newest', least: '', video: false, level: ''};
function search(found, wants, {levelOf = () => '', filmed = () => false} = {}) {
  const {team, mate, rival, result, round, least, video, level} = wants, first = team || mate || rival, keep = RESULTS[result]?.[1] || RESULTS[''][1];
  const pool = first ? found.byTeam.get(first) || [] : found.list;
  return pool.filter((game) => {
    if (round && (round === 'playoffs') !== game.playoff || least && Math.max(...game.scores) < least || level && levelOf(game.sku) !== level) return false;
    const own = first ? game.red.includes(first) ? game.red : game.blue : null, other = own === game.red ? game.blue : game.red;
    if (team && mate && !own.includes(mate) || (team || mate) && rival && !other.includes(rival)) return false;
    if (['won', 'lost'].includes(result) && !first || !keep(game, first)) return false;
    return !video || filmed(game);
  });
}
function finder(body, season, args) {
  const T = globalThis.solarTools, league = leagueOf(season);
  if (args.length) [seek.team, seek.mate, seek.rival] = [0, 1, 2].map((at) => args[at] && args[at] !== '-' ? tidy(args[at]) : '');
  if (!(seek.team || seek.mate) && ['won', 'lost'].includes(seek.result)) seek.result = '';
  let found, board, events, videos;
  const matches = new Map(), byEvent = new Map();
  // One event's matches with their places in its videos, worked out when they are first needed.
  const matchOf = (game) => {
    if (!matches.has(game)) {
      if (!byEvent.has(game.sku)) { const own = []; byEvent.set(game.sku, own); }
      const match = asMatch(game, events?.get(game.sku) || {name: game.sku}), list = videos?.get(game.sku);
      if (list) match.replay = globalThis.solarWatch.places({}, [match], list)[match.id];
      matches.set(game, match);
    }
    return matches.get(game);
  };
  const levelOf = (sku) => { const event = events?.get(sku); return event ? globalThis.solarLists.levelOf(event) : ''; };
  body.innerHTML = '<div class="research"><div class="field-row"></div><div class="explore-tools"></div><div class="research-found"></div></div>';
  const [names, tools, out] = ['.field-row', '.explore-tools', '.research-found'].map((name) => body.querySelector(name));
  const labels = [['team', 'Team'], ['mate', 'With'], ['rival', 'Against']];
  function controls() {
    names.innerHTML = labels.map(([key, label]) => '<div class="named-field"><small>' + label + '</small>' + T.field(key, seek[key], board, label) + '</div>').join('');
    T.wireFields(names, board, (slot, value) => { seek[slot] = value; document.activeElement?.blur(); go(); });
    tools.innerHTML = pick('result', 'Result', Object.entries(RESULTS).filter(([key]) => !['won', 'lost'].includes(key) || seek.team || seek.mate).map(([key, [name]]) => [key, name]), seek.result) +
      pick('round', 'Round', [['', 'Every round'], ['qualification', 'Qualifications'], ['playoffs', 'Playoffs']], seek.round) +
      pick('level', 'Event', [['', 'Every event'], ...(league === 'ftc' ? ['Championship', 'Qualifier', 'League', 'Scrimmage'] : ['Signature', 'Championship', 'Tournament', 'League', 'Scrimmage']).map((name) => [name, name])], seek.level) +
      pick('order', 'Sort by', Object.entries(ORDERS).map(([key, [name]]) => [key, name]), seek.order) +
      '<label class="explore-pick"><small>Scored at least</small><input type="number" min="0" max="999" inputmode="numeric" data-least placeholder="Any" value="' + escape(seek.least) + '"></label>' +
      (videos?.size ? '<div class="explore-pick"><small>Video</small><button type="button" class="chip-toggle" data-video aria-pressed="' + seek.video + '">On video</button></div>' : '');
  }
  function go() {
    place('matches', ...(seek.team || seek.mate || seek.rival ? [seek.team || '-', seek.mate || '-', seek.rival || '-'] : []));
    if (!(seek.team || seek.mate) && ['won', 'lost'].includes(seek.result)) seek.result = '';
    controls();
    show();
  }
  function show() {
    if (!found) { out.innerHTML = found === undefined ? skeletonTable(['', '', '', '', ''], 8) : status('Every match is available from the 2026–2027 season on.'); return; }
    const rows = search(found, {...seek, least: Number(seek.least) || 0}, {levelOf, filmed: (game) => Boolean(matchOf(game).replay)}).sort(ORDERS[seek.order][1]);
    const first = seek.team || seek.mate, seen = first ? rows.map((game) => seenBy(game, first)) : [], times = (result) => seen.filter((game) => game.result === result).length, forecast = seen.filter((game) => game.chance !== null);
    const side = (game, color) => { const own = game[color], lost = game.scores[color === 'red' ? 0 : 1] < game.scores[color === 'red' ? 1 : 0]; return '<span class="' + color + (lost ? ' lost' : '') + '">' + own.map((number) => teamLink(number, season)).join(' ') + '</span>'; };
    const facts = !rows.length ? '' : '<div class="stats stat-tiles">' + tile('Matches', count(rows.length)) + (first ?
      tile('Record', record({wins: times('W'), losses: times('L'), ties: times('T')}), '', percent((times('W') + times('T') / 2) / seen.length) + ' won') + tile('Average score', one(S.mean(seen.map((game) => game.own)))) + tile('Average against', one(S.mean(seen.map((game) => game.other)))) + tile('Best score', whole(Math.max(...seen.map((game) => game.own)))) +
        (forecast.length ? tile('Wins expected', one(S.sum(forecast.map((game) => game.chance))), 'What the predictions expected before each match', 'in ' + forecast.length + ' predicted') : '') :
      tile('Average score', one(S.mean(rows.flatMap((game) => game.scores)))) + tile('Average margin', one(S.mean(rows.map((game) => Math.abs(game.scores[0] - game.scores[1]))))) + tile('Best score', whole(rows.reduce((best, game) => Math.max(best, ...game.scores), 0)))) + '</div>';
    out.innerHTML = facts + (rows.length ? S.table(rows.map((game, index) => ({game, index})), [
      {key: 'index', label: 'Match', text: true, className: 'match-cell', file: ({game}) => game.name, format: ({game}) => { const match = matchOf(game); return matchLabel(match) + '<span class="match-actions">' + replayButton(match) + '</span>'; }},
      {key: 'red', label: 'Red', text: true, className: 'sides', sort: ({game}) => game.red[0] || '', file: ({game}) => game.red.join(' '), format: ({game}) => side(game, 'red')},
      {key: 'score', label: 'Score', text: true, className: 'score-cell', sort: ({game}) => -Math.max(...game.scores), file: ({game}) => game.scores.join(' to '), format: ({game}) => '<b><span class="red' + (game.scores[0] < game.scores[1] ? ' lost' : '') + '">' + game.scores[0] + '</span><i>–</i><span class="blue' + (game.scores[1] < game.scores[0] ? ' lost' : '') + '">' + game.scores[1] + '</span></b>'},
      {key: 'blue', label: 'Blue', text: true, className: 'sides', sort: ({game}) => game.blue[0] || '', file: ({game}) => game.blue.join(' '), format: ({game}) => side(game, 'blue')},
      {key: 'chance', label: first ? first + '’s chance' : 'Winner’s chance', title: 'What Solar’s predictions said before the match', sort: ({game}) => first ? seenBy(game, first).chance : winnerChance(game), format: ({game}) => { const chance = first ? seenBy(game, first).chance : winnerChance(game); return chance === null ? '—' : percent(chance); }},
      {key: 'event', label: 'Event', text: true, className: 'stat-event', sort: ({game}) => -(game.at ?? 0), format: ({game}) => { const event = events?.get(game.sku), at = game.at ?? Date.parse(event?.start || ''); return eventLink(game.sku, event?.name || game.sku, season) + '<small>' + (Number.isFinite(at) ? C.monthDay(at) : '') + '</small>'; }},
    ], {id: 'match-finder', limit: 40, rowAttributes: ({game}) => 'class="match-row" data-open-match="' + rememberMatch(matchOf(game), season) + '"'}) :
      status(first && !found.byTeam.has(first) ? escape(first) + ' has not played this season.' : 'No matches fit.'));
  }
  body.onchange = (event) => { const key = event.target.dataset?.choose; if (key) { seek[key] = event.target.value; S.forget('match-finder'); show(); } };
  let typing;
  body.oninput = (event) => { if (!event.target.matches('[data-least]')) return; seek.least = event.target.value; clearTimeout(typing); typing = setTimeout(() => { S.forget('match-finder'); show(); }, 250); };
  body.onclick = (event) => { const button = event.target.closest('[data-video]'); if (!button) return; seek.video = !seek.video; button.setAttribute('aria-pressed', String(seek.video)); show(); };
  controls();
  show();
  S.forget('match-finder');
  Promise.all([games(season), C.seasonBoard(season), recentApi('events', {seasonId: season}, 10).catch(() => []), league === 'recf' ? null : globalThis.solarWatch.load(season).catch(() => null), C.seasonChances(season)]).then(([every, ranks, calendar, films]) => {
    if (!body.isConnected) return;
    [found, board, videos] = [every, ranks, films];
    events = new Map((calendar || []).map((event) => [event.sku, event]));
    if (!body.contains(document.activeElement)) controls();
    show();
  });
}

// ---- Teams that play together ----
// Every two teams that were on one side, with how that went.
// With [against], every two teams that met on opposite sides, the one ahead first.
function pairs(found, {round = '', least = 1, team = '', against = false} = {}) {
  const rows = new Map();
  for (const game of team ? found.byTeam.get(team) || [] : found.list) {
    if (round && (round === 'playoffs') !== game.playoff) continue;
    const together = (side) => side.flatMap((one, at) => side.slice(at + 1).map((two) => [one, two]));
    for (const [one, two] of against ? game.red.flatMap((one) => game.blue.map((two) => [one, two])) : [game.red, game.blue].flatMap(together)) {
      if (team && one !== team && two !== team) continue;
      const names = team ? [team, one === team ? two : one] : [one, two].sort((a, b) => a.localeCompare(b, 'en', {numeric: true})), key = names.join(' ');
      const row = rows.get(key) || rows.set(key, {key, teams: names, wins: 0, losses: 0, ties: 0, scored: 0, against: 0, best: 0, expected: 0, forecast: 0, forecastWins: 0, playoffs: {wins: 0, losses: 0, ties: 0}, events: new Set()}).get(key);
      const seen = seenBy(game, names[0]), result = {W: 'wins', L: 'losses', T: 'ties'}[seen.result];
      row[result]++; row.scored += seen.own; row.against += seen.other; row.best = Math.max(row.best, seen.own); row.events.add(game.sku);
      if (game.playoff) row.playoffs[result]++;
      if (seen.chance !== null) { row.expected += seen.chance; row.forecast++; row.forecastWins += seen.result === 'W' ? 1 : seen.result === 'T' ? .5 : 0; }
    }
  }
  if (against && !team) for (const row of rows.values()) if (row.losses > row.wins) {
    const {wins, losses, scored, playoffs} = row;
    Object.assign(row, {teams: [row.teams[1], row.teams[0]], wins: losses, losses: wins, scored: row.against, against: scored, expected: row.forecast - row.expected, forecastWins: row.forecast - row.forecastWins, playoffs: {...playoffs, wins: playoffs.losses, losses: playoffs.wins}});
  }
  return [...rows.values()].filter((row) => row.wins + row.losses + row.ties >= least).map((row) => { const played = row.wins + row.losses + row.ties; return {...row, played, share: (row.wins + row.ties / 2) / played, average: row.scored / played, margin: (row.scored - row.against) / played, above: row.forecast ? row.forecastWins - row.expected : null}; });
}
const pairing = {team: '', round: '', least: '5', against: false};
function pairFinder(body, season, args) {
  const T = globalThis.solarTools;
  if (args.length) { pairing.team = args[0] === '-' ? '' : tidy(args[0]); pairing.against = args[1] === 'against'; if (pairing.team) pairing.least = '1'; }
  const goTo = () => place('pairs', ...(pairing.team || pairing.against ? [pairing.team || '-'] : []), ...(pairing.against ? ['against'] : []));
  let found, board;
  body.innerHTML = '<div class="research"><div class="explore-tools pair-tools"></div><div class="research-found"></div></div>';
  const [tools, out] = ['.explore-tools', '.research-found'].map((name) => body.querySelector(name));
  function controls() {
    tools.innerHTML = '<div class="named-field"><small>Team</small>' + T.field('team', pairing.team, board, 'Team') + '</div>' + pick('against', 'Show', [['', 'Same alliance'], ['yes', 'Against each other']], pairing.against ? 'yes' : '') + pick('round', 'Round', [['', 'Every round'], ['qualification', 'Qualifications'], ['playoffs', 'Playoffs']], pairing.round) + pick('least', 'Matches', [['1', 'Any'], ['3', '3 or more'], ['5', '5 or more'], ['10', '10 or more'], ['20', '20 or more']], pairing.least);
    T.wireFields(tools, board, (slot, value) => { pairing.team = value; pairing.least = value ? '1' : '5'; S.forget('pairs'); document.activeElement?.blur(); goTo(); controls(); show(); });
  }
  function show() {
    if (!found) { out.innerHTML = found === undefined ? skeletonTable(['', '', '', '', ''], 8) : status('Every match is available from the 2026–2027 season on.'); return; }
    const rows = pairs(found, {...pairing, least: Number(pairing.least)}).sort((a, b) => pairing.against && !pairing.team ? b.played - a.played || a.share - b.share : b.wins - a.wins || b.share - a.share || b.margin - a.margin);
    const names = (row) => pairing.team ? row.teams.slice(1) : row.teams;
    out.innerHTML = rows.length ? S.table(rows, [
      {key: 'teams', label: pairing.team ? pairing.against ? 'Opponent' : 'Partner' : 'Teams', text: true, className: 'pair-names', sort: (row) => names(row)[0], file: (row) => names(row).join(' '), format: (row) => names(row).map((number) => '<span>' + teamLink(number, season) + '<small>' + escape(board?.get(number)?.teamName || '') + '</small></span>').join('')},
      {key: 'wins', label: 'Record', sort: (row) => row.wins, format: (row) => record(row)}, {key: 'share', label: 'Win %', format: (row) => percent(row.share)},
      {key: 'average', label: 'Avg score', format: (row) => one(row.average)}, {key: 'margin', label: 'Avg margin', format: (row) => signed(row.margin)}, ...(pairing.against ? [] : [{key: 'best', label: 'Best score', format: (row) => whole(row.best)}]),
      {key: 'above', label: 'Above expected', title: 'Wins more or fewer than the predictions gave them', format: (row) => row.above === null ? '—' : signed(row.above)},
      {key: 'playoffs', label: 'Playoffs', sort: (row) => row.playoffs.wins, format: (row) => row.playoffs.wins + row.playoffs.losses + row.playoffs.ties ? record(row.playoffs) : '—'},
      {key: 'events', label: 'Events', sort: (row) => row.events.size, format: (row) => count(row.events.size)},
      {key: 'played', label: 'Matches', format: (row) => '<a class="event-link" href="/#tools/matches/' + row.teams.map(encodeURIComponent).join(pairing.against ? '/-/' : '/') + '">' + count(row.played) + '</a>'},
    ], {id: 'pairs', sort: pairing.against && !pairing.team ? 'played' : 'wins', down: true, limit: 50}) : status(pairing.team && !found.byTeam.has(pairing.team) ? escape(pairing.team) + ' has not played this season.' : 'No pairs fit.');
  }
  body.onchange = (event) => { const key = event.target.dataset?.choose; if (key) { pairing[key] = key === 'against' ? event.target.value === 'yes' : event.target.value; if (key === 'against') goTo(); S.forget('pairs'); show(); } };
  S.forget('pairs');
  controls();
  show();
  Promise.all([games(season), C.seasonBoard(season)]).then(([every, ranks]) => { if (!body.isConnected) return; [found, board] = [every, ranks]; if (!body.contains(document.activeElement)) controls(); show(); });
}

// ---- A list of teams side by side ----
const LISTED = 'solar-team-list:', MOST = 120;
// Team numbers out of anything pasted: a column of a spreadsheet, a message, a posted team list. With the
// season's teams known, words and numbers that are nobody's are left out unless they look like a team.
function numbersIn(text, known) {
  const found = new Set();
  for (const word of String(text || '').toUpperCase().split(/[^A-Z0-9]+/)) if (known?.has(word) || /^\d{1,6}[A-Z]?$/.test(word) && (!known || !/^\d{1,3}$/.test(word))) found.add(word);
  return [...found].slice(0, MOST);
}
function teamList(body, season, args) {
  const key = LISTED + leagueOf(season), T = globalThis.solarTools;
  let board, teams, text = args.length ? args.map(tidy).filter(Boolean).join(' ') : read(key, {text: ''}).text, waiting;
  body.innerHTML = '<div class="research"><div class="list-box"><textarea rows="3" spellcheck="false" autocomplete="off" placeholder="Paste team numbers" aria-label="Team numbers">' + escape(text) + '</textarea><div class="tool-actions"><button type="button" class="quiet-button" data-list-link>Copy link</button><button type="button" class="quiet-button" data-list-clear>Clear</button></div></div><div class="research-found"></div></div>';
  const area = body.querySelector('textarea'), out = body.querySelector('.research-found');
  function show() {
    const numbers = numbersIn(text, board);
    body.querySelector('.tool-actions').hidden = !numbers.length;
    if (!numbers.length) { if (!out.querySelector('.list-starts')) out.innerHTML = ''; starts(); return; }
    if (!board) { out.innerHTML = skeletonTable(['', '', '', '', ''], Math.min(12, numbers.length)); return; }
    const rows = numbers.filter((number) => board.has(number)).map((number) => ({number, row: board.get(number), extra: teams?.get(number)})), missing = numbers.filter((number) => !board.has(number));
    const recent = ({extra}) => extra && extra.recentWins + extra.recentLosses ? extra.recentWins / (extra.recentWins + extra.recentLosses) : null, usual = (read) => S.median(rows.map(read).filter(Number.isFinite));
    // The list as if it were the field of one event.
    const M = globalThis.solarMatchday, meeting = {sku: 'team-list', name: 'Team list', kind: 'Qualifier', seasonId: Number(season)}, odds = rows.length >= 12 ? M.outlook(meeting, rows.map(({number}) => number), board) : null;
    out.innerHTML = (rows.length > 2 ? '<div class="stats stat-tiles">' + tile('Teams', count(rows.length)) + tile('In the top 100', count(rows.filter(({row}) => row.rank > 0 && row.rank <= 100).length)) + tile('Median Solar rank', '#' + count(Math.round(usual(({row}) => row.rank || NaN)))) + tile('Median average score', one(usual(({row}) => row.averagePoints))) + '</div>' : '') +
      (rows.length ? S.table(rows, [
        {...C.teamColumn(season), format: (row) => teamLink(row.number, season) + '<small>' + escape(row.row.teamName || '') + '</small>'},
        {key: 'rank', label: 'Solar rank', low: true, sort: ({row}) => row.rank || null, format: ({row}) => row.rank ? '#' + count(row.rank) : '—'},
        {key: 'record', label: 'Record', sort: ({row}) => row.skill?.matches ? row.skill.wins / row.skill.matches : null, format: ({row}) => row.skill?.matches ? record({wins: row.skill.wins, losses: row.skill.losses, ties: row.skill.draws}) : '—'},
        {key: 'recent', label: 'Lately', title: 'Last 10 matches', sort: recent, format: (entry) => recent(entry) === null ? '—' : entry.extra.recentWins + '–' + entry.extra.recentLosses},
        {key: 'average', label: 'Avg score', sort: ({row}) => row.averagePoints ?? null, format: ({row}) => one(row.averagePoints)}, {key: 'adds', label: 'Adds now', title: 'Points it is likely to add to its alliance’s next score', sort: ({extra}) => extra?.adds ?? null, format: ({extra}) => one(extra?.adds)},
        {key: 'opr', label: 'OPR', sort: ({row}) => row.opr ?? null, format: ({row}) => one(row.opr)}, {key: 'dpr', label: 'DPR', low: true, sort: ({row}) => row.dpr ?? null, format: ({row}) => one(row.dpr)},
        {key: 'high', label: 'High', sort: ({extra}) => extra?.high ?? null, format: ({extra}) => whole(extra?.high)}, {key: 'spread', label: 'Spread', low: true, title: 'How far scores usually land from the average. Lower is steadier', sort: ({extra}) => extra?.spread ?? null, format: ({extra}) => Number.isFinite(extra?.spread) ? '±' + one(extra.spread) : '—'},
        {key: 'auto', label: autoWord(season), title: 'Share of these periods won', sort: ({extra}) => extra?.autoPoints ?? null, format: ({extra}) => C.autoText(extra?.autoPoints, season)},
        ...(isFtc(season) ? [] : [{key: 'skills', label: isRecf(season) ? 'Solo' : 'Skills', sort: ({row}) => row.combinedScore || null, format: ({row}) => row.combinedScore > 0 ? whole(row.combinedScore) : '—'}]),
        {key: 'region', label: 'Region', text: true, sort: ({row}) => row.eventRegion || row.region || null, format: ({row}) => escape(row.eventRegion || row.region || '')},
      ], {id: 'team-list', sort: 'rank', limit: MOST}) : '') + (missing.length ? '<p class="stat-note">No results this season: ' + missing.map(escape).join(', ') + '</p>' : '') +
      (rows.length > 1 && rows.length < 5 ? '<p><a class="text-link" href="/#insights/compare/' + rows.map(({number}) => encodeURIComponent(number)).join('/') + '">Compare these teams in detail</a></p>' : '') +
      (odds ? M.outlookBlock(meeting, odds, board, globalThis.solarProfile?.team, 'If they played one event') : '');
  }
  // An empty list offers a few to start from.
  let coming, soon = [], bestOf = () => [];
  async function starts() {
    if (!board) return;
    const own = globalThis.solarProfile?.team, row = board.get(own), home = row?.eventRegion || row?.region, follows = globalThis.solarProfile?.favorites?.teams || [], club = (number) => String(number || '').replace(/[A-Z]+$/, '');
    const ranked = [...board.values()].filter((entry) => entry.rank > 0).sort((a, b) => a.rank - b.rank), top = (rows) => rows.slice(0, 20).map((entry) => entry.teamNumber);
    const lists = [['Teams you follow', follows], ['Club ' + club(own), row && club(own) !== own ? ranked.filter((entry) => club(entry.teamNumber) === club(own)).map((entry) => entry.teamNumber) : []], ['Best of ' + home, home ? top(ranked.filter((entry) => (entry.eventRegion || entry.region) === home)) : []], ['Best of the season', top(ranked)]].filter(([, numbers]) => numbers.length > 1);
    const regions = [...new Set(ranked.map((entry) => entry.eventRegion || entry.region).filter(Boolean))].sort((a, b) => a.localeCompare(b)), chip = (name, numbers) => '<button type="button" data-start="' + escape(numbers.join(' ')) + '">' + escape(name) + '</button>';
    const draw = () => {
      if (!body.isConnected || numbersIn(text, board).length) return;
      const next = soon.filter((event) => shortEvent(event.name) !== coming?.name);
      out.innerHTML = '<div class="list-starts"><small>Start from</small><span class="picks">' + (coming?.numbers.length > 1 ? chip(coming.name, coming.numbers) : '') + lists.map(([name, numbers]) => chip(name, numbers)).join('') + '</span></div>' +
        (next.length ? '<div class="list-starts"><small>Teams going to</small><span class="picks">' + next.map((event) => '<button type="button" data-going="' + escape(event.sku) + '" title="' + escape(event.name) + '">' + escape(shortEvent(event.name) + (globalThis.solarLists.gradeNote(event) ? ' ' + globalThis.solarLists.gradeNote(event) : '')) + '</button>').join('') + '</span></div>' : '') +
        (regions.length > 1 ? '<div class="list-starts"><div class="explore-pick"><small>Best 20 of</small><select data-best aria-label="Best 20 of a region"><option value="">Region</option>' + regions.map((name) => '<option>' + escape(name) + '</option>').join('') + '</select></div></div>' : '');
    };
    bestOf = (region) => top(ranked.filter((entry) => (entry.eventRegion || entry.region) === region));
    draw();
    if (!soon.length) recentApi('events', {seasonId: season}, 10).then((calendar) => { soon = globalThis.solarLists.biggest(calendar, 6); draw(); }, () => {});
    if (own && coming === undefined) {
      coming = null;
      const event = (await globalThis.solarLists.nextEvents(season, own))?.[0], numbers = event && await goingTo(event.sku);
      if (numbers) { coming = {name: shortEvent(event.name), numbers}; draw(); }
    }
  }
  const goingTo = async (sku) => { const roster = await recentApi('event', {sku, roster: 1}, 30).catch(() => null); return Array.isArray(roster) && roster.length ? roster.map((team) => team.number).filter(Boolean).slice(0, MOST) : null; };
  const begin = (numbers) => { text = area.value = numbers.join(' '); write(key, {text}); place('teams'); S.forget('team-list'); show(); };
  area.oninput = () => { clearTimeout(waiting); waiting = setTimeout(() => { text = area.value.slice(0, 8000); write(key, {text}); place('teams'); show(); }, 250); };
  body.onclick = (event) => {
    const start = event.target.closest('[data-start]');
    const going = event.target.closest('[data-going]');
    if (start) begin([start.dataset.start]);
    else if (going) {
      going.disabled = true;
      goingTo(going.dataset.going).then((numbers) => { if (!going.isConnected) return; if (numbers) begin(numbers); else going.textContent = 'No teams posted yet'; });
    }
    else if (event.target.closest('[data-list-clear]')) { text = area.value = ''; write(key, {text}); place('teams'); show(); area.focus(); }
    else if (event.target.closest('[data-list-link]')) shareLink(event.target, location.origin + '/#tools/teams/' + numbersIn(text, board).join('/'), 'Team list');
  };
  out.onchange = (event) => { if (event.target.matches('[data-best]') && event.target.value) begin(bestOf(event.target.value)); };
  S.forget('team-list');
  show();
  Promise.all([C.seasonBoard(season), C.seasonTeams(season)]).then(([ranks, rest]) => { if (body.isConnected) { [board, teams] = [ranks, rest]; show(); } });
}

// ---- Who a team has beaten ----
// Each match counts by the best team on the other side.
const LEVELS = [[1, 100], [101, 500], [501, 2000], [2001, Infinity]];
function faced(games, board, levels = LEVELS) {
  const rows = levels.map(([from, to]) => ({from, to, wins: 0, losses: 0, ties: 0, scored: []})), odds = {ahead: {wins: 0, losses: 0, ties: 0}, behind: {wins: 0, losses: 0, ties: 0}};
  const add = (row, result) => { row[result === 'W' ? 'wins' : result === 'L' ? 'losses' : 'ties']++; };
  for (const game of games) {
    const rank = Math.min(...game.rivals.map((number) => board?.get(number)?.rank || Infinity)), row = rows.find(({from, to}) => rank >= from && rank <= to);
    if (row) { add(row, game.result); row.scored.push(game.own - game.other); }
    if (game.chance !== null && game.chance !== .5) add(game.chance > .5 ? odds.ahead : odds.behind, game.result);
  }
  return {rows: rows.filter((row) => row.wins + row.losses + row.ties), ...odds};
}
function facedBlock(number, season, matches, board) {
  if (!board?.size) return '';
  const own = S.played(matches).map((game) => {
    const red = game.red.teams.some((team) => team.number === number), mine = red ? game.red : game.blue, other = red ? game.blue : game.red, chance = S.redChance(game.match);
    return {game, own: mine.score, other: other.score, result: !game.winner ? 'T' : game.winner === mine ? 'W' : 'L', chance: chance === null ? null : red ? chance : 1 - chance, rivals: other.teams.map((team) => team.number)};
  });
  const small = board.size < 3000, levels = small ? [[1, 50], [51, 200], [201, 600], [601, Infinity]] : LEVELS, {rows, ahead, behind} = faced(own, board, levels);
  if (own.length < 5 || rows.length < 2) return '';
  const most = Math.max(...rows.map((row) => row.wins + row.losses + row.ties)), rankOf = (game) => Math.min(...game.rivals.map((rival) => board.get(rival)?.rank || Infinity)), total = (row) => row.wins + row.losses + row.ties;
  const line = ({game}) => C.matchLine(game, season, shortEvent(game.match.event?.name));
  const best = own.filter((game) => game.result === 'W' && Number.isFinite(rankOf(game))).sort((a, b) => (a.chance ?? 1) - (b.chance ?? 1) || rankOf(a) - rankOf(b)).slice(0, 4), worst = own.filter((game) => game.result === 'L' && game.chance > .5).sort((a, b) => b.chance - a.chance).slice(0, 4);
  return block('Who it has beaten', 'By the best team on the other side.', '<div class="faced">' + rows.map((row) => '<div><span>' + (row.from === 1 ? 'Top ' + row.to : Number.isFinite(row.to) ? '#' + count(row.from) + ' to ' + count(row.to) : 'Below #' + count(row.from - 1)) + '</span><i style="width:' + (100 * total(row) / most).toFixed(1) + '%"><u style="flex:' + row.wins + '"></u>' + (row.ties ? '<em style="flex:' + row.ties + '"></em>' : '') + '<s style="flex:' + row.losses + '"></s></i><b>' + record(row) + '</b><small>' + signed(S.mean(row.scored)) + ' a match</small></div>').join('') + '</div>' +
    (total(ahead) || total(behind) ? '<p class="stat-read">' + [total(ahead) && '<b>' + record(ahead) + '</b> as the favorite', total(behind) && '<b>' + record(behind) + '</b> as the underdog'].filter(Boolean).join(', ') + '</p>' : '') +
    '<div class="insight-columns two faced-games">' + (best.length ? '<div><h3>Best wins</h3><ul class="match-lines">' + best.map(line).join('') + '</ul></div>' : '') + (worst.length ? '<div><h3>Losses it should have won</h3><ul class="match-lines">' + worst.map(line).join('') + '</ul></div>' : '') + '</div>');
}

// ---- Seasons before this one ----
// Each season is a request of its own, so they are only asked for on a click, one after another.
function pastSummary(data, number) {
  const own = S.teamSeason(data?.matches || [], number), events = new Map();
  for (const game of own.games) events.set(game.match.event.id, [...(events.get(game.match.event.id) || []), game.match]);
  if (!own.matches) return null;
  const finishes = [...events.values()].map((matches) => S.alliances(S.played(matches)).find((entry) => entry.teams.includes(number))).filter(Boolean);
  return {wins: own.wins, losses: own.losses, ties: own.ties, share: (own.wins + own.ties / 2) / own.matches, quals: own.quals, elims: own.elims, streak: own.bestStreak, events: events.size, titles: finishes.filter((entry) => entry.champion).length};
}
const olderSeasons = (season) => { const all = [...ui.season.options].map((option) => ({id: option.value, name: option.textContent})), at = all.findIndex(({id}) => String(id) === String(season)); return at < 0 ? [] : all.slice(at + 1, at + 4); };
const pastBlock = (number, season) => leagueOf(season) !== 'vex' || !olderSeasons(season).length ? '' :
  block('Past seasons', '', '<div data-past="' + escape(number) + '" data-season="' + escape(season) + '"><button type="button" class="solid-button" data-show-past>Show ' + (olderSeasons(season).length === 1 ? 'the season before' : 'the last ' + olderSeasons(season).length) + '</button></div>');
async function showPast(holder) {
  const number = holder.dataset.past, seasons = olderSeasons(holder.dataset.season), rows = [];
  const draw = (more) => {
    const played = rows.filter((row) => row.found), missing = rows.filter((row) => !row.found);
    holder.innerHTML = (played.length ? S.table(played, [
      {key: 'name', label: 'Season', text: true, sort: (row) => rows.indexOf(row), file: (row) => row.name, format: (row) => '<a class="event-link" href="' + escape(teamPath(number, row.id)) + '">' + escape(row.name) + '</a>'},
      {key: 'record', label: 'Record', sort: (row) => row.found.wins, format: (row) => record(row.found)}, ...(played.some((row) => row.place) ? [{key: 'place', label: 'Solar rank', low: true, sort: (row) => row.place, format: (row) => row.place ? '#' + count(row.place) : '—'}] : []), {key: 'share', label: 'Win %', sort: (row) => row.found.share, format: (row) => percent(row.found.share)},
      {key: 'quals', label: 'Qualifications', sort: (row) => row.found.quals.wins, format: (row) => record(row.found.quals)}, {key: 'elims', label: 'Playoffs', sort: (row) => row.found.elims.wins, format: (row) => row.found.elims.matches ? record(row.found.elims) : '—'},
      {key: 'events', label: 'Events', sort: (row) => row.found.events, format: (row) => count(row.found.events)}, {key: 'titles', label: 'Titles', title: 'Tournaments won', sort: (row) => row.found.titles, format: (row) => count(row.found.titles)}, {key: 'streak', label: 'Best streak', sort: (row) => row.found.streak, format: (row) => count(row.found.streak)},
    ], {id: 'past-' + number, sort: 'name'}) : '') + (more ? '<p class="status">Loading ' + escape(more) + '…</p>' : [[missing.filter((row) => row.failed), 'could not load'], [missing.filter((row) => !row.failed), 'has no matches']].filter(([list]) => list.length).map(([list, says]) => '<p class="stat-note">' + list.map((row) => escape(row.name)).join(', ') + ': ' + (says === 'has no matches' ? 'no matches' : says) + '.</p>').join(''));
  };
  for (const season of seasons) {
    draw(season.name);
    const [data, ranks] = await Promise.all([api('team', {seasonId: season.id, number}).catch(() => null), C.seasonBoard(season.id)]);
    if (!holder.isConnected) return;
    rows.push({...season, found: data && pastSummary(data, number), place: ranks?.get(number)?.rank || null, failed: !data});
  }
  draw();
}
globalThis.document?.addEventListener('click', (event) => { const button = event.target.closest?.('[data-show-past]'); if (button) showPast(button.parentElement); });

// ---- Shared opponents ----
// Teams that two or more of [numbers] have all played against, and how each did against them.
function shared(found, numbers) {
  const met = numbers.map((number) => {
    const rivals = new Map();
    for (const game of found.byTeam.get(number) || []) { const seen = seenBy(game, number); for (const rival of seen.rivals) { const row = rivals.get(rival) || rivals.set(rival, {wins: 0, losses: 0, ties: 0, margin: []}).get(rival); row[{W: 'wins', L: 'losses', T: 'ties'}[seen.result]]++; row.margin.push(seen.own - seen.other); } }
    return rivals;
  });
  return [...met[0].keys()].filter((rival) => !numbers.includes(rival) && met.every((rivals) => rivals.has(rival))).map((rival) => ({number: rival, sides: met.map((rivals) => rivals.get(rival))}));
}
async function sharedBlock(holder, numbers, season, board) {
  const found = await games(season);
  if (!found || !holder.isConnected) return;
  const rows = shared(found, numbers);
  if (!rows.length) { holder.innerHTML = block('Opponents they share', '', status('They have not played any of the same teams.')); return; }
  const sum = numbers.map((_, at) => rows.reduce((total, row) => ({wins: total.wins + row.sides[at].wins, losses: total.losses + row.sides[at].losses, ties: total.ties + row.sides[at].ties}), {wins: 0, losses: 0, ties: 0}));
  holder.innerHTML = block('Opponents they share', numbers.map((number, at) => '<b>' + escape(number) + '</b> ' + record(sum[at])).join(', ') + '.', S.table(rows, [
    {...C.teamColumn(season), format: (row) => teamLink(row.number, season) + '<small>' + escape(board?.get(row.number)?.teamName || '') + '</small>'},
    {key: 'solar', label: 'Solar rank', low: true, sort: (row) => board?.get(row.number)?.rank || null, format: (row) => board?.get(row.number)?.rank ? '#' + count(board.get(row.number).rank) : '—'},
    ...numbers.map((number, at) => ({key: 'side' + at, label: escape(number), title: 'Record against this team, and the average margin', sort: (row) => S.mean(row.sides[at].margin), format: (row) => record(row.sides[at]) + '<small>' + signed(S.mean(row.sides[at].margin)) + '</small>'})),
  ], {id: 'shared-' + numbers.join('-'), sort: 'solar', limit: 12}));
}

// ---- Your own ranking ----
// [name, what it means, how to read it, how to write it, lower is better]. [row]: rankings; [extra]: season rows.
const share = (wins, losses) => wins + losses >= 3 ? wins / (wins + losses) : null;
const STATS = {
  adds: ['Points it adds', 'Points it is likely to add to its alliance’s next score', ({extra}) => extra?.adds, one],
  wins: ['Win rate', 'Share of matches won, with at least 8 played', ({row}) => row.skill?.matches >= 8 ? (row.skill.wins + (row.skill.draws || 0) / 2) / row.skill.matches : null, percent],
  skill: ['OpenSkill', 'Strength worked out from who beat whom', ({row}) => row.skill?.rating, one],
  average: ['Average score', 'Average alliance score', ({row}) => row.averagePoints, one],
  high: ['High score', 'Best alliance score', ({extra}) => extra?.high, whole],
  defense: ['Points allowed', 'Average score of its opponents. Lower is better', ({row}) => row.averageConceded, one, true],
  steady: ['Consistency', 'How far scores land from the average, next to that average. Lower is steadier', ({row, extra}) => extra?.spread > 0 && row.averagePoints > 0 ? extra.spread / row.averagePoints : null, (value) => '±' + percent(value), true],
  auto: ['Autonomous', 'Share of qualification autonomous periods won', ({extra}, season) => S.autoShare(extra?.autoPoints, 1, season), percent],
  skills: ['Skills', 'Best driver run plus best autonomous run', ({row}) => row.combinedScore > 0 ? row.combinedScore : null, whole],
  opponents: ['Hard schedule', 'Average OpenSkill of the teams it faced', ({extra}) => extra?.opponents, one],
  top: ['Record vs top 100', 'Share won against the top 100, with at least 3 played', ({extra}) => share(extra?.topWins || 0, extra?.topLosses || 0), percent],
  close: ['Close matches', 'Share won of matches decided by 10 points or fewer, with at least 3 played', ({extra}) => share(extra?.closeWins || 0, extra?.closeLosses || 0), percent],
  playoffs: ['Playoffs', 'Share of playoff matches won, with at least 3 played', ({extra}) => share(extra?.elimWins || 0, extra?.elimLosses || 0), percent],
  form: ['Form', 'Wins in its last 10 matches above what was expected', ({extra}) => extra?.recentEdge, signed],
  gain: ['Improvement', 'Points it adds now, next to four weeks ago', ({extra}) => extra?.gain, signed],
};
const PRESETS = [['Balanced', {adds: 3, wins: 2, steady: 1, auto: 1, skills: 1}], ['Strong partner', {adds: 3, auto: 3, steady: 2, playoffs: 1}], ['Proven', {top: 3, playoffs: 2, close: 2, opponents: 2}], ['On the rise', {gain: 3, form: 3, adds: 1}], ['Safe pick', {steady: 3, wins: 2, adds: 2}], ['Skills', {skills: 3, auto: 1}]];
const HOW = ['Not at all', 'A little', 'Some', 'A lot'];
const RANKING = 'solar-own-ranking';
const packWeights = (weights) => Object.entries(weights).filter(([, level]) => level).map(([key, level]) => key + level).join('-');
function readWeights(text) {
  const weights = {};
  for (const part of String(text || '').split('-')) { const found = /^([a-z]+)([1-3])$/.exec(part); if (found && Object.hasOwn(STATS, found[1])) weights[found[1]] = Number(found[2]); }
  return Object.keys(weights).length ? weights : null;
}
// Every team's place in each chosen number, 0 to 1, weighed together to 0–100. A team without a number
// counts as in the lowest quarter for it.
function weigh(teams, weights, season) {
  const parts = Object.entries(weights).filter(([, level]) => level), all = S.sum(parts.map(([, level]) => level));
  const scales = parts.map(([key, level]) => { const [, , readIt, , low] = STATS[key], sorted = teams.map((team) => readIt(team, season)).filter(Number.isFinite).sort((a, b) => a - b); return {key, level, readIt, low, sorted}; });
  const share = (sorted, value) => { const find = (over) => { let from = 0, to = sorted.length; while (from < to) { const middle = from + to >> 1; if (sorted[middle] < value || over && sorted[middle] === value) from = middle + 1; else to = middle; } return from; }; return (find(false) + find(true)) / 2 / sorted.length; };
  return teams.map((team) => {
    const values = {};
    let sum = 0, known = 0;
    for (const {key, level, readIt, low, sorted} of scales) { const value = readIt(team, season); if (Number.isFinite(value)) { values[key] = value; known++; sum += level * (low ? 1 - share(sorted, value) : share(sorted, value)); } else sum += level * .25; }
    return {...team, values, points: all && known ? 100 * sum / all : null};
  }).filter((team) => team.points !== null).sort((a, b) => b.points - a.points || (a.row.rank || 1e9) - (b.row.rank || 1e9)).map((team, index) => ({...team, place: index + 1}));
}
function ranking(body, season, args) {
  const saved = read(RANKING, {weights: PRESETS[0][1], region: '', grade: 'All', least: 10}), given = readWeights(args[0]);
  if (given) saved.weights = given;
  const offered = Object.keys(STATS).filter((key) => (!isFtc(season) || !['skills', 'auto'].includes(key)) && (isVex(season) || key !== 'auto'));
  let board, teams, own = null;
  body.innerHTML = '<div class="research"><div class="explore-presets" role="group" aria-label="Start from">' + PRESETS.map(([name], index) => isFtc(season) && name === 'Skills' ? '' : '<button type="button" data-preset="' + index + '">' + name + '</button>').join('') + '</div><div class="weights"></div><div class="explore-tools"></div><div class="research-found"></div></div>';
  const [knobs, tools, out] = ['.weights', '.explore-tools', '.research-found'].map((name) => body.querySelector(name));
  const weights = () => Object.fromEntries(offered.filter((key) => saved.weights[key]).map((key) => [key, saved.weights[key]]));
  const same = (other) => offered.every((key) => (other[key] || 0) === (saved.weights[key] || 0));
  function controls() {
    body.querySelectorAll('[data-preset]').forEach((button) => button.setAttribute('aria-pressed', String(same(PRESETS[button.dataset.preset][1]))));
    knobs.innerHTML = offered.map((key) => '<div class="want" data-tip="' + escape(STATS[key][1]) + '"><span>' + STATS[key][0] + '</span><div role="group" aria-label="How much ' + STATS[key][0].toLowerCase() + ' matters">' + HOW.map((name, level) => '<button type="button" data-weight="' + key + '" data-level="' + level + '" aria-pressed="' + ((saved.weights[key] || 0) === level) + '" title="' + name + '" aria-label="' + name + '"></button>').join('') + '</div></div>').join('');
    const regions = [...new Set([...(board?.values() || [])].map((row) => row.eventRegion || row.region).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    tools.innerHTML = pick('region', 'Region', [['', 'Everywhere'], ...regions.map((name) => [name, name])], saved.region) + (isVex(season) ? pick('grade', 'Grade', [['All', 'Every grade'], ['High School', 'High school'], ['Middle School', 'Middle school'], ['College', 'College']], saved.grade) : '') +
      pick('least', 'Matches played', [[1, 'Any'], [5, '5 or more'], [10, '10 or more'], [20, '20 or more']], saved.least) + '<div class="explore-pick"><small>&nbsp;</small><button type="button" class="quiet-button" data-send>Share this ranking</button></div>';
  }
  function show() {
    if (!board) { out.innerHTML = skeletonTable(['', '', '', '', ''], 10); return; }
    const chosen = weights(), keys = Object.keys(chosen);
    if (!keys.length) { out.innerHTML = status('Turn on at least one number above.'); return; }
    const field = [...board.values()].filter((row) => (row.skill?.matches || 0) >= Number(saved.least) && (!saved.region || (row.eventRegion || row.region) === saved.region) && (!own || own.has(row.teamNumber))).map((row) => ({row, number: row.teamNumber, extra: teams?.get(row.teamNumber)}));
    const rows = weigh(field, chosen, season), mine = globalThis.solarProfile?.team, me = rows.find((row) => row.number === mine), solar = new Map([...rows].filter((row) => row.row.rank > 0).sort((a, b) => a.row.rank - b.row.rank).map((row, index) => [row.number, index + 1]));
    const moved = (row) => solar.has(row.number) ? solar.get(row.number) - row.place : null;
    out.innerHTML = !rows.length ? status('No teams fit.') : (me ? '<p class="stat-read"><b>' + escape(mine) + '</b> is <b>#' + count(me.place) + '</b> of ' + count(rows.length) + '.</p>' : '') + S.table(rows, [
      {key: 'place', label: '#', low: true, className: 'rank', format: (row) => count(row.place)}, {...C.teamColumn(season), format: (row) => teamLink(row.number, season) + '<small>' + escape(row.row.teamName || '') + '</small>'},
      {key: 'points', label: 'Score', title: 'How the team compares in what you chose, 0 to 100', format: (row) => '<b>' + one(row.points) + '</b>'}, {key: 'moved', label: 'vs Solar', title: 'Places higher or lower than in Solar’s own ranking of the same teams', sort: moved, format: (row) => { const by = moved(row); return by === null ? '—' : by ? '<span class="' + (by > 0 ? 'up' : 'down') + '">' + (by > 0 ? '▲ ' : '▼ ') + count(Math.abs(by)) + '</span>' : '='; }},
      ...keys.map((key) => ({key, label: STATS[key][0], title: STATS[key][1], low: Boolean(STATS[key][4]), sort: (row) => row.values[key] ?? null, format: (row) => Number.isFinite(row.values[key]) ? STATS[key][3](row.values[key]) : '—'})),
      {key: 'region', label: 'Region', text: true, className: 'stat-home', sort: (row) => row.row.eventRegion || row.row.region || '', format: (row) => escape(row.row.eventRegion || row.row.region || '—')},
    ], {id: 'own-ranking', sort: 'place', limit: 50, rowAttributes: (row) => row.number === mine ? 'class="own"' : ''});
  }
  // Which teams are in one grade comes from that grade's own ranking.
  async function gradeTeams() {
    const wanted = saved.grade;
    own = null;
    if (!isVex(season) || wanted === 'All') return;
    const found = await recentApi('ratings', {seasonId: season, gradeLevel: wanted}, 30).catch(() => null), at = found?.columns?.indexOf('teamNumber');
    if (wanted === saved.grade && at >= 0) own = new Set(found.rows.map((row) => row[at]));
  }
  const changed = () => { write(RANKING, saved); place('ranking', packWeights(weights())); const before = S.rowPlaces(out); show(); S.glideRows(out, before); };
  body.onclick = (event) => {
    const button = event.target.closest('button');
    if (button?.dataset.weight) { saved.weights = {...saved.weights, [button.dataset.weight]: Number(button.dataset.level)}; knobs.querySelectorAll('[data-weight="' + button.dataset.weight + '"]').forEach((dot) => dot.setAttribute('aria-pressed', String(dot === button))); body.querySelectorAll('[data-preset]').forEach((other) => other.setAttribute('aria-pressed', String(same(PRESETS[other.dataset.preset][1])))); changed(); }
    else if (button?.dataset.preset) { saved.weights = {...PRESETS[button.dataset.preset][1]}; controls(); changed(); }
    else if (button?.matches('[data-send]')) shareLink(button, location.origin + '/#tools/ranking/' + packWeights(weights()), 'My team ranking');
  };
  body.onchange = (event) => { const key = event.target.dataset?.choose; if (!key) return; saved[key] = event.target.value; S.forget('own-ranking'); if (key === 'grade') gradeTeams().then(changed); else changed(); };
  S.forget('own-ranking');
  controls();
  show();
  Promise.all([C.seasonBoard(season), C.seasonTeams(season), gradeTeams()]).then(([ranks, rows]) => { if (!body.isConnected) return; board = ranks || new Map(); teams = rows; if (saved.region && ![...board.values()].some((row) => (row.eventRegion || row.region) === saved.region)) saved.region = ''; controls(); show(); });
}

// ---- Events to go to ----
const FINDER = 'solar-event-finder', STEP = 10;
const turn = Math.PI / 180, half = (x) => Math.sin(x * turn / 2) ** 2;
const miles = (a, b) => 7918 * Math.asin(Math.sqrt(half(b.latitude - a.latitude) + Math.cos(a.latitude * turn) * Math.cos(b.latitude * turn) * half(b.longitude - a.longitude)));
function chooser(body, season) {
  const T = globalThis.solarTools, L = globalThis.solarLists, M = globalThis.solarMatchday, saved = read(FINDER, {team: '', region: '', level: '', weeks: '8', within: '300', sort: 'date'});
  if (!saved.team) saved.team = globalThis.solarProfile?.team || '';
  let board, calendar, homes, grade = '', most = STEP, run = 0;
  const fields = new Map();
  body.innerHTML = '<div class="research"><div class="field-row"></div><div class="explore-tools"></div><div class="research-found"></div></div>';
  const [names, tools, out] = ['.field-row', '.explore-tools', '.research-found'].map((name) => body.querySelector(name));
  const away = (far) => /united states/i.test(homes?.country || 'United States') ? count(Math.round(far)) + ' miles' : count(far >= 50 && far % 50 === 0 ? Math.round(far * 1.609 / 10) * 10 : Math.round(far * 1.609)) + ' km';
  const coming = () => (calendar || []).filter((event) => event.sku && Date.parse(event.start) > Date.now() && !/cancell?ed/i.test(event.name));
  function controls() {
    names.innerHTML = '<div class="named-field"><small>Your team</small>' + T.field('team', saved.team, board, 'Your team') + '</div>';
    T.wireFields(names, board, (slot, value) => { saved.team = value; write(FINDER, saved); document.activeElement?.blur(); home(); controls(); show(); });
    const events = coming(), regions = [...new Set(events.map(L.regionOf).filter(Boolean))].sort((a, b) => a.localeCompare(b)), levels = [...new Set(events.map(L.levelOf))].sort();
    if (calendar && saved.region && !regions.includes(saved.region)) saved.region = '';
    tools.innerHTML = pick('weeks', 'When', [['2', 'Next 2 weeks'], ['4', 'Next 4 weeks'], ['8', 'Next 8 weeks'], ['52', 'Any time']], saved.weeks) + pick('region', 'Region', [['', 'Everywhere'], ...regions.map((name) => [name, name])], saved.region) + pick('level', 'Kind', [['', 'Every kind'], ...levels.map((name) => [name, name])], saved.level) +
      (homes ? pick('within', 'Distance', [['', 'Any distance'], ...[50, 150, 300, 1000].map((most) => [most, 'Within ' + away(most)])], saved.within) : '') + pick('sort', 'Sort by', [['date', 'Date'], ...(homes ? [['near', 'Closest']] : [])], homes || saved.sort !== 'near' ? saved.sort : 'date');
  }
  // Until a distance is chosen: the nearest one with at least five events.
  const picked = read(FINDER, {}).within !== undefined;
  const widen = () => { if (!picked && homes && calendar) for (const far of ['300', '1000', '']) { saved.within = far; if (listed().length >= 5) break; } };
  // Where the team is from, for the distances.
  async function home() {
    homes = null;
    grade = '';
    if (!saved.team) return;
    const wanted = saved.team, known = (spot) => Number.isFinite(spot?.latitude) && Boolean(spot.latitude || spot.longitude);
    const about = (await recentApi('team', {seasonId: season, number: wanted, summary: 1}).catch(() => null))?.team;
    if (wanted !== saved.team || !body.isConnected) return;
    if (isVex(season) && about?.grade !== grade) { grade = about?.grade || ''; show(); }
    let spot = about?.location;
    // The RECF and FTC post no place for a team: the event of its own that is closest to the others stands in.
    if (!known(spot)) {
      const been = ((await recentApi('team', {seasonId: season, number: wanted}).catch(() => null))?.events || []).map((event) => event.location).filter(known), far = (from) => S.sum(been.map((other) => miles(from, other)));
      spot = been.sort((a, b) => far(a) - far(b))[0];
    }
    if (wanted !== saved.team || !body.isConnected || !known(spot)) return;
    homes = spot;
    widen();
    if (!body.contains(document.activeElement)) controls();
    show();
  }
  const listed = () => {
    const end = Date.now() + Number(saved.weeks) * 7 * DAY;
    const rows = coming().filter((event) => Date.parse(event.start) < end && (!saved.region || L.regionOf(event) === saved.region) && (!saved.level || L.levelOf(event) === saved.level) && (!grade || ['Blended', grade].includes(S.eventGrade(event.name)))).map((event) => ({event, far: homes && Number.isFinite(event.location?.latitude) ? miles(homes, event.location) : null})).filter((row) => !homes || !saved.within || row.far !== null && row.far <= Number(saved.within));
    return rows.sort(homes && saved.sort === 'near' ? (a, b) => (a.far ?? 1e9) - (b.far ?? 1e9) : (a, b) => Date.parse(a.event.start) - Date.parse(b.event.start) || (a.far ?? 0) - (b.far ?? 0));
  };
  const facts = (sku) => {
    const roster = fields.get(sku);
    if (roster === undefined) return '<span class="muted">…</span>';
    if (!roster?.length) return '<span class="muted">' + (roster ? 'Nobody has signed up yet' : 'Could not load who is going') + '</span>';
    const event = calendar.find((entry) => entry.sku === sku), known = roster.map((number) => board?.get(number)).filter(Boolean), top = known.filter((row) => row.rank <= 100).length, best = [...known].filter((row) => row.rank > 0).sort((a, b) => a.rank - b.rank).slice(0, 3), scores = known.map((row) => row.score).filter(Number.isFinite);
    const field = saved.team && board?.has(saved.team) ? [...new Set([...roster, saved.team])] : roster, own = saved.team && M.outlook({...event, seasonId: Number(season)}, field, board)?.get(saved.team);
    return '<dl class="event-look"><div><dt>Teams</dt><dd>' + roster.length + '</dd></div>' + (scores.length ? '<div><dt>Average Solar score</dt><dd>' + one(S.mean(scores)) + '</dd></div>' : '') + (top ? '<div><dt>From the top 100</dt><dd>' + top + '</dd></div>' : '') +
      (own ? '<div><dt>' + escape(saved.team) + ' seeds</dt><dd>' + M.span(own) + '</dd></div><div><dt>Playoffs</dt><dd>' + M.likely(own.picked) + '</dd></div><div><dt>Wins it</dt><dd>' + M.likely(own.title) + '</dd></div>' : '') + '</dl>' +
      '<small>' + (roster.includes(saved.team) ? '<b>' + escape(saved.team) + ' is signed up.</b> ' : '') + (best.length ? 'Best: ' + best.map((row) => teamLink(row.teamNumber, season) + ' <span class="muted">#' + count(row.rank) + '</span>').join(', ') : '') + '</small>';
  };
  async function show() {
    const mine = ++run;
    if (!calendar) { out.innerHTML = skeletonTable(['', '', ''], 6); return; }
    const rows = listed(), visible = rows.slice(0, most);
    out.innerHTML = !rows.length ? status('No events fit.') : '<p class="stat-note">' + count(rows.length) + (rows.length === 1 ? ' event' : ' events') + '</p><ul class="event-choices">' + visible.map(({event, far}) => { const start = new Date(event.start), part = (wants) => escape(start.toLocaleDateString(undefined, {...wants, timeZone: 'UTC'})); return '<li><span class="event-day"><small>' + part({month: 'short'}) + '</small><b>' + part({day: 'numeric'}) + '</b></span><div>' + eventLink(event.sku, event.name, season) + '<small>' +
      escape([L.levelOf(event), locationText({city: event.location?.city, region: event.location?.region || event.location?.country}), far === null ? '' : far < 10 ? 'close by' : away(far)].filter(Boolean).join(' · ')) + '</small><button type="button" class="versus-add" data-versus="' + escape(event.sku) + '" aria-pressed="' + against.has(event.sku) + '">Compare</button></div><div class="event-field" data-field="' + escape(event.sku) + '">' + facts(event.sku) + '</div></li>'; }).join('') + '</ul>' + (rows.length > most ? '<button type="button" class="show-more" data-further>Show more <span>' + visible.length + ' of ' + count(rows.length) + '</span></button>' : '');
    // Three at a time, so that the event service is never hurried.
    const waiting = visible.map(({event}) => event.sku).filter((sku) => !fields.get(sku));
    const next = async () => {
      while (waiting.length && mine === run && body.isConnected) {
        const sku = waiting.shift(), roster = await recentApi('event', {sku, roster: 1}, 30).then((teams) => Array.isArray(teams) ? teams.map((team) => team.number) : [], () => null);
        fields.set(sku, roster);
        const slot = body.isConnected && out.querySelector('[data-field="' + CSS.escape(sku) + '"]');
        if (slot) { slot.innerHTML = facts(sku); slot.classList.add('event-section-enter'); }
      }
    };
    await Promise.all([next(), next(), next()]);
  }
  body.onchange = (event) => { const key = event.target.dataset?.choose; if (key) { saved[key] = event.target.value; most = STEP; write(FINDER, saved); show(); } };
  // Up to four events can be put side by side.
  const against = new Set(), tray = body.appendChild(Object.assign(document.createElement('div'), {className: 'versus-tray', hidden: true}));
  body.onclick = (event) => {
    if (event.target.closest('[data-further]')) { most += STEP; show(); return; }
    const button = event.target.closest('[data-versus]');
    if (!button) return;
    const sku = button.dataset.versus;
    if (against.has(sku)) against.delete(sku); else if (against.size < 4) against.add(sku); else return;
    button.setAttribute('aria-pressed', String(against.has(sku)));
    tray.hidden = !against.size;
    tray.innerHTML = against.size > 1 ? '<a class="solid-button" href="/#tools/versus/' + [...against].map(encodeURIComponent).join('/') + '">Compare ' + against.size + ' events</a>' : '<span>Pick one more event</span>';
  };
  controls();
  show();
  Promise.all([C.seasonBoard(season), recentApi('events', {seasonId: season}, 10).catch(() => [])]).then(([ranks, events]) => { if (!body.isConnected) return; board = ranks; calendar = events || []; widen(); if (!body.contains(document.activeElement)) controls(); show(); });
  home();
}

// ---- Notebook ----
// Everything written down on this device: scouting sheets, robot notes and pick list notes, by team.
const keysWith = (start) => { const found = []; try { for (let at = 0; at < localStorage.length; at++) { const key = localStorage.key(at); if (key?.startsWith(start)) found.push(key); } } catch {} return found; };
function written(season) {
  const league = leagueOf(season), Scout = globalThis.solarScout, teams = new Map(), of = (number) => teams.get(number) || teams.set(number, {number, events: new Map(), matches: 0, points: [], trouble: [], can: new Set(), notes: [], last: 0}).get(number);
  for (const key of keysWith('solar-scout:')) {
    const sku = key.slice(12), book = Scout.load(sku);
    if (leagueOf(book.season) !== league) continue;
    for (const [number, row] of Scout.summary(book, league)) {
      const team = of(number), at = 1000 * Math.max(row.robot?.at || 0, ...row.seen.map((entry) => entry.at || 0));
      team.events.set(sku, book.name || sku);
      team.matches += row.matches;
      if (Number.isFinite(row.points)) team.points.push([row.points, row.matches]);
      team.trouble.push(...row.trouble);
      for (const able of row.robot?.can || []) team.can.add(able);
      for (const text of row.notes) team.notes.push({text, sku, at});
      team.last = Math.max(team.last, at);
    }
  }
  for (const key of keysWith('solar-picks:')) {
    const sku = key.slice(12);
    if (sku.startsWith('FTC') !== (league === 'ftc') || sku.startsWith('ACH') !== (league === 'recf')) continue;
    const list = read(key, {marks: {}, notes: {}});
    for (const [number, text] of Object.entries(list.notes || {})) if (String(text).trim()) { const team = of(number); if (!team.events.has(sku)) team.events.set(sku, ''); team.notes.push({text: String(text), sku, at: 0}); }
  }
  for (const key of keysWith('solar-film:')) {
    const sku = key.slice(11), book = globalThis.solarFilm.load(sku);
    if (leagueOf(book.season) !== league) continue;
    for (const note of book.notes) if (note.t) { const team = of(note.t); team.events.set(sku, team.events.get(sku) || book.name || sku); team.notes.push({text: note.m + ' at ' + globalThis.solarFilm.clock(note.at) + ': ' + note.n, sku, at: note.w}); team.last = Math.max(team.last, note.w); }
  }
  for (const team of teams.values()) { const seen = S.sum(team.points.map(([, times]) => times)); team.average = seen ? S.sum(team.points.map(([value, times]) => value * times)) / seen : null; }
  return teams;
}
function notebook(body, season) {
  const league = leagueOf(season), Scout = globalThis.solarScout, state = {find: '', can: ''};
  let board, names;
  body.innerHTML = '<div class="research"><div class="explore-tools"></div><div class="research-found"></div></div>';
  const [tools, out] = ['.explore-tools', '.research-found'].map((name) => body.querySelector(name));
  const total = () => written(season).size;
  function controls() {
    const any = total();
    body.firstElementChild.classList.toggle('no-notes', !any);
    tools.innerHTML = (any ? '<label class="explore-pick"><small>Find</small><input type="search" class="wide" data-find placeholder="Team or words in a note" autocomplete="off" value="' + escape(state.find) + '"></label>' + pick('can', 'Can do', [['', 'Anything'], ...Scout.ABLE[league].map((name, index) => [index, name])], state.can) : '') +
      '<div class="explore-pick"><small>&nbsp;</small><span class="tool-actions">' + (any ? '<button type="button" class="quiet-button" data-keep title="One file with every note, to keep or open on another device">Save a copy</button>' : '') + '<button type="button" class="quiet-button" data-open>Open a copy</button><input type="file" accept="application/json,.json" hidden></span></div>';
  }
  function show() {
    const words = state.find.trim().toLowerCase(), rows = [...written(season).values()].filter((team) => (state.can === '' || team.can.has(Number(state.can))) && (!words || (team.number + ' ' + (board?.get(team.number)?.teamName || '') + ' ' + team.notes.map((note) => note.text).join(' ')).toLowerCase().includes(words)));
    const nameOf = (sku, name) => shortEvent(name || names?.get(sku) || sku);
    out.innerHTML = !total() ? '<div class="empty-note"><p>Notes you take on an event’s <b>Scout</b> tab, in its pick list and on match videos are collected here, for every event at once.</p><a class="solid-button" href="/#events">Choose an event</a></div>' : !rows.length ? status('No notes fit.') : S.table(rows, [
      {...C.teamColumn(season), format: (row) => teamLink(row.number, season) + '<small>' + escape(board?.get(row.number)?.teamName || '') + '</small>'},
      {key: 'solar', label: 'Solar rank', low: true, sort: (row) => board?.get(row.number)?.rank || null, format: (row) => board?.get(row.number)?.rank ? '#' + count(board.get(row.number).rank) : '—'},
      {key: 'matches', label: 'Matches', title: 'Matches you noted', format: (row) => row.matches || '—'},
      ...(league === 'recf' ? [] : [{key: 'average', label: 'Points', title: 'Points this robot scored itself, per match', format: (row) => one(row.average)}]),
      {key: 'can', label: 'Can do', text: true, sort: (row) => -row.can.size, format: (row) => [...row.can].sort((a, b) => a - b).map((at) => escape(Scout.ABLE[league][at])).join(', ') || '—'},
      {key: 'trouble', label: 'Trouble', text: true, sort: (row) => -row.trouble.length, format: (row) => escape(Scout.troubleText(row.trouble)) || '—'},
      {key: 'note', label: 'Notes', text: true, sort: (row) => -row.notes.length, file: (row) => row.notes.map((note) => note.text).join(' / '), format: (row) => row.notes.length ? '<span class="scout-notes">' + row.notes.slice(-6).reverse().map((note) => escape(note.text)).join('<br>') + '</span>' : '—'},
      {key: 'last', label: 'Events', text: true, className: 'stat-event', sort: (row) => -row.last, file: (row) => [...row.events].map(([sku, name]) => nameOf(sku, name)).join(', '), format: (row) => [...row.events].map(([sku, name]) => '<a class="event-link" href="/event/' + encodeURIComponent(sku) + '?season=' + encodeURIComponent(season) + '#scout" title="' + escape(name || names?.get(sku) || sku) + '">' + escape(nameOf(sku, name)) + '</a>').join('<br>')},
    ], {id: 'notebook', sort: 'last', limit: 60});
  }
  body.oninput = (event) => { if (event.target.matches('[data-find]')) { state.find = event.target.value; show(); } };
  body.onchange = async (event) => {
    if (event.target.dataset?.choose) { state.can = event.target.value; show(); return; }
    if (event.target.type !== 'file' || !event.target.files[0]) return;
    let added = null;
    try { const data = JSON.parse(await event.target.files[0].text()); added = data?.solarNotebook === 1 ? take(data) : null; } catch {}
    controls(); show();
    tools.insertAdjacentHTML('beforeend', '<p class="stat-note" role="status">' + (added === null ? 'That file is not a copy of a notebook.' : added ? added + (added === 1 ? ' event added.' : ' events added.') : 'You already had all of it.') + '</p>');
  };
  body.onclick = (event) => {
    if (event.target.closest('[data-open]')) body.querySelector('[type=file]').click();
    else if (event.target.closest('[data-keep]')) { const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([JSON.stringify(copy())], {type: 'application/json'})); link.download = 'scouting-notebook.json'; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 4000); }
  };
  S.forget('notebook');
  controls();
  show();
  Promise.all([C.seasonBoard(season), recentApi('events', {seasonId: season}, 10).catch(() => [])]).then(([ranks, events]) => { if (!body.isConnected) return; board = ranks; names = new Map((events || []).map((entry) => [entry.sku, entry.name])); show(); });
}
const copy = () => ({solarNotebook: 1, films: Object.fromEntries(keysWith('solar-film:').map((key) => [key.slice(11), globalThis.solarFilm.load(key.slice(11))])), books: Object.fromEntries(keysWith('solar-scout:').map((key) => { const book = globalThis.solarScout.load(key.slice(12)); return [key.slice(12), {name: book.name, season: book.season, notes: globalThis.solarScout.pack(book)}]; })), picks: Object.fromEntries(keysWith('solar-picks:').map((key) => [key.slice(12), globalThis.solarTools.packPicks(globalThis.solarTools.savedPicks({sku: key.slice(12)}))]))});
// Adds a saved copy to what is here. Every piece goes through the same checks as a shared link.
function take(data) {
  const Scout = globalThis.solarScout, T = globalThis.solarTools, code = (sku) => /^[A-Za-z0-9-]{4,40}$/.test(sku), changed = new Set();
  for (const [sku, saved] of Object.entries(data.books || {}).slice(0, 500)) {
    if (!code(sku) || typeof saved?.notes !== 'string') continue;
    const season = Number(saved.season), other = Scout.unpack(saved.notes), book = Scout.load(sku);
    if (!other || !Number.isInteger(season) || !Scout.join(book, other, leagueOf(season))) continue;
    Scout.store({sku, name: String(saved.name || book.name || sku).slice(0, 200), seasonId: season}, book);
    changed.add(sku);
  }
  for (const [sku, text] of Object.entries(data.picks || {}).slice(0, 500)) {
    const other = code(sku) && typeof text === 'string' && T.unpackPicks(text);
    if (!other) continue;
    const own = T.savedPicks({sku}), marks = {...other.marks, ...own.marks}, notes = {...other.notes, ...own.notes};
    if (Object.keys(marks).length === Object.keys(own.marks).length && Object.keys(notes).length === Object.keys(own.notes).length) continue;
    write('solar-picks:' + sku, {...own, mine: own.mine || other.mine, marks, notes});
    changed.add(sku);
  }
  for (const [sku, other] of Object.entries(data.films || {}).slice(0, 500)) {
    const Film = globalThis.solarFilm, own = code(sku) && Film.load(sku);
    if (!own || !Film.join(own, other)) continue;
    Film.store(sku, {...own, season: own.season || Number(other.season) || null, name: own.name || String(other.name || '').slice(0, 200)});
    changed.add(sku);
  }
  return changed.size;
}

const tabs = [['find', 'Team finder'], ['matches', 'Match finder'], ['pairs', 'Pairs and rivals'], ['grid', 'Head to head'], ['chain', 'Win chain'], ['teams', 'Team list'], ['ranking', 'Your ranking'], ['numbers', 'Numbers'], ['seasons', 'Season to season'], ['events', 'Event finder'], ['versus', 'Compare events'], ['notebook', 'Notebook'], ['data', 'Downloads']];
const open = (body, tab, season, args = []) => ({find: (...all) => globalThis.solarTeamFind.open(...all), matches: finder, pairs: pairFinder, grid: (...all) => globalThis.solarGrid.open(...all), versus: (...all) => globalThis.solarEventCompare.open(...all), seasons: (...all) => globalThis.solarSeasons.open(...all), chain: (...all) => globalThis.solarChain.open(...all), teams: teamList, ranking, numbers: (...all) => globalThis.solarNumbers.open(...all), events: chooser, notebook, data: (...all) => globalThis.solarDownloads.open(...all)})[tab](body, season, args);
// The newest event of a team: its record there and how far it got ('' when no playoffs were played).
function lastEvent(found, number) {
  const all = found?.byTeam.get(number) || [], dated = all.filter((game) => game.at), last = dated.length ? dated.reduce((a, b) => b.at > a.at ? b : a) : null;
  if (!last) return null;
  const own = all.filter((game) => game.sku === last.sku), knock = own.filter((game) => game.playoff), row = {sku: last.sku, at: last.at, wins: 0, losses: 0, ties: 0, final: 0, finish: ''};
  for (const game of own) {
    const side = game.red.includes(number) ? 0 : 1, gap = game.scores[side] - game.scores[1 - side];
    row[gap > 0 ? 'wins' : gap < 0 ? 'losses' : 'ties']++;
    if (/^Final/.test(game.name)) row.final += Math.sign(gap);
  }
  const place = (game) => /^Final/.test(game.name) ? 2 : /^SF/.test(game.name) ? 4 : /^QF/.test(game.name) ? 8 : Number(/^R(\d+)/.exec(game.name)?.[1]) || 99, best = Math.min(...knock.map(place));
  row.finish = knock.length ? best === 2 ? row.final > 0 ? 'Champion' : row.final < 0 ? 'Finalist' : 'Final' : ({4: 'Semifinals', 8: 'Quarterfinals', 99: 'Playoffs'})[best] || 'Round of ' + best : found.list.some((game) => game.sku === last.sku && game.playoff) ? 'Not picked' : '';
  return row;
}
return {tabs, open, lastEvent, asMatch, games, unfold, search, pairs, numbersIn, seenBy, faced, facedBlock, pastBlock, pastSummary, shared, sharedBlock, weigh, readWeights, packWeights, written, take, copy, STATS, PRESETS};
})();
