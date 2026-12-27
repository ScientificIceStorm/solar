// Scouting an event yourself: what each robot did in each match, tapped in while watching, and what each
// robot can do, asked in the pits. It stays in this browser; a link hands it to teammates, whose own notes
// are kept and joined with yours. The averages also show on the pick list, on My team and on team pages.
globalThis.solarScout = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting;
const KEY = 'solar-scout:', byNumber = (a, b) => a.localeCompare(b, undefined, {numeric: true});
const leagueOf = (season) => isFtc(season) ? 'ftc' : isRecf(season) ? 'recf' : 'vex';
const AUTO = ['None', 'Some', 'All of it'], GRADE = ['None', 'Some', 'Good', 'Great'];
const DRIVE = ['Weak', 'OK', 'Good', 'Great'];
// What is noted for a robot in a match, by game: [key, label, kind, points each, column name]. Kinds: count, tick, pick.
const SHEETS = {
  vex: [['a', 'Autonomous worked', 'pick', AUTO, 'Auto'], ['ap', 'Pins in autonomous', 'count', 5, 'Auto pins'], ['p', 'Colored pins', 'count', 5, 'Pins'], ['y', 'Yellow pins', 'count', 10, 'Yellow'], ['t', 'Toggles turned', 'count', 0, 'Toggles'],
    ['k', 'Ended in the midfield', 'tick', 8, 'Midfield'], ['d', 'Defense', 'pick', GRADE, 'Defense'], ['s', 'Driving', 'pick', DRIVE, 'Driving']],
  recf: [['a', 'Autonomous worked', 'pick', AUTO, 'Auto'], ['ap', 'Cups in autonomous', 'count', 0, 'Auto cups'], ['c', 'Cups', 'count', 0, 'Cups'], ['r', 'Rollers', 'count', 6, 'Rollers'], ['h', 'Tallest stack', 'count', 0, 'Tallest'],
    ['u', 'Super stack', 'tick', 0, 'Super stack'], ['k', 'Ended at a loader', 'tick', 21, 'Loader'], ['d', 'Defense', 'pick', GRADE, 'Defense'], ['s', 'Driving', 'pick', DRIVE, 'Driving']],
  ftc: [['l', 'Left the start', 'tick', 3, 'Leave'], ['at', 'Hive tips in autonomous', 'count', 20, 'Auto tips'], ['t', 'Hive tips', 'count', 20, 'Tips'], ['f', 'In the flowers', 'count', 2, 'Flowers'], ['g', 'In the garden', 'count', 1, 'Garden'],
    ['k', 'Parked at the end', 'tick', 5, 'Park'], ['d', 'Defense', 'pick', GRADE, 'Defense'], ['s', 'Driving', 'pick', DRIVE, 'Driving']],
};
const TROUBLE = ['Stopped moving', 'Tipped over', 'Got stuck', 'Part broke', 'Violation', 'Did not show up'];
const ABLE = {
  vex: ['Auto on the left', 'Auto on the right', 'Win point alone', 'Colored pins', 'Yellow pins', 'Midfield goal', 'Turns toggles', 'Parks in the midfield', 'Plays defense'],
  recf: ['Auto on the left', 'Auto on the right', 'Floor stacks', 'Neutral goals', 'Center goal', 'Rollers', 'Super stack', 'Loads by hand', 'Plays defense'],
  ftc: ['Leaves the start', 'Tips in autonomous', 'Tips the hive', 'Flowers', 'Garden', 'Parks', 'Plays defense'],
};
const TEAM = /^[A-Z0-9]{1,12}$/;
// Questions of your own, for matches or for the pits. A book keeps them as id → {t: text, k: kind, p: 1 for the pits};
// the answers sit next to the usual ones, and a new event starts with the questions of the one before.
const ASKED = {tick: 'Yes or no', count: 'Number', pick: 'Rating'}, ASK = /^q[a-z0-9]{5}$/, ASKS = 24, ASKKEY = 'solar-scout-asks:';
const askRows = (asks, pit) => Object.entries(asks || {}).filter(([, ask]) => Boolean(ask.p) === pit).map(([id, ask]) => [id, ask.t, ask.k, ask.k === 'pick' ? DRIVE : 0, ask.t]);
const cleanAsk = (given) => { const t = typeof given?.t === 'string' ? given.t.replace(/\s+/g, ' ').trim().slice(0, 40) : ''; return t && Object.hasOwn(ASKED, given.k) ? {t, k: given.k, ...(given.p ? {p: 1} : {})} : null; };
function usualAsks(league) {
  try { return Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem(ASKKEY + league) || '{}')).map(([id, ask]) => [id, cleanAsk(ask)]).filter(([id, ask]) => ASK.test(id) && ask).slice(0, ASKS)); } catch { return {}; }
}

