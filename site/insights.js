// Insights: what the whole season says. Every tab is drawn from three things: the season's trends
// file (built from every scored match), the rankings, and the official Skills list. Numbers come
// from stats.js, plots from plots.js, links and requests from app.js.
(() => {
const S = globalThis.solarStats, P = S.plots, C = globalThis.solarScouting;
const {one, whole, share, signed, tile, block, record} = C;
const count = (value) => Number(value || 0).toLocaleString('en-US');
const day = S.shortDay;
const roundNames = {qualification: 'Qualifications', round32: 'Round of 32', round16: 'Round of 16', quarterfinals: 'Quarterfinals', semifinals: 'Semifinals', finals: 'Finals'};
const none = (text) => '<p class="status">' + text + '</p>';

const tabs = [['overview', 'Overview'], ['weeks', 'Weeks'], ['scoring', 'Scoring'], ['events', 'Events'], ['playoffs', 'Playoffs'], ['skills', 'Skills'], ['awards', 'Awards'], ['clubs', 'Clubs'], ['regions', 'Regions'],
  ['records', 'Records'], ['explore', 'Explore'], ['compare', 'Compare teams'], ['predict', 'Match predictor']];

// ---- Shared pieces ----
// One line of a season record: what it was, who did it, and where.
function recordLine(entry, season, value, note = '') {
  const [red, blue] = entry.score, redWon = red > blue, blueWon = blue > red;
  const side = (teams, color, lost) => '<span class="' + color + (lost ? ' lost' : '') + '">' + teams.map((team) => teamLink(team, season)).join(' ') + '</span>';
  return '<li><b class="record-value">' + value + '</b><div><span class="record-sides">' + side(entry.red, 'red', blueWon) + '<b>' + red + '–' + blue + '</b>' + side(entry.blue, 'blue', redWon) + '</span>' +
    '<small>' + eventLink(entry.sku, entry.event, season) + ' · ' + escape(shortMatch({name: entry.match})) + ' · ' + day(entry.at) + (note ? ' · ' + note : '') + '</small></div></li>';
}
const recordList = (rows, season, value, note, shownRows = 5) => {
  const lines = rows.map((entry) => recordLine(entry, season, value(entry), note?.(entry)));
  return '<ol class="record-list">' + lines.slice(0, shownRows).join('') + '</ol>' + (lines.length > shownRows ?
    '<details class="record-more"><summary>Show ' + (lines.length - shownRows) + ' more</summary><ol class="record-list">' + lines.slice(shownRows).join('') + '</ol></details>' : '');
};
const teamList = (rows, season, value, note) => '<ol class="team-list">' + rows.map((row) => '<li>' + teamLink(row.number, season) +
  '<small>' + (note ? note(row) : escape(row.name || '')) + '</small><b>' + value(row) + '</b></li>').join('') + '</ol>';
// The chance the side that won had beforehand, for an upset.
const chanceOf = (entry) => percent(Math.min(entry.redChance, 1 - entry.redChance));

// Events with their season numbers next to their dates and places.
function eventRows(trends, calendar) {
  const byCode = new Map((calendar || []).map((event) => [event.sku, event]));
  return [...C.seasonEvents(trends)].map(([sku, stats]) => {
    const event = byCode.get(sku);
    const name = event?.name || sku;
    return {sku, name, event, level: S.eventLevel(name), grade: S.eventGrade(name), region: event?.location?.region || event?.location?.country || '', country: event?.location?.country || '',
      start: Date.parse(event?.start) || 0, ended: Date.parse(event?.end || event?.start) || 0, ...stats, champions: stats.champions ? stats.champions.split(' ') : []};
  });
}

// ---- Overview ----
function overview({trends, board, teams, calendar, season}) {
  const {totals: t, spread, weeks, records} = trends;
  const list = [...(teams || [])].map(([number, row]) => ({number, name: board?.get(number)?.teamName, rank: board?.get(number)?.rank ?? Infinity, ...row}));
  const recent = Date.parse(trends.through) - 21 * 864e5, over = Date.now() - Date.parse(trends.through) > 60 * 864e5;
  const hot = list.filter((row) => Number.isFinite(row.recentEdge) && row.rank <= 1500 && Date.parse(row.last) >= recent).sort((a, b) => b.recentEdge - a.recentEdge || a.rank - b.rank).slice(0, 8);
  const better = list.filter((row) => row.gain > 0 && row.qualWins + row.qualLosses + row.elimWins + row.elimLosses >= 15 && Date.parse(row.last) >= recent).sort((a, b) => b.gain - a.gain || a.rank - b.rank).slice(0, 8);
  const streaks = list.filter((row) => row.streak >= 5 && Date.parse(row.last) >= recent).sort((a, b) => b.streak - a.streak || a.rank - b.rank).slice(0, 8);
  const top = [...(board?.values() || [])].filter((row) => row.rank > 0).sort((a, b) => a.rank - b.rank).slice(0, 8);
  const winners = eventRows(trends, calendar).filter((row) => row.champions.length).sort((a, b) => over ? b.strength - a.strength : b.ended - a.ended || b.strength - a.strength).slice(0, 8);
  const strongest = eventRows(trends, calendar).filter((row) => row.teams >= 16 && row.level !== 'Scrimmage' && Number.isFinite(row.strength)).sort((a, b) => b.strength - a.strength).slice(0, 8);
  const upsets = records.upsets.filter((entry) => Date.parse(entry.at) >= recent).slice(0, 5);
  return '<div class="stats stat-tiles">' + tile('Matches', count(t.matches)) + tile('Events', count(t.events)) + tile('Teams that played', count(t.teams)) +
    tile('Average score', one(t.average), 'Average alliance score, every match') + tile('Typical winning score', whole(t.winningMedian), 'Median') + tile('Typical losing score', whole(t.losingMedian), 'Median') + tile('Highest score', whole(records.high[0]?.high ?? Math.max(...(records.high[0]?.score || [0])))) +
    tile('Usual margin', whole(t.marginMedian), 'Half of all matches were closer than this') + tile('Close matches', share(t.close, t.matches), 'Decided by 10 points or fewer') +
    tile('Won by 100 or more', share(t.blowouts, t.matches)) + tile('Red won', share(t.red, t.matches), 'In playoffs the higher seed is red') +
    tile('Favorite won', share(t.favorites, t.forecast), 'How often the favorite in Solar’s predictions won') + '</div>' +
    block('Scoring through the season', '', weekly(weeks)) +
    '<div class="insight-columns">' +
      block('Top teams', '', teamList(top.map((row) => ({number: row.teamNumber, name: row.teamName, row})), season, (entry) => one(entry.row.score), (entry) => escape(entry.name || '') + ' · ' + record({wins: entry.row.skill?.wins, losses: entry.row.skill?.losses, ties: entry.row.skill?.draws})) +
        '<a class="more-link" href="/#teams">All team rankings</a>') +
      (hot.length ? block(over ? 'Strongest finish' : 'Hot right now', '', teamList(hot, season, (row) => signed(row.recentEdge), (row) => row.recentWins + '–' + row.recentLosses + (over ? ' at the end' : ' lately') + (Number.isFinite(row.rank) ? ' · #' + count(row.rank) : ''))) : '') +
      (streaks.length ? block(over ? 'Finished on a streak' : 'Winning streaks', '', teamList(streaks, season, (row) => String(row.streak), (row) => escape(row.name || '') + (Number.isFinite(row.rank) ? ' · #' + count(row.rank) : ''))) : '') +
    '</div><div class="insight-columns">' +
      (better.length ? block('Most improved', 'Points added, last four weeks', teamList(better, season, (row) => signed(row.gain), (row) => escape(row.name || '') + ' · now adds ' + one(row.adds))) : '') +
      block(over ? 'Biggest titles' : 'Latest champions', '', '<ol class="team-list events">' + winners.map((row) => '<li><span>' + row.champions.map((team) => teamLink(team, season)).join(' ') + '</span><small>' + eventLink(row.sku, row.name, season) + '</small><b>' + day(row.ended) + '</b></li>').join('') + '</ol>') +
      block('Toughest events', 'Average Solar score', '<ol class="team-list events">' + strongest.map((row) => '<li><span>' + eventLink(row.sku, row.name, season) + '</span><small>' + row.teams + ' teams · ' + row.top100 + ' from the top 100</small><b>' + one(row.strength) + '</b></li>').join('') + '</ol><a class="more-link" href="/#insights/events">Every event</a>') +
    '</div>' +
    (upsets.length ? block(over ? 'Upsets at the end' : 'Recent upsets', '', recordList(upsets, season, (entry) => chanceOf(entry))) : '');
}
function weekly(weeks) {
  const rows = weeks.filter((week) => week.matches >= 20).map((week) => ({...week, at: Date.parse(week.week)}));
  if (rows.length < 3) return '';
  const first = rows[0].at, last = rows.at(-1).at, gap = 3 * 864e5;
  const months = [];
  for (const date = new Date(first); date <= last + gap; date.setUTCDate(date.getUTCDate() + 1)) if (date.getUTCDate() === 1) months.push([date.getTime(), date.toLocaleDateString('en-US', {month: 'short', timeZone: 'UTC'})]);
  return P.figure({height: 300, label: 'Alliance scores by week', x: {min: first - gap, max: last + gap, ticks: months},
    y: {min: 0, max: P.axisEnd(Math.max(...rows.map((row) => row.p90)), 5), unit: 'points'},
    key: [['stroke', 'Best tenth'], ['stroke sun', 'Average'], ['stroke dotted-key', 'Middle score']],
    layers: [{type: 'line', points: rows.map((row) => [row.at, row.p90])}, {type: 'line', tone: 'dotted', points: rows.map((row) => [row.at, row.median])}, {type: 'line', tone: 'sun', points: rows.map((row) => [row.at, row.average])},
      {type: 'dots', size: 3, tone: 'sun', data: rows.map((row) => ({x: row.at, y: row.average, tip: 'Week of ' + day(row.week) + '\n' + count(row.matches) + ' matches at ' + row.events + (row.events === 1 ? ' event' : ' events') +
        '\nAverage ' + one(row.average) + ', middle ' + one(row.median) + '\nOne in ten beat ' + one(row.p90) + ', best ' + row.high}))}],
    note: ''});
}

// ---- Scoring ----
function scoring({trends, season, parts}) {
  const {histogram: h, totals: t, spread, rounds, calibration} = trends;
  const lookup = '<form class="calculator" data-calculator="score"><label>Alliance score <input type="number" name="score" min="0" max="999" step="1" inputmode="numeric" placeholder="' + whole(spread.score[75]) + '"></label>' +
    '<output>Type a score.</output></form>';
  const good = [[50, 'Beats half'], [75, 'Beats 3 in 4'], [90, 'Beats 9 in 10'], [99, 'Beats 99 in 100']];
  return block('Score check', '', lookup + '<div class="stats stat-tiles">' + good.map(([key, name]) => tile(name, whole(spread.score[key]) + '+', 'Qualification scores this season')).join('') + '</div>') +
    '<div class="stat-pair">' + block('Every alliance score', '', P.scoreDistribution(h.winning, h.losing, h.step, {mean: t.average, median: t.median})) +
      block('Chance of winning by score', '', P.winCurve(h.winning, h.losing, h.step, {width: h.step, least: 20})) + '</div>' +
    '<div class="stat-pair">' + block('Winning margins', '', margins(h.margin, h.step, t.marginMedian)) +
      block('Prediction accuracy', '', reliability(calibration)) + '</div>' +
    (solarParts.seasonBlock(parts, season)) + '<div data-event-flow></div>' +
    block('By round', '', S.table(rounds.map((row, index) => ({...row, index})), [
      {key: 'index', label: 'Round', text: true, sort: (row) => row.index, format: (row) => row.round === 'semifinals' && isFtc(season) ? 'Playoffs' : roundNames[row.round] || escape(row.round)},
      {key: 'matches', label: 'Matches', format: (row) => count(row.matches)}, {key: 'average', label: 'Avg score', format: (row) => one(row.average)},
      {key: 'winning', label: 'Avg winner', format: (row) => one(row.winning)}, {key: 'margin', label: 'Avg margin', format: (row) => one(row.margin)},
      {key: 'red', label: 'Red won', sort: (row) => row.red / row.matches, format: (row) => share(row.red, row.matches)},
      {key: 'favorites', label: 'Favorite won', sort: (row) => row.forecast ? row.favorites / row.forecast : null, format: (row) => share(row.favorites, row.forecast)},
    ], {id: 'insight-rounds', sort: 'index'}));
}
function margins(counts, step, middle) {
  const total = S.sum(counts);
  return P.figure({height: 250, label: 'Winning margins', x: {min: 0, max: counts.length * step, title: 'Points between winner and loser'}, y: {min: 0, max: P.axisEnd(Math.max(...counts), 5), unit: 'matches'},
    layers: [{type: 'bars', data: counts.map((value, index) => ({x0: index * step, x1: (index + 1) * step, to: value, tip: index * step + '–' + ((index + 1) * step - 1) + ' points\n' + count(value) + ' matches (' + (100 * value / total).toFixed(1) + '%)'}))},
      {type: 'rule', x: middle, label: 'Middle ' + P.plain(middle)}],
    note: count(total) + ' matches, ' + step + ' points per bar'});
}
function reliability(buckets) {
  const step = buckets[1].from - buckets[0].from;
  const rows = buckets.filter((row) => row.matches >= 20).map((row) => {
    const [low, high] = P.interval(row.won, row.matches);
    return {x: row.from + step / 2, y: 100 * row.won / row.matches, low: 100 * low, high: 100 * high, tip: 'Predicted ' + row.from + '–' + (row.from + step) + '%\nWon ' + count(row.won) + ' of ' + count(row.matches) + ' (' + Math.round(100 * row.won / row.matches) + '%)'};
  });
  if (rows.length < 2) return '';
  const low = Math.min(50, 10 * Math.floor(Math.min(...rows.map((row) => row.low)) / 10));
  return P.figure({height: 250, label: 'Predicted chance against how often the favorite won', x: {min: 50, max: 100, title: 'Predicted chance for the favorite', format: (value) => value + '%'},
    y: {min: low, max: 100, format: (value) => value + '%', unit: 'really won'},
    layers: [{type: 'line', tone: 'dotted', points: [[50, 50], [100, 100]]}, {type: 'errors', data: rows}, {type: 'line', tone: 'sun', points: rows.map((row) => [row.x, row.y])}, {type: 'dots', size: 4, tone: 'sun', data: rows}],
    note: count(S.sum(buckets.map((row) => row.matches))) + ' predictions'});
}
// What share of the season's scores a score beats, and how often it wins, from the counts per 10 points.
function scoreFacts(score, h) {
  const all = h.winning.map((value, index) => value + (h.losing[index] || 0)), total = S.sum(all), at = score / h.step;
  const below = S.sum(all.slice(0, Math.floor(at))) + (all[Math.floor(at)] || 0) * (at % 1);
  const bin = Math.floor(at), won = h.winning[bin] || 0, games = all[bin] || 0;
  return {beats: Math.min(1, below / total), wins: games >= 20 ? won / games : null, games};
}

// ---- Events ----
const filters = {level: '', grade: '', region: '', text: ''};
function events({trends, calendar, season}) {
  const rows = eventRows(trends, calendar);
  const levels = ['Signature', 'Championship', 'League', 'Tournament', 'Worlds', 'Scrimmage', 'Skills only'].filter((level) => rows.some((row) => row.level === level));
  const regions = [...new Set(rows.map((row) => row.region).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  if (!regions.includes(filters.region)) filters.region = '';
  const option = (value, name, chosen) => '<option value="' + escape(value) + '"' + (value === chosen ? ' selected' : '') + '>' + escape(name) + '</option>';
  const strong = rows.filter((row) => row.teams >= 8 && row.matches >= 10 && Number.isFinite(row.strength));
  const byLevel = levels.map((level) => {
    const own = rows.filter((row) => row.level === level), weighted = (key) => { const known = own.filter((row) => Number.isFinite(row[key])); const all = S.sum(known.map((row) => row.matches)); return all ? S.sum(known.map((row) => row[key] * row.matches)) / all : null; };
    return {level, events: own.length, teams: S.mean(own.map((row) => row.teams)), average: weighted('average'), margin: weighted('margin'), strength: S.mean(own.map((row) => row.strength).filter(Number.isFinite)), high: Math.max(...own.map((row) => row.high)), favorites: weighted('favorites')};
  });
  return block('Field strength and scores', '', eventScatter(strong)) +
    block('By event type', '', S.table(byLevel, [
      {key: 'level', label: 'Kind', text: true, format: (row) => row.level}, {key: 'events', label: 'Events', format: (row) => count(row.events)}, {key: 'teams', label: 'Avg teams', format: (row) => one(row.teams)},
      {key: 'strength', label: 'Field strength', title: 'Average Solar score of the teams there', format: (row) => one(row.strength)}, {key: 'average', label: 'Avg score', format: (row) => one(row.average)},
      {key: 'margin', label: 'Avg margin', format: (row) => one(row.margin)}, {key: 'high', label: 'High', format: (row) => whole(row.high)},
      {key: 'favorites', label: 'Favorite won', format: (row) => row.favorites === null ? '—' : Math.round(row.favorites) + '%'},
    ], {id: 'insight-levels', sort: 'strength', down: true})) +
    block('Every event with results', '', '<div class="toolbar event-filters"><form role="search" data-event-text><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg>' +
      '<input type="search" name="text" placeholder="Event, city or champion…" aria-label="Find an event" value="' + escape(filters.text) + '"></form>' +
      '<select data-event-filter="level" aria-label="Kind">' + option('', 'All kinds', filters.level) + levels.map((level) => option(level, level, filters.level)).join('') + '</select>' +
      '<select data-event-filter="grade" aria-label="Grade">' + option('', 'All grades', filters.grade) + ['High School', 'Middle School', 'Blended'].map((grade) => option(grade, grade, filters.grade)).join('') + '</select>' +
      '<select data-event-filter="region" aria-label="Region">' + option('', 'All regions', filters.region) + regions.map((region) => option(region, region, filters.region)).join('') + '</select></div>' +
      '<div data-event-table>' + eventTable(rows, season) + '</div>');
}
function eventTable(rows, season) {
  const text = filters.text.trim().toLowerCase();
  const kept = rows.filter((row) => (!filters.level || row.level === filters.level) && (!filters.grade || row.grade === filters.grade) && (!filters.region || row.region === filters.region) &&
    (!text || [row.name, row.sku, locationText(row.event?.location), row.champions.join(' ')].join(' ').toLowerCase().includes(text)));
  return kept.length ? S.table(kept, [
    {key: 'start', label: 'Event', text: true, className: 'stat-event', sort: (row) => row.start, format: (row) => eventLink(row.sku, row.name, season) + '<small>' + escape([row.event ? dateRange(row.event) : '', locationText({city: row.event?.location?.city, region: row.region})].filter(Boolean).join(' · ')) + '</small>'},
    {key: 'level', label: 'Kind', text: true, format: (row) => row.level + (row.grade === 'Blended' ? '' : '<small>' + row.grade + '</small>')},
    {key: 'teams', label: 'Teams', format: (row) => count(row.teams)}, {key: 'matches', label: 'Matches', format: (row) => count(row.matches)},
    {key: 'strength', label: 'Strength', title: 'Average Solar score of the teams there', format: (row) => one(row.strength)}, {key: 'top100', label: 'Top 100', title: 'Teams from the season’s top 100', format: (row) => count(row.top100)},
    {key: 'average', label: 'Avg', title: 'Average alliance score', format: (row) => one(row.average)}, {key: 'high', label: 'High', title: 'Highest alliance score', format: (row) => whole(row.high)},
    {key: 'margin', label: 'Margin', title: 'Average winning margin', format: (row) => one(row.margin)}, {key: 'close', label: 'Close', title: 'Matches decided by 10 points or fewer', format: (row) => Math.round(row.close) + '%'},
    {key: 'favorites', label: 'Favorite won', format: (row) => Number.isFinite(row.favorites) ? Math.round(row.favorites) + '%' : '—'},
    {key: 'champions', label: 'Champions', text: true, sort: (row) => row.champions[0] || 'zzz', format: (row) => row.champions.length ? row.champions.map((team) => teamLink(team, season)).join(' ') : '—'},
  ], {id: 'insight-events', sort: 'start', down: true, limit: 50}) : none('No events match these filters.');
}
function eventScatter(rows) {
  if (rows.length < 8) return '';
  const xs = rows.map((row) => row.strength), low = 5 * Math.floor(Math.min(...xs) / 5), high = 5 * Math.ceil(Math.max(...xs) / 5);
  // Least-squares line through the events, so the trend is measured rather than drawn by eye.
  const mx = S.mean(xs), my = S.mean(rows.map((row) => row.average));
  const slope = S.sum(rows.map((row) => (row.strength - mx) * (row.average - my))) / S.sum(xs.map((x) => (x - mx) ** 2));
  const fit = Math.sqrt(S.sum(xs.map((x) => (slope * (x - mx)) ** 2)) / S.sum(rows.map((row) => (row.average - my) ** 2)));
  const line = [low, high].map((x) => [x, my + slope * (x - mx)]).map(([x, y]) => y < 0 ? [mx - my / slope, 0] : [x, y]);
  const special = (row) => ['Signature', 'Worlds'].includes(row.level);
  return P.figure({height: 340, label: 'Field strength against average score, one mark per event', x: {min: low, max: high, title: 'Field strength (average Solar score of the teams)'},
    y: {min: 0, max: P.axisEnd(Math.max(...rows.map((row) => row.average)), 5), unit: 'points'}, key: [['dot sun', 'Signature events'], ['dot quiet', 'Other events'], ['stroke', 'Overall trend']],
    layers: [{type: 'dots', size: 3.4, data: [...rows].sort((a, b) => special(a) - special(b)).map((row) => ({x: row.strength, y: row.average, tone: special(row) ? 'sun' : 'quiet', href: '/event/' + encodeURIComponent(row.sku), title: shortEvent(row.name),
      tip: shortEvent(row.name) + '\nStrength ' + one(row.strength) + ', average score ' + one(row.average) + '\n' + row.teams + ' teams, ' + row.matches + ' matches'}))}, {type: 'line', points: line}],
    note: rows.length + ' events · correlation ' + fit.toFixed(2)});
}

// ---- Skills ----
let skillsGrade = 'High School', skillsRegion = '';
const skillsKey = (season) => season + (isRecf(season) ? 'High School' : skillsGrade), skillsPlace = (row) => row.eventRegion || row.region || row.country || '';
// Where [score] would stand in [rows]; equal scores go by the autonomous run.
const skillsRank = (rows, score, auto) => 1 + rows.filter((row) => row.combinedScore > score || row.combinedScore === score && row.programmingScore > auto).length;
const skillsLists = new Map();
function skills({season}, redraw) {
  // The RECF has one list for every grade.
  const recf = isRecf(season), wanted = recf ? 'High School' : skillsGrade, key = skillsKey(season);
  if (!skillsLists.has(key)) {
    skillsLists.set(key, null);
    recentApi('skills', {seasonId: season, gradeLevel: wanted}, 10).then((rows) => { skillsLists.set(key, rows); redraw(); }, () => { skillsLists.set(key, []); redraw(); });
  }
  const everyone = skillsLists.get(key), regions = new Map();
  for (const row of everyone || []) { const name = skillsPlace(row); if (name) regions.set(name, (regions.get(name) || 0) + 1); }
  if (everyone?.length && !regions.has(skillsRegion)) skillsRegion = '';
  const rows = skillsRegion ? everyone?.filter((row) => skillsPlace(row) === skillsRegion) : everyone;
  const picker = '<div class="toolbar">' + (recf ? '' : '<select data-skills-grade aria-label="Grade">' + ['High School', 'Middle School'].map((grade) => '<option' + (grade === skillsGrade ? ' selected' : '') + '>' + grade + '</option>').join('') + '</select>') + (regions.size > 1 ? '<select data-skills-region aria-label="Region"><option value="">Every region</option>' + [...regions].sort(([a], [b]) => a.localeCompare(b)).map(([name, teams]) => '<option value="' + escape(name) + '"' + (name === skillsRegion ? ' selected' : '') + ' data-note="' + teams + (teams === 1 ? ' team' : ' teams') + '">' + escape(name) + '</option>').join('') + '</select>' : '') + '</div>';
  if (!rows) return picker + skeletonTable(['', '', '', ''], 6);
  if (!rows.length) return picker + none('No Skills results for this season yet.');
  const totals = rows.map((row) => row.combinedScore).sort((a, b) => b - a), step = 10;
  const marks = [1, 10, 25, 50, 100, 250, 500, 1000, 2000].filter((rank) => rank <= totals.length);
  const best = (field) => [...rows].sort((a, b) => b[field] - a[field]).slice(0, 8).map((row) => ({number: row.teamNumber, name: row.teamName, value: row[field]}));
  const counts = S.histogram(totals, step), mine = everyone.find((row) => row.teamNumber === globalThis.solarProfile?.team);
  return picker + block('Skills rank check', '', '<form class="calculator" data-calculator="skills"><label>Driver <input type="number" name="driver" min="0" max="999" inputmode="numeric" placeholder="0"></label>' +
      '<label>' + autoWord(season) + ' <input type="number" name="auto" min="0" max="999" inputmode="numeric" placeholder="0"></label><output>Type both scores.</output></form>') +
    '<div class="stat-pair">' + block('Score needed for each rank', '', S.table(marks.map((rank) => ({rank, score: totals[rank - 1]})), [
      {key: 'rank', label: skillsRegion ? 'Rank in the region' : 'World rank', text: true, low: true, sort: (row) => row.rank, format: (row) => row.rank === 1 ? 'First' : 'Top ' + count(row.rank)}, {key: 'score', label: 'Score needed', format: (row) => whole(row.score)},
      ...(mine ? [{key: 'more', label: escape(mine.teamNumber) + ' needs', sort: (row) => row.score - mine.combinedScore, format: (row) => row.score > mine.combinedScore ? '+' + whole(row.score - mine.combinedScore) : '✓'}] : []),
      {key: 'share', label: 'Teams at or above', sort: (row) => row.rank, format: (row) => row.rank === 1 ? '—' : (100 * row.rank / totals.length).toFixed(1) + '%'}], {id: 'insight-skills-' + key + skillsRegion, sort: 'rank'})) +
      block('Score distribution', '', P.figure({height: 330, label: 'Spread of combined Skills scores', x: {min: 0, max: counts.length * step, title: 'Combined score'}, y: {min: 0, max: P.axisEnd(Math.max(...counts), 5), unit: 'teams'},
        layers: [{type: 'bars', data: counts.map((value, index) => ({x0: index * step, x1: (index + 1) * step, to: value, tip: index * step + '–' + ((index + 1) * step - 1) + '\n' + count(value) + ' teams'}))}, {type: 'rule', x: S.median(totals), label: 'Middle ' + P.plain(S.median(totals))}],
        note: count(totals.length) + ' teams with a score'})) + '</div>' +
    block('Newest top runs', '', S.table(newestRuns(rows), [
      {key: 'when', label: 'Date', text: true, sort: (row) => row.when, format: (row) => new Date(row.when).toLocaleDateString('en-US', {month: 'short', day: 'numeric'})}, {...C.teamColumn(season), format: (row) => teamLink(row.number, season) + '<small>' + escape(row.name || '') + '</small>'},
      {key: 'driver', label: 'Driver', format: (row) => whole(row.driver)}, {key: 'auto', label: autoWord(season), format: (row) => whole(row.auto)}, {key: 'total', label: 'Combined now', format: (row) => '<b>' + whole(row.total) + '</b>'}, {key: 'rank', label: 'World rank', low: true, format: (row) => '#' + count(row.rank)},
    ], {id: 'newest-runs-' + key + skillsRegion, sort: 'when', down: true, limit: 12})) +
    block('Driver and autonomous scores', '', skillsScatter(rows)) +
    '<div class="insight-columns">' + [['Best drivers', 'driverScore'], ['Best ' + autoWord(season).toLowerCase(), 'programmingScore'], ['Best combined', 'combinedScore']].map(([title, field]) =>
      block(title, '', teamList(best(field), season, (row) => whole(row.value)))).join('') + '</div>';
}
// The runs behind today's best scores, newest first. [rows]: from the first place on.
function newestRuns(rows, most = 500) {
  const at = (text) => Date.parse(String(text || '').replace(' ', 'T') + 'Z') || 0;
  return rows.slice(0, most).map((row) => {
    const driver = at(row.driverScoredAt), auto = at(row.programmingScoredAt), when = Math.max(driver, auto), day = 432e5;
    // Runs of one day were made together.
    return {number: row.teamNumber, name: row.teamName, rank: row.rank, total: row.combinedScore, when, sku: row.eventSku, driver: when && when - driver < day ? row.driverScore : null, auto: when && when - auto < day ? row.programmingScore : null};
  }).filter((row) => row.when).sort((a, b) => b.when - a.when);
}
function skillsScatter(rows) {
  const top = P.axisEnd(Math.max(...rows.map((row) => Math.max(row.driverScore, row.programmingScore))), 5);
  // Many teams share a spot, so each spot is one mark that says how many it stands for.
  const spots = new Map();
  for (const row of rows) { const key = row.driverScore + ',' + row.programmingScore; spots.set(key, [...(spots.get(key) || []), row]); }
  return P.figure({height: 380, label: 'Driver score against autonomous score', x: {min: 0, max: top, title: 'Driver score'}, y: {min: 0, max: top, unit: 'autonomous'},
    layers: [{type: 'line', tone: 'dotted', points: [[0, 0], [top, top]]}, {type: 'dots', size: 2.4, data: [...spots.values()].map((teams) => ({x: teams[0].driverScore, y: teams[0].programmingScore, size: 2 + .55 * Math.sqrt(teams.length - 1), tone: teams[0].rank <= 100 ? 'sun' : 'main',
      tip: 'Driver ' + teams[0].driverScore + ', autonomous ' + teams[0].programmingScore + '\n' + teams.slice(0, 5).map((row) => row.teamNumber).join(', ') + (teams.length > 5 ? ' and ' + (teams.length - 5) + ' more' : '')}))}],
    key: [['dot sun', 'World top 100'], ['dot', 'Everyone else']]});
}

// ---- Regions ----
let regionBy = 'region';
function regions({board, teams, season}) {
  if (!board) return skeletonTable(['', '', '', ''], 8);
  const found = new Map();
  for (const row of board.values()) {
    const name = regionBy === 'country' ? row.country : row.eventRegion || row.region;
    if (!name || !(row.skill?.matches > 0)) continue;
    if (!found.has(name)) found.set(name, []);
    found.get(name).push(row);
  }
  const rows = [...found].filter(([, list]) => list.length >= 5).map(([name, list]) => {
    const scores = list.map((row) => row.score).filter(Number.isFinite), ordered = [...list].sort((a, b) => (a.rank || Infinity) - (b.rank || Infinity)), skill = list.map((row) => row.combinedScore).filter((value) => value > 0);
    return {name, teams: list.length, score: S.mean(scores), top100: list.filter((row) => row.rank <= 100).length, top500: list.filter((row) => row.rank <= 500).length, best: ordered[0], five: S.mean(ordered.slice(0, 5).map((row) => row.score)),
      average: S.mean(list.map((row) => row.averagePoints).filter(Number.isFinite)), skills: skill.length ? S.mean(skill) : null, titles: S.sum(list.map((row) => teams?.get(row.teamNumber)?.titles || 0)), spread: [.1, .25, .5, .75, .9].map((at) => S.quantile(scores, at))};
  });
  const strongest = [...rows].filter((row) => row.teams >= 20).sort((a, b) => b.spread[2] - a.spread[2]).slice(0, 14);
  return '<div class="toolbar"><select data-region-by aria-label="Group by"><option value="region"' + (regionBy === 'region' ? ' selected' : '') + '>By region</option><option value="country"' + (regionBy === 'country' ? ' selected' : '') + '>By country</option></select></div>' +
    (strongest.length > 3 ? block(regionBy === 'country' ? 'Strongest countries' : 'Strongest regions', 'Solar score of the middle team', '<div class="range-list">' + strongest.map((row) =>
      '<div data-tip="' + escape(row.name + '\n' + row.teams + ' teams\nMiddle team ' + one(row.spread[2]) + '\nMiddle half ' + one(row.spread[1]) + ' to ' + one(row.spread[3])) + '"><span>' + escape(row.name) + '</span><i style="--a:' + row.spread[0].toFixed(1) + ';--b:' + row.spread[1].toFixed(1) + ';--c:' + row.spread[2].toFixed(1) + ';--d:' + row.spread[3].toFixed(1) + ';--e:' + row.spread[4].toFixed(1) + '"><u></u><s></s><b></b></i><small>' + one(row.spread[2]) + '</small></div>').join('') +
      '<div class="range-axis" aria-hidden="true"><span></span><i>' + [0, 25, 50, 75, 100].map((at) => '<em style="left:' + at + '%">' + at + '</em>').join('') + '</i><small></small></div></div>') : '') +
    '<div data-regions-meet></div>' + block(regionBy === 'country' ? 'Every country' : 'Every region', '', S.table(rows, [
      {key: 'name', label: regionBy === 'country' ? 'Country' : 'Region', text: true, className: 'region-name', format: (row) => globalThis.solarClubs.regionLink(row.name)}, {key: 'teams', label: 'Teams', format: (row) => count(row.teams)},
      {key: 'score', label: 'Avg Solar score', format: (row) => one(row.score)}, {key: 'five', label: 'Best five', title: 'Average Solar score of its five best teams', format: (row) => one(row.five)},
      {key: 'top100', label: 'In top 100', format: (row) => count(row.top100)}, {key: 'top500', label: 'In top 500', format: (row) => count(row.top500)}, {key: 'average', label: 'Avg match score', format: (row) => one(row.average)},
      {key: 'skills', label: 'Avg Skills', title: 'Average of teams with a Skills score', format: (row) => one(row.skills)}, {key: 'titles', label: 'Titles', title: 'Tournament wins by its teams', format: (row) => count(row.titles)},
      {key: 'best', label: 'Best team', text: true, sort: (row) => row.best.rank || Infinity, format: (row) => teamLink(row.best.teamNumber, season) + ' <small class="inline">#' + count(row.best.rank) + '</small>'},
    ], {id: 'insight-regions-' + regionBy, sort: 'five', down: true, limit: 40}));
}

// ---- Records ----
function recordsTab({trends, season}) {
  const {records: r} = trends, high = (entry) => Math.max(...entry.score);
  const steps = r.progression.map((entry) => ({at: Date.parse(entry.at), score: high(entry), entry}));
  const end = Date.parse(trends.through);
  const points = steps.flatMap((step, index) => index ? [[step.at, steps[index - 1].score], [step.at, step.score]] : [[step.at, step.score]]).concat([[end, steps.at(-1)?.score]]);
  const months = [];
  if (steps.length) for (const date = new Date(steps[0].at); date <= end; date.setUTCDate(date.getUTCDate() + 1)) if (date.getUTCDate() === 1) months.push([date.getTime(), date.toLocaleDateString('en-US', {month: 'short', timeZone: 'UTC'})]);
  return (steps.length > 2 ? block('Record score', '', P.figure({height: 280, label: 'Highest score of the season so far', x: {min: steps[0].at, max: end, ticks: months}, y: {min: 0, max: P.axisEnd(steps.at(-1).score, 5), unit: 'points'},
      layers: [{type: 'line', points}, {type: 'dots', size: 4, tone: 'sun', data: steps.map((step) => ({x: step.at, y: step.score, href: '/event/' + encodeURIComponent(step.entry.sku), title: shortEvent(step.entry.event),
        tip: step.score + ' points, ' + day(step.at) + '\n' + (step.entry.score[0] > step.entry.score[1] ? step.entry.red : step.entry.blue).join(' + ') + '\n' + shortEvent(step.entry.event)}))}],
      note: ''})) : '') +
    '<div class="record-grid">' +
      block('Highest scores', '', recordList(r.high, season, high)) + block('Most points in one match', 'Both alliances', recordList(r.combined, season, (entry) => entry.score[0] + entry.score[1])) +
      block('Biggest wins', '', recordList(r.margin, season, (entry) => Math.abs(entry.score[0] - entry.score[1]))) + block('Highest scores that still lost', '', recordList(r.losing, season, (entry) => Math.min(...entry.score))) +
      block('Biggest upsets', '', recordList(r.upsets, season, (entry) => chanceOf(entry))) +
      block('Longest winning streaks', '', '<ol class="team-list">' + r.streaks.slice(0, 12).map((row) => '<li>' + teamLink(row.team, season) + '<small>' + day(row.from) + ' to ' + day(row.to) + (row.active ? ' · still going' : '') + '</small><b>' + row.wins + '</b></li>').join('') + '</ol>') +
      (r.duos?.length ? block('Best duos', 'At least 5 matches together', '<ol class="team-list">' + r.duos.slice(0, 12).map((row) => '<li><span>' + row.teams.map((team) => teamLink(team, season)).join(' ') + '</span><small>average ' + one(row.average) + ', high ' + row.high + '</small><b>' + record(row) + '</b></li>').join('') + '</ol>') : '') +
    '</div>';
}

// ---- The page ----
let state;
function open(root, {season, tab, args = []}) {
  const own = tabs.filter(([key]) => !['skills', 'clubs'].includes(key) || !isFtc(season)), known = own.some(([key]) => key === tab) ? tab : 'overview';
  const fresh = !state || state.root !== root || state.season !== season || !root.querySelector('.insight-tabs');
  if (fresh) {
    state = {root, season, trends: undefined, parts: undefined, board: undefined, teams: undefined, calendar: undefined, progress: undefined};
    root.innerHTML = '<div class="detail-toolbar insight-tabs"><div class="detail-tabs" role="group" aria-label="Insights"><span class="nav-indicator" aria-hidden="true"></span>' +
      own.map(([key, label]) => '<button type="button" data-insight="' + key + '">' + label + '</button>').join('') + '</div></div><div class="stats-page" id="insightBody"></div>';
    state.indicator = wireSlidingIndicator(root.querySelector('.detail-tabs'), 'button', '[aria-pressed="true"]', false);
    const mine = state;
    const got = (key) => (value) => { mine[key] = value ?? null; if (state === mine) draw(); };
    C.seasonFile('trends', season).then(got('trends'));
    if (!isRecf(season)) C.seasonFile('parts', season).then(got('parts'));
    C.seasonBoard(season).then(got('board'));
    C.seasonTeams(season).then(got('teams'));
    C.seasonProgress(season).then(got('progress'));
    recentApi('events', {seasonId: season}, 10).then(got('calendar'), () => got('calendar')([]));
  }
  state.tab = known;
  state.args = args;
  root.querySelectorAll('[data-insight]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.insight === known)));
  state.indicator.sync();
  // On a phone the row of tabs scrolls: bring the open one into view.
  const strip = root.querySelector('.detail-tabs'), on = strip.querySelector('[aria-pressed="true"]');
  strip.scrollTo({left: on.offsetLeft - (strip.clientWidth - on.offsetWidth) / 2, behavior: fresh ? 'auto' : 'smooth'});
  draw(true);
}
function draw(animate = false) {
  const body = state.root.querySelector('#insightBody');
  if (!body) return;
  const {tab, trends} = state;
  body.onclick = null;
  if (tab === 'playoffs') { if (animate || !body.querySelector('.seed-columns')) { globalThis.solarPlayoffs.tab(body, state); if (animate) { body.classList.remove('event-section-enter'); void body.offsetWidth; body.classList.add('event-section-enter'); } } return; }
  if (tab === 'weeks') { if (animate || !body.contains(document.activeElement)) globalThis.solarWeeks.tab(body, state, {eventRows, recordList, teamList}); if (animate) { body.classList.remove('event-section-enter'); void body.offsetWidth; body.classList.add('event-section-enter'); } return; }
  if (tab === 'awards') { globalThis.solarAwards.tab(body, state); if (animate) { body.classList.remove('event-section-enter'); void body.offsetWidth; body.classList.add('event-section-enter'); } return; }
  if (tab === 'clubs' || tab === 'regions' && state.args[0]) {
    // Typing in the search is not interrupted by data that arrives late.
    if (!animate && body.contains(document.activeElement) && document.activeElement.matches('input')) return;
    if (tab === 'clubs') globalThis.solarClubs.tab(body, state); else globalThis.solarClubs.region(body, state, state.args[0]);
    if (animate) { body.classList.remove('event-section-enter'); void body.offsetWidth; body.classList.add('event-section-enter'); }
    return;
  }
  body.onchange = null;
  if (tab === 'explore') {
    globalThis.solarExplore.open(body, state);
    return;
  }
  if (tab === 'compare' || tab === 'predict') {
    globalThis.solarTools[tab](body, state, animate);
    return;
  }
  const needsTrends = !['skills', 'regions'].includes(tab);
  // Typing in a filter or calculator is not interrupted by data that arrives late.
  if (!animate && body.contains(document.activeElement) && document.activeElement.matches('input')) return;
  const waiting = needsTrends && (trends === undefined || state.calendar === undefined && tab !== 'scoring');
  body.innerHTML = waiting ? '<div class="stats">' + '<span><i class="sk"></i><i class="sk sk-big"></i></span>'.repeat(6) + '</div>' + skeletonTable(['', '', '', ''], 6) :
    needsTrends && !trends ? none('Season trends are available from the 2026–2027 season on. Team rankings, Skills and regions still work for this season.') :
    ({overview, scoring, events, skills: (data) => skills(data, () => { if (state.tab === 'skills') draw(); }), regions, records: recordsTab})[tab](state);
  if (tab === 'scoring') globalThis.solarEventFlow.fill(body.querySelector('[data-event-flow]'), Number(state.season));
  if (tab === 'regions' && state.board) globalThis.solarRegional.fill(body.querySelector('[data-regions-meet]'), state, regionBy);
  if (animate) { body.classList.remove('event-section-enter'); void body.offsetWidth; body.classList.add('event-section-enter'); }
}

document.addEventListener('click', (event) => {
  const button = event.target.closest?.('[data-insight]');
  if (!button || !state || button.dataset.insight === state.tab && !(['clubs', 'regions'].includes(state.tab) && state.args[0])) return;
  history.pushState({scroll: 0}, '', '/#insights/' + button.dataset.insight);
  routed = location.href;
  open(state.root, {season: state.season, tab: button.dataset.insight});
});
document.addEventListener('submit', (event) => { if (event.target.matches?.('.calculator, [data-event-text]')) event.preventDefault(); });
document.addEventListener('input', (event) => {
  const form = event.target.closest?.('.calculator, [data-event-text]');
  if (!form || !state) return;
  if (form.matches('[data-event-text]')) { filters.text = event.target.value; redrawEvents(); return; }
  const value = (name) => form.elements[name]?.value.trim() === '' ? null : Number(form.elements[name]?.value);
  const output = form.querySelector('output');
  if (form.dataset.calculator === 'score') {
    const score = value('score');
    if (score === null || !(score >= 0) || !state.trends) { output.textContent = 'Type a score.'; return; }
    const {beats, wins, games} = scoreFacts(score, state.trends.histogram);
    output.innerHTML = 'Better than <b>' + Math.round(100 * beats) + '%</b> of alliance scores' + (wins === null ? '.' : ', and scores around it win <b>' + Math.round(100 * wins) + '%</b> of the time <span class="muted">(' + count(games) + ' matches)</span>.');
  } else if (form.dataset.calculator === 'skills') {
    const rows = skillsLists.get(skillsKey(state.season)), driver = value('driver'), auto = value('auto');
    if (!rows?.length || (driver === null && auto === null)) { output.textContent = 'Type both scores.'; return; }
    const score = (driver || 0) + (auto || 0), rank = skillsRank(rows, score, auto || 0), near = skillsRegion && rows.filter((row) => skillsPlace(row) === skillsRegion);
    output.innerHTML = '<b>' + score + '</b> would rank about <b>#' + count(rank) + '</b> of ' + count(rows.length) + ', the top ' + Math.max(1, Math.ceil(100 * rank / rows.length)) + '%' + (near ? ', and <b>#' + count(skillsRank(near, score, auto || 0)) + '</b> of ' + count(near.length) + ' in ' + escape(skillsRegion) : '') + '.';
  }
});
const redrawEvents = () => {
  const holder = state.root.querySelector('[data-event-table]');
  if (holder && state.trends) holder.innerHTML = eventTable(eventRows(state.trends, state.calendar), state.season);
};
document.addEventListener('change', (event) => {
  const target = event.target;
  if (!state || !target.matches) return;
  if (target.matches('[data-event-filter]')) { filters[target.dataset.eventFilter] = target.value; redrawEvents(); }
  else if (target.matches('[data-skills-grade]')) { skillsGrade = target.value; draw(true); }
  else if (target.matches('[data-skills-region]')) { skillsRegion = target.value; draw(true); }
  else if (target.matches('[data-region-by]')) { regionBy = target.value; draw(true); }
});

globalThis.solarInsights = {open, tabs, scoreFacts, eventRows, teamList, recordList, day, count, chanceOf, newestRuns};
})();
