// Insights, Awards tab: who has won what this season, the championship spots teams earned with it, and how
// strong the teams that win each award are. From awards/<season>.json (scripts/find-awards.mjs).
globalThis.solarAwards = (() => {
const S = globalThis.solarStats;
const count = (value) => Number(value || 0).toLocaleString('en-US');
// Excellence is judged for each grade; for a team it is the same award.
const baseOf = (title) => title.replace(/, (?:High School|Middle School|Blended)$/i, '');
const topAward = (season) => isFtc(season) ? 'Inspire Award' : 'Excellence Award';
function kindOf(title, season) {
  const name = baseOf(title);
  if (/^(tournament champions?|winning alliance|division winner|division champions?)$/i.test(name)) return 'champion';
  if (/^(tournament finalists?|finalist alliance|division finalists?)$/i.test(name)) return 'finalist';
  if (/semi-?finalist/i.test(name) && !/dean/i.test(name)) return 'semifinalist';
  if (/skills|solo match/i.test(name)) return /champion|winner|1st/i.test(name) ? 'skills' : 'other';
  return name === topAward(season) ? 'top' : 'judged';
}
// Every win as one row: {sku, day, title, kind, teams, spots}.
function open(file, season) {
  if (!file?.events) return null;
  const wins = [];
  for (const [sku, [day, rows]] of Object.entries(file.events)) for (const [title, teams, spots] of rows) wins.push({sku, day, title: baseOf(file.titles[title]), kind: kindOf(file.titles[title], season), teams, spots: (spots || []).map((at) => file.spots[at])});
  return {wins, events: Object.keys(file.events).length};
}
// Number → how often it won each kind, with its newest win.
function byTeam(wins) {
  const teams = new Map();
  for (const win of wins) for (const number of win.teams) {
    if (!teams.has(number)) teams.set(number, {number, all: 0, champion: 0, finalist: 0, semifinalist: 0, top: 0, skills: 0, judged: 0, other: 0, last: win});
    const row = teams.get(number);
    row.all++; row[win.kind]++;
    if (win.day > row.last.day) row.last = win;
  }
  return [...teams.values()];
}
// What each spot was earned with: one row for each team and championship, its first win.
function spotRows(wins) {
  const rows = new Map();
  for (const win of [...wins].sort((a, b) => a.day < b.day ? -1 : 1)) for (const spot of win.spots) for (const number of win.teams) { const key = number + '|' + spot; if (!rows.has(key)) rows.set(key, {number, spot, win}); }
  return [...rows.values()];
}

// The season's wins, read once.
const seasons = new Map();
const seasonOf = (season) => { if (!seasons.has(season)) seasons.set(season, globalThis.solarScouting.seasonFile('awards', season).then((file) => { const data = open(file, season); if (!data) { seasons.delete(season); return null; } data.teams = new Map(byTeam(data.wins).map((row) => [row.number, row])); data.spots = new Map(); for (const row of spotRows(data.wins)) data.spots.set(row.number, [...data.spots.get(row.number) || [], row]); return data; })); return seasons.get(season); };
const dayText = (value) => new Date(value + 'T00:00:00Z').toLocaleDateString('en-US', {month: 'short', day: 'numeric', timeZone: 'UTC'});
// A spot is a kind of championship, or one event by its code.
const spotName = (spot, names, season) => names.has(spot) ? eventLink(spot, shortEvent(names.get(spot)), season) : escape(spot === 'Event Region Championship' ? 'Region championship' : spot);
// On a team's page: the championships it has a spot at, then every award.
function teamBlock(number, season, data, events) {
  const wins = data.wins.filter((win) => win.teams.includes(number)).sort((a, b) => a.day < b.day ? 1 : -1), spots = data.spots.get(number) || [];
  if (!wins.length) return '';
  const names = new Map([...events.values()].map((event) => [event.sku, event.name])), line = (win) => '<li><b>' + escape(win.title) + '</b><span>' + eventLink(win.sku, shortEvent(names.get(win.sku) || win.sku), season) + '</span><small>' + dayText(win.day) + '</small></li>', list = wins.map(line);
  return globalThis.solarScouting.block('Awards', '', (spots.length ? '<p class="team-spots">Qualified for ' + spots.map((row) => '<b>' + spotName(row.spot, names, season) + '</b>').join(', ') + '</p>' : '') + '<ol class="award-lines">' + list.slice(0, 3).join('') + '</ol>' +
    (list.length > 3 ? '<details class="record-more"><summary>Show ' + (list.length - 3) + ' more</summary><ol class="award-lines">' + list.slice(3).join('') + '</ol></details>' : ''));
}

// Spots nobody earned go to the best Skills teams of the region: [rows] of one grade without a spot yet, in line.
const inLine = (rows, region, qualified) => rows.filter((row) => (row.eventRegion || row.region) === region && row.combinedScore > 0 && !qualified.has(row.teamNumber)).sort((a, b) => a.rank - b.rank).map((row, at) => ({...row, number: row.teamNumber, line: at + 1}));
const GRADES = ['High School', 'Middle School'];
// How far a team is from a spot by Skills: its place among the region's teams without one, who is right
// ahead, and the points that would pass them. Null without a score or a region.
function placeInLine(rows, number, qualified) {
  const own = rows.find((row) => row.teamNumber === number), region = own && (own.eventRegion || own.region);
  if (!region || !(own.combinedScore > 0) || qualified.has(number)) return null;
  const line = inLine(rows, region, qualified), at = line.findIndex((row) => row.number === number), ahead = line.slice(0, at).filter((row) => row.combinedScore > own.combinedScore).at(-1);
  return {region, place: at + 1, of: line.length, ahead: ahead || null, points: ahead ? ahead.combinedScore - own.combinedScore + 1 : 0, near: line.slice(Math.max(0, at - 2), at + 3)};
}
// On My team: the spots it has earned, or where it stands without one.
async function ownPath({team, season, info, calendar}) {
  const data = await seasonOf(season);
  if (!data) return '';
  const names = new Map((await calendar).map((event) => [event.sku, event.name])), spots = data.spots.get(team) || [], C = globalThis.solarScouting, title = 'Championship spot';
  if (spots.length) return C.block(title, '', '<ul class="path-spots">' + spots.map((row) => '<li><b>' + spotName(row.spot, names, season) + '</b><span>' + escape(row.win.title) + ', ' + eventLink(row.win.sku, shortEvent(names.get(row.win.sku) || row.win.sku), season) + '</span><small>' + dayText(row.win.day) + '</small></li>').join('') + '</ul>');
  if (isFtc(season)) return '';
  const rows = await recentApi('skills', {seasonId: season, gradeLevel: info.grade === 'Middle School' ? 'Middle School' : 'High School'}, 10).catch(() => []), found = placeInLine(rows, team, data.spots), word = isRecf(season) ? 'Solo' : 'Skills';
  if (!found) return '';
  return C.block(title, '', '<p class="path-line"><b>#' + count(found.place) + '</b> in line by ' + word + ' in ' + escape(found.region) + (found.ahead ? '. <b>' + found.points + ' more ' + (found.points === 1 ? 'point' : 'points') + '</b> passes ' + teamLink(found.ahead.number, season) : '') + '.</p><ol class="team-list path-near">' +
    found.near.map((row) => '<li' + (row.number === team ? ' class="own"' : '') + '><i>' + row.line + '</i>' + teamLink(row.number, season) + '<small>' + escape(row.teamName || '') + '</small><b>' + row.combinedScore + '</b></li>').join('') + '</ol><p class="my-links"><a class="more-link" href="/#insights/awards/' + encodeURIComponent(found.region) + '">Everyone in line</a></p>');
}

// The teams that already have a spot at the championship of [region], as the field of one event: how it would go
// today. Middle and high school play apart.
function forecast(data, region, board, season) {
  const M = globalThis.solarMatchday, mine = globalThis.solarProfile?.team, fields = new Map();
  for (const [number, spots] of data.spots) {
    const row = board?.get(number);
    if (!row || (row.eventRegion || row.region) !== region || !spots.some((spot) => /region|state|provinc|national/i.test(spot.spot))) continue;
    const grade = row.grade === 'Middle School' ? 'Middle School' : 'High School';
    (fields.get(grade) || fields.set(grade, []).get(grade)).push(number);
  }
  return ['High School', 'Middle School'].filter((grade) => fields.get(grade)?.length >= 12).map((grade) => {
    const event = {sku: 'champs-' + region + grade, name: region + ' championship', kind: 'Championship', seasonId: Number(season)};
    return M.outlookBlock(event, M.outlook(event, fields.get(grade), board), board, mine, 'If the championship were today' + (fields.size > 1 && !isFtc(season) ? ', ' + grade.toLowerCase() : ''));
  }).join('');
}
const chosen = {title: '', region: '', season: 0};
function tab(root, state) {
  const {season, board, calendar} = state, C = globalThis.solarScouting;
  if (chosen.season !== season) Object.assign(chosen, {title: '', region: '', season});
  // The address can name a region: /#insights/awards/Southern California
  if (state.args?.[0] && state.args !== chosen.from) Object.assign(chosen, {from: state.args, region: state.args[0], title: ''});
  if (state.awards === undefined) state.awards = null, seasonOf(season).then((data) => { state.awards = data || false; if (root.isConnected && state.tab === 'awards') tab(root, state); });
  if (!state.awards || board === undefined || calendar === undefined) {
    root.innerHTML = state.awards === false ? '<p class="status">No awards have been collected for this season.</p>' : skeletonTable(['', '', '', ''], 8);
    return;
  }
  const names = new Map((calendar || []).map((event) => [event.sku, event.name])), row = (number) => board?.get(number), home = (number) => row(number)?.eventRegion || row(number)?.region || row(number)?.country || '';
  const day = dayText, where = (win) => eventLink(win.sku, names.get(win.sku) || win.sku, season);
  const all = state.awards.wins, titles = new Map(), regions = new Set();
  for (const win of all) { titles.set(win.title, (titles.get(win.title) || 0) + 1); for (const number of win.teams) if (home(number)) regions.add(home(number)); }
  const wins = all.filter((win) => !chosen.title || win.title === chosen.title), inRegion = (entry) => !chosen.region || home(entry.number) === chosen.region, teams = byTeam(wins).filter(inRegion), spots = spotRows(wins).filter(inRegion);
  const option = (value, label, on) => '<option value="' + escape(value) + '"' + (on ? ' selected' : '') + '>' + escape(label) + '</option>', top = topAward(season).replace(' Award', '');
  const numeric = (key, label, title) => ({key, label, title, format: (entry) => entry[key] ? count(entry[key]) : '—'}), rank = {key: 'rank', label: 'Solar rank', low: true, sort: (entry) => row(entry.number)?.rank ?? null, format: (entry) => row(entry.number)?.rank ? '#' + count(row(entry.number).rank) : '—'};
  const last = {key: 'last', label: 'Latest', text: true, className: 'stat-event', sort: (entry) => entry.last.day, format: (entry) => where(entry.last) + '<small>' + (chosen.title ? '' : escape(entry.last.title) + ', ') + day(entry.last.day) + '</small>'};
  const some = (key) => teams.some((entry) => entry[key]);
  const who = [...titles].filter(([, given]) => given >= 5).map(([title, given]) => {
    const own = all.filter((win) => win.title === title), numbers = [...new Set(own.flatMap((win) => win.teams))], scores = numbers.map((number) => row(number)?.score).filter(Number.isFinite), first = numbers.filter((number) => row(number)?.rank <= 100).length;
    return {title, given, teams: numbers.length, score: scores.length ? S.quantile(scores.sort((a, b) => a - b), .5) : null, first};
  });
  const winners = (teams.length ? C.block(chosen.title ? 'Who has won it' : 'Most awards', '', S.table(teams, [C.teamColumn(season), {key: 'all', label: chosen.title ? 'Times' : 'Awards', format: (entry) => count(entry.all)},
      ...(chosen.title ? [] : [numeric('champion', 'Champion', 'Won the event'), ...(some('finalist') ? [numeric('finalist', 'Finalist')] : []), numeric('top', top, 'The highest judged award'), ...(some('skills') ? [numeric('skills', isRecf(season) ? 'Solo' : 'Skills', 'Best score at the event')] : []), numeric('judged', 'Judged', 'Other judged awards')]), rank, last],
      {id: 'awards-' + season + chosen.title + chosen.region, sort: 'all', down: true, limit: chosen.region ? 10 : 25})) : '<p class="status">Nobody from here has won it yet.</p>'),
    qualified = (spots.length ? C.block('Championship spots earned', '', S.table(spots, [C.teamColumn(season), {key: 'spot', label: 'Spot at', text: true, format: (entry) => spotName(entry.spot, names, season)}, {key: 'title', label: 'Earned with', text: true, sort: (entry) => entry.win.title, format: (entry) => escape(entry.win.title)},
      {key: 'event', label: 'Event', text: true, className: 'stat-event', sort: (entry) => names.get(entry.win.sku) || '', format: (entry) => where(entry.win)}, {key: 'day', label: 'Date', sort: (entry) => entry.win.day, format: (entry) => day(entry.win.day)}],
      {id: 'spots-' + season + chosen.title + chosen.region, sort: 'day', down: true, limit: 15})) : '') +
    (chosen.region && !isFtc(season) ? '<div data-in-line></div>' : '');
  root.innerHTML = '<div class="toolbar"><select data-award="title" aria-label="Award">' + option('', 'All awards', !chosen.title) + [...titles].sort((a, b) => b[1] - a[1]).map(([title]) => option(title, title, title === chosen.title)).join('') + '</select><select data-award="region" aria-label="Region">' + option('', 'All regions', !chosen.region) +
      [...regions].sort((a, b) => a.localeCompare(b)).map((name) => option(name, name, name === chosen.region)).join('') + '</select><span class="count">' + count(state.awards.events) + ' events</span></div>' +
    (chosen.region ? (chosen.title ? '' : forecast(state.awards, chosen.region, board, season)) + qualified + winners : winners + qualified) +
    (chosen.title || chosen.region || who.length < 3 ? '' : C.block('How strong the winners are', '', S.table(who, [{key: 'title', label: 'Award', text: true, format: (entry) => '<b>' + escape(entry.title) + '</b>'}, {key: 'given', label: 'Events', format: (entry) => count(entry.given)}, {key: 'teams', label: 'Different teams', format: (entry) => count(entry.teams)},
      {key: 'score', label: 'Middle Solar score', title: 'Half of its winners are stronger than this, half weaker', format: (entry) => C.one(entry.score)}, {key: 'first', label: 'Won by the top 100', title: 'Teams in the Solar top 100 that have won it', format: (entry) => count(entry.first)}], {id: 'award-strength-' + season, sort: 'score', down: true})));
  const line = root.querySelector('[data-in-line]'), region = chosen.region;
  if (line) Promise.all(GRADES.map((gradeLevel) => recentApi('skills', {seasonId: season, gradeLevel}, 10).catch(() => []))).then((lists) => {
    if (!line.isConnected) return;
    const word = isRecf(season) ? 'Solo' : 'Skills';
    line.innerHTML = lists.map((rows, at) => { const next = inLine(rows, region, state.awards.spots); return next.length ? C.block('Next by ' + word + ', ' + GRADES[at], '', S.table(next, [{key: 'line', label: '', low: true, className: 'rank', format: (entry) => String(entry.line)}, {...C.teamColumn(season), format: (entry) => teamLink(entry.number, season) + '<small>' + escape(entry.teamName || '') + '</small>'},
      {key: 'combinedScore', label: word, format: (entry) => '<b>' + entry.combinedScore + '</b>'}, {key: 'driverScore', label: 'Driver', format: (entry) => count(entry.driverScore)}, {key: 'programmingScore', label: 'Autonomous', format: (entry) => count(entry.programmingScore)},
      {key: 'rank', label: 'World rank', low: true, format: (entry) => '#' + count(entry.rank)}, rank], {id: 'line-' + season + region + at, sort: 'line', limit: 15})) : ''; }).join('');
  });
  root.onchange = (change) => { const key = change.target.dataset.award; if (!key) return; chosen[key] = change.target.value; if (key === 'region') { history.replaceState(history.state, '', '/#insights/awards' + (chosen.region ? '/' + encodeURIComponent(chosen.region) : '')); routed = location.href; } tab(root, state); };
}
return {tab, forecast, inLine, placeInLine, ownPath, season: seasonOf, teamBlock, open, byTeam, spotRows, kindOf};
})();