// ---- Keeping it ----
const empty = () => ({entries: {}, robots: {}});
function load(sku) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY + sku) || 'null'); } catch {}
  return {...empty(), ...saved};
}
function store(event, book) {
  try {
    if (Object.keys(book.entries).length + Object.keys(book.robots).length) localStorage.setItem(KEY + event.sku, JSON.stringify({...book, name: event.name, season: event.seasonId}));
    else localStorage.removeItem(KEY + event.sku);
  } catch {}
}
const answers = (given) => Object.entries(given && typeof given === 'object' && !Array.isArray(given) ? given : {}).filter(([id, value]) => ASK.test(id) && Number.isInteger(value) && value >= 0 && value <= 999).slice(0, ASKS);
const said = (entry) => Object.values(entry.v || {}).some((value) => value !== null && value !== undefined) || entry.x?.length || entry.n;
// What a link or a file brings is checked piece by piece, and the newer of two notes on one robot stays.
function join(book, data, league) {
  let added = 0;
  const whole = (value, most) => Number.isInteger(value) && value >= 0 && value <= most, words = (value, most) => typeof value === 'string' ? value.slice(0, most) : '';
  const list = (value) => Object.entries(value && typeof value === 'object' && !Array.isArray(value) ? value : {}).slice(0, 2000);
  for (const [id, given] of list(data?.asks)) {
    const ask = ASK.test(id) && !book.asks?.[id] && Object.keys(book.asks || {}).length < ASKS && cleanAsk(given);
    if (ask) { (book.asks ||= {})[id] = ask; added++; }
  }
  for (const [key, given] of list(data?.entries)) {
    const [match, number] = key.split(':');
    if (!/^[\w-]{1,40}$/.test(match) || !TEAM.test(number || '') || !given || !whole(given.at, 1e11)) continue;
    const entry = {at: given.at, m: words(given.m, 40), v: Object.fromEntries([...SHEETS[league].filter(([name, , kind]) => whole(given.v?.[name], kind === 'count' ? 99 : 3)).map(([name]) => [name, given.v[name]]), ...answers(given.v)]), x: (Array.isArray(given.x) ? given.x : []).filter((at) => whole(at, TROUBLE.length - 1)), n: words(given.n, 300)};
    if (said(entry) && !(book.entries[key]?.at >= entry.at)) { book.entries[key] = entry; added++; }
  }
  for (const [number, given] of list(data?.robots)) {
    if (!TEAM.test(number) || !given || !whole(given.at, 1e11)) continue;
    const own = answers(given.v), robot = {at: given.at, can: (Array.isArray(given.can) ? given.can : []).filter((at) => whole(at, ABLE[league].length - 1)), n: words(given.n, 600), ...(own.length ? {v: Object.fromEntries(own)} : {})};
    if ((robot.can.length || robot.n || robot.v) && !(book.robots[number]?.at >= robot.at)) { book.robots[number] = robot; added++; }
  }
  return added;
}
const pack = (book) => btoa(Array.from(new TextEncoder().encode(JSON.stringify({entries: book.entries, robots: book.robots, ...(Object.keys(book.asks || {}).length ? {asks: book.asks} : {})})), (byte) => String.fromCharCode(byte)).join('')).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
// The same notes in pieces small enough for a code each. Every piece is a whole book, so they can be taken
// over one by one, in any order.
function pieces(book, most = 380) {
  const all = [...Object.entries(book.asks || {}).map(([key, ask]) => ['asks', key, ask]), ...Object.entries(book.entries).map(([key, entry]) => ['entries', key, entry]), ...Object.entries(book.robots).map(([key, robot]) => ['robots', key, robot])], found = [];
  let now;
  for (const [kind, key, value] of all) {
    const next = now && {asks: {...now.asks}, entries: {...now.entries}, robots: {...now.robots}};
    if (next) next[kind][key] = value;
    if (next && pack(next).length <= most) { now = next; continue; }
    if (now) found.push(now);
    now = {asks: {}, entries: {}, robots: {}, [kind]: {[key]: value}};
  }
  return (now ? [...found, now] : found).map(pack);
}
function unpack(text) {
  try { return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (letter) => letter.charCodeAt(0)))); } catch { return null; }
}

