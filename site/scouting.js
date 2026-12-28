// The Stats tab on an event page and the scouting sections on a team page. The numbers come from
// stats.js; links, short names and requests come from app.js, which has loaded by the time these run.
(() => {
const S = globalThis.solarStats;
const one = (value) => Number.isFinite(value) ? oneDecimal(value) : '—';
const whole = (value) => Number.isFinite(value) ? Math.round(value).toLocaleString('en-US') : '—';
const share = (part, all) => all ? Math.round(100 * part / all) + '%' : '—';
const signed = (value) => Number.isFinite(value) ? (value >= .05 ? '+' : value <= -.05 ? '−' : '') + Math.abs(value).toFixed(1) : '—';
const record = (row) => row && row.wins + row.losses + (row.ties || 0) ? [row.wins, row.losses, ...(row.ties ? [row.ties] : [])].join('–') : '—';
const isLeague = (event) => /\bleague\b/i.test(event?.name || '');
// A tile: small label, big value, and what it means on hover.
const tile = (label, value, note, extra = '') => '<span' + (note ? ' title="' + escape(note) + '"' : '') + '><small>' + escape(label) + '</small><b>' +
  escape(value) + (extra ? ' <em>' + escape(extra) + '</em>' : '') + '</b></span>';
const block = (title, note, body, className = '') => body ? '<section class="stat-block ' + className + '"><h2>' + title + '</h2>' +
  (note ? '<p class="stat-note">' + note + '</p>' : '') + body + '</section>' : '';

// Season-wide files, loaded once per season and shared by every page that asks.
const seasonFiles = new Map();
function seasonFile(name, season) {
  const key = name + season;
  if (!seasonFiles.has(key)) {
    seasonFiles.set(key, api(name, {seasonId: season}, {quick: true}).catch(() => { seasonFiles.delete(key); return null; }));
  }
  return seasonFiles.get(key);
}
// Team number → its row in the season rankings.
const boards = new Map();
function seasonBoard(season) {
  if (!boards.has(season)) {
    boards.set(season, Promise.all([api('openskill', {seasonId: season, gradeLevel: 'All'}).catch(() => null), seasonChances(season)])
      .then(([ratings, chances]) => ratings?.rows?.length ? Object.assign(new Map(ratings.rows.map((row) => [row.teamNumber, row])), {form: chances?.form}) : null)
      .then((board) => { if (!board) boards.delete(season); return board; }));
  }
  return boards.get(season);
}
// Teams signed up for the season without a posted match yet: number → row. The board gets them as [others], so
// a number that exists is never taken for a slip.
const signedLists = new Map();
function signedUp(season) {
  if (!signedLists.has(season)) {
    signedLists.set(season, Promise.all([seasonFile('signed', season), seasonBoard(season)]).then(([file, board]) => {
      const others = new Map();
      for (const values of file?.rows || []) {
        const row = Object.fromEntries(file.columns.map((name, at) => [name, values[at] ?? undefined]));
        if (!board?.has(row.teamNumber)) others.set(row.teamNumber, row);
      }
      if (board) board.others = others;
      if (!file) signedLists.delete(season);
      return others;
    }).catch(() => { signedLists.delete(season); return new Map(); }));
  }
  return signedLists.get(season);
}
// Every match's chance beforehand and what each team adds to a score; null for older seasons.
const chances = new Map(), knownChances = new Map();
function seasonChances(season) {
  const key = Number(season);
  if (!chances.has(key)) {
    chances.set(key, Promise.all([seasonFile('form', season), seasonFile('odds', season)])
      .then(([form, odds]) => form?.teams && odds?.red ? {form: S.openForm(form), odds: S.openOdds(odds)} : null).catch(() => null)
      .then((data) => { knownChances.set(key, data); if (!data) setTimeout(() => chances.delete(key), 60000); return data; }));
  }
  return chances.get(key);
}
// Puts the chances on [matches], and calls [later] when they had to be loaded first.
function markChances(matches, season, later) {
  const key = Number(season);
  if (knownChances.has(key)) S.setChances(matches, knownChances.get(key));
  else {
    for (const match of matches || []) match.redChance = null;
    seasonChances(season).then((data) => { S.setChances(matches, data); later?.(); });
  }
  return matches;
}
// What every team added after each of its events, with today's figure at the end. Null for older seasons.
const progressFiles = new Map();
function seasonProgress(season) {
  if (!progressFiles.has(season)) {
    progressFiles.set(season, Promise.all([seasonFile('progress', season), seasonChances(season)]).then(([file, chances]) => {
      if (!file?.teams || !chances?.form) { progressFiles.delete(season); return null; }
      const {last, path, gain} = S.openProgress(file), usual = chances.form.usual;
      return {last, gain: (number) => gain(number, usual), path: (number) => {
        const steps = path(number), adds = S.pointsAdded(chances.form, number);
        if (steps.length && adds !== null && steps.at(-1).at < last) steps.push({now: true, at: last, adds, average: usual / 2});
        return steps;
      }};
    }).catch(() => { progressFiles.delete(season); return null; }));
  }
  return progressFiles.get(season);
}
// {number: {high, median, …}} from the season's team rows, which are stored as plain lists.
const teamRows = new Map();
function seasonTeams(season) {
  if (!teamRows.has(season)) {
    teamRows.set(season, Promise.all([seasonFile('team-stats', season), seasonChances(season), seasonProgress(season)]).then(([file, chances, progress]) => {
      if (!file?.teams) { teamRows.delete(season); return null; }
      return new Map(Object.entries(file.teams).map(([number, values]) =>
        [number, {...Object.fromEntries(file.columns.map((column, index) => [column, values[index]])), adds: S.pointsAdded(chances?.form, number), gain: progress?.gain(number) ?? null}]));
    }));
  }
  return teamRows.get(season);
}
// Everyone registered for an event, with their season so far: who is good, who has won what, who already has a spot.
function rosterTable(event, roster, {board, teams, awards, here}) {
  const season = event.seasonId, rows = roster.map((team) => { const row = board?.get(team.number); return {number: team.number, team, row, extra: teams?.get(team.number), won: awards?.teams.get(team.number), spots: awards?.spots.get(team.number), at: here.get(team.number)}; });
  const some = (test) => rows.some(test), value = (key, label, title, read, format, more = {}) => ({key, label, title, sort: (entry) => read(entry) ?? null, format: (entry) => read(entry) == null ? '—' : format(read(entry)), ...more});
  const from = (entry) => locationText(entry.team.location).replace(/(.), United States$/, '$1') || entry.row?.eventRegion || entry.row?.region || '', games = (entry) => entry.row?.skill?.matches ? entry.row.skill : null;
  return (board?.size && rows.length > 1 && globalThis.solarShifts ? globalThis.solarShifts.guideButton(event, rows) : '') + S.table(rows, [
    {...teamColumn(season), format: (entry) => teamLink(entry.number, season) + '<small>' + escape(entry.team.teamName || entry.row?.teamName || '') + '</small>'},
    ...(some((entry) => entry.at?.rank > 0) ? [value('here', 'Rank here', '', (entry) => entry.at?.rank > 0 ? entry.at.rank : null, String, {low: true})] : []),
    value('solar', 'Solar rank', 'Rank in the season', (entry) => entry.row?.rank || null, (rank) => '#' + rank.toLocaleString('en-US'), {low: true}),
    {key: 'record', label: 'Record', sort: (entry) => { const own = games(entry); return own ? (own.wins + (own.draws || 0) / 2) / own.matches : null; }, format: (entry) => { const own = games(entry); return own ? own.wins + '–' + own.losses + (own.draws ? '–' + own.draws : '') : '—'; }},
    value('average', 'Avg', 'Average alliance score this season', (entry) => entry.row?.averagePoints ?? null, one), value('high', 'High', 'Best alliance score this season', (entry) => entry.extra?.high ?? null, whole),
    value('adds', 'Adds', 'Points it is likely to add to its alliance', (entry) => entry.extra?.adds ?? null, one),
    ...(some((entry) => entry.row?.combinedScore) ? [value('skills', isRecf(season) ? 'Solo' : 'Skills', '', (entry) => entry.row?.combinedScore || null, whole)] : []),
    ...(some((entry) => entry.won) ? [value('won', 'Awards', 'Awards won this season', (entry) => entry.won?.all ?? null, String)] : []),
    ...(some((entry) => entry.spots) ? [{key: 'spots', label: 'Qualified for', text: true, className: 'stat-home', sort: (entry) => entry.spots ? 0 : 1, format: (entry) => entry.spots ? entry.spots.map((spot) => escape(spot.spot)).join('<br>') : '—'}] : []),
    {key: 'home', label: 'From', text: true, className: 'stat-home', sort: from, format: (entry) => escape(from(entry) || '—') + (entry.team.organization ? '<small>' + escape(entry.team.organization) + '</small>' : '')},
  ], {id: 'roster-' + event.sku, sort: board?.size ? 'solar' : 'number'});
}
function seasonEvents(trends) {
  return new Map(Object.entries(trends?.events || {}).map(([sku, values]) =>
    [sku, Object.fromEntries(trends.eventColumns.map((column, index) => [column, values[index]]))]));
}
const ratingsOf = (board) => new Map([...(board || [])].filter(([, row]) => Number.isFinite(row.skill?.rating))
  .map(([number, row]) => [number, row.skill.rating]));

// A match in one line: name, red teams, score, blue teams, and its replay when there is one.
function matchLine(game, season, note = '') {
  const {match, red, blue} = game;
  const names = (own, color) => '<span class="' + color + (game.winner && game.winner !== own ? ' lost' : '') + '">' +
    own.teams.map((team) => teamLink(team.number, season)).join(' ') + '</span>';
  return '<li data-open-match="' + rememberMatch(match, season) + '">' + matchLabel(match) + names(red, 'red') +
    '<b><span class="red">' + red.score + '</span>–<span class="blue">' + blue.score + '</span></b>' + names(blue, 'blue') +
    (note ? '<small>' + escape(note) + '</small>' : '') + replayButton(match) + '</li>';
}

// The matches still to come that are worth seeing: strong teams on both sides and an open result, best first.
function worthSeeing(matches, board, most = 8, now = Date.now()) {
  // One that was due half a day ago is not coming any more.
  const next = (matches || []).filter((match) => !match.completed && !(Date.parse(match.scheduled || '') < now - 432e5) && match.round !== 'practice' && match.alliances?.length === 2 && match.alliances.every((side) => side.teams.length > 1));
  if (!board?.size || next.length < 4) return [];
  return next.map((match) => {
    const scores = match.alliances.flatMap((side) => side.teams.map((team) => board.get(team.number)?.score)).filter(Number.isFinite), chance = S.redChance(match);
    return {match, chance, strength: scores.length === match.alliances.flatMap((side) => side.teams).length ? S.mean(scores) : null, worth: S.mean(scores) * (Number.isFinite(chance) ? 1 - Math.abs(chance - .5) : .5)};
  }).filter((row) => row.strength !== null && !(Math.abs(row.chance - .5) > .35)).sort((a, b) => b.worth - a.worth).slice(0, most);
}
function worthBlock(matches, board, season) {
  const rows = worthSeeing(matches, board), at = (match) => Date.parse(match.scheduled || '');
  if (!rows.length) return '';
  const line = ({match, chance, strength}) => '<li data-open-match="' + rememberMatch(match, season) + '">' + matchLabel(match) + ['red', 'blue'].map((color) => '<span class="' + color + '">' + S.side(match, color).teams.map((team) => teamLink(team.number, season)).join(' ') + '</span>')
    .join(Number.isFinite(chance) ? '<b title="Chance to win"><span class="red">' + Math.round(100 * chance) + '</span>–<span class="blue">' + (100 - Math.round(100 * chance)) + '%</span></b>' : '<b>vs</b>') +
    '<small title="Average Solar score of the four teams: ' + one(strength) + '">' + (Number.isFinite(at(match)) ? new Date(at(match)).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}) : '') + '</small></li>', half = Math.ceil(rows.length / 2);
  return block('Matches to watch', '', '<div class="standout-grid worth-grid">' + [rows.slice(0, half), rows.slice(half)].filter((list) => list.length).map((list) => '<ul class="match-lines">' + list.map(line).join('') + '</ul>').join('') + '</div>');
}

