// Scouting tools: compare teams, predict any match, simulate where a ranking is heading, keep a pick
// list for alliance selection, and one card per match. Chances use the same formula as the
// predictions everywhere else on Solar (solarStats.winChance).
(() => {
const S = globalThis.solarStats, P = S.plots, C = globalThis.solarScouting;
const {one, whole, share, signed, tile, block, record, autoText} = C;
const none = (text) => '<p class="status">' + text + '</p>';
const count = (value) => Number(value || 0).toLocaleString('en-US');
const tidy = (value) => String(value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

// ---- Choosing a team ----
// A text field that suggests teams as you type: number, name or school. [onPick] gets the number.
const found = (board, text) => {
  const query = text.trim().toLowerCase();
  if (!query || !board) return [];
  const score = (row) => { const number = row.teamNumber.toLowerCase(); return number === query ? 0 : number.startsWith(query) ? 1 : (row.teamName || '').toLowerCase().startsWith(query) ? 2 : 3; };
  return [...board.values()].filter((row) => [row.teamNumber, row.teamName, row.organization].join(' ').toLowerCase().includes(query))
    .sort((a, b) => score(a) - score(b) || (a.rank || 1e9) - (b.rank || 1e9)).slice(0, 7);
};
const field = (slot, value, board, label) => {
  const row = board?.get(value);
  return '<div class="team-field" data-team-slot="' + slot + '"><input type="text" value="' + escape(value || '') + '" placeholder="Team number or name" aria-label="' + escape(label) + '" autocomplete="off" spellcheck="false">' +
    (value ? '<button type="button" class="clear-field" aria-label="Remove ' + escape(value) + '">×</button>' : '') +
    '<small>' + (row ? escape(row.teamName || row.organization || '') : value ? board ? 'No results this season' : 'Loading…' : '') + '</small><div class="suggestions" hidden></div></div>';
};
function wireFields(root, board, onPick) {
  root.querySelectorAll('.team-field').forEach((holder) => {
    const input = holder.querySelector('input'), list = holder.querySelector('.suggestions'), slot = holder.dataset.teamSlot, before = input.value;
    const show = () => {
      const rows = input.value.trim().toUpperCase() === before ? [] : found(board, input.value);
      list.hidden = !rows.length;
      list.innerHTML = rows.map((row) => '<button type="button" data-pick="' + escape(row.teamNumber) + '"><strong>' + escape(row.teamNumber) + '</strong><span>' + escape(row.teamName || row.organization || '') + '</span><small>' + (row.rank ? '#' + count(row.rank) : '') + '</small></button>').join('');
    };
    input.addEventListener('input', show);
    input.addEventListener('focus', () => input.select());
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') { event.preventDefault(); const pick = list.querySelector('button')?.dataset.pick || tidy(input.value); if (pick) onPick(slot, pick); }
      else if (event.key === 'ArrowDown' && !list.hidden) { event.preventDefault(); list.querySelector('button').focus(); }
      else if (event.key === 'Escape') { list.hidden = true; input.value = before; }
    });
    list.addEventListener('keydown', (event) => {
      if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
      event.preventDefault();
      const items = [...list.querySelectorAll('button')], next = items.indexOf(document.activeElement) + (event.key === 'ArrowDown' ? 1 : -1);
      if (next < 0) input.focus(); else items[Math.min(next, items.length - 1)].focus();
    });
    list.addEventListener('click', (event) => { const pick = event.target.closest('[data-pick]'); if (pick) onPick(slot, pick.dataset.pick); });
    holder.querySelector('.clear-field')?.addEventListener('click', () => onPick(slot, ''));
    holder.addEventListener('focusout', (event) => { if (!holder.contains(event.relatedTarget)) setTimeout(() => { list.hidden = true; }, 120); });
  });
}
const address = (tab, teams) => { history.replaceState(history.state, '', '/#insights/' + tab + teams.map((team) => '/' + team).join('')); routed = location.href; };
const skillOf = S.teamOf;
const likelyScores = (red, blue, board) => [red, blue].map((side) => S.expectedScore(side, board?.form?.usual));

// ---- Compare teams ----
const MEASURES = [
  ['Solar rank', (row) => row.rank || null, (value) => '#' + count(value), true], ['Solar score', (row) => row.score, one], ['OpenSkill', (row) => row.skill?.rating, one],
  ['Win rate', (row) => row.skill?.matches ? row.skill.wins / row.skill.matches : null, (value) => Math.round(100 * value) + '%'], ['Average score', (row) => row.averagePoints, one], ['Adds now', (row, extra) => extra?.adds, one], ['High score', (row, extra) => extra?.high, whole],
  ['Average allowed', (row) => row.averageConceded, one, true], ['OPR', (row) => row.opr, one], ['DPR', (row) => row.dpr, one, true], ['CCWM', (row) => row.ccwm, signed],
  ['Autonomous won', (row, extra) => extra?.autoPoints, null], ['Score spread', (row, extra) => extra?.spread, (value) => '±' + one(value), true],
  ['Skills', (row) => row.combinedScore > 0 ? row.combinedScore : null, whole], ['Driver Skills', (row) => row.driverScore > 0 ? row.driverScore : null, whole], ['Autonomous Skills', (row) => row.programmingScore > 0 ? row.programmingScore : null, whole],
  ['Schedule', (row, extra) => extra?.opponents, one], ['Wins against top 100', (row, extra) => extra?.topWins, whole], ['Playoff wins', (row, extra) => extra?.elimWins, whole], ['Longest streak', (row, extra) => extra?.bestStreak, whole], ['Tournaments won', (row, extra) => extra?.titles, whole],
];
const seasons = new Map();
function teamData(season, number, done) {
  const key = season + ':' + number;
  if (!seasons.has(key)) {
    seasons.set(key, {});
    const own = seasons.get(key);
    recentApi('team', {seasonId: season, number}).then((data) => { own.matches = data.matches || []; done(); }, () => { own.matches = []; done(); });
    api('team', {seasonId: season, number, history: 1}).then((data) => { own.history = data.events || []; done(); }, () => { own.history = []; own.failed = true; done(); });
  }
  return seasons.get(key);
}
// Opened without teams, a page starts with your own.
function startWithOwn(state, animate) {
  if (animate) state.helped = false;
  if (!state.board || state.helped) return;
  const own = globalThis.solarProfile?.team;
  state.helped = true;
  if (!state.args?.length && own && state.board.has(own)) state.args = [own];
}
const bestTeams = (board, most) => [...board.values()].filter((row) => row.rank > 0).sort((a, b) => a.rank - b.rank).slice(0, most).map((row) => row.teamNumber);
// Who to hold a team against: the ones around it, the best of its region, and its club.
function rivals(number, board, most = 6) {
  const all = [...board.values()].filter((row) => row.rank > 0).sort((a, b) => a.rank - b.rank), own = board.get(number), homeOf = (row) => row.eventRegion || row.region || '';
  if (!(own?.rank > 0)) return [['Best of the season', all.filter((row) => row.teamNumber !== number).slice(0, 2 * most)]];
  const at = all.indexOf(own), from = Math.max(0, Math.min(at - most / 2, all.length - most - 1)), club = (row) => String(row.teamNumber).replace(/[A-Z]+$/i, '');
  return [['Around it in the ranking', all.slice(from, from + most + 1).filter((row) => row !== own)],
    ['Best in ' + homeOf(own), homeOf(own) ? all.filter((row) => row !== own && homeOf(row) === homeOf(own)).slice(0, most) : []],
    ['Same club', club(own) === number ? [] : all.filter((row) => row !== own && club(row) === club(own)).slice(0, most)]].filter(([, rows]) => rows.length);
}
const rivalLists = (number, board) => '<div class="rival-lists">' + rivals(number, board).map(([title, rows]) => '<section><h2>' + escape(title) + '</h2><ul>' + rows.map((row) => '<li><button type="button" data-add="' + escape(row.teamNumber) + '"><strong>' + escape(row.teamNumber) + '</strong><span>' + escape(row.teamName || '') + '</span><small>#' + count(row.rank) + '</small></button></li>').join('') + '</ul></section>').join('') + '</div>';
function compare(body, state, animate) {
  startWithOwn(state, animate);
  const {board, teams, season} = state;
  const chosen = [...new Set((state.args || []).map(tidy).filter(Boolean))].slice(0, 4);
  const redraw = () => { if (state.tab === 'compare' && body.isConnected && !body.contains(document.activeElement?.closest?.('.team-field'))) compare(body, state); };
  const rows = chosen.map((number) => ({number, row: board?.get(number), extra: teams?.get(number), ...teamData(season, number, redraw)}));
  const known = rows.filter((team) => team.row);
  const cells = (measure) => {
    const [label, read, format, low] = measure;
    const values = rows.map((team) => team.row ? read(team.row, team.extra) ?? null : null), numbers = values.filter(Number.isFinite);
    if (!numbers.length) return '';
    const best = low ? Math.min(...numbers) : Math.max(...numbers), clear = numbers.length > 1 && numbers.some((value) => value !== best);
    return '<tr><th scope="row">' + label + '</th>' + values.map((value) => '<td class="numeric' + (clear && value === best ? ' best' : '') + '">' + (Number.isFinite(value) ? format ? format(value) : autoText(value, season) : '—') + '</td>').join('') + '</tr>';
  };
  body.innerHTML = '<div class="field-row">' + Array.from({length: Math.min(4, Math.max(2, chosen.length + 1))}, (_, index) => field(index, chosen[index], board, 'Team ' + (index + 1))).join('') + '</div>' +
    (chosen.length < 2 ? board ? rivalLists(chosen[0], board) : skeletonTable(['', '', ''], 6) : (board ? '' : skeletonTable(['', '', ''], 8)) +
      (known.length === 2 && known.every((team) => skillOf(board, team.number)) ? headline(known, board) : '') +
      (known.length ? block('Side by side', '', '<div class="stat-table compare-table"><div class="table-wrap"><table><thead><tr><th scope="col"></th>' + rows.map((team) => '<th scope="col" class="numeric">' + teamLink(team.number, season) + '</th>').join('') + '</tr></thead><tbody>' + MEASURES.map(cells).join('') + '</tbody></table></div></div>') : '') +
      growth(rows, state.progress) + overlay(rows) + meetings(rows, season) + '<div class="shared-rivals"></div>');
  if (chosen.length > 1) globalThis.solarResearch?.sharedBlock(body.querySelector('.shared-rivals'), chosen, season, board);
  if (animate) { body.classList.remove('event-section-enter'); void body.offsetWidth; body.classList.add('event-section-enter'); }
  const choose = (teamsNow) => { state.args = teamsNow; address('compare', teamsNow); compare(body, state); };
  wireFields(body, board, (slot, value) => { const next = [...chosen]; if (value) next[slot] = value; else next.splice(slot, 1); document.activeElement?.blur(); choose(next.filter(Boolean)); });
  body.querySelectorAll('[data-add]').forEach((button) => button.addEventListener('click', () => choose([...chosen, button.dataset.add])));
}
// With the same unknown partner on both sides, only the two teams' own ratings decide the odds.
function headline([a, b], board) {
  const partner = {mean: 25, uncertainty: 25 / 3, value: 0, doubt: .05};
  const chance = S.winChance([skillOf(board, a.number), partner], [skillOf(board, b.number), partner]);
  const [better, worse, value] = chance >= .5 ? [a, b, chance] : [b, a, 1 - chance];
  return '<div class="versus"><p class="stat-read"><b>' + escape(better.number) + '</b> beats <b>' + escape(worse.number) + '</b> <b>' + Math.round(100 * value) + '%</b> of the time</p>' + chanceBar(chance, a.number, b.number, 'neutral') + '</div>';
}
const chanceBar = (chance, left, right, className = '') => '<div class="chance ' + className + '" role="img" aria-label="' + escape(left + ' ' + Math.round(100 * chance) + '%, ' + right + ' ' + Math.round(100 - 100 * chance) + '%') + '"><b>' + Math.round(100 * chance) + '%</b><i><u style="width:' + (100 * chance).toFixed(1) + '%"></u></i><b>' + (100 - Math.round(100 * chance)) + '%</b></div>';
function growth(rows, progress) {
  const names = new Map(rows.flatMap((team) => team.matches || []).map((match) => [match.event?.id, match.event?.name]));
  const lines = rows.map((team, index) => ({number: team.number, tone: lineTones[index], steps: progress?.path(team.number) || []})).filter((line) => line.steps.length > 1);
  return lines.length ? block('Points added by event', '', P.addedTimeline(lines, C.monthDay, (id) => names.has(id) ? shortEvent(names.get(id)) : '')) : '';
}
const lineTones = ['sun', 'main', 'quiet', 'dotted'];
function overlay(rows) {
  const lines = rows.map((team, index) => ({number: team.number, tone: lineTones[index], points: (team.history || []).filter((entry) => Number.isFinite(entry.rating) && Number.isFinite(Date.parse(entry.date))).map((entry) => ({...entry, at: Date.parse(entry.date)}))})).filter((line) => line.points.length > 1);
  const waiting = rows.filter((team) => !team.history).map((team) => team.number), missing = rows.filter((team) => team.failed).map((team) => team.number);
  const note = waiting.length ? 'Loading ' + escape(waiting.join(' and ')) + '…' : missing.length ? 'Not available for ' + escape(missing.join(' and ')) + ' right now.' : '';
  if (!lines.length) return note ? block('Rating after each event', note, '') : '';
  const all = lines.flatMap((line) => line.points), first = Math.min(...all.map((point) => point.at)), last = Math.max(...all.map((point) => point.at)), pad = Math.max(864e5, (last - first) * .02);
  const low = Math.min(0, ...all.map((point) => point.rating)), high = Math.max(...all.map((point) => point.rating)), {step} = P.ticks(low, high, 5);
  const months = [];
  for (const date = new Date(first - pad); date <= last + pad; date.setUTCDate(date.getUTCDate() + 1)) if (date.getUTCDate() === 1) months.push([date.getTime(), date.toLocaleDateString('en-US', {month: 'short', timeZone: 'UTC'})]);
  return block('Rating after each event', note, P.figure({height: 320, label: 'OpenSkill rating of each team after each of its events', x: {min: first - pad, max: last + pad, ...(months.length > 1 ? {ticks: months} : {format: (at) => C.monthDay(at)})}, y: {min: Math.floor(low / step) * step, max: Math.ceil(high / step) * step, unit: 'OpenSkill'},
    key: lines.map((line) => ['stroke ' + (line.tone === 'main' ? '' : line.tone === 'dotted' ? 'dotted-key' : line.tone), line.number]),
    layers: lines.flatMap((line) => [{type: 'line', tone: line.tone, points: line.points.map((point) => [point.at, point.rating])}, {type: 'dots', size: 3.2, tone: line.tone === 'dotted' ? 'quiet' : line.tone, data: line.points.map((point) => ({x: point.at, y: point.rating, tip: line.number + ' after ' + shortEvent(point.name) + '\n' + one(point.rating) + (point.rank ? ', #' + count(point.rank) : '') + '\n' + point.wins + '–' + point.losses + ' so far'}))}])}));
}
// Matches these teams shared, on the same side or against each other.
function meetings(rows, season) {
  if (rows.some((team) => !team.matches)) return '';
  const numbers = new Set(rows.map((team) => team.number)), seen = new Map();
  for (const team of rows) for (const game of S.played(team.matches)) {
    const sides = [game.red, game.blue].map((side) => side.teams.map((entry) => entry.number).filter((number) => numbers.has(number)));
    if (sides[0].length + sides[1].length > 1) seen.set(game.match.id, {game, sides});
  }
  const list = [...seen.values()].sort((a, b) => Date.parse(b.game.match.started || b.game.match.scheduled) - Date.parse(a.game.match.started || a.game.match.scheduled));
  if (!list.length) return block('Matches together', '', none('These teams have not been in the same match this season.') + (rows.length === 2 ? '<p><a class="text-link" href="/#tools/chain/' + rows.map((team) => encodeURIComponent(team.number)).join('/') + '">Win chain between them</a></p>' : ''));
  const against = list.filter(({sides}) => sides[0].length && sides[1].length), wins = new Map(rows.map((team) => [team.number, 0]));
  for (const {game, sides} of against) for (const number of game.winner === game.red ? sides[0] : game.winner === game.blue ? sides[1] : []) wins.set(number, wins.get(number) + 1);
  return block('Matches together', rows.length === 2 && against.length ? 'Against each other: ' + rows.map((team) => escape(team.number) + ' won ' + wins.get(team.number)).join(', ') + '.' : '',
    '<ul class="match-lines wide">' + list.slice(0, 20).map(({game, sides}) => C.matchLine(game, season, sides[0].length && sides[1].length ? shortEvent(game.match.event?.name) : 'Together · ' + shortEvent(game.match.event?.name))).join('') + '</ul>');
}

// ---- Match predictor ----
function predict(body, state, animate) {
  startWithOwn(state, animate);
  const {board, season} = state;
  const slots = Array.from({length: 4}, (_, index) => tidy((state.args || [])[index] === '-' ? '' : (state.args || [])[index]));
  const chosen = slots.filter(Boolean), ready = chosen.length === 4 && chosen.every((number) => skillOf(board, number));
  let result = '';
  if (ready && new Set(chosen).size < 4) result = none('A team can only be in one spot.');
  else if (ready) {
    const [red, blue] = [slots.slice(0, 2), slots.slice(2)].map((side) => side.map((number) => skillOf(board, number)));
    const chance = S.winChance(red, blue), scores = likelyScores(red, blue, board);
    // Trades worth knowing: how the chance moves if red had one of the others instead.
    result = '<div class="versus">' + chanceBar(chance, 'Red', 'Blue') + (scores.every(Number.isFinite) ? '<p class="stat-read">Likely score <b class="red">' + Math.round(scores[0]) + '</b> to <b class="blue">' + Math.round(scores[1]) + '</b></p>' : '') + '</div>' +
      block('Team numbers', '', S.table(slots.map((number, index) => ({number, side: index < 2 ? 'Red' : 'Blue', index, row: board.get(number), extra: state.teams?.get(number)})), [
        {key: 'index', label: 'Side', text: true, format: (team) => '<span class="' + team.side.toLowerCase() + '">' + team.side + '</span>'},
        {key: 'number', label: 'Team', text: true, className: 'stat-team', format: (team) => teamLink(team.number, season) + '<small>' + escape(team.row.teamName || '') + '</small>'},
        {key: 'rating', label: 'OpenSkill', sort: (team) => team.row.skill.rating, format: (team) => one(team.row.skill.rating)},
        {key: 'record', label: 'Record', sort: (team) => team.row.skill.wins / team.row.skill.matches, format: (team) => record({wins: team.row.skill.wins, losses: team.row.skill.losses, ties: team.row.skill.draws})},
        {key: 'adds', label: 'Adds', title: 'Points it is likely to add to its alliance’s next score', sort: (team) => team.extra?.adds ?? null, format: (team) => one(team.extra?.adds)},
        {key: 'opr', label: 'OPR', sort: (team) => team.row.opr, format: (team) => one(team.row.opr)}, {key: 'dpr', label: 'DPR', low: true, sort: (team) => team.row.dpr, format: (team) => one(team.row.dpr)},
        {key: 'average', label: 'Avg', sort: (team) => team.row.averagePoints, format: (team) => one(team.row.averagePoints)}, {key: 'auto', label: 'Auto', sort: (team) => team.extra?.autoPoints ?? null, format: (team) => autoText(team.extra?.autoPoints, season)},
        {key: 'skills', label: 'Skills', sort: (team) => team.row.combinedScore, format: (team) => team.row.combinedScore > 0 ? whole(team.row.combinedScore) : '—'},
      ], {sort: 'index'}));
  } else if (chosen.length === 4 && board) result = none('Every team needs at least one scored match this season.');
  body.innerHTML = '<div class="predict-fields"><div><h3 class="red">Red alliance</h3>' + [0, 1].map((index) => field(index, slots[index], board, 'Red team ' + (index + 1))).join('') + '</div><div><h3 class="blue">Blue alliance</h3>' +
    [2, 3].map((index) => field(index, slots[index], board, 'Blue team ' + (index - 1))).join('') + '</div></div>' + (result || none('Choose two teams on each side.') + (board ? '<p class="stat-note">Try <a class="text-link" data-try href="/#insights/predict">the four best teams of the season</a>.</p>' : ''));
  body.querySelector('[data-try]')?.addEventListener('click', (event) => { event.preventDefault(); const [one, two, three, four] = bestTeams(board, 4); state.args = [one, four, two, three]; address('predict', state.args); predict(body, state, true); });
  if (animate) { body.classList.remove('event-section-enter'); void body.offsetWidth; body.classList.add('event-section-enter'); }
  wireFields(body, board, (slot, value) => {
    const next = [...slots];
    next[slot] = value;
    state.args = next.map((number) => number || '-');
    address('predict', next.some(Boolean) ? state.args : []);
    document.activeElement?.blur();
    predict(body, state);
    if (value) body.querySelector('.team-field input:placeholder-shown')?.focus();
  });
}

// ---- Ranking simulator ----
// Plays the remaining qualification matches [runs] times with Solar's odds and ranks every run the
// way VEX does: Win Points, then Autonomous Points, then strength of schedule. The same schedule
// always gives the same answer, because the random numbers start from a fixed seed.
// FTC gives 3 Ranking Points for a win, 1 for a tie and up to 3 more for what an alliance scores; then
// come average scores.
function simulate(matches, standings, {runs = 2000, season, follow, collect, set} = {}) {
  const ftc = isFtc(season), win = ftc ? 3 : 2;
  const left = (matches || []).filter((match) => match.round === 'qualification' && !match.completed && S.side(match, 'red')?.teams.length && S.side(match, 'blue')?.teams.length);
  const rows = (standings || []).filter((row) => row.team?.number);
  if (!left.length || !rows.length) return [];
  const index = new Map(rows.map((row, at) => [row.team.number, at])), size = rows.length;
  const played = rows.map((row) => row.wins + row.losses + row.ties), awps = rows.map((row, at) => !played[at] ? 0 : ftc ? Math.max(0, row.wp - 3 * row.wins - row.ties) : S.autoWinPoints(row, false, season) ?? 0);
  const usual = S.sum(awps) / Math.max(1, S.sum(played)), perMatch = S.sum(rows.map((row) => Math.max(0, row.ap))) / Math.max(1, S.sum(played));
  // A team's own rate, pulled toward the event's until it has played enough to tell.
  const awpRate = awps.map((value, at) => (value + 4 * usual) / (played[at] + 4)), apRate = rows.map((row, at) => (Math.max(0, row.ap) + 3 * perMatch) / (played[at] + 3));
  const games = left.map((match) => ({red: S.side(match, 'red').teams.map((team) => index.get(team.number)).filter((at) => at !== undefined), blue: S.side(match, 'blue').teams.map((team) => index.get(team.number)).filter((at) => at !== undefined),
    // [set] says who wins some of them: match id → 'red' or 'blue'.
    chance: set?.has(String(match.id)) ? Number(set.get(String(match.id)) === 'red') : S.redChance(match) ?? .5, match, sums: [0, 0], squares: [0, 0], times: [0, 0], won: 0}));
  for (const game of games) { game.all = [...game.red, ...game.blue]; game.reds = game.red.length; }
  const followed = index.get(follow), extras = ftc ? 3 : 1, extraRate = awpRate.map((rate) => rate / extras);
  const remaining = Array(size).fill(0);
  for (const game of games) for (const at of [...game.red, ...game.blue]) remaining[at]++;
  const total = played.map((value, at) => Math.max(1, value + remaining[at]));
  let seed = 204;
  const {imul} = Math;
  const random = () => { seed = seed + 0x6D2B79F5 | 0; let t = imul(seed ^ seed >>> 15, 1 | seed); t = t + imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const places = rows.map(() => new Uint32Array(size + 1)), points = new Float64Array(size), wp = new Float64Array(size), order = rows.map((_, at) => at);
  for (let run = 0; run < runs; run++) {
    for (let at = 0; at < size; at++) wp[at] = Math.max(0, rows[at].wp);
    for (const game of games) {
      game.won = random() < game.chance ? 0 : 1;
      for (let seat = 0; seat < game.all.length; seat++) {
        const at = game.all[seat];
        if (seat < game.reds === !game.won) wp[at] += win;
        for (let extra = 0; extra < extras; extra++) if (random() < extraRate[at]) wp[at]++;
      }
    }
    // Teams can play a different number of matches, so places go by points per match.
    for (let at = 0; at < size; at++) points[at] = ftc ? wp[at] / total[at] * 1e6 + Math.max(0, rows[at].averagePoints) : wp[at] / total[at] * 1e6 + (Math.max(0, rows[at].ap) + apRate[at] * remaining[at] * (.8 + .4 * random())) / total[at] * 1e2 + Math.max(0, rows[at].sp) / Math.max(1, played[at]) * 1e-2;
    // One team's place is only a count, so nobody has to be put in order for it.
    if (collect) {
      if (followed === undefined) return [];
      let place = 1;
      for (let at = 0; at < size; at++) if (points[at] > points[followed]) place++;
      for (const game of games) { game.sums[game.won] += place; game.squares[game.won] += place * place; game.times[game.won]++; }
      continue;
    }
    order.sort((a, b) => points[b] - points[a]);
    for (let place = 0; place < size; place++) places[order[place]][place + 1]++;
  }
  if (collect) for (const game of games) {
    if (Math.min(...game.times) < 40) continue;
    const [red, blue] = game.sums.map((sum, side) => sum / game.times[side]), spread = game.squares.map((sum, side) => sum / game.times[side] - (game.sums[side] / game.times[side]) ** 2);
    const doubt = Math.sqrt(spread[0] / game.times[0] + spread[1] / game.times[1]), own = game.red.includes(followed) ? 'red' : game.blue.includes(followed) ? 'blue' : null;
    if (own || Math.abs(red - blue) > Math.max(.3, 3.5 * doubt)) collect.push({match: game.match, red, blue, chance: game.chance, own, better: red < blue ? 'red' : 'blue', swing: Math.abs(red - blue)});
  }
  if (collect) return [];
  const at = (counts, share) => { let seen = 0; for (let place = 1; place <= size; place++) { seen += counts[place]; if (seen >= share * runs) return place; } return size; };
  return rows.map((row, team) => {
    const counts = places[team];
    let sum = 0, eight = 0;
    for (let place = 1; place <= size; place++) { sum += place * counts[place]; if (place <= 8) eight += counts[place]; }
    return {number: row.team.number, rank: row.rank, wp: Math.max(0, row.wp), left: remaining[team], place: sum / runs, best: at(counts, .1), worst: at(counts, .9), eight: eight / runs, first: counts[1] / runs, shares: Array.from(counts, (count) => count / runs)};
  }).sort((a, b) => a.place - b.place).map((row, spot) => ({...row, projected: spot + 1}));
}
// What each match left does to one team's likely finish: its average place when red wins and when blue wins,
// for matches where the difference is clearly more than the luck of the simulation.
function stakes(matches, standings, team, season) {
  const collect = [];
  simulate(matches, standings, {runs: 6000, season, follow: team, collect});
  return collect;
}
function forecastTable(event, matches, standings) {
  // An event that is over can still list a match that was never played.
  const rows = Date.parse(event.end || '') + 864e5 < Date.now() ? [] : simulate(matches, standings, {season: event.seasonId});
  if (!rows.length) return '';
  const chance = (value) => value > .995 ? '>99%' : value < .005 ? value ? '<1%' : '—' : Math.round(100 * value) + '%';
  return block('Projected ranking', '', S.table(rows, [
    {key: 'projected', label: 'Predicted', low: true, format: (row) => String(row.projected)}, C.teamColumn(event.seasonId),
    {key: 'rank', label: 'Now', low: true, format: (row) => shown(row.rank)}, {key: 'wp', label: isVex(event.seasonId) ? 'WP now' : 'RP now', format: (row) => shown(row.wp)}, {key: 'left', label: 'Matches left', format: (row) => String(row.left)},
    {key: 'place', label: 'Likely finish', low: true, title: 'Eight times out of ten it finishes in this range', format: (row) => row.best === row.worst ? String(row.best) : row.best + ' to ' + row.worst},
    {key: 'eight', label: 'Top 8', title: 'Chance of a top-8 seed', format: (row) => chance(row.eight)}, {key: 'first', label: 'First', title: 'Chance of the top seed', format: (row) => chance(row.first)},
  ], {id: 'forecast-' + event.sku, sort: 'projected', limit: 12}));
}

// ---- Pick list ----
// Every team at an event scored by what you care about. Marks, notes and settings stay in this browser.
const WANTS = [['Overall', 'overall', 2], ['Scoring', 'scoring', 2], ['Defense', 'defense', 1], ['Autonomous', 'auto', 1], ['Consistency', 'steady', 1], ['Skills', 'skills', 1]];
const LEVELS = ['Ignore', 'Some', 'More', 'Most'];
const listKey = (event) => 'solar-picks:' + event.sku;
function savedPicks(event) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(listKey(event)) || 'null'); } catch {}
  return {mine: '', wants: Object.fromEntries(WANTS.map(([, key, level]) => [key, level])), marks: {}, notes: {}, hide: false, ...saved};
}
// A pick list as the end of a link, so a teammate can open it: marks, notes and settings, nothing else.
function packPicks(saved) {
  const bytes = new TextEncoder().encode(JSON.stringify({mine: saved.mine, wants: saved.wants, marks: saved.marks, notes: saved.notes}));
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join('')).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
// Whatever a link holds is checked piece by piece; anything that is not a mark, note or setting is dropped.
function unpackPicks(text) {
  try {
    const data = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (letter) => letter.charCodeAt(0))));
    const team = (value) => typeof value === 'string' && /^[A-Z0-9]{1,12}$/.test(value), entries = (value) => Object.entries(value && typeof value === 'object' ? value : {}).filter(([number]) => team(number)).slice(0, 400);
    const wants = {};
    for (const [, key, usual] of WANTS) wants[key] = [0, 1, 2, 3].includes(data.wants?.[key]) ? data.wants[key] : usual;
    return {mine: team(data.mine) ? data.mine : '', wants, marks: Object.fromEntries(entries(data.marks).filter(([, mark]) => ['want', 'no', 'taken'].includes(mark))),
      notes: Object.fromEntries(entries(data.notes).filter(([, note]) => typeof note === 'string' && note.trim()).map(([number, note]) => [number, note.slice(0, 160)]))};
  } catch { return null; }
}
function pickRows({event, roster, lines, board, teams, skills, saved}) {
  // Results at this event count once there are enough of them; before that, the season's.
  const here = lines.filter((row) => row.matches >= 3).length >= lines.length / 2 && lines.length > 0;
  const numbers = lines.length ? lines.map((row) => row.number) : (roster || []).map((team) => team.number);
  const own = new Map(lines.map((row) => [row.number, row])), runs = new Map((skills || []).map((row) => [row.number, row.score]));
  const rows = numbers.map((number) => {
    const line = own.get(number), row = board?.get(number), extra = teams?.get(number), average = here ? line?.average : row?.averagePoints, spread = here ? line?.spread : extra?.spread;
    return {number, name: row?.teamName || '', rank: line?.rank ?? null, line, row, overall: row?.skill?.rating ?? null, scoring: (here ? line?.opr : row?.opr) ?? null, defense: (here ? line?.dpr : row?.dpr) ?? null,
      auto: here ? line?.autos ?? null : S.autoShare(extra?.autoPoints, 1, event.seasonId), steady: Number.isFinite(spread) && average > 0 ? spread / average : null, spread: spread ?? null, skills: runs.get(number) ?? (row?.combinedScore > 0 ? row.combinedScore : null)};
  });
  for (const [, key] of WANTS) {
    const low = key === 'defense' || key === 'steady', values = rows.map((row) => row[key]).filter(Number.isFinite).map((value) => low ? -value : value);
    for (const row of rows) row[key + 'Share'] = Number.isFinite(row[key]) ? S.percentile(low ? -row[key] : row[key], values) : null;
  }
  const strongest = rows.map((row) => skillOf(board, row.number)).filter(Boolean).sort((a, b) => (b.strength ?? b.rating) - (a.strength ?? a.rating)).slice(0, 16);
  const rival = strongest.length >= 4 ? {mean: S.mean(strongest.map((skill) => skill.mean)), uncertainty: S.mean(strongest.map((skill) => skill.uncertainty)), value: S.mean(strongest.map((skill) => skill.value ?? NaN)), doubt: S.mean(strongest.map((skill) => skill.doubt ?? NaN)), ...(strongest.every((skill) => Number.isFinite(skill.strength)) ? {strength: S.mean(strongest.map((skill) => skill.strength))} : {})} : null, me = skillOf(board, saved.mine);
  for (const row of rows) {
    const parts = WANTS.filter(([, key]) => !isFtc(event.seasonId) || !['skills', 'auto'].includes(key)).map(([, key]) => [saved.wants[key], row[key + 'Share'] ?? .25]), weight = S.sum(parts.map(([level]) => level));
    row.fit = weight ? 100 * S.sum(parts.map(([level, value]) => level * value)) / weight : null;
    const skill = skillOf(board, row.number);
    row.together = me && skill && rival && row.number !== saved.mine ? S.winChance([me, skill], [rival, rival]) : null;
    row.mark = saved.marks[row.number] || '';
  }
  return {rows, here, deep: strongest.length};
}
// The free teams whose strengths look the most like [number]'s, by how far apart they stand in each part
// that matters to you.
function standIns(rows, number, saved, most = 4) {
  const gone = rows.find((row) => row.number === number), keys = WANTS.filter(([, key]) => saved.wants[key] > 0).map(([, key]) => key);
  if (!gone) return [];
  return rows.filter((row) => row !== gone && row.number !== saved.mine && !['taken', 'no'].includes(row.mark)).map((row) => {
    const both = keys.filter((key) => Number.isFinite(row[key + 'Share']) && Number.isFinite(gone[key + 'Share'])), weight = S.sum(both.map((key) => saved.wants[key]));
    return both.length < 2 ? null : {row, gap: S.sum(both.map((key) => saved.wants[key] * Math.abs(row[key + 'Share'] - gone[key + 'Share']))) / weight};
  }).filter(Boolean).sort((a, b) => a.gap - b.gap).slice(0, most).map((entry) => entry.row);
}
function pickList(holder, data) {
  let gone = '';
  const {event, board} = data, saved = savedPicks(event), sent = /^#picklist\/([\w-]{8,60000})$/.exec(location.hash), shared = sent && unpackPicks(sent[1]);
  const store = () => { try { localStorage.setItem(listKey(event), JSON.stringify(saved)); } catch {} };
  const season = event.seasonId;
  const draw = () => {
    const {rows, here, deep} = pickRows({...data, saved}), seen = globalThis.solarScout?.teamsAt(event.sku, season) || new Map();
    if (!rows.length) { holder.innerHTML = none('The pick list opens once the teams are posted.'); return; }
    if (!rows.some((row) => row.number === saved.mine)) { const mine = globalThis.solarProfile?.team; saved.mine = rows.some((row) => row.number === mine) ? mine : ''; }
    const visible = rows.filter((row) => row.number !== saved.mine && !(saved.hide && ['taken', 'no'].includes(row.mark)));
    const taken = rows.filter((row) => row.mark === 'taken').length, wanted = rows.filter((row) => row.mark === 'want').sort((a, b) => (b.fit ?? 0) - (a.fit ?? 0));
    const marked = rows.filter((row) => row.number !== saved.mine && ['taken', 'no'].includes(row.mark)).length;
    const hiding = !marked ? 'None marked yet. Tap No or Taken on a team.' : saved.hide ? marked + ' hidden' : marked + ' to hide';
    const button = (row, mark, label, title) => '<button type="button" class="mark-button" data-mark="' + mark + '" data-number="' + escape(row.number) + '" aria-pressed="' + (row.mark === mark) + '" title="' + title + '">' + label + '</button>';
    const close = gone && saved.marks[gone] === 'taken' ? standIns(rows, gone, saved) : [];
    const offered = shared && location.hash.startsWith('#picklist/') ? [Object.keys(shared.marks).length, Object.keys(shared.notes).length] : null;
    holder.innerHTML = (offered ? '<div class="shared-list" role="status"><p><b>Someone shared a pick list with you.</b> It has ' + offered[0] + (offered[0] === 1 ? ' mark' : ' marks') + ' and ' + offered[1] + (offered[1] === 1 ? ' note.' : ' notes.') + (Object.keys(saved.marks).length + Object.keys(saved.notes).length ? ' Using it replaces your own list for this event.' : '') + '</p><button type="button" data-use-shared>Use this list</button><button type="button" class="quiet-button" data-skip-shared>No thanks</button></div>' : '') +
      '<div class="pick-setup"><label>Your team <select data-mine><option value="">Choose…</option>' + rows.map((row) => row.number).sort((a, b) => a.localeCompare(b, undefined, {numeric: true})).map((number) => '<option' + (number === saved.mine ? ' selected' : '') + '>' + escape(number) + '</option>').join('') + '</select></label>' +
      WANTS.filter(([, key]) => !isFtc(event.seasonId) || !['skills', 'auto'].includes(key)).map(([label, key]) => '<div class="want"><span>' + label + '</span><div role="group" aria-label="How much ' + label.toLowerCase() + ' matters">' + LEVELS.map((name, level) => '<button type="button" data-want="' + key + '" data-level="' + level + '" aria-pressed="' + (saved.wants[key] === level) + '" title="' + name + '" aria-label="' + name + '"></button>').join('') + '</div></div>').join('') + '</div>' +
      '<p class="stat-note">' + (here ? 'Results from this event' : 'Results from this season') + '</p>' +
      '<div class="pick-actions"><button type="button" class="switch" role="switch" data-hide aria-checked="' + Boolean(saved.hide) + '"><i aria-hidden="true"></i><span>Hide No and Taken teams<small>' + hiding + '</small></span></button><button type="button" data-copy>Copy my list</button><button type="button" data-share-list title="A link that opens your marks and notes on a teammate’s device">Share with team</button><button type="button" data-code title="Your list as a code for a teammate’s camera">Show code</button>' + (Object.keys(saved.marks).length || Object.keys(saved.notes).length ? '<button type="button" data-reset>Clear marks</button>' : '') +
        '<span class="muted">' + wanted.length + ' wanted, ' + taken + ' taken</span></div>' + (close.length ? '<p class="stand-ins"><span>Closest to ' + escape(gone) + '</span>' + close.map((row) => '<span>' + teamLink(row.number, season) + button(row, 'want', '★', 'Want') + '</span>').join('') + '</p>' : '') +
      S.table(visible, [
        {key: 'fit', label: 'Fit', title: 'How well the team matches what you chose above, 0 to 100, compared with everyone here', format: (row) => '<b>' + whole(row.fit) + '</b>'},
        {...C.teamColumn(season), format: (row) => teamLink(row.number, season) + '<small>' + escape(row.name) + '</small>'},
        {key: 'mark', label: 'Mark', text: true, sort: (row) => ({want: 0, '': 1, no: 2, taken: 3})[row.mark], file: (row) => ({want: 'Want', no: 'No', taken: 'Taken'})[row.mark], format: (row) => '<span class="marks">' + button(row, 'want', '★', 'Want') + button(row, 'no', 'No', 'Don’t want') + button(row, 'taken', 'Taken', 'Already picked') + '</span>'},
        ...(saved.mine ? [{key: 'together', label: 'With you', title: 'Chance that you and this team beat an alliance of two typical top-' + deep + ' teams from here', format: (row) => row.together === null ? '—' : Math.round(100 * row.together) + '%'}] : []),
        {key: 'rank', label: 'Rank', low: true, format: (row) => shown(row.rank ?? -1)}, {key: 'overall', label: 'OpenSkill', format: (row) => one(row.overall)}, {key: 'scoring', label: 'OPR', format: (row) => one(row.scoring)}, {key: 'defense', label: 'DPR', low: true, format: (row) => one(row.defense)},
        {key: 'auto', label: 'Auto', title: 'Share of autonomous periods won', format: (row) => row.auto === null ? '—' : Math.round(100 * row.auto) + '%'}, {key: 'spread', label: 'Spread', title: 'How much scores move from match to match. Lower is steadier', low: true, format: (row) => Number.isFinite(row.spread) ? '±' + one(row.spread) : '—'},
        {key: 'skills', label: 'Skills', format: (row) => whole(row.skills)},
        ...(seen.size ? [{key: 'scouted', label: 'Scouted', title: isRecf(season) ? 'Matches in your scouting notes' : 'Points it scored itself per match, from your scouting notes', sort: (row) => isRecf(season) ? seen.get(row.number)?.matches || null : seen.get(row.number)?.points ?? null, format: (row) => { const own = seen.get(row.number); return !own?.matches ? '—' : isRecf(season) ? String(own.matches) : one(own.points) + '<small>' + own.matches + (own.matches === 1 ? ' match' : ' matches') + '</small>'; }}] : []),
        {key: 'note', label: 'Notes', text: true, sort: (row) => saved.notes[row.number] ? 0 : 1, file: (row) => saved.notes[row.number], format: (row) => '<input class="pick-note" data-note="' + escape(row.number) + '" value="' + escape(saved.notes[row.number] || '') + '" placeholder="Add a note" aria-label="Note about ' + escape(row.number) + '" maxlength="160">'},
      ], {id: 'picks-' + event.sku, sort: 'fit', down: true, limit: 60, rowAttributes: (row) => row.mark ? 'class="picked-' + row.mark + '"' : ''});
  };
  draw();
  // Redraws with the rows gliding to their new places, and the switch sliding over.
  const redraw = (flipped) => {
    const before = S.rowPlaces(holder);
    draw();
    S.glideRows(holder, before);
    const knob = flipped && holder.querySelector('[data-hide]');
    if (!knob) return;
    knob.setAttribute('aria-checked', String(!saved.hide));
    void knob.firstChild.offsetWidth;
    knob.setAttribute('aria-checked', String(saved.hide));
    knob.focus({preventScroll: true});
  };
  holder.onclick = (click) => {
    const hide = click.target.closest('[data-hide]');
    if (hide) {
      saved.hide = !saved.hide;
      store();
      redraw(true);
      return;
    }
    const want = click.target.closest('[data-want]'), mark = click.target.closest('[data-mark]');
    if (click.target.closest('[data-use-shared], [data-skip-shared]')) {
      if (click.target.closest('[data-use-shared]')) Object.assign(saved, shared);
      rememberSection('picklist');
    } else if (click.target.closest('[data-code]')) {
      solarCode.show([location.origin + location.pathname + location.search + '#picklist/' + packPicks(saved)], 'Your pick list');
      return;
    } else if (click.target.closest('[data-share-list]')) {
      shareLink(click.target, location.origin + location.pathname + location.search + '#picklist/' + packPicks(saved), shortEvent(event.name) + ' pick list');
      return;
    } else if (want) saved.wants[want.dataset.want] = Number(want.dataset.level);
    else if (mark) { const {number} = mark.dataset; if (saved.marks[number] === mark.dataset.mark) delete saved.marks[number]; else saved.marks[number] = mark.dataset.mark; if (mark.dataset.mark === 'taken') gone = number; }
    else if (click.target.closest('[data-reset]')) {
      if (!confirm('Clear every mark and note for this event?')) return;
      saved.marks = {}; saved.notes = {};
    } else if (click.target.closest('[data-copy]')) {
      const {rows} = pickRows({...data, saved}), chosen = rows.filter((row) => row.mark === 'want').sort((a, b) => b.fit - a.fit), best = chosen.length ? chosen : rows.filter((row) => !row.mark && row.number !== saved.mine).sort((a, b) => b.fit - a.fit).slice(0, 15);
      const text = shortEvent(event.name) + ' pick list\n' + best.map((row, index) => index + 1 + '. ' + row.number + (row.name ? ' ' + row.name : '') + ', fit ' + Math.round(row.fit) + (saved.notes[row.number] ? ': ' + saved.notes[row.number] : '')).join('\n');
      navigator.clipboard.writeText(text).then(() => { click.target.textContent = 'Copied'; }, () => { click.target.textContent = 'Could not copy'; });
      return;
    } else return;
    store();
    draw();
  };
  holder.onchange = (change) => {
    if (change.target.matches('[data-mine]')) saved.mine = change.target.value;
    else return;
    store();
    draw();
  };
  holder.oninput = (input) => {
    if (!input.target.matches('[data-note]')) return;
    const text = input.target.value.trim();
    if (text) saved.notes[input.target.dataset.note] = text; else delete saved.notes[input.target.dataset.note];
    store();
  };
}

