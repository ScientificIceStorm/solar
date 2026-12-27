// An event in the seasons before: who won it, and who is back. Events change their names a little every year, so
// the same one is found by the rare words of its name, its city and its place in the calendar.
globalThis.solarPastYears = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting;
const GAMES = /\b(override|push back|high stakes|over under|spin up|tipping point|change up|tower takeover)\b/gi, CLOSE = 75, ENOUGH = .62;
const COMMON = new Set('the a an of at and in for by on vex v5 v5rc vrc vexu robotics robot competition tournament tournaments event events signature high school hs ms middle elementary blended qualifier qualifying only season presented match matches'.split(' '));
const plain = (text) => String(text || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const wordsOf = (name) => new Set((plain(name).replace(GAMES, ' ').replace(/\b(19|20)\d\d(\s*[-–/]\s*(20)?\d\d)?\b/g, ' ').replace(/[’']/g, '').match(/[\p{L}\p{N}]+/gu) || []).filter((word) => !COMMON.has(word)));
function gradeOf(name) {
  const middle = /\b(ms|middle)\b/i.test(name), high = /\b(hs|high)\b/i.test(name);
  return middle && high ? 'both' : middle ? 'middle' : high ? 'high' : '';
}
const dayOf = (date) => { const day = new Date(date); return Date.UTC(2001, day.getUTCMonth(), day.getUTCDate()) / 864e5; };
// The event of [past], a whole season, that [event] was then, or null.
function same(event, past) {
  const words = wordsOf(event.name), grade = gradeOf(event.name), city = plain(event.location?.city), venue = plain(event.location?.venue), skills = /skills only/i.test(event.name);
  const all = past.map((one) => ({one, words: wordsOf(one.name)})), count = new Map();
  for (const row of all) for (const word of row.words) count.set(word, (count.get(word) || 0) + 1);
  const rare = (word) => Math.log((past.length + 1) / ((count.get(word) || 0) + .5));
  let best = null;
  for (const {one, words: other} of all) {
    if (/cancell?ed/i.test(one.name) || (one.location?.country || '') !== (event.location?.country || '') || /skills only/i.test(one.name) !== skills) continue;
    const then = gradeOf(one.name);
    if (grade && then && grade !== then && grade !== 'both' && then !== 'both') continue;
    const apart = Math.abs(dayOf(event.start) - dayOf(one.start)), days = Math.min(apart, 365 - apart);
    if (!(days <= CLOSE)) continue;
    let shared = 0, total = 0;
    for (const word of new Set([...words, ...other])) { const value = rare(word); total += value; if (words.has(word) && other.has(word)) shared += value; }
    const name = total ? shared / total : 0, here = (city && city === plain(one.location?.city) ? .12 : 0) + (venue && venue === plain(one.location?.venue) ? .15 : 0);
    const score = name + here - .15 * days / CLOSE + (grade === then ? .03 : 0);
    if (name >= .35 && score >= ENOUGH && (here || name >= ENOUGH) && (!best || score > best.score)) best = {one, score};
  }
  return best?.one || null;
}
// What came out of a year: who won it, and where every team was seeded and how far it got. [parts] are its
// divisions; the finals between their winners come as one more.
function summary(parts) {
  const teams = new Map(), winners = [], high = [];
  let ended = null;
  const divisions = parts.filter((part) => !isFinals(part));
  for (const part of divisions) {
    const games = S.played(part?.matches || []), standings = part?.standings || [], alliances = S.alliances(games, standings);
    for (const {red, blue} of games) for (const side of [red, blue]) { high.push(side.score); for (const team of side.teams) teams.set(team.number, {seed: null, finish: '', stage: -1}); }
    for (const row of standings) if (teams.has(row.team.number) && row.rank > 0) teams.get(row.team.number).seed = row.rank;
    for (const row of alliances) for (const number of row.teams) Object.assign(teams.get(number) || {}, {finish: (divisions.length > 1 && /^(Champions|Finalists)$/.test(row.finish) ? 'Division ' + row.finish.toLowerCase() : row.finish), stage: row.stage + (row.champion ? .5 : 0), partners: row.teams.filter((other) => other !== number)});
    const first = alliances.find((row) => row.finish === 'Champions'), second = alliances.find((row) => row.finish === 'Finalists');
    if (first) winners.push({division: part.division?.name || '', teams: first.teams});
    if (divisions.length === 1) ended = {champions: first?.teams || [], finalists: second?.teams || []};
  }
  for (const part of parts.filter(isFinals)) {
    const alliances = S.alliances(S.played(part.matches || [])), first = alliances.find((row) => row.finish === 'Champions'), second = alliances.find((row) => row.finish === 'Finalists');
    if (!first) continue;
    ended = {champions: first.teams, finalists: second?.teams || []};
    for (const [row, stage] of [[first, 50], [second, 40]]) for (const number of row?.teams || []) Object.assign(teams.get(number) || {}, {finish: row.finish, stage});
  }
  return teams.size ? {teams, winners, missing: divisions.some((part) => !part.matches?.length), champions: ended?.champions || [], finalists: ended?.finalists || [], high: Math.max(...high)} : null;
}
const isFinals = (part) => part?.division?.id >= 100 || /\bfinals\b/i.test(part?.division?.name || '');
async function older(season) {
  const all = (await recentApi('seasons', {}, 600).catch(() => null))?.seasons || [], at = all.findIndex(({id}) => id === Number(season));
  return at < 0 ? [] : all.slice(at + 1, at + 4);
}
const gameOf = (name) => name.replace(/^.*?(\d{4})\D+(\d{4}):\s*/, (_, from, to) => from + '–' + to.slice(2) + ' ');
async function results(sku, division) {
  const query = {sku, ...(division ? {division} : {})};
  let data = await recentApi('event', query, 60).catch(() => null);
  // Standings, and at big events the matches too, come a moment later.
  for (const wait of [2500, 5000]) {
    if (data && !data.partial) break;
    await new Promise((done) => setTimeout(done, wait));
    data = await api('event', query).catch(() => null) || data;
  }
  return data;
}
async function whole(sku) {
  const first = await results(sku), rest = (first?.event?.divisions || []).filter(({id}) => id !== first.division?.id).slice(0, 7);
  return [first, ...await Promise.all(rest.map((division) => results(sku, division.id).then((part) => part || {division})))].filter(Boolean);
}
// The years before [event], newest first, each given to [found] as soon as it is read.
async function history(event, found) {
  // A renamed event is looked for under the name it had a year later.
  let last = event;
  for (const year of await older(event.seasonId)) {
    const calendar = await recentApi('events', {seasonId: year.id}, 600).catch(() => null), then = calendar && (same(last, calendar) || same(event, calendar));
    if (!then) continue;
    last = then;
    if (found({...year, event: then, found: summary(await whole(then.sku).catch(() => []))}) === false) return;
  }
}
// Fills [holder] once it is looked at. [numbers] are the teams of this year.
function open(holder, event, numbers) {
  holder.numbers = numbers;
  holder.redraw?.();
  if (holder.started) return;
  holder.started = true;
  const years = [], season = event.seasonId;
  const list = (teams, year) => teams.map((number) => teamLink(number, year)).join(' ') || '—';
  function draw() {
    const known = years.filter((year) => year.found);
    if (!known.length) { holder.innerHTML = ''; return; }
    const now = new Set(holder.numbers), latest = known.find((year) => [...year.found.teams.keys()].some((number) => now.has(number)));
    const back = latest ? [...latest.found.teams].filter(([number]) => now.has(number)).map(([number, row]) => ({number, ...row})) : [];
    holder.innerHTML = C.block('Past years', '', S.table(known, [
      {key: 'year', label: 'Year', text: true, sort: (row) => row.event.start, format: (row) => eventLink(row.event.sku, gameOf(row.name), row.id) + '<small>' + escape(dateRange(row.event)) + '</small>'},
      {key: 'champions', label: 'Champions', text: true, sort: (row) => row.found.champions.join(), format: (row) => row.found.champions.length || !row.found.winners.length ? '<b>' + list(row.found.champions, row.id) + '</b>' : row.found.winners.map(({division, teams}) => '<b>' + list(teams, row.id) + '</b><small>' + escape(division) + '</small>').join('')},
      {key: 'finalists', label: 'Finalists', text: true, sort: (row) => row.found.finalists.join(), format: (row) => list(row.found.finalists, row.id)},
      {key: 'teams', label: 'Teams', sort: (row) => row.found.teams.size, format: (row) => C.whole(row.found.teams.size) + (row.found.missing ? '+' : '')},
      {key: 'back', label: 'Back this year', sort: (row) => [...row.found.teams.keys()].filter((number) => now.has(number)).length, format: (row) => C.whole([...row.found.teams.keys()].filter((number) => now.has(number)).length) + (row.found.missing ? '+' : '')},
      {key: 'high', label: 'High score', sort: (row) => row.found.high, format: (row) => C.whole(row.found.high)},
    ], {id: 'past-years-' + event.sku, sort: 'year', down: true})) +
      (back.length ? C.block('Back from ' + escape(gameOf(latest.name).split(' ')[0]), 'How they did then.', S.table(back, [
        {...C.teamColumn(season), format: (row) => teamLink(row.number, season)},
        {key: 'seed', label: 'Rank', title: 'After qualifications', low: true, sort: (row) => row.seed, format: (row) => row.seed ? '#' + row.seed : '—'},
        {key: 'stage', label: 'Finish', text: true, sort: (row) => row.stage, format: (row) => escape(row.finish || 'Qualifications')},
        {key: 'partners', label: 'Partner', text: true, sort: (row) => (row.partners || []).join(), format: (row) => list(row.partners || [], latest.id)},
      ], {id: 'back-' + event.sku, sort: 'stage', down: true, limit: 12, rowAttributes: (row) => row.number === globalThis.solarProfile?.team ? 'class="own"' : ''})) : '');
  }
  holder.redraw = draw;
  const start = () => history(event, (year) => { years.push(year); draw(); });
  new IntersectionObserver((entries, watcher) => { if (entries.some((entry) => entry.isIntersecting)) { watcher.disconnect(); start(); } }, {rootMargin: '500px'}).observe(holder);
}
return {same, summary, history, open, gameOf};
})();