// ---- Event ----
function leaders(lines, season, skills) {
  const typical = S.median(lines.map((row) => row.average));
  const enough = lines.filter((row) => row.matches >= 3);
  const lists = [
    ['Most points added', 'OPR: points a team adds to its alliance each match', enough, 'opr', one],
    ['Fewest points allowed', 'DPR: points opponents score against a team. Lower is better', enough, 'dpr', one, true],
    ['Biggest edge', 'CCWM: points added minus points allowed', enough, 'ccwm', signed],
    ['Highest average score', 'Average alliance score in qualifications', enough, 'average', one],
    ['Best in autonomous', 'Share of qualification autonomous periods won. Ties count half', enough, 'autos', (value) => Math.round(100 * value) + '%'],
    ['Autonomous Win Points', 'Extra Win Points earned in autonomous', lines.filter((row) => row.awp > 0), 'awp', whole],
    ['Most consistent', 'Scores that move the least from match to match, among teams that score above the middle of the field',
      enough.filter((row) => row.average >= typical), 'spread', (value) => '±' + one(value), true],
    ['Toughest schedule', 'Average OpenSkill rating of the opponents faced', enough, 'opponents', one],
    ['Beat the odds', 'Qualification wins above what Solar’s predictions expected', enough.filter((row) => row.luck > 0), 'luck', signed],
    ...(skills?.length ? [['Robot Skills', 'Best driver run plus best autonomous run', skills, 'score', whole]] : []),
  ];
  return '<div class="leader-grid">' + lists.map(([title, note, rows, key, format, low]) => {
    const best = rows.filter((row) => Number.isFinite(row[key])).sort((a, b) => (low ? 1 : -1) * (a[key] - b[key])).slice(0, 5);
    return best.length < (key === 'awp' || key === 'luck' ? 1 : 3) ? '' : '<div><h3 title="' + escape(note) + '">' + title + '</h3><ol>' +
      best.map((row) => '<li>' + teamLink(row.number, season) + '<b>' + format(row[key]) + '</b></li>').join('') + '</ol></div>';
  }).join('') + '</div>';
}

function skillsTotals(skills) {
  const teams = new Map();
  for (const run of skills || []) {
    if (!run.team?.number || !['driver', 'programming'].includes(run.type)) continue;
    const row = teams.get(run.team.number) || {number: run.team.number, driver: 0, programming: 0};
    row[run.type] = Math.max(row[run.type], run.score || 0);
    teams.set(run.team.number, row);
  }
  return [...teams.values()].map((row) => ({...row, score: row.driver + row.programming}));
}

