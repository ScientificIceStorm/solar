// Insights: every club (the teams that share a number, like 98601A and 98601Y) and every region, each with
// a page of its own at #insights/clubs/98601 and #insights/regions/Ohio. A team's page links to its club.
globalThis.solarClubs = (() => {
const S = globalThis.solarStats;
const count = (value) => Number(value || 0).toLocaleString('en-US');
// The number a team shares with its club. FTC teams have a number each, so no club.
const clubOf = (number) => /^(\d{1,6})[A-Z]{1,2}$/.exec(String(number || '').toUpperCase())?.[1] || null;
const byRank = (a, b) => (a.rank || Infinity) - (b.rank || Infinity) || a.teamNumber.localeCompare(b.teamNumber);
const mostSaid = (values) => { const said = new Map(); for (const value of values) if (value) said.set(value, (said.get(value) || 0) + 1); return [...said].sort((a, b) => b[1] - a[1])[0]?.[0] || ''; };
// Totals over [list], teams of one club or region.
function totals(list, teams, wins) {
  const ordered = [...list].sort(byRank), scores = ordered.map((row) => row.score).filter(Number.isFinite), skills = list.map((row) => row.combinedScore).filter((value) => value > 0), sum = (key) => list.reduce((all, row) => all + (row.skill?.[key] || 0), 0);
  return {list: ordered, teams: list.length, best: ordered[0], two: scores.length ? S.mean(scores.slice(0, 2)) : null, score: scores.length ? S.mean(scores) : null, top: list.filter((row) => row.rank <= 500).length,
    wins: sum('wins'), losses: sum('losses'), ties: sum('draws'), skills: skills.length ? Math.max(...skills) : null, titles: list.reduce((all, row) => all + (teams?.get(row.teamNumber)?.titles || 0), 0),
    awards: wins ? list.reduce((all, row) => all + (wins.get(row.teamNumber) || 0), 0) : null};
}
// Club number → its teams that have played, for clubs with two or more.
function clubs(board) {
  const found = new Map();
  for (const row of board.values()) { const club = clubOf(row.teamNumber); if (!club || !(row.skill?.matches > 0)) continue; if (!found.has(club)) found.set(club, []); found.get(club).push(row); }
  return new Map([...found].filter(([, list]) => list.length > 1));
}
const nameOf = (list) => mostSaid(list.map((row) => row.organization)), placeOf = (list) => mostSaid(list.map((row) => [row.city, row.region || row.country].filter(Boolean).join(', ')));
// Team → awards won. Left out while the awards of many finished events are still missing: a low count would be wrong.
const awardCounts = ({awards, trends, calendar}) => {
  const data = awards;
  if (!data || !trends || data.events < .9 * globalThis.solarInsights.eventRows(trends, calendar).filter((row) => row.champions.length).length) return null;
  const all = new Map(); for (const win of data.wins) for (const number of win.teams) all.set(number, (all.get(number) || 0) + 1);
  return all;
};
const link = (club, text = club) => '<a class="team-link" href="/#insights/clubs/' + encodeURIComponent(club) + '">' + escape(text) + '</a>';
const regionLink = (name) => '<a class="team-link" href="/#insights/regions/' + encodeURIComponent(name) + '">' + escape(name) + '</a>';

// ---- The tab ----
let typed = '';
function rowsOf(state) {
  if (state.clubRows?.board !== state.board || state.clubRows.teams !== state.teams || state.clubRows.awards !== state.awards || state.clubRows.trends !== state.trends) {
    const wins = awardCounts(state);
    state.clubRows = {board: state.board, teams: state.teams, awards: state.awards, trends: state.trends, rows: [...clubs(state.board)].map(([club, list]) => ({club, name: nameOf(list), place: placeOf(list), ...totals(list, state.teams, wins)}))};
  }
  return state.clubRows.rows;
}
function needAwards(state, redraw) {
  if (state.awards !== undefined) return;
  state.awards = null;
  globalThis.solarAwards.season(state.season).then((data) => { state.awards = data || false; redraw(); });
}
const recordOf = (row) => globalThis.solarScouting.record(row);
function tab(root, state) {
  const C = globalThis.solarScouting, {season, board} = state, club = clubOf((state.args?.[0] || '') + 'A');
  const redraw = () => { if (root.isConnected && state.tab === 'clubs' && !root.contains(document.activeElement?.closest?.('input'))) tab(root, state); };
  root.onchange = null;
  needAwards(state, redraw);
  if (!board) { root.innerHTML = board === null ? '<p class="status">Rankings are not available right now.</p>' : skeletonTable(['', '', '', ''], 8); return; }
  if (club) return onePage(root, state, club);
  const all = rowsOf(state), order = new Map([...all].sort((a, b) => (b.two ?? -1) - (a.two ?? -1)).map((row, at) => [row.club, at + 1]));
  const draw = () => {
    const words = typed.toLowerCase().split(/\s+/).filter(Boolean), rows = all.filter((row) => words.every((word) => (row.club + ' ' + row.name + ' ' + row.place).toLowerCase().includes(word)));
    root.querySelector('.count').textContent = count(rows.length) + ' clubs';
    root.querySelector('[data-clubs]').innerHTML = rows.length ? S.table(rows, [
      {key: 'place', label: '#', className: 'rank', sort: (row) => order.get(row.club), format: (row) => String(order.get(row.club))},
      {key: 'club', label: 'Club', text: true, className: 'stat-team', format: (row) => link(row.club) + (row.name === row.club ? '' : '<small>' + escape(row.name) + '</small>')},
      {key: 'two', label: 'Best two', title: 'Average Solar score of its two best teams', format: (row) => C.one(row.two)}, {key: 'teams', label: 'Teams', format: (row) => count(row.teams)},
      {key: 'top', label: 'In top 500', format: (row) => row.top ? count(row.top) : '—'}, {key: 'record', label: 'Record', sort: (row) => row.wins + row.losses ? row.wins / (row.wins + row.losses) : null, format: recordOf},
      {key: 'titles', label: 'Titles', title: 'Tournament wins by its teams', format: (row) => row.titles ? count(row.titles) : '—'}, ...(all.some((row) => row.awards) ? [{key: 'awards', label: 'Awards', format: (row) => row.awards ? count(row.awards) : '—'}] : []),
      {key: 'skills', label: isRecf(season) ? 'Best Solo' : 'Best Skills', format: (row) => row.skills ? count(row.skills) : '—'},
      {key: 'best', label: 'Best team', text: true, sort: (row) => row.best.rank || Infinity, format: (row) => teamLink(row.best.teamNumber, season) + ' <small class="inline">#' + count(row.best.rank) + '</small>'},
    ], {id: 'clubs-' + season + (typed ? '-found' : ''), sort: 'place', limit: 40}) : '<p class="status">No club found.</p>';
  };
  root.innerHTML = '<div class="toolbar"><div class="search-field"><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg><input type="search" placeholder="Number, school or city…" aria-label="Find a club" autocomplete="off" value="' + escape(typed) + '"></div><span class="count"></span></div><div data-clubs></div>';
  root.querySelector('input').addEventListener('input', (event) => { typed = event.target.value; draw(); });
  draw();
}

// ---- One club ----
const teamRows = (list, state, id, extra = []) => {
  const C = globalThis.solarScouting, {season, teams} = state, wins = awardCounts(state), form = state.board?.form;
  const adds = (row) => { const value = form ? S.pointsAdded(form, row.teamNumber) : null; return Number.isFinite(value) ? value : null; };
  return S.table(list.map((row) => ({...row, number: row.teamNumber, titles: teams?.get(row.teamNumber)?.titles || 0, streak: teams?.get(row.teamNumber)?.bestStreak, adds: adds(row), high: teams?.get(row.teamNumber)?.high, awards: wins?.get(row.teamNumber) || 0})), [
    {key: 'rank', label: 'Solar rank', format: (row) => row.rank ? '#' + count(row.rank) : '—'}, {...C.teamColumn(season), format: (row) => teamLink(row.number, season) + '<small>' + escape(row.teamName || '') + '</small>'}, ...extra,
    {key: 'score', label: 'Solar score', format: (row) => C.one(row.score)}, {key: 'record', label: 'Record', sort: (row) => row.skill?.matches ? row.skill.wins / row.skill.matches : null, format: (row) => recordOf(row.skill && {wins: row.skill.wins, losses: row.skill.losses, ties: row.skill.draws})},
    {key: 'averagePoints', label: 'Avg', title: 'Average alliance score', format: (row) => C.one(row.averagePoints)}, {key: 'adds', label: 'Adds', title: 'Points it adds to its alliance now', format: (row) => C.one(row.adds)}, {key: 'high', label: 'High', format: (row) => C.whole(row.high)},
    {key: 'combinedScore', label: isRecf(season) ? 'Solo' : 'Skills', format: (row) => row.combinedScore > 0 ? count(row.combinedScore) : '—'}, {key: 'streak', label: 'Best streak', title: 'Most wins in a row', format: (row) => C.whole(row.streak)},
    {key: 'titles', label: 'Titles', format: (row) => row.titles ? count(row.titles) : '—'}, ...(wins ? [{key: 'awards', label: 'Awards', format: (row) => row.awards ? count(row.awards) : '—'}] : []),
  ], {id, sort: 'rank', limit: 25});
};
const heading = (back, words, title, note) => '<div class="detail-intro"><a class="back-link" href="/#insights/' + back + '">← ' + words + '</a><h1>' + escape(title) + '</h1>' + (note ? '<p>' + escape(note) + '</p>' : '') + '</div>';
function winList(numbers, state) {
  if (!state.awards) return '';
  const names = new Map((state.calendar || []).map((event) => [event.sku, event.name])), wins = state.awards.wins.flatMap((win) => win.teams.filter((number) => numbers.has(number)).map((number) => ({number, win}))).sort((a, b) => a.win.day < b.win.day ? 1 : -1);
  return wins.length ? globalThis.solarScouting.block('Awards', '', S.table(wins, [globalThis.solarScouting.teamColumn(state.season), {key: 'title', label: 'Award', text: true, sort: (row) => row.win.title, format: (row) => escape(row.win.title)},
    {key: 'event', label: 'Event', text: true, className: 'stat-event', sort: (row) => names.get(row.win.sku) || '', format: (row) => eventLink(row.win.sku, names.get(row.win.sku) || row.win.sku, state.season)},
    {key: 'day', label: 'Date', sort: (row) => row.win.day, format: (row) => new Date(row.win.day + 'T00:00:00Z').toLocaleDateString('en-US', {month: 'short', day: 'numeric', timeZone: 'UTC'})}], {id: 'wins-' + [...numbers].sort()[0] + numbers.size, sort: 'day', down: true, limit: 15})) : '';
}
// Where the teams of a club go next: one row for each event, soonest first, with the teams signed up for it.
function goingTo(found) {
  const events = new Map();
  for (const {number, events: own} of found) for (const event of own || []) (events.get(event.sku) || events.set(event.sku, {event, numbers: []}).get(event.sku)).numbers.push(number);
  return [...events.values()].sort((a, b) => Date.parse(a.event.start) - Date.parse(b.event.start) || b.numbers.length - a.numbers.length);
}
const upcoming = new Map();
async function nextOf(slot, season, club, numbers) {
  const key = season + ' ' + club, draw = () => {
    const rows = upcoming.get(key), C = globalThis.solarScouting;
    if (!slot.isConnected || !rows?.length) return;
    slot.innerHTML = C.block('Next events', '', S.table(rows, [
      {key: 'event', label: 'Event', text: true, className: 'stat-event', sort: (row) => row.event.name, format: (row) => eventLink(row.event.sku, row.event.name, season) + '<small>' + escape(locationText({city: row.event.location?.city, region: row.event.location?.region || row.event.location?.country})) + '</small>'},
      {key: 'teams', label: 'Teams', text: true, sort: (row) => row.numbers.length, file: (row) => row.numbers.join(' '), format: (row) => row.numbers.map((number) => teamLink(number, season)).join(' ')},
      {key: 'date', label: 'Date', low: true, sort: (row) => Date.parse(row.event.start), file: (row) => row.event.start.slice(0, 10), format: (row) => escape(dateRange(row.event))},
    ], {id: 'club-next-' + club, sort: 'date', limit: 10}));
  };
  if (upcoming.has(key)) { draw(); return; }
  upcoming.set(key, null);
  // Three at a time, so that the event service is never hurried.
  const queue = numbers.slice(0, 18), found = [];
  await Promise.all([1, 2, 3].map(async () => { while (queue.length) { const number = queue.shift(); found.push({number, events: await globalThis.solarLists.nextEvents(season, number).catch(() => null)}); } }));
  upcoming.set(key, goingTo(found.sort((a, b) => a.number.localeCompare(b.number))));
  // The page may have been drawn again while this was loading.
  if (!slot.isConnected) slot = document.querySelector('[data-club-next="' + club + '"]') || slot;
  draw();
}
function onePage(root, state, club) {
  const C = globalThis.solarScouting, list = [...state.board.values()].filter((row) => clubOf(row.teamNumber) === club && row.skill?.matches > 0);
  if (!list.length) { root.innerHTML = heading('clubs', 'Clubs', club, '') + '<p class="status">No team of this club has played this season.</p>'; return; }
  const own = totals(list, state.teams, awardCounts(state)), place = rowsOf(state).filter((row) => row.two > own.two).length + 1, numbers = new Set(list.map((row) => row.teamNumber)), tones = ['sun', 'main', 'quiet', 'dotted'];
  const lines = own.list.map((row) => ({number: row.teamNumber, steps: state.progress?.path(row.teamNumber) || []})).filter((line) => line.steps.length > 1).slice(0, 4).map((line, at) => ({...line, tone: tones[at]}));
  root.innerHTML = heading('clubs', 'Clubs', club, [nameOf(list), placeOf(list)].filter((text) => text && text !== club).join(' · ')) +
    '<div class="stats stat-tiles">' + (own.teams > 1 ? C.tile('Club rank', '#' + count(place), 'By the average Solar score of its two best teams') : '') + C.tile('Teams', count(own.teams)) + C.tile('Best team', own.best.teamNumber, '', '#' + count(own.best.rank)) + C.tile('Record', recordOf(own)) +
    C.tile('Titles', count(own.titles), 'Tournament wins by its teams') + (own.awards === null ? '' : C.tile('Awards', count(own.awards))) + '</div>' +
    C.block('Teams', '', teamRows(own.list, state, 'club-' + club)) + '<div data-club-next="' + escape(club) + '"></div>' +
    (lines.length ? C.block('Points added by event', '', S.plots.addedTimeline(lines, C.monthDay, () => '')) : '') + winList(numbers, state);
  if (isNewestSeason(state.season)) nextOf(root.querySelector('[data-club-next]'), state.season, club, own.list.map((row) => row.teamNumber));
}

// ---- One region ----
function region(root, state, name) {
  const C = globalThis.solarScouting, {season, board, trends, calendar} = state, redraw = () => { if (root.isConnected && state.tab === 'regions' && state.args?.[0] === name) region(root, state, name); };
  needAwards(state, redraw);
  root.onchange = null;
  if (!board) { root.innerHTML = skeletonTable(['', '', '', ''], 8); return; }
  const played = [...board.values()].filter((row) => row.skill?.matches > 0), byRegion = played.filter((row) => (row.eventRegion || row.region) === name), list = byRegion.length ? byRegion : played.filter((row) => row.country === name);
  if (!list.length) { root.innerHTML = heading('regions', 'Regions', name, '') + '<p class="status">No team from here has played this season.</p>'; return; }
  const own = totals(list, state.teams), broad = name.split(' - ')[0].toLowerCase(), here = (event) => [event.location?.region, event.location?.country].some((value) => value && value.toLowerCase() === broad), now = Date.now();
  const events = (calendar || []).filter(here), done = new Map(trends ? globalThis.solarInsights.eventRows(trends, calendar).map((row) => [row.sku, row]) : []), day = (value) => new Date(value).toLocaleDateString('en-US', {month: 'short', day: 'numeric', timeZone: 'UTC'});
  const coming = events.filter((event) => Date.parse(event.start) + 864e5 > now).sort((a, b) => a.start < b.start ? -1 : 1), past = events.map((event) => done.get(event.sku)).filter((row) => row?.champions.length).sort((a, b) => b.ended - a.ended);
  const groups = [...clubs(board)].filter(([, teams]) => mostSaid(teams.map((row) => byRegion.length ? row.eventRegion || row.region : row.country)) === name).map(([club, teams]) => ({club, name: nameOf(teams), ...totals(teams, state.teams)})), where = name.split(' - ')[0];
  root.innerHTML = heading('regions', 'Regions', name, '') + '<div class="stats stat-tiles">' + C.tile('Teams', count(own.teams)) + C.tile('Average Solar score', C.one(own.score)) + C.tile('Best team', own.best.teamNumber, '', '#' + count(own.best.rank)) + C.tile('In the top 500', count(own.top)) +
    C.tile('Titles', count(own.titles), 'Tournament wins by its teams') + (own.skills ? C.tile(isRecf(season) ? 'Best Solo' : 'Best Skills', count(own.skills)) : '') + '</div>' + (byRegion.length ? '<p class="region-links"><a class="text-link" href="/#insights/awards/' + encodeURIComponent(name) + '">Awards and championship spots</a></p>' : '') + C.block('Best teams', '', teamRows(own.list, state, 'region-' + season + name)) + '<div data-region-meets></div>' +
    '<div class="stat-pair">' + (groups.length > 2 ? C.block('Best clubs', '', S.table(groups, [{key: 'club', label: 'Club', text: true, format: (row) => link(row.club) + '<small>' + escape(row.name) + '</small>'}, {key: 'two', label: 'Best two', title: 'Average Solar score of its two best teams', format: (row) => C.one(row.two)}, {key: 'teams', label: 'Teams', format: (row) => count(row.teams)}, {key: 'record', label: 'Record', sort: (row) => row.wins / Math.max(1, row.wins + row.losses), format: recordOf}], {id: 'region-clubs-' + name, sort: 'two', down: true, limit: 10})) : '') +
    (coming.length ? C.block('Next events in ' + escape(where), '', '<ol class="team-list events">' + coming.slice(0, 10).map((event) => '<li><span>' + eventLink(event.sku, event.name, season) + '</span><small>' + escape(event.location?.city || '') + '</small><b>' + day(event.start) + '</b></li>').join('') + '</ol>') : '') + '</div>' +
    (past.length ? C.block('Champions in ' + escape(where), '', S.table(past, [{key: 'name', label: 'Event', text: true, className: 'stat-event', format: (row) => eventLink(row.sku, row.name, season)}, {key: 'ended', label: 'Date', format: (row) => day(row.ended)}, {key: 'champions', label: 'Champions', text: true, sort: (row) => row.champions.join(' '), format: (row) => row.champions.map((number) => teamLink(number, season)).join(' ')}], {id: 'region-events-' + season + where, sort: 'ended', down: true, limit: 12})) : '');
  globalThis.solarRegional.fillOne(root.querySelector('[data-region-meets]'), state, name, byRegion.length ? 'region' : 'country');
}

// On a team's page: the rest of its club.
function teamLine(number, season, board) {
  const club = clubOf(number);
  if (!club || !board) return '';
  const others = [...board.values()].filter((row) => clubOf(row.teamNumber) === club && row.teamNumber !== number && row.skill?.matches > 0).sort(byRank);
  return others.length ? '<p class="club-line"><a class="text-link" href="/#insights/clubs/' + club + '">Club ' + club + '</a>' + others.slice(0, 8).map((row) => teamLink(row.teamNumber, season) + (row.rank ? ' <small>#' + count(row.rank) + '</small>' : '')).map((text) => '<span>' + text + '</span>').join('') + (others.length > 8 ? '<small>+' + (others.length - 8) + '</small>' : '') + '</p>' : '';
}
// In the search: a club by its number or school, a region by its name.
function find(text, board, season) {
  if (!board || text.length < 2) return [];
  const word = text.replace(/^club\s+/, ''), club = isFtc(season) ? [] : [...clubs(board)].map(([number, list]) => ({number, name: nameOf(list), list}))
    .filter((row) => row.number === word || word.length > 3 && !/^\d+$/.test(word) && row.name.toLowerCase().includes(word))
    .sort((a, b) => (b.number === word) - (a.number === word) || (a.list[0].rank || Infinity) - (b.list[0].rank || Infinity)).slice(0, 2);
  const regions = new Set();
  if (text.length > 3) for (const row of board.values()) if (row.skill?.matches > 0) for (const name of [row.eventRegion || row.region, row.country]) if (name && name.toLowerCase().includes(text)) regions.add(name);
  return [...club.map((row) => ({href: '/#insights/clubs/' + row.number, label: '', name: 'Club ' + row.number, note: row.name === row.number ? row.list.length + ' teams' : row.name, kind: 'page'})),
    ...[...regions].sort((a, b) => a.toLowerCase().startsWith(text) === b.toLowerCase().startsWith(text) ? a.localeCompare(b) : a.toLowerCase().startsWith(text) ? -1 : 1).slice(0, 2).map((name) => ({href: '/#insights/regions/' + encodeURIComponent(name), label: '', name, note: 'Region', kind: 'page'}))];
}
return {tab, region, find, goingTo, teamLine, clubs, clubOf, totals, link, regionLink, nameOf};
})();