// ---- One match ----
// What each alliance had at the end, read off the results screen in the match's video and kept only
// when it adds up to the official score: [colored pins, yellow pins, robots in the midfield, bonus] for
// red and for blue, null where a number could not be read. [shown] and [end] are the seconds in
// [video] where that screen and 0:00 come.
const PIN = 5, YELLOW = 10, PARK = 8;
async function breakdownOf(match, event, season) {
  const [file, marks] = await Promise.all([breakdownFile(season), event?.sku ? recentApi('stream-marks', {sku: event.sku}).catch(() => null) : null]);
  const live = marks?.breakdowns?.[match.id], saved = file?.events?.[event?.sku]?.[match.id];
  const kept = saved && {red: saved.slice(0, 4), blue: saved.slice(4, 8), video: saved[8], shown: saved[9], end: saved[10] ?? null};
  const unknown = (entry) => [...entry.red, ...entry.blue].filter((value) => value === null).length;
  return live && (!kept || unknown(live) <= unknown(kept)) ? live : kept || null;
}
// FTC posts what each part of the match was worth.
function postedRows(match) {
  const sides = [S.side(match, 'red'), S.side(match, 'blue')];
  if (!sides.every((side) => side?.parts)) return null;
  const known = globalThis.solarParts?.ftcRows(match);
  const row = (name, each, key) => ({name, each, sides: sides.map((side) => ({count: null, points: side.parts[key]}))});
  return [...(known || [row('Autonomous', '', 'auto'), row('Driver-controlled', '', 'driver'), row('Penalties', '', 'penalty')]),
    ...(match.round === 'qualification' ? [{name: 'Bonus Ranking Points', each: '', sides: sides.map((side) => ({count: (side.bonuses || []).length, points: 0}))}] : [])];
}
const breakdownFiles = new Map();
function breakdownFile(season) {
  if (!breakdownFiles.has(season)) breakdownFiles.set(season, fetch('/data/breakdowns/' + Number(season) + '.json').then((answer) => answer.ok ? answer.json() : null).catch(() => null));
  return breakdownFiles.get(season);
}
// The breakdown as rows of {name, each, red: {count, points}, blue}, or null when it does not match the
// score. Pins and yellow pins share a row while their split is not known.
function breakdownRows(found, scores) {
  const sides = [found?.red, found?.blue];
  if (!sides.every((side) => side?.length === 4)) return null;
  const rest = sides.map(([, , robots, bonus], index) => robots === null || bonus === null ? null : scores[index] - robots * PARK - bonus);
  const split = sides.every(([pins, yellow]) => pins !== null && yellow !== null);
  if (rest.some((points) => points !== null && points < 0) || split && sides.some(([pins, yellow], index) => rest[index] !== null && pins * PIN + yellow * YELLOW !== rest[index])) return null;
  const row = (name, each, at, worth) => ({name, each, sides: sides.map((side) => side[at] === null ? {count: null, points: null} : {count: side[at], points: side[at] * worth})});
  const both = {name: 'Pins', each: 'colored and yellow', sides: rest.map((points) => ({count: null, points}))};
  return [...(split ? [row('Colored pins', PIN + ' each', 0, PIN), row('Yellow pins', YELLOW + ' each', 1, YELLOW)] : [both]),
    row('Parked in midfield', PARK + ' each', 2, PARK),
    {name: 'Alliance bonus', each: 'autonomous', sides: sides.map((side) => ({count: null, points: side[3], text: side[3] === null ? '' : side[3] === 12 ? 'won' : side[3] === 6 ? 'tied' : sides.some((other) => other[3] === 12) ? 'lost' : 'none'}))}];
}
function breakdownTable(rows, scores) {
  const cell = ({count, points, text}, color) => '<td class="' + color + '">' + (points === null ? '<i title="Could not be read for certain">?</i>' : '<b>' + (count ?? text ?? points) + '</b>' + (points && (count !== null || text) ? '<small>+' + points + '</small>' : '')) + '</td>';
  return '<table class="breakdown"><thead><tr><th scope="col" class="red">Red</th><td></td><th scope="col" class="blue">Blue</th></tr></thead><tbody>' +
    rows.map((row) => '<tr>' + cell(row.sides[0], 'red') + '<th scope="row">' + row.name + (row.each ? '<small>' + row.each + '</small>' : '') + '</th>' + cell(row.sides[1], 'blue') + '</tr>').join('') +
    '</tbody><tfoot><tr><td class="red"><b>' + scores[0] + '</b></td><th scope="row">Final score</th><td class="blue"><b>' + scores[1] + '</b></td></tr></tfoot></table>';
}