const teamColumn = (season) => ({key: 'number', label: 'Team', text: true, className: 'stat-team', format: (row) => teamLink(row.number, season)});
const statColumns = (season, hasForecast, hasDqs) => [
  {key: 'rank', label: 'Rank', low: true, format: (row) => shown(row.rank ?? -1)},
  teamColumn(season),
  {key: 'record', label: 'Record', title: 'Wins, losses and ties in qualifications', sort: (row) => row.wins + row.ties / 2 - row.losses, format: (row) => record(row)},
  {key: 'average', label: 'Avg', title: 'Average alliance score', format: (row) => one(row.average)},
  {key: 'median', label: 'Median', title: 'Middle alliance score: half of its matches were higher, half lower', format: (row) => one(row.median)},
  {key: 'high', label: 'High', title: 'Highest alliance score', format: (row) => whole(row.high)},
  {key: 'low', label: 'Low', title: 'Lowest alliance score', format: (row) => whole(row.low)},
  {key: 'spread', label: 'Spread', title: 'How far scores usually land from the average. Lower is steadier', low: true, format: (row) => Number.isFinite(row.spread) ? '±' + one(row.spread) : '—'},
  {key: 'conceded', label: 'Allowed', title: 'Average opponent score', low: true, format: (row) => one(row.conceded)},
  {key: 'margin', label: 'Margin', title: 'Average score minus average opponent score', format: (row) => signed(row.margin)},
  {key: 'opr', label: 'OPR', title: 'Points the team adds to its alliance each match', format: (row) => one(row.opr)},
  {key: 'dpr', label: 'DPR', title: 'Points opponents score against the team. Lower is better', low: true, format: (row) => one(row.dpr)},
  {key: 'ccwm', label: 'CCWM', title: 'OPR minus DPR', format: (row) => signed(row.ccwm)},
  {key: 'autos', label: 'Auto', title: 'Share of autonomous periods won. Ties count half', format: (row) => row.autos === null ? '—' : Math.round(100 * row.autos) + '%'},
  {key: 'awp', label: 'AWP', title: 'Autonomous Win Points', format: (row) => row.awp ?? '—'},
  {key: 'opponents', label: 'Opponents', title: 'Average OpenSkill rating of opponents. Higher means a harder schedule', format: (row) => one(row.opponents)},
  {key: 'partners', label: 'Partners', title: 'Average OpenSkill rating of partners. Higher means more help', format: (row) => one(row.partners)},
  ...(hasForecast ? [{key: 'expected', label: 'Expected wins', title: 'Wins Solar’s predictions added up to before each match', format: (row) => one(row.expected)},
    {key: 'luck', label: 'Vs expected', title: 'Real wins minus expected wins', format: (row) => signed(row.luck)}] : []),
  ...(hasDqs ? [{key: 'dqs', label: 'DQ', title: 'Disqualified matches, no-shows included, worked out from the official points and wins', low: true, format: (row) => String(row.dqs)}] : []),
  {key: 'playoffs', label: 'Playoffs', title: 'Playoff wins and losses', sort: (row) => row.elimWins + row.elimLosses ? row.elimWins - row.elimLosses / 100 : null, format: (row) => record({wins: row.elimWins, losses: row.elimLosses})},
];

// How this event's field compares with the season's: "stronger than 88% of events".
function fieldStrength(numbers, board, trends) {
  const scores = numbers.map((number) => board?.get(number)?.score).filter(Number.isFinite);
  if (scores.length < Math.max(4, numbers.length / 2)) return null;
  const value = S.mean(scores);
  const others = [...seasonEvents(trends).values()].filter((event) => event.teams >= 8 && Number.isFinite(event.strength)).map((event) => event.strength);
  return {value, better: others.length >= 30 ? S.percentile(value, others) : null};
}

// Every team's numbers at one event.
function eventLines({event, standings, matches, board}) {
  const ratings = board ? ratingsOf(board) : new Map(standings.filter((row) => row.skill?.matches).map((row) => [row.team.number, row.skill.rating]));
  return S.teamLines(S.played(matches), standings, ratings, {season: event.seasonId, league: isLeague(event)});
}

function event({event, standings, matches, skills, board, trends, breakdowns}) {
  const games = S.played(matches);
  if (!games.length) return '';
  const season = event.seasonId;
  const total = S.summary(games);
  const lines = eventLines({event, standings, matches, board});
  const numbers = [...new Set(games.flatMap((game) => [...game.red.teams, ...game.blue.teams]).map((team) => team.number))];
  const strength = fieldStrength(numbers, board, trends);
  const top = board ? numbers.filter((number) => board.get(number)?.rank <= 100).length : null;
  const ranks = new Map(standings.map((row) => [row.team.number, row.rank]));
  const picks = S.alliances(games, standings);
  const awps = lines.map((row) => row.awp).filter(Number.isFinite);

  const tiles = '<div class="stats stat-tiles">' +
    tile('Teams', numbers.length) + tile('Matches scored', games.length) +
    tile('Average score', one(total.average), 'Average alliance score') + tile('Median score', one(total.median), 'Half of all alliances scored more, half less') +
    tile('High score', whole(total.high), total.highGame.match.name, shortMatch(total.highGame.match)) +
    tile('Average margin', one(total.margin), 'Average gap between winner and loser') +
    tile('Close matches', share(total.close, total.matches), total.close + ' matches decided by 10 points or fewer') +
    (strength ? tile('Field strength', one(strength.value), 'Average Solar score of the teams here' +
      (strength.better === null ? '' : '. Stronger than ' + Math.round(100 * strength.better) + '% of this season’s events'),
    !(strength.better >= .5) ? '' : 'top ' + Math.max(1, Math.ceil(100 * (1 - strength.better))) + '%') : '') +
    (top ? tile('Top 100 teams', top, 'Teams here that are in the season’s top 100 by Solar score') : '') +
    (awps.length ? tile('AWPs earned', S.sum(awps), 'Autonomous Win Points earned by all teams') : '') +
    (total.forecast >= 10 ? tile('Favorite won', share(total.favorites, total.forecast), total.favorites + ' of ' + total.forecast + ' matches went the way Solar predicted beforehand') : '') +
    tile('Red won', share(total.red, total.matches), total.red + ' red, ' + total.blue + ' blue, ' + total.ties + ' tied') + '</div>';

  const scores = games.flatMap((game) => [game.red.score, game.blue.score]);
  const step = scores.length >= 240 ? 5 : 10;
  const won = S.histogram(total.winning, step), lost = S.histogram(total.losing, step);
  const standout = [
    ['Highest scores', [...games].sort((a, b) => b.high - a.high), () => ''],
    ['Closest finishes', games.filter((game) => game.winner).sort((a, b) => a.margin - b.margin || b.high - a.high), (game) => 'by ' + game.margin],
    ['Biggest wins', [...games].sort((a, b) => b.margin - a.margin), (game) => 'by ' + game.margin],
    ['Biggest upsets', games.filter((game) => game.favoriteWon === false).sort((a, b) => b.favorite - a.favorite), (game) => percent(1 - game.favorite) + ' chance'],
  ].filter(([, rows]) => rows.length);

  return tiles +
    solarTools.forecastTable(event, matches, standings) + worthBlock(matches, board, season) +
    (games.length >= 8 ? block('Every score', '', S.plots.scoreTimeline(games, shortMatch)) + '<div class="stat-pair">' +
      block('Score distribution', '', S.plots.scoreDistribution(won, lost, step, {mean: total.average, median: total.median, deviation: S.deviation(scores)})) +
      block('Chance of winning by score', '', S.plots.winCurve(won, lost, step)) + '</div>' : '') +
    block('Leaders', '', leaders(lines, season, skillsTotals(skills))) +
    block('Notable matches', '', '<div class="standout-grid">' + standout.map(([title, rows, note]) => '<div><h3>' + title + '</h3><ul class="match-lines">' +
      rows.slice(0, 5).map((game) => matchLine(game, season, note(game))).join('') + '</ul></div>').join('') + '</div>') +
    (globalThis.solarParts?.eventBlock(event, games, breakdowns) || '') + neededBlock(lines, ranks) + luckBlock(games, standings, season) + growthBlock(games, season) + paceBlock(matches) +
    (picks.length ? block('Playoff alliances', '', S.table(picks, [
      {key: 'seed', label: 'Seed', low: true, format: (row) => shown(row.seed ?? -1)},
      {key: 'teams', label: 'Alliance', text: true, className: 'stat-team', sort: (row) => row.teams[0], format: (row) => row.teams.map((team, index) => teamLink(team, season) +
        (row.ranks[index] ? ' <small class="inline">#' + row.ranks[index] + '</small>' : '')).join(' <span class="muted">+</span> ')},
      {key: 'stage', label: 'Finish', text: true, sort: (row) => -(row.stage + (row.champion ? .5 : 0)), format: (row) => row.champion ? '<b>' + row.finish + '</b>' : row.finish},
      {key: 'wins', label: 'Record', sort: (row) => row.wins - row.losses / 100, format: (row) => record(row)},
      {key: 'average', label: 'Avg', format: (row) => one(row.average)}, {key: 'high', label: 'High', format: (row) => whole(row.high)},
    ], {id: 'alliances-' + event.sku, sort: 'seed', limit: 16})) : '') +
    block('Every team', '',
      S.table(lines.map((row) => ({...row, rank: row.rank ?? ranks.get(row.number) ?? null})), statColumns(season, total.forecast > 0, lines.some((row) => row.dqs)),
        {id: 'event-teams-' + event.sku, sort: 'rank', limit: 25}));
}