// ---- Adding it up ----
// Points a robot scored itself, from the counts whose worth does not depend on where they went.
const worth = (entry, league) => S.sum(SHEETS[league].filter(([, , kind, each]) => kind !== 'pick' && each).map(([key, , , each]) => (entry.v?.[key] || 0) * each));
function summary(book, league) {
  const teams = new Map(), of = (number) => teams.get(number) || teams.set(number, {number, seen: [], robot: null}).get(number);
  for (const [key, entry] of Object.entries(book.entries)) of(key.split(':')[1]).seen.push(entry);
  for (const [number, robot] of Object.entries(book.robots)) of(number).robot = robot;
  const own = askRows(book.asks, false), asked = askRows(book.asks, true);
  for (const row of teams.values()) {
    row.seen.sort((a, b) => a.at - b.at);
    row.matches = row.seen.length;
    row.points = row.matches ? S.mean(row.seen.map((entry) => worth(entry, league))) : null;
    for (const [key] of asked) row[key] = row.robot?.v?.[key] ?? null;
    for (const [key] of [...SHEETS[league], ...own]) { const values = row.seen.map((entry) => entry.v?.[key]).filter(Number.isFinite); row[key] = values.length ? S.mean(values) : null; }
    row.trouble = row.seen.flatMap((entry) => entry.x || []);
    row.notes = [...row.seen.filter((entry) => entry.n).map((entry) => (entry.m ? entry.m + ': ' : '') + entry.n), ...(row.robot?.n ? [row.robot.n] : [])];
  }
  return teams;
}
// Alliances with every robot noted: the points in the notes next to the official score, the furthest apart first.
function checks(book, matches, league) {
  if (league === 'recf') return [];
  return matches.filter((match) => match.completed).flatMap((match) => ['red', 'blue'].map((color) => {
    const side = S.side(match, color), notes = (side?.teams || []).map((team) => book.entries[match.id + ':' + team.number]);
    if (!notes.length || !(side.score >= 0) || !notes.every((entry) => entry && Object.keys(entry.v || {}).length)) return null;
    const noted = S.sum(notes.map((entry) => worth(entry, league)));
    return {match, color, teams: side.teams.map((team) => team.number), noted, score: side.score, gap: noted - side.score};
  })).filter(Boolean).sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap));
}
const teamsAt = (sku, season) => summary(load(sku), leagueOf(season));
const troubleText = (list) => [...new Set(list)].map((at) => { const times = list.filter((other) => other === at).length; return TROUBLE[at] + (times > 1 ? ' ×' + times : ''); }).join(', ');
// Every event with notes on one team, newest first.
function eventsWith(number) {
  const found = [];
  try {
    for (let at = 0; at < localStorage.length; at++) {
      const key = localStorage.key(at);
      if (!key.startsWith(KEY)) continue;
      const book = load(key.slice(KEY.length)), row = summary(book, leagueOf(book.season)).get(number);
      if (row) found.push({sku: key.slice(KEY.length), name: book.name, season: book.season, asks: book.asks, row, last: Math.max(row.robot?.at || 0, ...row.seen.map((entry) => entry.at))});
    }
  } catch {}
  return found.sort((a, b) => b.last - a.last);
}
const columnsOf = (league, asks) => [
  {key: 'matches', label: 'Matches', title: 'Matches you noted', format: (row) => String(row.matches)},
  ...(league === 'recf' ? [] : [{key: 'points', label: 'Points', title: 'Points this robot scored itself, per match', format: (row) => C.one(row.points)}]),
  ...[...SHEETS[league], ...askRows(asks, false), ...askRows(asks, true)].map(([key, label, kind, , name]) => ({key, label: escape(name), title: label === name ? '' : label, sort: (row) => row[key] ?? null, format: (row) => row[key] === null || row[key] === undefined ? '—' : kind === 'tick' ? Math.round(100 * row[key]) + '%' : kind === 'pick' ? '<span class="grade" title="' + (key === 'a' ? AUTO : key === 'd' ? GRADE : DRIVE)[Math.round(row[key])] + '">' + bars(row[key], key === 'a' ? 2 : 3) + '</span>' : C.one(row[key])})),
  {key: 'trouble', label: 'Trouble', text: true, sort: (row) => -row.trouble.length, file: (row) => troubleText(row.trouble), format: (row) => row.trouble.length ? escape(troubleText(row.trouble)) : '—'},
];
const bars = (value, most) => Array.from({length: most}, (_, at) => '<i style="--fill:' + Math.round(100 * Math.max(0, Math.min(1, value - at))) + '%"></i>').join('');
const notesOf = (row) => row.notes.length ? '<span class="scout-notes">' + row.notes.slice(-3).reverse().map(escape).join('<br>') + '</span>' : '—';
const ableText = (row, league) => (row.robot?.can || []).map((at) => ABLE[league][at]).join(', ');
// On a team's page: what you wrote about it, event by event.
function teamBlock(number, season) {
  const league = leagueOf(season), found = eventsWith(number).filter((entry) => leagueOf(entry.season) === league);
  if (!found.length) return '';
  return C.block('Your scouting', '', S.table(found.map((entry) => ({...entry.row, ...entry})), [
    {key: 'last', label: 'Event', text: true, className: 'stat-event', format: (row) => '<a href="/event/' + encodeURIComponent(row.sku) + '#scout">' + escape(shortEvent(row.name || row.sku)) + '</a>'},
    ...columnsOf(league, Object.assign({}, ...found.map((entry) => entry.asks))), {key: 'note', label: 'Notes', text: true, sort: (row) => -row.notes.length, file: (row) => row.notes.join(' / '), format: (row) => notesOf(row) + (row.robot?.can.length ? '<small>' + escape(ableText(row, league)) + '</small>' : '')},
  ], {id: 'scouted-' + number, sort: 'last', down: true}));
}

