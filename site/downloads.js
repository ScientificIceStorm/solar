// Tools, Research, Downloads: the season as plain tables for a spreadsheet or a notebook. Everything is put
// together on this device from the files the pages use.
globalThis.solarDownloads = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting;
const count = (value) => Number(value || 0).toLocaleString('en-US'), one = (value) => Number.isFinite(value) ? Math.round(value * 10) / 10 : '';
const time = (value) => value ? new Date(value).toISOString().slice(0, 16).replace('T', ' ') : '', day = (value) => String(value || '').slice(0, 10), homeOf = (row) => row?.eventRegion || row?.region || '';
// Each maker returns {head, rows, region(row)}: the region a row belongs to, or several.
function teams({board, extras}, season) {
  const skills = !isFtc(season);
  return {head: ['Team', 'Name', 'Organization', 'City', 'Region', 'Country', 'Solar rank', 'Solar score', 'OpenSkill', 'Wins', 'Losses', 'Ties', 'Average score', 'Points added now', 'OPR', 'DPR', 'CCWM', 'High score', 'Median score', 'Score spread', isVex(season) ? 'Autonomous won' : 'Autonomous', 'Tournaments won', 'Longest streak', 'Playoff wins', 'Playoff losses', 'Last 10 wins', 'Last 10 losses', 'Average opponent OpenSkill', ...(skills ? ['Skills', 'Skills driver', 'Skills autonomous'] : [])],
    rows: [...board.values()].sort((a, b) => (a.rank || 1e9) - (b.rank || 1e9)).map((row) => { const x = extras?.get(row.teamNumber) || {}, skill = row.skill || {}; return [row.teamNumber, row.teamName, row.organization, row.city, homeOf(row), row.country, row.rank || '', one(row.score), one(skill.rating), skill.wins ?? '', skill.losses ?? '', skill.draws ?? '', one(row.averagePoints), one(x.adds), one(row.opr), one(row.dpr), one(row.ccwm ?? row.opr - row.dpr), x.high ?? '', x.median ?? '', one(x.spread), Number.isFinite(x.autoPoints) ? C.autoText(x.autoPoints, season) : '', x.titles ?? '', x.best ?? x.bestStreak ?? '', x.elimWins ?? '', x.elimLosses ?? '', x.recentWins ?? '', x.recentLosses ?? '', one(x.opponents),
      ...(skills ? [row.combinedScore > 0 ? row.combinedScore : '', row.driverScore > 0 ? row.driverScore : '', row.programmingScore > 0 ? row.programmingScore : ''] : [])]; }), region: (row) => [row[4]]};
}
function matches({found, events, board}, season) {
  const most = Math.max(2, ...found.list.slice(0, 200).map((game) => Math.max(game.red.length, game.blue.length))), seats = (color) => Array.from({length: Math.min(3, most)}, (_, at) => color + ' ' + (at + 1));
  return {head: ['Event code', 'Event', 'Match', 'Time (UTC)', 'Playoff', ...seats('Red'), ...seats('Blue'), 'Red score', 'Blue score', 'Winner', 'Red chance'],
    rows: found.list.map((game) => [game.sku, events.get(game.sku)?.name || '', game.name, time(game.at), game.playoff ? 'yes' : 'no', ...seats('').map((_, at) => game.red[at] || ''), ...seats('').map((_, at) => game.blue[at] || ''), ...game.scores, game.scores[0] === game.scores[1] ? 'tie' : game.scores[0] > game.scores[1] ? 'red' : 'blue', game.chance ?? '']),
    region: (row) => [...new Set([...row.slice(5, 5 + 2 * Math.min(3, most))].map((number) => homeOf(board.get(number))))]};
}
function eventRows({found, events}) {
  const games = new Map();
  for (const game of found?.list || []) { const row = games.get(game.sku) || games.set(game.sku, {scores: [], teams: new Set()}).get(game.sku); row.scores.push(...game.scores); for (const number of [...game.red, ...game.blue]) row.teams.add(number); }
  return {head: ['Event code', 'Event', 'Kind', 'Start', 'End', 'Venue', 'City', 'Region', 'Country', 'Teams that played', 'Matches', 'Average score', 'Highest score'],
    rows: [...events.values()].sort((a, b) => day(a.start) < day(b.start) ? -1 : 1).map((event) => { const played = games.get(event.sku), place = event.location || {}; return [event.sku, event.name, globalThis.solarLists.levelOf(event), day(event.start), day(event.end || event.start), place.venue, place.city, globalThis.solarLists.regionOf(event) || place.region, place.country, played?.teams.size ?? '', played ? played.scores.length / 2 : '', played ? one(S.mean(played.scores)) : '', played ? Math.max(...played.scores) : '']; }), region: (row) => [row[7]]};
}
const awards = ({wins, events, board}) => ({head: ['Date', 'Event code', 'Event', 'Award', 'Team', 'Qualifies for'], rows: wins.wins.flatMap((win) => win.teams.map((number) => [win.day, win.sku, events.get(win.sku)?.name || '', win.title, number, win.spots.join('; ')])).sort((a, b) => a[0] < b[0] ? -1 : 1), region: (row) => [homeOf(board.get(row[4]))]});
const FILES = [['teams', 'Teams', teams, ({board}) => board?.size], ['matches', 'Matches', matches, ({found}) => found], ['events', 'Events', eventRows, ({events}) => events.size], ['awards', 'Awards', awards, ({wins}) => wins?.wins.length]];
const view = {file: 'teams', region: ''};
async function open(body, season) {
  body.innerHTML = '<div class="research downloads"><div class="explore-tools"></div><div class="research-found">' + skeletonTable(['', '', '', '', '', ''], 8) + '</div></div>';
  const [board, extras, found, calendar, wins] = await Promise.all([C.seasonBoard(season), C.seasonTeams(season), globalThis.solarResearch.games(season), recentApi('events', {seasonId: season}, 10).catch(() => []), globalThis.solarAwards.season(season).catch(() => null)]);
  if (!body.isConnected) return;
  const data = {board: board || new Map(), extras, found, events: new Map((calendar || []).map((event) => [event.sku, event])), wins}, made = new Map(), ready = FILES.filter(([, , , has]) => has(data));
  const tools = body.querySelector('.explore-tools'), out = body.querySelector('.research-found');
  if (!ready.length) { out.innerHTML = '<p class="status">Nothing to download for this season yet.</p>'; return; }
  const homes = new Map();
  for (const row of data.board.values()) { const home = homeOf(row); if (home) homes.set(home, (homes.get(home) || 0) + 1); }
  const regions = [...homes].filter(([, size]) => size > 2).map(([name]) => name).sort((a, b) => a.localeCompare(b));
  if (!regions.includes(view.region)) view.region = '';
  if (!ready.some(([key]) => key === view.file)) view.file = ready[0][0];
  const fileOf = (key) => { if (!made.has(key)) made.set(key, FILES.find(([name]) => name === key)[2](data, season)); return made.get(key); };
  const chosen = () => { const file = fileOf(view.file); return {head: file.head, rows: view.region ? file.rows.filter((row) => file.region(row).includes(view.region)) : file.rows}; };
  tools.innerHTML = '<span class="picks" role="group" aria-label="What to download">' + ready.map(([key, name]) => '<button type="button" data-file="' + key + '">' + name + '</button>').join('') + '</span>' + (regions.length > 1 ? '<select data-choose="region" aria-label="Region"><option value="">Everywhere</option>' + regions.map((name) => '<option' + (name === view.region ? ' selected' : '') + '>' + escape(name) + '</option>').join('') + '</select>' : '');
  function show() {
    const {head, rows} = chosen(), number = head.map((_, at) => rows.slice(0, 40).some((row) => typeof row[at] === 'number'));
    tools.querySelectorAll('[data-file]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.file === view.file)));
    out.innerHTML = '<div class="download-bar"><p><b>' + count(rows.length) + '</b> rows, ' + head.length + ' columns</p><span><button type="button" class="quiet-button" data-copy>Copy</button><button type="button" class="solid-button" data-save' + (rows.length ? '' : ' disabled') + '>Download CSV</button></span></div>' +
      (rows.length ? '<div class="table-wrap download-look"><table><thead><tr>' + head.map((name, at) => '<th' + (number[at] ? ' class="number"' : '') + '>' + escape(name) + '</th>').join('') + '</tr></thead><tbody>' + rows.slice(0, 12).map((row) => '<tr>' + row.map((value, at) => '<td' + (number[at] ? ' class="number"' : '') + '>' + (escape(String(value ?? '')) || '<span class="muted">–</span>') + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>' : '<p class="status">Nothing from here.</p>');
  }
  tools.onclick = (event) => { const button = event.target.closest('[data-file]'); if (button) { view.file = button.dataset.file; show(); } };
  tools.onchange = (event) => { if (event.target.dataset.choose === 'region') { view.region = event.target.value; show(); } };
  out.onclick = async (event) => {
    const {head, rows} = chosen();
    if (event.target.closest('[data-save]')) S.download(['solar', isFtc(season) ? 'ftc' : isRecf(season) ? 'recf' : 'vex', view.file, view.region, new Date().toISOString().slice(0, 10)].filter(Boolean).join(' '), [head, ...rows]);
    const copy = event.target.closest('[data-copy]');
    if (!copy) return;
    // Tabs between the cells, the way spreadsheets paste. A name that starts like a formula stays text.
    const text = [head, ...rows].map((row) => row.map((value) => typeof value === 'number' ? value : String(value ?? '').replace(/[\t\r\n]+/g, ' ').replace(/^(?=[=@+-])/, "'")).join('\t')).join('\n');
    copy.textContent = await navigator.clipboard.writeText(text).then(() => 'Copied', () => 'Could not copy');
    setTimeout(() => { if (copy.isConnected) copy.textContent = 'Copy'; }, 1800);
  };
  show();
}
return {open, teams, matches, eventRows, awards};
})();