// Before an event: who is coming and how strong they are.
function preview({event, matches, roster, board, teams, trends}) {
  if (!roster?.length) return '<p class="status">' + (roster ? 'No registered teams have been posted yet.' : 'Loading registered teams…') + '</p>';
  if (!board) return '<p class="status">Loading season results for these teams…</p>';
  const season = event.seasonId;
  const rows = roster.map((team) => ({number: team.number, name: team.teamName || team.organization || '', row: board.get(team.number), extra: teams?.get(team.number)}));
  const rated = rows.filter((team) => team.row);
  const strength = fieldStrength(rows.map((team) => team.number), board, trends);
  const best = rated.filter((team) => team.row.combinedScore > 0).sort((a, b) => b.row.combinedScore - a.row.combinedScore)[0];
  const M = globalThis.solarMatchday, numbers = rows.map((team) => team.number), outlook = M?.outlook(event, numbers, board), chance = outlook && new Map([...outlook].map(([number, row]) => [number, row.title]));
  const own = globalThis.solarProfile?.team, mine = numbers.includes(own) ? own : globalThis.solarTools?.savedPicks(event).mine;
  const average = outlook ? M.expectedAverage(event, numbers, board) : null;
  const value = (key, from = 'row') => (team) => team[from]?.[key] ?? null;
  return '<div class="stats stat-tiles">' + tile('Teams registered', rows.length) + tile('Played this season', rated.length) +
    (strength ? tile('Field strength', one(strength.value), 'Average Solar score of the registered teams',
      !(strength.better >= .5) ? '' : 'top ' + Math.max(1, Math.ceil(100 * (1 - strength.better))) + '%') : '') +
    tile('Top 100 teams', rated.filter((team) => team.row.rank <= 100).length, 'In the season’s top 100 by Solar score') +
    tile('Won an event', rated.filter((team) => team.extra?.titles > 0).length, 'Teams that have already won a tournament this season') +
    (best ? tile('Best Skills', best.row.combinedScore, 'Best Skills score of any registered team', best.number) : '') +
    (Number.isFinite(average) ? tile('Expected score', Math.round(average), 'Average alliance score') + tile('Expected high', Math.round(2.98 * average - 29) + '–' + Math.round(2.98 * average + 50), 'Best score of the event') : '') + '</div>' +
    (outlook ? M.ownOutlook(event, outlook, board, mine, null) + M.favoritesBlock(event, chance, board, mine) + M.outlookBlock(event, outlook, board, mine) : '') + worthBlock(matches, board, season) +
    block('Registered teams', '', S.table(rows, [
      {key: 'solar', label: 'Solar rank', low: true, sort: value('rank'), format: (team) => team.row ? '#' + team.row.rank.toLocaleString('en-US') : '—'},
      {...teamColumn(season), format: (team) => teamLink(team.number, season) + '<small>' + escape(team.name) + '</small>'},
      {key: 'rating', label: 'OpenSkill', sort: (team) => team.row?.skill?.rating ?? null, format: (team) => one(team.row?.skill?.rating)},
      {key: 'record', label: 'Record', sort: (team) => team.row?.skill ? team.row.skill.wins - team.row.skill.losses : null, format: (team) => team.row?.skill ? record({wins: team.row.skill.wins, losses: team.row.skill.losses, ties: team.row.skill.draws}) : '—'},
      {key: 'averagePoints', label: 'Avg', title: 'Average alliance score', sort: value('averagePoints'), format: (team) => one(team.row?.averagePoints)},
      {key: 'adds', label: 'Adds', title: 'Points it is likely to add to its alliance’s next score', sort: value('adds', 'extra'), format: (team) => one(team.extra?.adds)},
      {key: 'high', label: 'High', title: 'Highest alliance score', sort: value('high', 'extra'), format: (team) => whole(team.extra?.high)},
      {key: 'opr', label: 'OPR', title: 'Points the team adds to its alliance each match', sort: value('opr'), format: (team) => one(team.row?.opr)},
      {key: 'dpr', label: 'DPR', title: 'Points opponents score against the team. Lower is better', low: true, sort: value('dpr'), format: (team) => one(team.row?.dpr)},
      {key: 'auto', label: 'Auto', title: 'Share of autonomous periods won', sort: value('autoPoints', 'extra'), format: (team) => autoText(team.extra?.autoPoints, season)},
      {key: 'combinedScore', label: 'Skills', sort: value('combinedScore'), format: (team) => team.row?.combinedScore > 0 ? whole(team.row.combinedScore) : '—'},
      {key: 'titles', label: 'Titles', title: 'Tournaments won this season', sort: value('titles', 'extra'), format: (team) => team.extra ? String(team.extra.titles) : '—'},
      {key: 'eventsPlayed', label: 'Events', sort: value('eventsPlayed'), format: (team) => whole(team.row?.eventsPlayed)},
      ...(chance ? [{key: 'title', label: 'To win', title: 'Chance to win this event', sort: (team) => chance.get(team.number) ?? null, format: (team) => M.likely(chance.get(team.number) ?? 0)}] : []),
    ], {id: 'preview-' + event.sku, sort: 'solar', limit: 25}));
}
const autoText = (points, season) => {
  const value = S.autoShare(points, 1, season);
  return value !== null ? Math.round(100 * value) + '%' : Number.isFinite(points) ? one(points) + ' AP' : '—';
};

// ---- Team ----
const RATED = [
  ['Overall', (row) => row.score, 'Solar score: how often it would beat the season’s middle team', one],
  ['Scoring', (row) => row.opr, 'OPR: points the team adds to its alliance each match', one],
  ['Defense', (row) => Number.isFinite(row.dpr) ? -row.dpr : null, 'DPR: points opponents score against the team. Lower is better', (value) => one(-value)],
  ['Qualification average', (row) => row.averagePoints, 'Average alliance score in qualifications', one],
  ['Autonomous', (row, extra) => extra?.autoPoints, 'Share of qualification autonomous periods won', null],
  ['Consistency', (row, extra) => !Number.isFinite(extra?.spread) || !row.averagePoints ? null : -extra.spread / row.averagePoints,
    'How steady the scores are compared with their size', (value) => '±' + Math.round(-100 * value) + '%'],
  ['Schedule', (row, extra) => extra?.opponents, 'Average OpenSkill rating of the opponents faced', one],
  ['Driver Skills', (row) => row.driverScore > 0 ? row.driverScore : null, 'Best driver Skills run', whole],
  ['Autonomous Skills', (row) => row.programmingScore > 0 ? row.programmingScore : null, 'Best autonomous Skills run', whole],
];
const place = (value) => value >= .5 ? 'Top ' + Math.max(1, Math.ceil(100 * (1 - value))) + '%' : 'Bottom ' + Math.max(1, Math.ceil(100 * value)) + '%';

// Where the team stands in each part of the game, against every team with at least 5 matches.
let everyone = {};
function ratedParts(number, board, teams, season) {
  const own = board?.get(number);
  if (!own) return [];
  // The same for every team, so it is worked out once for a season's ratings.
  if (everyone.board !== board || everyone.teams !== teams) {
    const field = [...board.values()].filter((row) => row.skill?.matches >= 5);
    everyone = {board, teams, values: RATED.map(([, read]) => S.inOrder(field.map((row) => read(row, teams?.get(row.teamNumber))).filter(Number.isFinite)))};
  }
  return RATED.map(([label, read, note, format], index) => {
    const value = read(own, teams?.get(number));
    if (!Number.isFinite(value)) return null;
    const values = everyone.values[index];
    const share = S.percentile(value, values);
    return share === null ? null : {label, share, note, raw: value, field: values, rank: 1 + values.filter((other) => other > value).length, text: format ? format(value) : autoText(value, season), say: (other) => format ? format(other) : autoText(other, season)};
  }).filter(Boolean);
}