// ---- The Scout tab ----
const ORDER = ['practice', 'qualification', 'round-robin', 'round128', 'round64', 'round32', 'round16', 'quarterfinals', 'semifinals', 'finals'];
function open(holder, state) {
  if (!holder.scout) holder.scout = build(holder, state);
  holder.scout(state);
}
function build(holder, first) {
  const {event} = first, league = leagueOf(event.seasonId), sheet = SHEETS[league], book = load(event.sku), ATKEY = 'solar-scout-at';
  let state = first, mode = 'match', at = null, robot = null, pit = '', video = false, shownVideo = '', told = '', asking = null;
  if (!book.asks && !Object.keys(book.entries).length && !Object.keys(book.robots).length) book.asks = usualAsks(league);
  try { const last = JSON.parse(sessionStorage.getItem(ATKEY) || 'null'); if (last?.sku === event.sku) ({mode = 'match', at = null, robot = null, pit = '', video = false} = last); } catch {}
  holder.innerHTML = '<div class="scout-given"></div><div class="tool-bar"><span class="picks" role="group" aria-label="What to note"><button type="button" data-mode="match">Matches</button><button type="button" data-mode="pit">Robots</button><button type="button" data-mode="plan">Shifts</button></span><span class="tool-actions"><button type="button" class="quiet-button" data-pit-forms title="Every team on paper, to fill in by hand">Paper form</button><button type="button" class="quiet-button" data-send title="A link that adds your notes to a teammate’s">Share with team</button><button type="button" class="quiet-button" data-codes title="Your notes as a code for a teammate’s camera">Show code</button><button type="button" class="quiet-button" data-clear>Clear</button></span></div>' +
    '<div class="scout-shifts" hidden></div><div class="scout-sheet"><div class="scout-side"><div class="scout-at"></div><div class="scout-video"></div><div class="scout-facts"></div></div><div class="scout-form"></div></div><div class="scout-sum"></div>';
  const [given, where, screen, known, form, sum] = ['.scout-given', '.scout-at', '.scout-video', '.scout-facts', '.scout-form', '.scout-sum'].map((name) => holder.querySelector(name));
  const sent = /^#scout\/([\w-]{8,60000})$/.exec(location.hash), offered = sent && unpack(sent[1]);
  let offer = offered && {entries: Object.keys(offered.entries || {}).length, robots: Object.keys(offered.robots || {}).length, asks: Object.keys(offered.asks || {}).length};
  if (offer && !(offer.entries + offer.robots + offer.asks)) offer = null;
  const games = () => state.matches.filter((match) => match.alliances.some((side) => side.teams.length)).sort((a, b) => ORDER.indexOf(a.round) - ORDER.indexOf(b.round) || (a.instance ?? 0) - (b.instance ?? 0) || (a.matchNumber ?? 0) - (b.matchNumber ?? 0));
  const robotsIn = (match) => ['red', 'blue'].flatMap((color) => (S.side(match, color)?.teams || []).map((team) => ({number: team.number, color})));
  const teams = () => [...new Set([...(state.standings || []).map((row) => row.team.number), ...(state.roster || []).map((team) => team.number), ...games().flatMap((match) => robotsIn(match).map(({number}) => number))])].filter(Boolean).sort(byNumber);
  const nameOf = (number) => state.board?.get(number)?.teamName || (state.roster || []).find((team) => team.number === number)?.teamName || '';
  const entryOf = (match, number) => book.entries[match.id + ':' + number];
  const remember = () => { try { sessionStorage.setItem(ATKEY, JSON.stringify({sku: event.sku, mode, at, robot, pit, video})); } catch {} };
  const now = () => Math.floor(Date.now() / 1000);

  function current() {
    const list = games();
    let match = list.find((entry) => String(entry.id) === String(at));
    if (!match) match = list.find((entry) => !entry.completed && entry.round !== 'practice' && Date.parse(event.end || event.start) + 864e5 > Date.now()) || list.find((entry) => entry.round !== 'practice' && !robotsIn(entry).some(({number}) => entryOf(entry, number))) || list[0];
    return {list, match};
  }
  function drawVideo(match) {
    const place = match?.replay && globalThis.solarWatch?.placeOf(match.replay), here = place && !(solarWatch.outside.has(place.id) && !place.vimeo);
    if (mode !== 'match' || !match?.replay) { screen.innerHTML = ''; shownVideo = ''; return; }
    const want = !here ? 'away' + match.id : video ? match.replay : 'shut' + match.id;
    if (want === shownVideo) return;
    shownVideo = want;
    screen.innerHTML = !here ? '<a class="quiet-button" target="_blank" rel="noopener" href="https://www.youtube.com/watch?v=' + encodeURIComponent(place.id) + '&t=' + place.at + 's">Watch on YouTube ↗</a>' : video ?
      '<iframe src="' + escape(match.replay) + '" title="' + escape(match.name) + '" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe><button type="button" class="quiet-button" data-video>Close video</button>' :
      '<button type="button" class="quiet-button" data-video>▶ Watch while you note</button>';
  }
  function draw() {
    holder.querySelectorAll('[data-mode]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.mode === mode)));
    given.innerHTML = offer ? '<div class="shared-list" role="status"><p><b>Someone shared scouting notes with you.</b> ' + [offer.entries && offer.entries + (offer.entries === 1 ? ' match note' : ' match notes'), offer.robots && offer.robots + (offer.robots === 1 ? ' robot' : ' robots'), !(offer.entries + offer.robots) && offer.asks + (offer.asks === 1 ? ' question' : ' questions')].filter(Boolean).join(' and ') + '</p><button type="button" data-join>Add them</button><button type="button" data-skip>No thanks</button></div>' : told ? '<p class="status" role="status">' + escape(told) + '</p>' : '';
    const sheetNow = holder.querySelector('.scout-sheet'), shifts = holder.querySelector('.scout-shifts');
    sheetNow.hidden = sum.hidden = mode === 'plan';
    shifts.hidden = mode !== 'plan';
    holder.querySelector('.tool-actions').hidden = mode === 'plan';
    holder.querySelector('[data-pit-forms]').hidden = mode !== 'pit' || !teams().length;
    if (mode === 'plan') {
      drawVideo(null);
      if (!shifts.contains(document.activeElement) || !shifts.firstChild) globalThis.solarShifts.open(shifts, {event, games, noted: (match, number) => Boolean(entryOf(match, number)), go: (match, number) => { mode = 'match'; at = match; robot = number; draw(); }});
      remember();
      return;
    }
    if (mode === 'match') matchForm(); else pitForm();
    facts(mode === 'match' ? robot : pit);
    total();
    remember();
  }
  // What the results already say about the chosen robot.
  function facts(number) {
    const here = (state.standings || []).find((row) => row.team.number === number), away = state.board?.get(number), extra = state.teams?.get(number);
    const rate = here && Number.isFinite(here.opr) && here.wins + here.losses + here.ties >= 3 ? here : away;
    known.innerHTML = !number || !here && !away ? '' : '<h2>' + teamLink(number, event.seasonId) + '</h2><div class="stats stat-tiles">' +
      (here?.rank > 0 ? C.tile('Rank here', '#' + here.rank, C.record(here)) : '') + (away?.rank > 0 ? C.tile('Solar rank', '#' + away.rank.toLocaleString('en-US')) : '') +
      (Number.isFinite(rate?.opr) ? C.tile('OPR', C.one(rate.opr)) + C.tile('DPR', C.one(rate.dpr)) : '') + (Number.isFinite(extra?.autoPoints) ? C.tile('Autonomous won', C.autoText(extra.autoPoints, event.seasonId)) : '') +
      (extra?.high ? C.tile('High score', C.whole(extra.high)) : '') + (away?.combinedScore > 0 ? C.tile('Skills', C.whole(away.combinedScore)) : '') + '</div>';
  }
  // The rows of the form: a stepper, a row of choices or yes and no. [drop]: they can be removed.
  function rowsFor(rows, values, drop) {
    return rows.map(([key, name, kind, options]) => {
      const label = escape(name), now = values?.[key], group = (names) => '<span class="picks" role="group" aria-label="' + label + '">' + names.map(([value, text]) => '<button type="button" data-level="' + key + '" data-value="' + value + '" aria-pressed="' + (now === value) + '">' + text + '</button>').join('') + '</span>';
      return '<div class="tool-row"><span>' + label + (drop ? '<button type="button" class="ask-drop" data-ask-drop="' + key + '" aria-label="Remove: ' + label + '">×</button>' : '') + '</span>' + (kind === 'count' ? '<span class="stepper"><button type="button" data-count="' + key + '" data-by="-1" aria-label="Less: ' + label + '"' + (now > 0 ? '' : ' disabled') + '>−</button><output>' + (now || 0) + '</output><button type="button" data-count="' + key + '" data-by="1" aria-label="More: ' + label + '">+</button></span>' :
        group(kind === 'pick' ? options.map((text, level) => [level, text]) : [[1, 'Yes'], [0, 'No']])) + '</div>';
    }).join('');
  }
  const ownRows = (inPits, values) => rowsFor(askRows(book.asks, inPits), values, true) + (asking ? '<form class="ask-new' + (asking.fresh ? ' ask-fresh' : '') + '"><input type="text" maxlength="40" autocomplete="off" aria-label="Your question" placeholder="' + (inPits ? 'Like “Motors on the drive”' : 'Like “Blocked the goal”') + '" value="' + escape(asking.t) + '"><span class="picks" role="group" aria-label="Answer">' +
    Object.entries(ASKED).map(([kind, name]) => '<button type="button" data-ask-kind="' + kind + '" aria-pressed="' + (asking.k === kind) + '">' + name + '</button>').join('') + '</span><span class="tool-actions"><button type="submit" class="quiet-button">Add</button><button type="button" class="quiet-button" data-ask-close>Close</button></span></form>' :
    Object.keys(book.asks || {}).length < ASKS ? '<button type="button" class="quiet-button ask-open" data-ask-open>Add your own question</button>' : '');
  const keepAsks = () => { store(event, book); try { localStorage.setItem(ASKKEY + league, JSON.stringify(book.asks || {})); } catch {} };
  function matchForm() {
    const {list, match} = current();
    if (!match) { where.innerHTML = ''; drawVideo(null); form.innerHTML = '<p class="status">The match schedule has not been posted yet.</p>'; return; }
    at = match.id;
    const own = robotsIn(match), index = list.indexOf(match);
    if (!own.some(({number}) => number === robot)) robot = (own.find(({number}) => !entryOf(match, number)) || own[0]).number;
    const red = S.side(match, 'red'), blue = S.side(match, 'blue'), done = match.completed && red?.score >= 0 && blue?.score >= 0;
    where.innerHTML = '<div class="scout-match"><button type="button" class="round-button" data-go="-1" aria-label="Match before"' + (index ? '' : ' disabled') + '>‹</button><label><span class="visually-hidden">Match</span><select data-match>' +
      list.map((entry) => '<option value="' + escape(entry.id) + '"' + (entry === match ? ' selected' : '') + '>' + escape(shortMatch(entry)) + '</option>').join('') + '</select></label><button type="button" class="round-button" data-go="1" aria-label="Next match"' + (index < list.length - 1 ? '' : ' disabled') + '>›</button>' +
      (done ? '<b class="scout-score"><span class="red">' + red.score + '</span><i>–</i><span class="blue">' + blue.score + '</span></b>' : '') + '</div>' +
      '<div class="scout-robots">' + own.map(({number, color}) => '<button type="button" class="' + color + '" data-robot="' + escape(number) + '" aria-pressed="' + (number === robot) + '"><b>' + escape(number) + '</b><small>' + (entryOf(match, number) ? '✓ Noted' : escape(nameOf(number)) || '&nbsp;') + '</small></button>').join('') + '</div>';
    drawVideo(match);
    const entry = entryOf(match, robot) || {v: {}, x: [], n: ''};
    form.innerHTML = rowsFor(sheet, entry.v) + ownRows(false, entry.v) +
      '<div class="scout-trouble picks" role="group" aria-label="Trouble">' + TROUBLE.map((name, index) => '<button type="button" data-trouble="' + index + '" aria-pressed="' + entry.x.includes(index) + '">' + name + '</button>').join('') + '</div>' +
      '<textarea class="scout-note" data-note rows="2" maxlength="300" placeholder="Anything else about ' + escape(robot) + '" aria-label="Notes about ' + escape(robot) + '">' + escape(entry.n) + '</textarea><button type="button" class="solid-button" data-next>' + (own.some(({number}) => number !== robot && !entryOf(match, number)) ? 'Next robot' : 'Next match') + '</button>';
  }
  function pitForm() {
    const list = teams();
    drawVideo(null);
    if (!list.length) { where.innerHTML = ''; form.innerHTML = '<p class="status">The teams have not been posted yet.</p>'; return; }
    if (!list.includes(pit)) pit = list.find((number) => !book.robots[number]) || list[0];
    const entry = book.robots[pit] || {can: [], n: ''}, index = list.indexOf(pit), done = list.filter((number) => book.robots[number]).length;
    where.innerHTML = '<div class="scout-match"><button type="button" class="round-button" data-pit="-1" aria-label="Team before"' + (index ? '' : ' disabled') + '>‹</button><label><span class="visually-hidden">Team</span><select data-team>' + list.map((number) => '<option data-note="' + escape(book.robots[number] ? '✓' : nameOf(number)) + '"' + (number === pit ? ' selected' : '') + '>' + escape(number) + '</option>').join('') + '</select></label><button type="button" class="round-button" data-pit="1" aria-label="Next team"' + (index < list.length - 1 ? '' : ' disabled') + '>›</button></div>' +
      '<p class="scout-who">' + teamLink(pit, event.seasonId) + '<span>' + escape(nameOf(pit)) + '</span></p><p class="tool-note">' + done + ' of ' + list.length + ' noted</p>';
    form.innerHTML = '<h2>What it can do</h2><div class="scout-trouble picks" role="group" aria-label="What it can do">' + ABLE[league].map((name, index) => '<button type="button" data-able="' + index + '" aria-pressed="' + entry.can.includes(index) + '">' + name + '</button>').join('') + '</div>' + ownRows(true, entry.v) +
      '<textarea class="scout-note" data-pit-note rows="4" maxlength="600" placeholder="Drive, mechanism, how good the auto is, what they want in a partner" aria-label="Notes about ' + escape(pit) + '">' + escape(entry.n) + '</textarea><div data-pictures></div><button type="button" class="solid-button" data-pit="1"' + (index < list.length - 1 ? '' : ' disabled') + '>Next team</button>';
    globalThis.solarPhotos?.strip(form.querySelector('[data-pictures]'), {number: pit, event});
  }
  function total() {
    const rows = [...summary(book, league).values()];
    sum.innerHTML = rows.length ? C.block('What you have seen', '', S.table(rows, [
      {...C.teamColumn(event.seasonId), format: (row) => teamLink(row.number, event.seasonId) + '<small>' + escape(nameOf(row.number)) + '</small>'}, ...columnsOf(league, book.asks),
      {key: 'can', label: 'Can do', text: true, sort: (row) => -(row.robot?.can.length || 0), file: (row) => ableText(row, league), format: (row) => ableText(row, league) || '—'},
      {key: 'note', label: 'Notes', text: true, sort: (row) => -row.notes.length, file: (row) => row.notes.join(' / '), format: notesOf},
    ], {id: 'scout-' + event.sku, sort: league === 'recf' ? 'matches' : 'points', down: true, limit: 40})) : '';
    const checked = checks(book, games(), league);
    if (checked.length) sum.insertAdjacentHTML('beforeend', C.block('Your notes and the real score', '', S.table(checked, [
      {key: 'match', label: 'Match', text: true, sort: (row) => games().indexOf(row.match), low: true, file: (row) => shortMatch(row.match), format: (row) => '<button type="button" class="match-label match-name" data-check="' + escape(row.match.id) + '" data-of="' + escape(row.teams[0]) + '">' + escape(shortMatch(row.match)) + '</button>'},
      {key: 'teams', label: 'Alliance', text: true, sort: (row) => row.teams[0], file: (row) => row.teams.join(' '), format: (row) => '<span class="' + row.color + '">' + row.teams.map((number) => teamLink(number, event.seasonId)).join(' ') + '</span>'},
      {key: 'noted', label: 'Noted', title: 'Points in your notes on both robots', format: (row) => C.whole(row.noted)}, {key: 'score', label: 'Real', format: (row) => C.whole(row.score)},
      {key: 'gap', label: 'Off by', title: league === 'vex' ? 'The real score also holds the autonomous bonus' : 'The real score also holds fouls', sort: (row) => Math.abs(row.gap), format: (row) => '<b>' + C.signed(row.gap).replace('.0', '') + '</b>'},
    ], {id: 'checks-' + event.sku, sort: 'gap', down: true, limit: 12})));
    holder.querySelector('[data-send]').disabled = holder.querySelector('[data-codes]').disabled = holder.querySelector('[data-clear]').disabled = !rows.length;
  }
  // One change to the note on the chosen robot; a note with nothing in it goes away again.
  const change = (edit) => {
    if (mode === 'pit') {
      const entry = book.robots[pit] ||= {can: [], n: ''};
      edit(entry); entry.at = now();
      if (!Object.keys(entry.v || {}).length) delete entry.v;
      if (!entry.can.length && !entry.n && !entry.v) delete book.robots[pit];
    } else {
      const {match} = current(), key = match.id + ':' + robot, entry = book.entries[key] ||= {v: {}, x: [], n: ''};
      edit(entry); entry.at = now(); entry.m = shortMatch(match);
      if (!said(entry)) delete book.entries[key];
    }
    store(event, book);
  };
  const flip = (list, value) => list.includes(value) ? list.filter((other) => other !== value) : [...list, value].sort((a, b) => a - b);
  holder.addEventListener('click', (click) => {
    const button = click.target.closest('button');
    if (button?.dataset.check) { mode = 'match'; at = button.dataset.check; robot = button.dataset.of; told = ''; draw(); holder.scrollIntoView({behavior: 'smooth', block: 'start'}); return; }
    if (!button || !holder.contains(button) || button.closest('.stat-table, .select-wrap, .scout-shifts, [data-pictures]')) return;
    const data = button.dataset, {list, match} = current();
    told = '';
    if (data.mode) mode = data.mode;
    else if (data.go) { at = list[list.indexOf(match) + Number(data.go)]?.id ?? at; robot = null; }
    else if (data.robot) robot = data.robot;
    else if (data.count) change((entry) => { const v = entry.v ||= {}; v[data.count] = Math.max(0, Math.min(99, (v[data.count] || 0) + Number(data.by))); });
    else if (data.level) change((entry) => { const value = Number(data.value), v = entry.v ||= {}; if (v[data.level] === value) delete v[data.level]; else v[data.level] = value; });
    else if ('askOpen' in data) asking = {t: '', k: 'tick', fresh: true};
    else if ('askClose' in data) asking = null;
    else if (data.askKind) asking.k = data.askKind;
    else if (data.askDrop) {
      const id = data.askDrop, held = [...Object.values(book.entries), ...Object.values(book.robots)].filter((entry) => entry.v && id in entry.v);
      if (held.length && !confirm('Remove “' + book.asks[id].t + '” and its ' + held.length + (held.length === 1 ? ' answer?' : ' answers?'))) return;
      for (const entry of held) delete entry.v[id];
      delete book.asks[id];
      for (const [key, entry] of Object.entries(book.entries)) if (!said(entry)) delete book.entries[key];
      for (const [number, entry] of Object.entries(book.robots)) if (!entry.can.length && !entry.n && !Object.keys(entry.v || {}).length) delete book.robots[number];
      keepAsks();
    }
    else if (data.trouble) change((entry) => { entry.x = flip(entry.x, Number(data.trouble)); });
    else if (data.able) change((entry) => { entry.can = flip(entry.can, Number(data.able)); });
    else if ('next' in data) {
      const next = robotsIn(match).find(({number}) => number !== robot && !entryOf(match, number));
      if (next) robot = next.number; else { at = list[list.indexOf(match) + 1]?.id ?? at; robot = null; }
    } else if (data.pit) { const all = teams(); pit = all[all.indexOf(pit) + Number(data.pit)] || pit; }
    else if ('video' in data) video = !video;
    else if ('pitForms' in data) { globalThis.solarShifts.paper(globalThis.solarShifts.pitForms(event, teams().map((number) => [number, nameOf(number)]))); return; }
    else if ('codes' in data) { const parts = pieces(book); solarCode.show(parts.map((part) => location.origin + location.pathname + location.search + '#scout/' + part), 'Your scouting notes', parts.length > 1 ? 'Scan each one with a phone’s camera.' : ''); return; }
    else if ('send' in data) { shareLink(button, location.origin + location.pathname + location.search + '#scout/' + pack(book), shortEvent(event.name) + ' scouting'); return; }
    else if ('clear' in data) { if (!confirm('Delete every scouting note for this event?')) return; Object.assign(book, empty()); store(event, book); }
    else if ('join' in data || 'skip' in data) {
      if ('join' in data) { const added = join(book, offered, league); if (offer.asks) keepAsks(); store(event, book); told = added ? added + (added === 1 ? ' note added.' : ' notes added.') : 'You already had all of them.'; }
      offer = null;
      rememberSection('scout');
    } else return;
    draw();
    if (asking) asking.fresh = false;
    if ('askOpen' in data || data.askKind) form.querySelector('.ask-new input')?.focus();
  });
  holder.addEventListener('submit', (event) => {
    if (!event.target.matches('.ask-new')) return;
    event.preventDefault();
    const ask = cleanAsk({t: event.target.querySelector('input').value, k: asking.k, p: mode === 'pit'});
    if (!ask) return;
    (book.asks ||= {})['q' + Array.from(crypto.getRandomValues(new Uint8Array(5)), (byte) => (byte % 36).toString(36)).join('')] = ask;
    asking = {t: '', k: asking.k};
    keepAsks();
    draw();
    form.querySelector('.ask-new input')?.focus();
  });
  holder.addEventListener('change', (event) => {
    if (event.target.closest('.scout-shifts')) return;
    if (event.target.matches('[data-match]')) { at = event.target.value; robot = null; } else if (event.target.matches('[data-team]')) pit = event.target.value; else return;
    draw();
  });
  holder.addEventListener('input', (event) => {
    if (asking && event.target.closest('.ask-new')) { asking.t = event.target.value; return; }
    if (!event.target.matches('[data-note], [data-pit-note]') || event.target.tagName !== 'TEXTAREA') return;
    change((entry) => { entry.n = event.target.value.trim(); });
    clearTimeout(holder.summing);
    holder.summing = setTimeout(total, 500);
  });
  return (fresh) => {
    state = fresh;
    if (document.querySelector('.photo-dialog') || holder.contains(document.activeElement) && document.activeElement.matches('textarea, input') || holder.querySelector('.select-wrap.open')) return;
    draw();
  };
}
// For paper: the usual rows and an event's own questions.
function sheetOf(season, sku) {
  const league = leagueOf(season), book = sku ? load(sku) : {}, asks = book.asks || usualAsks(league);
  return {sheet: [...SHEETS[league], ...askRows(asks, false)], able: ABLE[league], asked: askRows(asks, true)};
}
return {open, sheetOf, ABLE, troubleText, store, load, join, pack, pieces, unpack, summary, checks, teamsAt, teamBlock, eventsWith, columnsOf, notesOf, SHEETS};
})();
