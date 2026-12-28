// The Teams table with its views and quick filters, the facts beside each finished event, the lists
// on the front page, and search from anywhere. Requests, links and names come from app.js.
(() => {
const S = globalThis.solarStats, C = globalThis.solarScouting;
const {one, whole, signed, record, autoText} = C;
const count = (value) => Number(value || 0).toLocaleString('en-US');
const percentOf = (part, all) => all ? 100 * part / all : null;
const rounded = (value) => Number.isFinite(value) ? Math.round(value) + '%' : '—';

// ---- Teams ----
// [heading, what it means, value to sort by, how it reads, lower is better]. x is the team's season row.
const COLUMNS = {
  region: ['Region', '', (row) => row.eventRegion || row.region || '', (value) => '<span class="muted region-text"' + (value.length > 26 ? ' title="' + escape(value) + '"' : '') + '>' + escape(value || '—') + '</span>', true],
  record: ['Record', 'Wins, losses and ties in every rated match', (row) => row.skill?.matches ? row.skill.wins - row.skill.losses : null, (value, row) => record({wins: row.skill.wins, losses: row.skill.losses, ties: row.skill.draws})],
  score: ['Solar score', 'How often it would beat the season’s middle team with equal partners', (row) => row.score, one],
  rating: ['OpenSkill', 'Solar’s cautious strength estimate from match results', (row) => row.skill?.rating, one],
  scout: ['ScoutVision', 'From matches ScoutVision has analyzed. 50 is an average team.', (row) => row.scout, whole],
  winRate: ['Win %', '', (row) => percentOf(row.skill?.wins, row.skill?.matches), rounded],
  average: ['Avg', 'Average alliance score in qualifications', (row) => row.averagePoints, one],
  adds: ['Adds', 'Points it is likely to add to its alliance’s next score', (row, x) => x?.adds, one],
  gain: ['Change', 'How many more points it adds than four weeks ago. Only teams that played since', (row, x) => x?.gain, signed],
  recent: ['Last 10', 'Record in its last 10 matches', (row, x) => x && x.recentWins + x.recentLosses ? x.recentWins - x.recentLosses : null, (value, row, x) => x.recentWins + '–' + x.recentLosses],
  edge: ['Form', 'Wins in its last 10 matches above what Solar’s predictions expected', (row, x) => x?.recentEdge, signed],
  high: ['High', 'Highest alliance score', (row, x) => x?.high, whole], median: ['Median', 'Middle alliance score', (row, x) => x?.median, one],
  allowed: ['Allowed', 'Average opponent score', (row) => row.averageConceded, one, true],
  opr: ['OPR', 'Points the team adds to its alliance each match', (row) => row.opr, one], dpr: ['DPR', 'Points opponents score against the team. Lower is better', (row) => row.dpr, one, true],
  ccwm: ['CCWM', 'OPR minus DPR', (row) => row.ccwm, signed], spread: ['Spread', 'How far its scores usually land from the average. Lower is steadier', (row, x) => x?.spread, (value) => '±' + one(value), true],
  auto: ['Auto', 'Share of qualification autonomous periods won. Ties count half', (row, x) => x?.autoPoints, (value) => autoText(value, ui.season.value)],
  quals: ['Quals', 'Qualification record', (row, x) => x && x.qualWins + x.qualLosses ? x.qualWins - x.qualLosses : null, (value, row, x) => x.qualWins + '–' + x.qualLosses],
  playoffs: ['Playoffs', 'Playoff record', (row, x) => x && x.elimWins + x.elimLosses ? x.elimWins - x.elimLosses / 100 : null, (value, row, x) => x.elimWins + '–' + x.elimLosses],
  titles: ['Titles', 'Tournaments won', (row, x) => x?.titles, whole], events: ['Events', 'Events played', (row) => row.eventsPlayed, whole],
  streak: ['Streak', 'Matches won in a row right now', (row, x) => x?.streak, (value) => value ? String(value) : '—'], best: ['Best streak', 'Longest winning streak', (row, x) => x?.bestStreak, whole],
  top: ['Vs top 100', 'Record against the season’s top 100', (row, x) => x && x.topWins + x.topLosses ? x.topWins - x.topLosses / 100 : null, (value, row, x) => x.topWins + '–' + x.topLosses],
  close: ['Close', 'Record in matches decided by 10 points or fewer', (row, x) => x && x.closeWins + x.closeLosses ? x.closeWins - x.closeLosses / 100 : null, (value, row, x) => x.closeWins + '–' + x.closeLosses],
  luck: ['Vs expected', 'Wins above what Solar’s predictions expected', (row, x) => Number.isFinite(x?.expected) ? x.forecast - x.expected : null, signed],
  opponents: ['Schedule', 'Average OpenSkill rating of its opponents', (row, x) => x?.opponents, one],
  skills: ['Skills', 'Best driver run plus best autonomous run', (row) => row.combinedScore > 0 ? row.combinedScore : null, whole],
  driver: ['Driver', 'Best driver Skills run', (row) => row.driverScore > 0 ? row.driverScore : null, whole], coding: ['Autonomous', 'Best autonomous Skills run', (row) => row.programmingScore > 0 ? row.programmingScore : null, whole],
  awards: ['Awards', '', (row) => row.awardCount, whole],
};
const VIEWS = {
  overview: ['Overview', ['region', 'record', 'winRate', 'average', 'adds', 'edge', 'scout', 'rating', 'score']],
  scoring: ['Scoring', ['average', 'adds', 'gain', 'median', 'high', 'spread', 'allowed', 'opr', 'dpr', 'ccwm', 'auto', 'score']],
  results: ['Results', ['record', 'winRate', 'quals', 'playoffs', 'titles', 'recent', 'streak', 'best', 'close', 'top', 'luck', 'opponents', 'score']],
  skills: ['Skills', ['region', 'skills', 'driver', 'coding', 'awards', 'score']],
  all: ['Every number', ['region', ...Object.keys(COLUMNS).filter((key) => !['region', 'score', 'rating'].includes(key)), 'rating', 'score']],
};
const QUICK = {
  '': ['Every team', () => true], top: ['Top 100', (row) => row.rank > 0 && row.rank <= 100], champions: ['Tournament winners', (row, x) => x?.titles > 0],
  form: ['In form', (row, x) => x?.recentEdge >= 1.5], streak: ['On a winning streak', (row, x) => x?.streak >= 5], unbeaten: ['Won 80% or more', (row) => row.skill?.matches >= 10 && row.skill.wins / row.skill.matches >= .8],
  waiting: ['Not played yet', (row) => !row.skill?.matches],
  proven: ['10 or more matches', (row) => row.skill?.matches >= 10], both: ['Strong at Skills too', (row) => row.rank > 0 && row.rank <= 500 && row.componentRanks?.skills <= 500],
};
const choice = {view: 'overview', quick: '', sort: 'rank', down: false};
const reads = (key, row, x) => key === 'rank' ? row.rank > 0 ? row.rank : null : key === 'team' ? row.teamNumber : COLUMNS[key][2](row, x) ?? null;
function chooseTeams(rows, extras) {
  const keep = QUICK[choice.quick][1], x = (row) => extras?.get(row.teamNumber);
  const kept = rows.filter((row) => keep(row, x(row))).map((row) => [row, reads(choice.sort, row, x(row))]);
  const missing = (value) => value === null || value === '' || Number.isNaN(value);
  return kept.sort(([a, first], [b, second]) => {
    if (missing(first) || missing(second)) return missing(first) - missing(second) || (a.rank || 1e9) - (b.rank || 1e9);
    const order = typeof first === 'string' ? first.localeCompare(second, undefined, {numeric: true}) : first - second;
    return (choice.down ? -order : order) || (a.rank || 1e9) - (b.rank || 1e9);
  }).map(([row]) => row);
}
function teamTable(rows, extras, season) {
  const keys = shownKeys(), simple = choice.view === 'overview';
  // Phones keep the simple row: number, team, and the number the list is sorted by.
  const spoken = simple ? keys.includes(choice.sort) ? choice.sort : 'score' : null;
  const heading = (key, label, title, className) => '<th scope="col" class="' + className + '"' + (choice.sort === key ? ' aria-sort="' + (choice.down ? 'descending' : 'ascending') + '"' : '') +
    '><button type="button" class="sort-button" data-team-sort="' + key + '"' + (title ? ' title="' + escape(title) + '"' : '') + '>' + label + '</button></th>';
  const small = (key) => simple && key !== spoken ? ' hide-small' : '', side = (key) => key === 'region' ? '' : 'numeric';
  return '<div class="stat-table team-table' + (simple ? '' : ' all-columns') + '"><div class="table-wrap"><table><thead><tr>' + heading('rank', '#', 'Solar rank', 'rank') + heading('team', 'Team', '', 'team-cell') +
    keys.map((key) => { const [label, title] = COLUMNS[key]; return heading(key, label, title, side(key) + small(key)); }).join('') + '</tr></thead><tbody>' +
    rows.map((row) => {
      const x = extras?.get(row.teamNumber);
      return '<tr data-row-link><td class="rank">' + shown(row.rank) + '</td>' + teamCell(row) + keys.map((key) => {
        const value = reads(key, row, x);
        return '<td class="' + side(key) + small(key) + (choice.sort === key ? ' sorted' : '') + '">' + (value === null || value === undefined || Number.isNaN(value) ? '—' : COLUMNS[key][3](value, row, x)) + '</td>';
      }).join('') + '</tr>';
    }).join('') + '</tbody></table></div></div>';
}
// The whole list as rows for a file: teams in the chosen view, or every Skills result.
function listFile(view, rows, extras) {
  if (view === 'skills') return [['Rank', 'Team', 'Name', 'Organization', 'Region', 'Score', 'Driver', 'Autonomous', 'Event', 'Date'],
    ...rows.map((row) => [row.rank, row.teamNumber, row.teamName, row.organization, row.eventRegion || row.region || row.country, row.combinedScore, row.driverScore, row.programmingScore, row.eventSku, row.eventStartDate])];
  const keys = shownKeys();
  return [['Solar rank', 'Team', 'Name', 'Organization', ...keys.map((key) => COLUMNS[key][0])], ...rows.map((row) => {
    const x = extras?.get(row.teamNumber);
    return [row.rank > 0 ? row.rank : '', row.teamNumber, row.teamName, row.organization, ...keys.map((key) => {
      const value = reads(key, row, x);
      return value === null || value === undefined || Number.isNaN(value) ? '' : String(COLUMNS[key][3](value, row, x)).replace(/<[^>]*>/g, '').replace(/^—$/, '');
    })];
  })];
}
function sortTeams(key) {
  const low = key === 'rank' || key === 'team' || key === 'region' || COLUMNS[key]?.[4];
  choice.down = choice.sort === key ? !choice.down : !low;
  choice.sort = key;
}
// ScoutVision has only watched VEX matches, and only VEX posts Autonomous Points.
// FTC has no Skills either.
const shownKeys = () => VIEWS[choice.view][1].filter((key) => isVex(ui.season.value) || !['scout', 'auto', ...(isFtc(ui.season.value) ? ['skills', 'driver', 'coding'] : [])].includes(key));
const options = (entries, chosen) => entries.map(([key, [name]]) => '<option value="' + key + '"' + (key === chosen ? ' selected' : '') + '>' + escape(name) + '</option>').join('');

// ---- Events ----
const eventFilter = {level: ''};
const levels = (season) => isFtc(season) ? ['Championship', 'Qualifier', 'League', 'Scrimmage'] : ['Signature', 'Championship', 'Tournament', 'League', 'Worlds', 'Scrimmage', 'Skills only'];
// An FTC event says what it is; a VEX event only in its name.
const levelOf = (event) => !isFtc(event.seasonId) ? S.eventLevel(event.name) : /^league/i.test(event.kind || '') ? 'League' : /world/i.test(event.kind || '') ? 'Worlds' : /championship|premier/i.test(event.kind || '') ? 'Championship' : /qualifier/i.test(event.kind || '') ? 'Qualifier' : /scrimmage|season/i.test(event.kind || '') ? 'Scrimmage' : S.eventLevel(event.name);
// The grade of an event for one grade only, when its name does not say it.
const gradeNote = (event) => !event.grades || /\b[HM]S\b|high|middle/i.test(event.name) || /middle/i.test(event.grades) === /high/i.test(event.grades) ? '' : /middle/i.test(event.grades) ? 'Middle School' : 'High School';
const regionOf = (event) => event.location?.region || event.location?.country || '';
function keepEvent(event, {grade, region}) {
  // An RECF event says its grades and kind itself; a VEX event only in its name.
  const own = !event.grades ? S.eventGrade(event.name) : /middle/i.test(event.grades) === /high/i.test(event.grades) ? 'Blended' : /middle/i.test(event.grades) ? 'Middle School' : 'High School';
  const level = /^solo/i.test(event.kind || '') ? 'Skills only' : /^league/i.test(event.kind || '') ? 'League' : levelOf(event);
  return (!eventFilter.level || level === eventFilter.level) && (!region || regionOf(event) === region) && (grade === 'All' || own === 'Blended' || own === grade);
}
// Teams, scores and champions of an event that has been played.
function eventFacts(sku, facts, season) {
  const row = facts?.get(sku);
  if (!row) return '';
  const champions = row.champions ? row.champions.split(' ') : [];
  return '<span>' + row.teams + ' teams · average ' + whole(row.average) + ' · high ' + whole(row.high) + '</span>' + (champions.length ? '<small>Won by ' + champions.map((team) => teamLink(team, season)).join(' ') + '</small>' : '');
}

// The events worth watching next: Worlds, signature events and championships, soonest first. Each week
// further away counts a little less, so the list keeps itself up to date.
function biggest(events, most = 6, weeks = 6) {
  const now = Date.now(), week = 7 * 864e5;
  // A national, state or province championship counts for more than a private league's own final.
  const value = (event) => (({Worlds: 12, Signature: 6})[levelOf(event)] ?? (/national|state|provinc|region/i.test(event.name) ? 4 : 1.5)) - Math.max(0, (Date.parse(event.start) - now) / week);
  return events.filter((event) => ['Worlds', 'Signature', 'Championship'].includes(levelOf(event)) && Date.parse(event.end || event.start) + 864e5 > now && Date.parse(event.start) < now + weeks * week && !/cancell?ed/i.test(event.name))
    .sort((a, b) => value(b) - value(a) || Date.parse(a.start) - Date.parse(b.start)).slice(0, most).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}
function daysAway(event) {
  const today = new Date(), midnight = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const day = (value) => { const date = new Date(value); return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()); };
  const left = Math.round((day(event.start) - midnight) / 864e5);
  return left > 1 ? 'In ' + left + ' days' : left === 1 ? 'Tomorrow' : day(event.end || event.start) >= midnight ? 'On now' : 'Finished';
}
// The same for the page: an event that is on says what its agenda has happening.
// A league meets now and then over weeks or months, so being under way does not mean it is being played today.
const isLeague = (event) => Date.parse(event.end) - Date.parse(event.start) > 7 * 864e5;
// A team's events that are on now or still to come, soonest first, with leagues under way last; null when they could not load. The list
// of coming events leaves out the ones already under way, which are with the team's results.
const running = (event) => isLeague(event) && daysAway(event) === 'On now';
async function nextEvents(season, number) {
  const [coming, all] = await Promise.all([recentApi('team', {seasonId: season, number, upcoming: 1}, 30), recentApi('team', {seasonId: season, number}, 10)].map((asked) => asked.then((data) => data.events || [], () => null)));
  if (!coming && !all) return null;
  const now = (all || []).filter((event) => event.start && daysAway(event) === 'On now');
  return [...new Map([...now, ...(coming || [])].map((event) => [event.sku, event])).values()].filter((event) => Date.parse(event.end || event.start) + 864e5 > Date.now()).sort((a, b) => running(a) - running(b) || Date.parse(a.start) - Date.parse(b.start));
}
const whenSaid = (event) => { const left = daysAway(event); return left === 'On now' ? solarAgenda.mark(event) : escape(left); };
function bigEvents(events) {
  return '<ul class="big-events">' + events.map((event) => {
    const start = new Date(event.start), part = (options) => escape(start.toLocaleDateString(undefined, {...options, timeZone: 'UTC'}));
    return '<li data-row-link><span class="event-day"><small>' + part({month: 'short'}) + '</small><b>' + part({day: 'numeric'}) + '</b></span><span>' + eventLink(event.sku, event.name, event.seasonId) +
      '<small>' + escape([levelOf(event), gradeNote(event), locationText({city: event.location?.city, region: event.location?.region || event.location?.country})].filter(Boolean).join(' · ')) + '</small></span><span class="big-when"><b>' + whenSaid(event) + '</b><small data-field-of="' + escape(event.sku) + '"></small></span></li>';
  }).join('') + '</ul>';
}
// Who is registered for each of them, one event at a time.
async function fillBigEvents(root, season) {
  const board = await C.seasonBoard(season);
  for (const slot of root.querySelectorAll('[data-field-of]')) {
    if (!slot.isConnected) return;
    const roster = await recentApi('event', {sku: slot.dataset.fieldOf, roster: 1}, 30).catch(() => null);
    if (!Array.isArray(roster) || !roster.length) continue;
    const top = roster.filter((team) => board?.get(team.number)?.rank <= 100).length;
    slot.textContent = roster.length + (roster.length === 1 ? ' team' : ' teams') + (top ? ' · ' + top + ' of the top 100' : '');
    slot.classList.add('event-section-enter');
  }
}

// ---- Front page ----
// The teams and events marked with a star: how each team is doing, and when it plays next.
async function following(root, season) {
  const {teams: starred, events} = globalThis.solarProfile?.favorites || {teams: [], events: []}, own = globalThis.solarProfile?.team || '';
  const key = [season, own, ...starred, ...events.map((event) => event.sku)].join();
  if (root.dataset.shown === key) return;
  root.dataset.shown = key;
  if (!own && !starred.length && !events.length) { root.replaceChildren(); return; }
  const [board, extras, calendar] = await Promise.all([C.seasonBoard(season), C.seasonTeams(season), recentApi('events', {seasonId: season}, 10).catch(() => [])]);
  if (root.dataset.shown !== key) return;
  // Your own team comes first, when it plays in the league on show.
  const teams = board?.has(own) ? [own, ...starred.filter((number) => number !== own)] : starred;
  if (!teams.length && !events.length) { root.replaceChildren(); return; }
  const byCode = new Map(calendar.map((event) => [event.sku, event])), now = Date.now(), I = globalThis.solarInsights;
  const when = (event) => { const start = Date.parse(event.start), end = Date.parse(event.end || event.start) + 864e5; return now < start ? escape(I.day(event.start)) : now < end ? solarAgenda.mark({seasonId: season, ...event}) : 'Finished'; };
  const star = (attributes, name) => '<button type="button" class="favorite-button small" ' + attributes + ' aria-label="Stop following ' + escape(name) + '">★</button>';
  root.innerHTML = '<section class="following event-section-enter' + (starred.length || events.length ? '' : ' plain') + '"><header><h2>Following</h2>' + (own ? '<a class="text-link" href="/#account">My team</a>' : '') + '</header><ul>' + teams.map((number) => {
    const row = board?.get(number), x = extras?.get(number);
    return '<li>' + (number === own && !starred.includes(own) ? '<i></i>' : star('data-favorite-team="' + escape(number) + '"', number)) + '<span>' + teamLink(number, season) + '<small>' + escape(row?.teamName || '') + '</small></span><span class="follow-facts">' + (row?.rank ? '<b>#' + count(row.rank) + '</b>' : 'No results yet') +
      (x && x.recentWins + x.recentLosses ? ' ' + x.recentWins + '–' + x.recentLosses + ' lately' : '') + '</span><small class="follow-next" data-next="' + escape(number) + '"></small></li>';
  }).join('') + events.map((saved) => {
    const event = byCode.get(saved.sku) || saved;
    return '<li>' + star('data-favorite-event="' + escape(saved.sku) + '" data-name="' + escape(saved.name) + '"', saved.name) + '<span>' + eventLink(saved.sku, event.name, season) + '</span><span class="follow-facts">' + (event.start ? '<b>' + when(event) + '</b>' : '') + '</span><small class="follow-next">' + escape(locationText(event.location)) + '</small></li>';
  }).join('') + '</ul></section>';
  // One team at a time, so a long list never floods the data service.
  for (const number of teams.slice(0, 12)) {
    const slot = root.querySelector('[data-next="' + CSS.escape(number) + '"]');
    const events = await nextEvents(season, number);
    if (root.dataset.shown !== key || !slot?.isConnected) return;
    const next = events?.[0];
    slot.innerHTML = next ? (running(next) ? 'Until ' + escape(I.day(next.end)) + ': ' : daysAway(next) === 'On now' ? solarAgenda.mark(next) + ': ' : 'Next, ' + escape(I.day(next.start)) + ': ') + eventLink(next.sku, next.name, season) : events ? 'No event planned yet' : '';
  }
}
const homeLists = {season: '', html: ''};
async function home(root, season) {
  if (!season) return;
  const kept = homeLists.season === season && root.childElementCount;
  if (!kept) root.innerHTML = '<div id="following"></div>';
  following(root.querySelector('#following'), season);
  if (kept) { speak(null); if (live.season && !live.now) showFacts(root.querySelector('.home-facts'), live.season.facts); return; }
  homeLists.season = season;
  const lists = root.appendChild(document.createElement('div'));
  lists.innerHTML = '<div class="home-lists">' + ('<section>' + skeletonTable(['', ''], 5) + '</section>').repeat(3) + '</div>';
  const [trends, board, teams, calendar] = await Promise.all([C.seasonFile('trends', season), C.seasonBoard(season), C.seasonTeams(season), recentApi('events', {seasonId: season}, 10).catch(() => [])]);
  if (homeLists.season !== season) return;
  const now = Date.now(), week = 7 * 864e5, I = globalThis.solarInsights;
  const soon = calendar.filter((event) => Date.parse(event.end || event.start) >= now - 864e5 && Date.parse(event.start) <= now + 3 * week && !/cancell?ed/i.test(event.name));
  // The biggest events of the next three weeks first in kind, then by date.
  const weight = (event) => ({Worlds: 0, Signature: 1, Championship: 2})[levelOf(event)] ?? 3;
  // The high school and middle school halves of one event take one line.
  const spot = (event) => [event.start, event.location?.city, weight(event)].join('|'), halves = new Map();
  for (const event of soon) if (weight(event) < 3 && (!halves.has(spot(event)) || S.eventGrade(event.name) !== 'Middle School' && S.eventGrade(halves.get(spot(event)).name) === 'Middle School')) halves.set(spot(event), event);
  const coming = soon.filter((event) => weight(event) > 2 || halves.get(spot(event)) === event).sort((a, b) => weight(a) - weight(b) || Date.parse(a.start) - Date.parse(b.start)).slice(0, 6).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const best = [...(board?.values() || [])].filter((row) => row.rank > 0).sort((a, b) => a.rank - b.rank).slice(0, 6);
  const through = Date.parse(trends?.through) || now;
  const form = [...(teams || [])].map(([number, row]) => ({number, name: board?.get(number)?.teamName, rank: board?.get(number)?.rank ?? Infinity, ...row}))
    .filter((row) => Number.isFinite(row.recentEdge) && row.rank <= 1500 && through - Date.parse(row.last) < 4 * week).sort((a, b) => b.recentEdge - a.recentEdge || a.rank - b.rank).slice(0, 6);
  const section = (title, body, link, name) => body ? '<section><h2>' + title + '</h2>' + body + '<a class="more-link" href="' + link + '">' + name + '</a></section>' : '';
  const t = trends?.totals;
  const totals = t ? {say: '', facts: [[t.matches, 'matches'], [t.events, 'events'], [t.teams, 'teams'], [t.average, 'average score', 1], [Math.max(...(trends.records.high[0]?.score || [0])), 'highest score']]} : null;
  lists.innerHTML = (t ? '<p class="home-facts"></p>' : '') + '<div class="live-now"></div><div class="home-lists event-section-enter">' +
    section('Coming up', coming.length ? '<ol class="team-list events">' + coming.map((event) => '<li data-coming="' + escape(event.sku) + '"><span>' + eventLink(event.sku, event.name, season) + '</span><small>' + escape([S.eventLevel(event.name) === 'Tournament' ? '' : S.eventLevel(event.name), gradeNote(event), locationText({city: event.location?.city, region: event.location?.region || event.location?.country})].filter(Boolean).join(' · ')) + '</small><b>' + (Date.parse(event.start) < now && Date.parse(event.end || event.start) + 864e5 / 2 > now ? solarAgenda.mark(event) : I.day(event.start)) + '</b></li>').join('') + '</ol>' : '', '/#events', 'All events') +
    section('Top teams', best.length ? I.teamList(best.map((row) => ({number: row.teamNumber, row})), season, ({row}) => one(row.score), ({row}) => escape(row.teamName || '')) : '', '/#teams', 'All teams') +
    section('Beating the predictions', form.length ? I.teamList(form, season, (row) => row.recentWins + '–' + row.recentLosses, (row) => escape(row.name || '')) : '', '/#insights', 'Season trends') + '</div>';
  Object.assign(live, {board, teams, season: totals, calendar: new Map(calendar.map((event) => [event.sku, event]))});
  if (totals) showFacts(lists.querySelector('.home-facts'), totals.facts);
  globalThis.solarLive.open(lists.querySelector('.live-now'), season, calendar);
}

// ---- The front page follows the pointer ----
// The headline and the numbers under it become about whatever team, event or number is pointed at,
// tapped or reached with the keyboard, and go back to the season a moment after.
const live = {board: null, teams: null, season: null, calendar: null, now: '', timer: 0};
const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
// Numbers run up from [from] to where they belong in under a second, quickest at the start.
function runUp(node, to, digits = 0, from = 0, ms = 850) {
  const write = (value) => { node.textContent = value.toLocaleString('en-US', {minimumFractionDigits: digits, maximumFractionDigits: digits}); };
  const id = node.dataset.run = String(Math.random()), start = performance.now();
  if (calm() || document.hidden) return write(to);
  write(from);
  const step = (now) => {
    if (node.dataset.run !== id || !node.isConnected) return;
    const part = Math.min(1, Math.max(0, now - start) / ms);
    write(part < 1 ? from + (to - from) * (1 - (1 - part) ** 4) : to);
    if (part < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
// [value, what it is, digits after the point] or [text, what it is].
function showFacts(root, facts, ms) {
  if (!root) return;
  root.innerHTML = facts.map(([value, name, digits = 0]) => '<span>' + (typeof value === 'number' ? '<b data-to="' + value + '" data-digits="' + digits + '">' + value.toLocaleString('en-US', {minimumFractionDigits: digits, maximumFractionDigits: digits}) + '</b>' : '<b>' + escape(value) + '</b>') + ' ' + escape(name) + '</span>').join('');
  // Each number keeps its full width while it runs, so nothing beside it moves.
  const nodes = [...root.querySelectorAll('[data-to]')], widths = nodes.map((node) => Math.ceil(node.getBoundingClientRect().width));
  for (const [at, node] of nodes.entries()) {
    node.style.minWidth = widths[at] + 'px';
    runUp(node, Number(node.dataset.to), Number(node.dataset.digits), 0, ms);
  }
}
const teamFacts = (number, row, extra) => ({say: [number, row?.teamName].filter(Boolean).join(' '), facts: [
  row?.rank > 0 && ['#' + count(row.rank), 'in the season'], Number.isFinite(row?.score) && [row.score, 'Solar score', 1], row?.skill?.matches && [record({wins: row.skill.wins, losses: row.skill.losses, ties: row.skill.draws}), 'record'],
  Number.isFinite(row?.averagePoints) && [row.averagePoints, 'average score', 1], Number.isFinite(extra?.high) && [extra.high, 'highest score']].filter(Boolean)});
function eventFactsLive(event) {
  const place = locationText({city: event.location?.city, region: event.location?.region || event.location?.country}), days = Math.ceil((Date.parse(event.start) - Date.now()) / 864e5);
  return {say: shortEvent(event.name), facts: [days > 1 ? [days, 'days away'] : [Date.parse(event.end || event.start) + 864e5 < Date.now() ? 'Finished' : days === 1 ? 'Tomorrow' : solarAgenda.said(event), ''],
    [dateRange(event), ''], place && [place, '']].filter(Boolean)};
}
const PLACES = {'/#skills': 'See the World Skills rankings', '/#teams': 'Rank every team', '/#insights': 'See how the season is going', '/#events': 'Browse every event', '/#map': 'Find events near you', '/#watch': 'Watch any match', '/vision-ui/': 'Vision UI for your robot', '/scoutvision/': 'Scout from match video', '/app/': 'Solar on your phone'};
// What a link on the front page is about: null when it is nothing to talk about.
function about(link) {
  const url = new URL(link.href, location.href), team = /^\/team\/([^/]+)/.exec(url.pathname)?.[1], event = /^\/event\/([^/]+)/.exec(url.pathname)?.[1];
  if (team) { const number = decodeURIComponent(team), found = teamFacts(number, live.board?.get(number), live.teams?.get(number)); return {key: number, ...found}; }
  if (event) { const found = live.calendar?.get(decodeURIComponent(event)); return found ? {key: event, ...eventFactsLive(found)} : null; }
  const say = PLACES[url.pathname === '/' ? '/' + url.hash : url.pathname];
  return say ? {key: say, say} : null;
}
function speak(next) {
  const say = document.getElementById('homeSay'), key = next?.key || '';
  if (!say || live.now === key) return;
  const facts = document.querySelector('.home-facts'), had = live.facts;
  live.now = key; live.facts = Boolean(next?.facts?.length);
  say.textContent = next?.say || 'Find a team or event';
  if (!calm()) say.animate([{opacity: 0, transform: 'translateY(.28em)', filter: 'blur(5px)'}, {opacity: 1, transform: 'none', filter: 'none'}], {duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)'});
  if (!facts || !live.season || !live.facts && !had) return;
  facts.style.minHeight = live.facts ? Math.max(facts.offsetHeight, parseFloat(facts.style.minHeight) || 0) + 'px' : '';
  showFacts(facts, live.facts ? next.facts : live.season.facts, 420);
}
function follow(event) {
  if (!document.body.classList.contains('home-view')) return;
  const link = event.target.closest?.('.home a, .home li, .top-nav a, .platforms-menu a'), found = link && about(link.matches('a') ? link : link.querySelector('a[href^="/team/"],a[href^="/event/"]') || {href: ''});
  clearTimeout(live.timer);
  // Sweeping across the page says nothing until the pointer rests for a moment.
  if (found) live.timer = setTimeout(() => speak(found), event.type === 'focusin' ? 0 : 60);
  else if (live.now) live.timer = setTimeout(() => speak(null), 450);
}
addEventListener('pointerover', (event) => { if (event.pointerType !== 'touch') follow(event); }, {passive: true});
addEventListener('pointerdown', follow, {passive: true});
addEventListener('focusin', (event) => { if (event.target.matches?.(':focus-visible')) follow(event); });
document.documentElement.addEventListener('pointerleave', () => { clearTimeout(live.timer); if (live.now) live.timer = setTimeout(() => speak(null), 450); });


// ---- Search from anywhere ----
// Pages worth reaching by name.
const PAGES = [['World Skills rankings', '/#skills'], ['Team rankings', '/#teams'], ['Season insights', '/#insights'], ['Scoring trends', '/#insights/scoring'], ['Event statistics', '/#insights/events'], ['Skills calculator', '/#tools/skills'],
  ['Playoff statistics', '/#insights/playoffs'], ['Clubs', '/#insights/clubs'], ['Regions', '/#insights/regions'], ['When regions meet', '/#insights/regions'], ['Season records', '/#insights/records'], ['Biggest upsets', '/#insights/records'], ['Awards', '/#insights/awards'], ['Compare teams', '/#insights/compare'], ['Match predictor', '/#insights/predict'], ['Events', '/#events'], ['Event map', '/#map'],
  ['Match calculator', '/#tools/score'], ['Solo calculator', '/#tools/skills'], ['Advancement points', '/#tools/advance'], ['Match timer', '/#tools/timer'], ['Interview practice', '/#tools/interview'], ['Engineering notebook check', '/#tools/judging'], ['Awards and portfolio check', '/#tools/judging'], ['Watch several events at once', '/#watch/wall'], ['What the numbers mean: OPR, DPR, CCWM', '/#tools/numbers'], ['Good scores for a team', '/#tools/numbers'], ['Gear ratios', '/#tools/gears'], ['Batteries', '/#tools/batteries'], ['Port map', '/#tools/ports'], ['Call winners at a live event', '/#tools/calls/'], ['Quick score', '/#tools/count'], ['Week by week', '/#insights/weeks'], ['Coming week: who is playing', '/#insights/weeks/next'], ['Points and times', '/#tools/points'], ['Who wins?', '/#tools/calls'], ['Practice alliance selection', '/#tools/draft'], ['Head to head', '/#tools/grid'], ['Win chain', '/#tools/chain'], ['Download data', '/#tools/data'], ['The race: ranks week by week', '/#insights/weeks/race'], ['Match plans and field drawings', '/#tools/board'], ['Strategy board', '/#tools/board'], ['Championship odds by region', '/#insights/awards'], ['Checklists for the pit', '/#tools/checklist'], ['Practice log', '/#tools/practice'], ['Cycle timer', '/#tools/cycles'], ['Run planner', '/#tools/run'], ['Skills run planner', '/#tools/run'], ['Autonomous path planner', '/#tools/path'], ['Team list', '/#tools/teams'], ['Scrimmage schedule maker', '/#tools/scrimmage'], ['Team finder: teams that fit your rules', '/#tools/find'], ['Match finder', '/#tools/matches'], ['Best alliance pairs', '/#tools/pairs'], ['Your own team ranking', '/#tools/ranking'], ['Event finder', '/#tools/events'], ['Compare events', '/#tools/versus'], ['Season to season: who rose and fell', '/#tools/seasons'], ['Scouting notebook', '/#tools/notebook'], ['Watch matches', '/#watch']];
// A page only one league has.
const ownPage = (name, season) => isFtc(season) ? !/skills|clubs|solo/i.test(name) : isRecf(season) ? !/^(skills calculator|advancement)/i.test(name) : !/^(solo|advancement)/i.test(name);
async function find(query, season, {teams: mostTeams = 6, events: mostEvents = 5} = {}) {
  const text = query.trim().toLowerCase().replace(/^club (?=\S*\d)/, '');
  const [board, high, middle, calendar, others] = await Promise.all([C.seasonBoard(season), ...['High School', 'Middle School'].map((gradeLevel) => recentApi('skills', {seasonId: season, gradeLevel}, 10).catch(() => [])), recentApi('events', {seasonId: season}, 10).catch(() => null), C.signedUp(season)]);
  const teams = new Map([...others, ...[...high, ...middle].map((row) => [row.teamNumber, row])]);
  for (const [number, row] of board || []) teams.set(number, row);
  const place = (row) => { const number = row.teamNumber.toLowerCase(), name = (row.teamName || '').toLowerCase(); return number === text ? 0 : number.startsWith(text) ? 1 : name === text ? 2 : name.startsWith(text) ? 3 : 4; };
  const found = [...teams.values()].filter((row) => [row.teamNumber, row.teamName, row.organization].join(' ').toLowerCase().includes(text))
    .sort((a, b) => place(a) - place(b) || (board?.get(a.teamNumber)?.rank || 1e9) - (board?.get(b.teamNumber)?.rank || 1e9)).slice(0, mostTeams)
    .map((row) => ({href: teamPath(row.teamNumber, season), label: row.teamNumber, name: row.teamName || row.organization || '', note: others.has(row.teamNumber) ? 'No matches yet' : '', kind: 'team'}));
  const places = globalThis.solarClubs?.find(text, board, season) || [], club = places.some((row) => row.href === '/#insights/clubs/' + text);
  if (/^[a-z0-9]{1,12}$/.test(text) && /\d/.test(text) && !teams.has(text.toUpperCase()) && !club) found.push({href: teamPath(text.toUpperCase(), season), label: text.toUpperCase(), name: 'Look up this team number', kind: 'team'});
  // Nothing by that name: the closest teams, in case of a slip.
  if (!found.some((team) => teams.has(team.label))) found.unshift(...(globalThis.solarAsk?.nearTeams(text, board) || []).map((number) => ({href: teamPath(number, season), label: number, name: board.get(number)?.teamName || '', note: 'Did you mean this?', kind: 'team'})));
  // Every word counts, in any order: "utah signature" finds a signature event in Utah. Upcoming and recent ones first.
  const words = text.split(/\s+/), now = Date.now();
  const events = (calendar || []).filter((event) => { const own = [event.name, event.sku, locationText(event.location)].join(' ').toLowerCase(); return words.every((word) => own.includes(word)); })
    .sort((a, b) => Math.abs(Date.parse(a.start) - now) - Math.abs(Date.parse(b.start) - now)).slice(0, mostEvents)
    .map((event) => ({href: '/event/' + encodeURIComponent(event.sku), label: '', name: shortEvent(event.name), note: dateRange(event), kind: 'event'}));
  if (/^(?:(re|ve)-[a-z0-9-]+|ach\d{8,10}|ftc20\d\d[a-z0-9-]+)$/.test(text) && !events.length) events.push({href: '/event/' + encodeURIComponent(text.toUpperCase()), label: '', name: text.toUpperCase(), kind: 'event'});
  const pages = PAGES.filter(([name]) => text.length > 2 && ownPage(name, season) && name.toLowerCase().includes(text)).slice(0, 3).map(([name, href]) => ({href, label: '', name, kind: 'page'}));
  return {items: club ? [...places, ...found, ...events, ...pages] : [...found, ...places, ...events, ...pages], failed: !calendar && !board};
}
const resultList = (items) => items.map(({href, label, name, note, kind}) => '<a href="' + escape(href) + '"' + (label ? ' data-title="' + escape(label) + '"' : kind === 'event' ? ' data-title="' + escape(name) + '"' : '') + '><strong>' + escape(label) + '</strong><span>' + escape(name) + '</span><small>' + escape(note || kind) + '</small></a>').join('');

globalThis.solarLists = {gradeNote, nextEvents, whenSaid, choice, VIEWS, QUICK, COLUMNS, chooseTeams, teamTable, sortTeams, options, eventFilter, levels, levelOf, regionOf, keepEvent, eventFacts, home, following, listFile, find, resultList, biggest, bigEvents, fillBigEvents, daysAway};
})();