function splits(season) {
  const rows = [['All matches', season], ['Qualifications', season.quals], ['Playoffs', season.elims], ['Last 10', season.recent],
    ['Against the top 100', season.top], ['When favored', season.favored], ['As the underdog', season.underdog],
    ['Close (10 points or fewer)', season.close], ['First 3 matches of an event', season.fresh], ['Right after a loss', season.after], ['On red', season.red], ['On blue', season.blue]].filter(([, row]) => row.matches);
  return '<div class="stat-table"><div class="table-wrap"><table><thead><tr><th scope="col"></th><th scope="col" class="numeric">Record</th><th scope="col" class="numeric">Win %</th>' +
    '<th scope="col" class="numeric">Avg score</th><th scope="col" class="numeric">Avg opponent</th><th scope="col" class="numeric">Margin</th></tr></thead><tbody>' + rows.map(([name, row]) =>
      '<tr><td>' + name + '</td><td class="numeric">' + record(row) + '</td><td class="numeric">' + share(row.wins, row.matches) + '</td><td class="numeric">' + one(row.average) +
      '</td><td class="numeric">' + one(row.conceded) + '</td><td class="numeric">' + signed(row.average - row.conceded) + '</td></tr>').join('') + '</tbody></table></div></div>';
}

// What its wins have in common that its losses do not. Averages over its matches of each kind.
function winLoss(own, number, teams, season, files) {
  const kinds = ['W', 'L'].map((result) => own.games.filter((game) => game.result === result && !game.dq && !game.given));
  if (kinds.some((games) => games.length < 3)) return [];
  const usual = S.mean([...(teams || new Map()).values()].map((row) => row.adds).filter(Number.isFinite)), adds = (list) => list.length && usual !== null ? S.sum(list.map((name) => teams.get(name)?.adds ?? usual)) : null;
  const bonus = (game) => { const parts = files && isVex(season) ? globalThis.solarParts?.of(game.match, season, files(game.match)) : null; return parts ? Number(parts[game.own === game.red ? 'red' : 'blue'].bonus > 0) : null; };
  const percent = (value) => Math.round(100 * value) + '%', few = (values) => values.length < 3 ? null : S.mean(values);
  return [['Its score', (game) => game.own.score, one], ['Their score', (game) => game.other.score, one], ['Its partner adds', (game) => adds(game.partners), one], ['Its opponents add', (game) => adds(game.rivals), one],
    ['Autonomous bonus', bonus, percent], ['Chance beforehand', (game) => game.chance, percent]]
    .map(([label, read, format]) => { const [won, lost] = kinds.map((games) => few(games.map(read).filter(Number.isFinite))); return {label, won, lost, format}; }).filter((row) => row.won !== null && row.lost !== null);
}
const winLossBlock = (rows) => !rows.length ? '' : block('Wins and losses', '', '<div class="stat-table"><div class="table-wrap"><table><thead><tr><th scope="col"></th><th scope="col" class="numeric">When it wins</th><th scope="col" class="numeric">When it loses</th></tr></thead><tbody>' +
  rows.map((row) => '<tr><td>' + row.label + '</td><td class="numeric"><b>' + row.format(row.won) + '</b></td><td class="numeric">' + row.format(row.lost) + '</td></tr>').join('') + '</tbody></table></div></div>');

function teamStats({team, season, matches, board, teams, history, awp, progress, files}) {
  const ratings = ratingsOf(board);
  const top = new Set([...(board || [])].filter(([, row]) => row.rank <= 100).map(([number]) => number));
  const own = S.teamSeason(matches, team.number, {ratings, top});
  if (!own.matches) return '<p class="status">No scored matches this season.</p>';
  const row = board?.get(team.number), extra = teams?.get(team.number);
  const parts = ratedParts(team.number, board, teams, season);
  const luck = own.expected === null ? null : own.actual - own.expected;
  const steps = progress?.path(team.number) || [], names = new Map(matches.map((match) => [match.event?.id, match.event?.name]));
  const rated = (history?.events || []).filter((entry) => Number.isFinite(entry.rating) && Number.isFinite(entry.mean));

  return '<div class="stats stat-tiles">' + tile('Win rate', share(own.wins, own.matches), record(own) + ' in ' + own.matches + ' matches') +
    tile('Average score', one(own.average), 'Average alliance score, playoffs included') + tile('Median score', one(own.median), 'Half of its matches were higher, half lower') +
    (Number.isFinite(extra?.adds) ? tile('Adds now', one(extra.adds), 'Points it is likely to add to its alliance’s next score') : '') +
    tile('High score', whole(own.high)) + tile('Average margin', signed(own.average - own.conceded), 'Average score minus average opponent score') +
    tile('Score spread', '±' + one(own.spread), 'How far its scores usually land from the average. Lower is steadier') +
    (row ? tile('OPR', one(row.opr), 'Points it adds to its alliance each match, averaged over its events') + tile('DPR', one(row.dpr), 'Points opponents score against it. Lower is better') +
      tile('CCWM', signed(row.ccwm), 'OPR minus DPR') : '') +
    (Number.isFinite(extra?.autoPoints) ? tile('Autonomous won', autoText(extra.autoPoints, season), 'Share of qualification autonomous periods won. Ties count half') : '') +
    (Number.isInteger(awp?.awp) && awp.countedDivisions ? tile('AWPs', awp.awp + (awp.missingDivisions ? '+' : ''), 'Autonomous Win Points from official standings') : '') +
    tile('Best streak', own.bestStreak + (own.bestStreak === 1 ? ' win' : ' wins'), own.streak ? 'Now: ' + own.streak.length + ({W: ' won', L: ' lost', T: ' tied'})[own.streak.result] + ' in a row' : '') +
    (extra ? tile('Tournaments won', extra.titles) : '') +
    (luck !== null ? tile('Wins vs predicted', signed(luck), 'Won ' + own.actual + ' of ' + own.forecast + ' predicted matches; the predictions expected ' + one(own.expected)) : '') +
    (own.opponents !== null ? tile('Opponents', one(own.opponents), 'Average OpenSkill rating of the teams it faced') : '') +
    (own.partners !== null ? tile('Partners', one(own.partners), 'Average OpenSkill rating of its alliance partners') : '') + '</div>' +
    (globalThis.solarScout?.teamBlock(team.number, season) || '') + '<section class="team-photos" data-team-photos hidden></section>' +
    block('Every match', '', S.plots.teamTimeline(own.games, shortMatch, (match) => shortEvent(match.event?.name))) +
    (globalThis.solarResearch?.facedBlock(team.number, season, matches, board) || '') +
    (parts.length ? block('Compared with every team', 'Yellow is ' + escape(team.number) + '.',
      '<div class="strip-list">' + parts.map((part) => '<div data-tip="' + escape(part.note) + '"><span>' + part.label + '</span>' + S.plots.strip(part.raw, part.field) + '<b>' + part.text + '</b><small>' +
        '#' + part.rank.toLocaleString('en-US') + ' of ' + part.field.length.toLocaleString('en-US') + '</small><small>' + place(part.share) + '</small></div>').join('') + '</div>') : '') +
    (globalThis.solarParts?.teamBlock(team.number, season, matches, files) || '') +
    (steps.length > 1 ? block('Points added by event', '', S.plots.addedTimeline([{number: team.number, steps, tone: 'sun'}], monthDay, (id) => shortEvent(names.get(id)))) : '') +
    (rated.length > 1 ? block('Skill over the season', '', S.plots.ratingTimeline(rated, monthDay, (entry) => shortEvent(entry.name))) : '') +
    alikeBlock(team.number, season, board, teams) +
    '<div class="insight-columns two">' + winLossBlock(winLoss(own, team.number, teams, season, files)) + block('Season splits', '', splits(own)) + '</div>' + (globalThis.solarResearch?.pastBlock(team.number, season) || '');
}
// Teams whose numbers look the most like this one's, for scouting ideas and fair comparisons.
function alikeBlock(number, season, board, teams) {
  const near = globalThis.solarExplore?.alike(number, board, teams) || [];
  if (!near.length) return '';
  const rows = [{number, row: board.get(number), extra: teams?.get(number), own: true}, ...near].map((row, at) => ({...row, near: at}));
  return block('Similar teams', '', S.table(rows, [
    {key: 'near', label: '#', title: 'The most alike first', low: true, format: (row) => row.near || ''},
    {...teamColumn(season), format: (row) => (row.own ? '<b>' : '') + teamLink(row.number, season) + (row.own ? '</b>' : '') + '<small>' + escape(row.row.teamName || '') + '</small>'},
    {key: 'rank', label: 'Solar rank', low: true, sort: (row) => row.row.rank, format: (row) => '#' + row.row.rank.toLocaleString('en-US')}, {key: 'adds', label: 'Adds', title: 'Points it is likely to add to its alliance’s next score', sort: (row) => row.extra?.adds ?? null, format: (row) => one(row.extra?.adds)},
    {key: 'average', label: 'Avg score', sort: (row) => row.row.averagePoints, format: (row) => one(row.row.averagePoints)}, {key: 'spread', label: 'Spread', title: 'How far its scores usually land from the average', sort: (row) => row.extra?.spread ?? null, format: (row) => Number.isFinite(row.extra?.spread) ? '±' + one(row.extra.spread) : '—'},
    {key: 'wins', label: 'Won', sort: (row) => row.row.skill.wins / row.row.skill.matches, format: (row) => share(row.row.skill.wins, row.row.skill.matches)}, {key: 'skills', label: 'Skills', sort: (row) => row.row.combinedScore || null, format: (row) => row.row.combinedScore ? whole(row.row.combinedScore) : '—'},
  ], {id: 'alike-' + number, sort: 'near'}));
}