// Fills [summary] with the score, how it was made and who was expected to win, and [more] with the
// teams. [standings] are the event's, when known. [open] says whether anyone is still looking, and
// [jump] shows a second of a video.
// What you wrote about the robots of a match while scouting its event.
function ownNotes(rows, event, season) {
  const seen = event?.sku ? globalThis.solarScout?.teamsAt(event.sku, season) : null, noted = rows.filter((row) => seen?.get(row.number)?.notes.length);
  return noted.length ? '<section class="own-notes"><h3>Your notes</h3><dl>' + noted.map((row) => '<dt class="' + row.color + '">' + escape(row.number) + '</dt><dd>' + seen.get(row.number).notes.slice(-3).reverse().map(escape).join('<br>') + '</dd>').join('') + '</dl></section>' : '';
}
async function matchReport({summary, more, open, jump}, match, {season, event, standings}) {
  const red = S.side(match, 'red'), blue = S.side(match, 'blue');
  if (!red || !blue) return;
  const token = summary.token = {}, played = match.completed && red.score >= 0 && blue.score >= 0;
  let board, teams, found, looked = !jump || !played;
  const draw = () => {
    const official = new Map((standings || []).map((row) => [row.team.number, row]));
    const line = (team, color) => { const row = board?.get(team.number); return {number: team.number, color, dq: S.side(match, color).disqualifiedTeamIds?.includes(team.id), row, extra: teams?.get(team.number), here: official.get(team.number)}; };
    const rows = [...red.teams.map((team) => line(team, 'red')), ...blue.teams.map((team) => line(team, 'blue'))];
    const chance = S.redChance(match), rate = (row) => row.here && Number.isFinite(row.here.opr) ? row.here : row.row;
    // Only before a match: afterwards the season's numbers already contain its result.
    const expected = played ? [] : likelyScores(...[red, blue].map((side) => side.teams.map((team) => skillOf(board, team.number))), board);
    const favorite = Number.isFinite(chance) && chance !== .5 ? chance > .5 ? 'Red' : 'Blue' : null, winner = played && red.score !== blue.score ? red.score > blue.score ? 'Red' : 'Blue' : null;
    const when = match.started || match.scheduled;
    const said = favorite && winner ? favorite === winner ? favorite + ' was the pick, and won.' : 'An upset. ' + favorite + ' was the pick, ' + winner.toLowerCase() + ' won.' : favorite && played ? favorite + ' was the pick. It ended in a tie.' : favorite ? favorite + ' is the pick.' : Number.isFinite(chance) ? 'Too close to call.' : '';
    const about = [played ? winner ? 'Decided by ' + Math.abs(red.score - blue.score) : 'A tie' : '', match.field, Number.isFinite(Date.parse(when)) ? new Date(when).toLocaleString([], {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}) : ''].filter(Boolean).join(', ');
    const parts = !played ? null : postedRows(match) || (found ? breakdownRows(found, [red.score, blue.score]) : null), second = (at, text) => Number.isFinite(at) ? '<button type="button" data-jump="' + at + '">' + text + '</button>' : '';
    const jumps = parts && found && jump ? second(found.end, 'Field at 0:00') + second(found.shown, 'Results screen') : '';
    summary.innerHTML = '<div class="match-score-line"><span class="red' + (winner === 'Blue' ? ' lost' : '') + '">' + red.teams.map((team) => teamLink(team.number, season)).join(' ') + '</span><b>' + (played ? '<span class="red">' + red.score + '</span><i>–</i><span class="blue">' + blue.score + '</span>' : '<i>vs</i>') + '</b><span class="blue' + (winner === 'Red' ? ' lost' : '') + '">' + blue.teams.map((team) => teamLink(team.number, season)).join(' ') + '</span></div>' +
      '<p class="stat-note">' + escape(about) + '</p>' +
      (Number.isFinite(chance) ? '<section><h3>' + (played ? 'Prediction' : 'Prediction') + '</h3>' + chanceBar(chance, 'Red', 'Blue') + '<p class="stat-note">' + said + (expected.length && expected.every(Number.isFinite) ? ' Likely score ' + Math.round(expected[0]) + ' to ' + Math.round(expected[1]) + '.' : '') + '</p></section>' : board && jump ? '<p class="stat-note">No prediction for this match.</p>' : '') +
      (parts ? '<section><h3>Score breakdown</h3>' + breakdownTable(parts, [red.score, blue.score]) + '' + (jumps ? '<div class="match-jumps">' + jumps + '</div>' : '') + '</section>' :
        jump && played ? '<p class="stat-note">' + (looked ? 'No score breakdown yet.' : 'Loading…') + '</p>' : '');
    more.innerHTML = S.table(rows.map((row, index) => ({...row, index})), [
        {key: 'index', label: 'Team', text: true, className: 'stat-team', format: (row) => '<span class="' + row.color + '">' + teamLink(row.number, season) + '</span>' + (row.dq ? ' <span class="dq-tag" title="Disqualified">DQ</span>' : '') + '<small>' + escape(row.row?.teamName || '') + '</small>'},
        ...(standings?.length ? [{key: 'rank', label: 'Rank here', low: true, sort: (row) => row.here?.rank ?? null, format: (row) => shown(row.here?.rank ?? -1)}, {key: 'record', label: 'Record here', sort: (row) => row.here ? row.here.wins - row.here.losses : null, format: (row) => row.here ? record(row.here) : '—'}] : []),
        {key: 'solar', label: 'Solar rank', low: true, sort: (row) => row.row?.rank ?? null, format: (row) => row.row?.rank ? '#' + count(row.row.rank) : '—'}, {key: 'rating', label: 'Solar score', sort: (row) => row.row?.score ?? null, format: (row) => one(row.row?.score)},
        {key: 'opr', label: 'OPR', sort: (row) => rate(row)?.opr ?? null, format: (row) => one(rate(row)?.opr)}, {key: 'dpr', label: 'DPR', low: true, sort: (row) => rate(row)?.dpr ?? null, format: (row) => one(rate(row)?.dpr)},
        {key: 'auto', label: 'Auto', title: 'Share of autonomous periods won this season', sort: (row) => row.extra?.autoPoints ?? null, format: (row) => autoText(row.extra?.autoPoints, season)},
      ], {sort: 'index'}) + ownNotes(rows, event, season) + '<div class="match-links">' + (!match.replay && match.webcast ? externalLink(match.webcast, 'Event webcast') : '') +
        (analysisLinks.get(Number(match.id)) ? '<a href="/scoutvision/replay/?match=' + encodeURIComponent(analysisLinks.get(Number(match.id))) + '">Open 3D analysis</a>' : '') +
        '<a href="/#insights/predict/' + [...red.teams, ...blue.teams].map((team) => encodeURIComponent(team.number)).join('/') + '">Try other line-ups</a>' + (played ? '' : '<a href="' + escape(globalThis.solarPlans.linkFor(match)) + '">Plan this match</a>') + (played ? '<button type="button" data-picture>Save as a picture</button>' : '') + '</div>';
    const pictured = more.querySelector('[data-picture]');
    if (pictured) pictured.onclick = () => globalThis.solarReport.saveMatch(match, event, parts, board);
  };
  const update = () => { if (summary.token === token && open()) draw(); };
  summary.onclick = (click) => { const button = click.target.closest('[data-jump]'); if (button) jump(found.video, Number(button.dataset.jump)); };
  draw();
  if (!looked) breakdownOf(match, event, season).catch(() => null).then((result) => { found = result; looked = true; update(); });
  // Away from the event's own page, its standings are asked for as well; the season's numbers do not wait for them.
  [board, teams] = await Promise.all([C.seasonBoard(season), C.seasonTeams(season)]);
  update();
  await Promise.all([C.seasonFile('trends', season),
    standings || !event?.sku ? null : recentApi('event', {sku: event.sku, ...(match.division?.id == null ? {} : {division: match.division.id})}).then((data) => { standings = data.standings; }, () => {})]);
  update();
}
const matchTitle = (match, event) => (match.name || 'Match') + (event ? ' · ' + shortEvent(event.name) : '');
// A match nobody filmed; one with a video opens in the replay window (openReplay in app.js).
function matchCard(match, about) {
  const dialog = $('matchDialog');
  $('matchTitle').textContent = matchTitle(match, about.event);
  if (!dialog.open) dialog.showModal();
  return matchReport({summary: $('matchSummary'), more: $('matchMore'), open: () => dialog.open}, match, about);
}

globalThis.solarTools = {rivals, compare, predict, simulate, stakes, forecastTable, pickList, pickRows, standIns, savedPicks, packPicks, unpackPicks, matchCard, matchReport, matchTitle, breakdownRows, breakdownFile, field, wireFields, likelyScores, chanceBar, findTeams: found, skillsTotals: C.skillsTotals};
})();