// How kind the schedule was: how much more its partners add than usual, and how much less its opponents
// do, both from this event's own OPR. In points a match, qualifications only.
function scheduleLuck(games, standings) {
  const adds = new Map(standings.filter((row) => Number.isFinite(row.opr)).map((row) => [row.team.number, row.opr])), usual = S.mean([...adds.values()]), found = new Map();
  if (adds.size < 12) return [];
  for (const game of games) {
    if (game.match.round !== 'qualification') continue;
    for (const side of [game.red, game.blue]) for (const team of side.teams) {
      const extra = (list) => S.sum(list.map((entry) => (adds.get(entry.number) ?? usual) - usual)), row = found.get(team.number) || {number: team.number, partners: [], opponents: []};
      row.partners.push(extra(side.teams.filter((entry) => entry !== team))); row.opponents.push(extra((side === game.red ? game.blue : game.red).teams)); found.set(team.number, row);
    }
  }
  return [...found.values()].filter((row) => row.partners.length > 2).map((row) => ({number: row.number, partners: S.mean(row.partners), opponents: S.mean(row.opponents), luck: S.mean(row.partners) - S.mean(row.opponents)})).sort((a, b) => b.luck - a.luck);
}
function luckBlock(games, standings, season) {
  const rows = scheduleLuck(games, standings), ranks = new Map(standings.map((row) => [row.team.number, row.rank]));
  if (rows.length < 12) return '';
  const own = globalThis.solarProfile?.team, mine = rows.findIndex((row) => row.number === own), list = (part) => '<ol class="team-list">' + part.map((row) => '<li>' + teamLink(row.number, season) + '<small>partners ' + signed(row.partners) + ', opponents ' + signed(row.opponents) + (ranks.get(row.number) > 0 ? ', finished #' + ranks.get(row.number) : '') + '</small><b>' + signed(row.luck) + '</b></li>').join('') + '</ol>';
  return block('Schedule luck', 'Points per match.' + (mine >= 0 ? ' Yours: <b>' + signed(rows[mine].luck) + '</b>, the ' + (mine < rows.length / 2 ? 'luckiest #' + (mine + 1) : 'hardest #' + (rows.length - mine)) + ' of ' + rows.length + '.' : ''), '<div class="insight-columns two">' + '<div><h3>Easiest</h3>' + list(rows.slice(0, 6)) + '</div><div><h3>Hardest</h3>' + list(rows.slice(-6).reverse()) + '</div></div>');
}
// What teams had to do to finish where they did: the usual numbers of each group of final ranks.
function neededBlock(lines, ranks) {
  const rows = lines.map((row) => ({...row, place: row.rank ?? ranks.get(row.number)})).filter((row) => row.place > 0 && Number.isFinite(row.average));
  if (rows.length < 20) return '';
  const groups = [[1, 4], [5, 8], [9, 16], [17, 32], [33, 9999]].map(([from, to]) => ({from, to, rows: rows.filter((row) => row.place >= from && row.place <= to)})).filter((group) => group.rows.length > 1);
  const middle = (group, read) => { const found = group.rows.map(read).filter(Number.isFinite); return found.length ? S.median(found) : null; };
  const table = groups.map((group) => ({...group, won: 100 * S.sum(group.rows.map((row) => row.wins + row.ties / 2)) / S.sum(group.rows.map((row) => row.wins + row.losses + row.ties)), average: middle(group, (row) => row.average), opr: middle(group, (row) => row.opr), awp: middle(group, (row) => Number.isFinite(row.awp) ? row.awp : NaN)}));
  return block('Numbers by rank', '', S.table(table, [
    {key: 'from', label: 'Final rank', low: true, format: (row) => row.to > 999 ? row.from + ' and below' : row.from + '–' + Math.min(row.to, rows.length)},
    {key: 'won', label: 'Won', format: (row) => Math.round(row.won) + '%'}, {key: 'average', label: 'Avg score', format: (row) => one(row.average)},
    {key: 'opr', label: 'OPR', title: 'Points a team adds to its alliance, worked out from every score', format: (row) => one(row.opr)}, ...(table.some((row) => row.awp !== null) ? [{key: 'awp', label: 'AWPs', title: 'Autonomous Win Points', format: (row) => row.awp === null ? '—' : one(row.awp)}] : []),
  ], {id: 'needed-' + rows.length}));
}
// Teams whose alliances scored more in the second half of their qualification matches than in the
// first, after taking off what the whole event gained.
function growth(games) {
  const own = new Map();
  for (const game of [...games].filter((entry) => entry.match.round === 'qualification').sort((a, b) => String(a.match.started || a.match.scheduled || '').localeCompare(String(b.match.started || b.match.scheduled || '')))) {
    for (const side of [game.red, game.blue]) for (const team of side.teams) if (!side.disqualifiedTeamIds?.includes(team.id)) own.set(team.number, [...(own.get(team.number) || []), side.score]);
  }
  const rows = [...own].filter(([, scores]) => scores.length >= 6).map(([number, scores]) => { const half = Math.floor(scores.length / 2), before = S.mean(scores.slice(0, half)), after = S.mean(scores.slice(-half)); return {number, before, after}; });
  const drift = S.mean(rows.map((row) => row.after - row.before));
  return {drift, rows: rows.map((row) => ({...row, gain: row.after - row.before - drift})).sort((a, b) => b.gain - a.gain)};
}
function growthBlock(games, season) {
  const {rows} = growth(games);
  if (rows.length < 16) return '';
  const list = (part) => '<ol class="team-list">' + part.map((row) => '<li>' + teamLink(row.number, season) + '<small>average ' + whole(row.before) + ', then ' + whole(row.after) + '</small><b>' + signed(row.gain) + '</b></li>').join('') + '</ol>';
  return block('First half to second half', 'Average score in qualifications, next to the whole event.', '<div class="insight-columns two"><div><h3>Went up</h3>' + list(rows.slice(0, 6)) + '</div><div><h3>Went down</h3>' + list(rows.slice(-6).reverse()) + '</div></div>');
}
// Minutes each match started after its planned time, in the order played.
function lateness(matches) {
  return matches.map((match) => ({match, at: Date.parse(match.started || ''), late: (Date.parse(match.started || '') - Date.parse(match.scheduled || '')) / 6e4})).filter((row) => Number.isFinite(row.late) && Math.abs(row.late) < 360).sort((a, b) => a.at - b.at);
}
function paceBlock(matches) {
  const rows = lateness(matches);
  if (rows.length < 10) return '';
  const gaps = rows.slice(1).map((row, index) => (row.at - rows[index].at) / 6e4).filter((gap) => gap > .2 && gap < 60), lates = rows.map((row) => row.late), say = (late) => Math.abs(late) < 1 ? 'on time' : Math.round(Math.abs(late)) + ' min ' + (late > 0 ? 'late' : 'early'), low = Math.min(0, ...lates), high = Math.max(5, ...lates), step = S.plots.ticks(low, high, 4).step;
  return block('Schedule', 'A match every <b>' + one(S.median(gaps)) + ' min</b>. Latest: <b>' + say(rows.at(-1).late) + '</b>. Worst: <b>' + say(high === 5 ? Math.max(...lates) : high) + '</b>.',
    S.plots.figure({height: 230, label: 'Minutes behind schedule, match by match', x: {min: 0, max: rows.length + 1, title: 'Matches in the order played'}, y: {min: step * Math.floor(low / step), max: step * Math.ceil(high / step), unit: 'minutes late'},
      layers: [{type: 'line', tone: 'main', points: rows.map((row, index) => [index + 1, row.late])}, {type: 'dots', size: 2.2, data: rows.map((row, index) => ({x: index + 1, y: row.late, tip: shortMatch(row.match) + '\n' + say(row.late).replace(/^./, (letter) => letter.toUpperCase())}))}]}));
}

const monthDay = S.shortDay;

// Every event the team has played, filled in as each event's official standings arrive.
function teamEvents({team, season, events, matches, details, history}) {
  const after = new Map((history?.events || []).map((entry) => [entry.eventId, entry]));
  const rows = events.map((event) => {
    const own = matches.filter((match) => match.event.id === event.id);
    const games = S.teamSeason(own, team.number);
    const found = details.get(event.id);
    const row = found?.standing;
    const count = row ? row.wins + row.losses + row.ties : 0;
    const finish = S.alliances(S.played(own)).find((entry) => entry.teams.includes(team.number));
    return {event, games, row, teams: found?.teams ?? null, loading: !found, skills: found?.skills ?? null, awards: found?.awards || [], finish,
      autos: row ? S.autoShare(row.ap, count, season) : null, awp: row ? S.autoWinPoints(row, isLeague(event), season) : null, after: after.get(event.id)};
  }).filter((row) => row.games.matches || row.row || row.skills?.score);
  if (!rows.length) return '<p class="status">No events with results yet this season.</p>';
  const wait = (row, value) => row.loading ? '<span class="muted">…</span>' : value;
  const latest = new Map(rows.map((row) => [row, Date.parse(row.event.start) || 0]));
  return S.table(rows, [
    {key: 'date', label: 'Event', text: true, className: 'stat-event', sort: (row) => latest.get(row), format: (row) => eventLink(row.event.sku, row.event.name, season) + '<small>' + escape(dateRange(row.event)) + '</small>'},
    {key: 'rank', label: 'Rank', low: true, title: 'Qualification rank', sort: (row) => row.row?.rank ?? null, format: (row) => wait(row, row.row?.rank > 0 ? row.row.rank + ' <small class="inline">of ' + row.teams + '</small>' : '—')},
    {key: 'record', label: 'Quals', sort: (row) => row.games.quals.wins - row.games.quals.losses, format: (row) => record(row.games.quals)},
    {key: 'finish', label: 'Playoffs', text: true, sort: (row) => row.finish ? -(row.finish.stage + (row.finish.champion ? .5 : 0)) : 9, format: (row) => row.finish ? (row.finish.champion ? '<b>Champions</b>' : row.finish.finish) + '<small>' + record(row.games.elims) + '</small>' : '—'},
    {key: 'average', label: 'Avg', title: 'Average alliance score', sort: (row) => row.games.average, format: (row) => one(row.games.average)},
    {key: 'high', label: 'High', sort: (row) => row.games.high, format: (row) => whole(row.games.high)},
    {key: 'opr', label: 'OPR', sort: (row) => row.row?.opr ?? null, format: (row) => wait(row, one(row.row?.opr))},
    {key: 'dpr', label: 'DPR', low: true, sort: (row) => row.row?.dpr ?? null, format: (row) => wait(row, one(row.row?.dpr))},
    {key: 'ccwm', label: 'CCWM', sort: (row) => row.row?.ccwm ?? null, format: (row) => wait(row, signed(row.row?.ccwm))},
    {key: 'autos', label: 'Auto', title: 'Share of autonomous periods won. Ties count half', format: (row) => wait(row, row.autos === null ? '—' : Math.round(100 * row.autos) + '%')},
    {key: 'awp', label: 'AWP', format: (row) => wait(row, row.awp ?? '—')},
    {key: 'skills', label: 'Skills', title: 'Best driver run plus best autonomous run', sort: (row) => row.skills?.score ?? null, format: (row) => wait(row, row.skills ? row.skills.score + '<small>' + row.skills.driver + ' + ' + row.skills.programming + '</small>' : '—')},
    {key: 'after', label: 'Rating after', title: 'OpenSkill once the event was over', sort: (row) => row.after?.rating ?? null, format: (row) => row.after ? one(row.after.rating) + (row.after.rank ? '<small>#' + row.after.rank.toLocaleString('en-US') + '</small>' : '') : '—'},
    {key: 'awards', label: 'Awards', text: true, className: 'stat-awards', sort: (row) => -row.awards.length, format: (row) => wait(row, row.awards.length ? row.awards.map(escape).join('<br>') : '—')},
  ], {id: 'team-events-' + team.number, sort: 'date', down: true});
}
// One event's official numbers for one team.
// One team at one event, for the pop-up behind a standings row: the record first, then where each
// number sits among the teams of its division. [divisions]: the event's answers, one per division.
function teamAtEvent({team, event, matches, divisions, supplements, failed, pending, standingsPending}) {
  const season = event.seasonId, number = team.number, own = S.teamSeason(matches, number), league = isLeague(event);
  const ranked = divisions.map((data) => ({data, row: data.standings?.find((entry) => entry.team.number === number)})).filter(({row}) => row).sort((a, b) => (b.row.wins + b.row.losses) - (a.row.wins + a.row.losses))[0];
  const row = ranked?.row, rows = ranked?.data.standings || [], played = row ? row.wins + row.losses + row.ties : 0, everyone = [...new Map([...divisions.flatMap((data) => data.matches || []), ...matches].map((match) => [match.id, match])).values()];
  const finish = S.alliances(S.played(everyone), rows).find((entry) => entry.teams.includes(number)), over = Date.parse(event.end || event.start) + 864e5 < Date.now();
  const skills = skillsTotals(supplements?.skills).find((entry) => entry.number === number), awards = (supplements?.awards || []).filter((award) => award.recipients?.some((name) => String(name).toUpperCase() === number.toUpperCase()));
  const outs = own.games.filter((game) => game.dq).length, quals = row && played ? row : own.quals, luck = own.expected === null ? null : own.actual - own.expected;
  // The official qualification record settles filler matches that do not count.
  const total = row && played ? {wins: row.wins + own.elims.wins, losses: row.losses + own.elims.losses, ties: row.ties + own.elims.ties} : own, count = total.wins + total.losses + total.ties;
  const main = '<div class="stats stat-tiles">' + tile('Record', count ? record(total) : '—', 'Wins, losses and ties, playoffs included', count ? percent((total.wins + total.ties / 2) / count) + ' won' : '') +
    (row?.rank > 0 ? tile('Qualification rank', '#' + row.rank, '', 'of ' + rows.length) : '') + (quals && (quals.wins + quals.losses + quals.ties) ? tile('Qualifications', record(quals)) : '') +
    (finish ? tile('Playoffs', finish.champion ? 'Champions' : escape(finish.finish), '', own.elims.matches ? record(own.elims) : '') : over && row && everyone.some(S.isElimination) ? tile('Playoffs', 'Not picked') : '') +
    tile('Average score', one(own.average), 'Average score of its alliances') + tile('Average against', one(own.conceded), 'Average score of the other alliances') + tile('High score', whole(own.high ?? row?.highScore)) + (own.matches > 1 ? tile('Low score', whole(own.low)) : '') +
    (luck !== null ? tile('Wins vs predicted', signed(luck), 'Won ' + own.actual + ' of ' + own.forecast + '. The predictions expected ' + one(own.expected)) : '') +
    (own.close.matches ? tile('Close matches', record(own.close), 'Decided by 10 points or fewer') : '') + (outs ? tile('Disqualified', outs, isFtc(season) ? 'Earned no ranking points there' : 'Counts as a loss, even when its alliance scored more') : '') + '</div>';
  // Every number next to the same number of all the other teams in the division.
  const field = (label, note, read, format = one, low = false) => {
    const value = row && read(row), all = rows.map(read).filter(Number.isFinite);
    if (!Number.isFinite(value) || all.length < 8 || new Set(all).size < 3) return '';
    const ahead = 1 + all.filter((other) => low ? other < value : other > value).length;
    return '<div data-tip="' + escape(note) + '"><span>' + label + '</span>' + S.plots.strip(value, all, {low}) + '<b>' + format(value) + '</b><small>#' + ahead + ' of ' + all.length + '</small></div>';
  };
  const games = (entry) => entry.wins + entry.losses + entry.ties;
  const strips = [field('Points it adds (OPR)', 'Points a team adds to its alliance each match', (entry) => entry.opr), field('Points against (DPR)', 'Points opponents score against it. Lower is better', (entry) => entry.dpr, one, true),
    field('Margin (CCWM)', 'OPR minus DPR', (entry) => entry.ccwm), field('Average score', 'Average alliance score in qualifications', (entry) => entry.averagePoints), field('High score', 'Best alliance score', (entry) => entry.highScore, whole),
    field('Autonomous won', 'Share of autonomous periods won. Ties count half', (entry) => S.autoShare(entry.ap, games(entry), season), percent), field('Schedule (SP)', 'Strength of Schedule Points: higher means harder opponents', (entry) => games(entry) ? entry.sp / games(entry) : null),
    field('OpenSkill here', 'Solar’s strength estimate from this division’s matches', (entry) => entry.skill?.rating)].filter(Boolean).join('');
  const extra = row ? S.autoWinPoints(row, league, season) : null, posted = (value) => Number.isFinite(value) && value >= 0 ? whole(value) : '—';
  const skillsHtml = skills ? '<div class="stats stat-tiles">' + tile('Skills', skills.score, 'Best driver run plus best autonomous run', skills.rank > 0 && Number.isFinite(skills.rank) ? '#' + skills.rank : '') + tile('Driver', skills.driver) + tile(autoWord(season), skills.programming) + '</div>' : '<p class="status">' + (supplements ? 'No Skills runs here.' : failed ? 'Skills could not load.' : 'Loading Skills…') + '</p>';
  return '<div class="stats-page team-at-event"><p class="scout-links">' + teamLink(number, season) + ' ' + (isVex(season) ? '<a href="/event/' + encodeURIComponent(event.sku) + '?season=' + encodeURIComponent(season) + '#watch">Watch</a> ' : '') + eventLink(event.sku, 'Open event', season) + '</p>' + main +
    (awards.length ? '<p class="stat-read"><b>Won:</b> ' + awards.map((award) => escape(String(award.title || 'Award').replace(/\s*\((?:[A-Z0-9]+\/)*[A-Z0-9]+\)\s*$/, ''))).join(', ') + '</p>' : '') +
    (strips ? block('Compared with the field', 'Yellow is ' + escape(number) + '.', '<div class="strip-list">' + strips + '</div>') : pending ? skeletonTable(['', '', '', ''], 4) : standingsPending ? '<p class="status">Standings are not posted yet. <button type="button" id="retryTeamStandings">Retry</button></p>' : '') +
    (row ? block('Ranking points', '', '<div class="stats stat-tiles">' + tile(isVex(season) ? 'Win Points (WP)' : 'Ranking Points (RP)', posted(row.wp), 'What teams are ranked by', played ? one(row.wp / played) + ' a match' : '') + (!isVex(season) ? '' : tile('Autonomous Points (AP)', posted(row.ap), 'First tie-break', played ? one(row.ap / played) + ' a match' : '') + tile('Schedule Points (SP)', posted(row.sp), 'Second tie-break', played ? one(row.sp / played) + ' a match' : '')) + (Number.isFinite(extra) ? tile('Autonomous Win Points', extra, 'Extra Win Points earned in autonomous') : '') + '</div>') : '') +
    (own.matches > 2 ? block('Every match', '', S.plots.teamTimeline(own.games, shortMatch, () => '')) : '') + (isFtc(season) ? '' : block('Skills', '', skillsHtml)) +
    block('Matches', '', matchTable(matches, season, true, team.id)) + '</div>';
}

async function teamEventDetail(team, event, divisions) {
  const [results, extras] = await Promise.all([
    Promise.all((divisions.length ? divisions : [undefined]).map((division) =>
      api('event', {sku: event.sku, ...(division === undefined ? {} : {division})}, {quick: true}).catch(() => null))),
    api('event', {sku: event.sku, scouting: 1}, {quick: true}).catch(() => null),
  ]);
  // The ranked division is the one with qualifications; a FINAL division has none.
  const ranked = results.filter(Boolean).map((data) => ({data, standing: data.standings?.find((row) => row.team.number === team.number)}))
    .filter(({standing}) => standing?.rank > 0).sort((a, b) => (b.standing.wins + b.standing.losses) - (a.standing.wins + a.standing.losses))[0];
  // A league's sessions count differently, so its standings cannot show who was disqualified.
  const dqs = new Map(isLeague(event) ? [] : results.filter((data) => data && !data.partial).flatMap((data) => [...S.disqualifications(data.matches, data.standings)]));
  return {standing: ranked?.standing, teams: ranked?.data.standings.length ?? null, dqs,
    skills: skillsTotals(extras?.skills).find((row) => row.number === team.number) || null,
    awards: (extras?.awards || []).filter((award) => award.recipients?.some((name) => String(name).toUpperCase() === team.number.toUpperCase()))
      .map((award) => String(award.title || 'Award').replace(/\s*\((?:[A-Z0-9]+\/)*[A-Z0-9]+\)\s*$/, ''))};
}

function teamPeople({team, season, matches, board}) {
  const own = S.teamSeason(matches, team.number, {ratings: ratingsOf(board)});
  if (!own.matches) return '<p class="status">No scored matches yet.</p>';
  const columns = (words) => [
    {...teamColumn(season), format: (row) => teamLink(row.number, season) + '<small>' + escape(board?.get(row.number)?.teamName || '') + '</small>'},
    {key: 'rating', label: 'OpenSkill', format: (row) => one(row.rating)},
    {key: 'solar', label: 'Solar rank', low: true, sort: (row) => board?.get(row.number)?.rank ?? null, format: (row) => board?.get(row.number)?.rank ? '#' + board.get(row.number).rank.toLocaleString('en-US') : '—'},
    {key: 'matches', label: words[0], format: (row) => String(row.matches)},
    {key: 'record', label: words[1], sort: (row) => row.wins - row.losses, format: (row) => record(row)},
    {key: 'average', label: 'Avg score', title: 'Average score of this team’s alliance in those matches', format: (row) => one(row.average)},
    {key: 'conceded', label: 'Avg opponent', low: true, format: (row) => one(row.conceded)},
  ];
  const place = (row) => board?.get(row.number)?.rank ?? Infinity;
  const beaten = own.rivalList.filter((row) => row.wins).sort((a, b) => place(a) - place(b) || (b.rating ?? -99) - (a.rating ?? -99)).slice(0, 5);
  return (beaten.length ? '<p class="stat-read"><b>Best teams beaten:</b> ' + beaten.map((row) => teamLink(row.number, season) + (board?.get(row.number)?.rank ? ' <span class="muted">#' +
    board.get(row.number).rank.toLocaleString('en-US') + '</span>' : '')).join(', ') + '</p>' : '') +
    block('Partners', '', S.table(own.partnerList, columns(['Together', 'Record']), {id: 'partners-' + team.number, sort: 'rating', down: true, limit: 12})) +
    block('Opponents', '', S.table(own.rivalList, columns(['Met', 'Record']), {id: 'rivals-' + team.number, sort: 'rating', down: true, limit: 12}));
}

globalThis.solarScouting = {signedUp, worthSeeing, winLoss, rosterTable, scheduleLuck, growth, lateness, teamAtEvent, ratedParts, event, preview, teamStats, teamEvents, teamEventDetail, teamPeople, seasonFile, seasonBoard, seasonChances, markChances, seasonTeams, seasonProgress, seasonEvents,
  matchLine, skillsTotals, eventLines, ratingsOf, record, one, whole, share, signed, tile, block, autoText, teamColumn, monthDay, place};
})();
