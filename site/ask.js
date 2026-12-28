// Questions in the search bar: "compare 1698Z and 98601Y", "best autonomous in Texas", "who will win
// Sunshine Showdown", "events this weekend". The words are read by rules here in the browser, and the
// answers come from the same season numbers as every other page.
(() => {
const S = globalThis.solarStats, C = globalThis.solarScouting, T = globalThis.solarTools, L = globalThis.solarLists, M = globalThis.solarMatchday;
const count = (value) => Number(value || 0).toLocaleString('en-US');
const DAY = 864e5;

// ---- Spelling ----
// How many letters have to change, stopping once it is more than [most]. Two swapped letters count once.
function distance(a, b, most = 2) {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let before = [], last = Array.from({length: b.length + 1}, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let least = i;
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
      least = Math.min(least, row[j]);
    }
    if (least > most) return most + 1;
    before = last; last = row;
  }
  return last[b.length];
}
const allowed = (word) => word.length >= 9 ? 2 : word.length >= 4 ? 1 : 0;
const plain = (text) => String(text || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['’]s\b/g, '').replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// Every team by its number and by its name, made once per board.
let known = {};
function directory(board) {
  if (known.board === board) return known;
  const names = new Map(), roots = new Map();
  for (const [number, row] of board || []) {
    const name = plain(row.teamName);
    if (name.length >= 3 && (!names.has(name) || row.rank < board.get(names.get(name)).rank)) names.set(name, number);
    const root = /^\d+/.exec(number)?.[0];
    if (root) roots.set(root, [...(roots.get(root) || []), number]);
  }
  return known = {board, names, roots};
}
const byRank = (board) => (a, b) => (board.get(a)?.rank || 1e9) - (board.get(b)?.rank || 1e9);
// Team numbers close to one that does not exist: "1698q" → 1698V, 1698Z; "9860iy" → 98601Y.
function nearNumbers(text, board, most = 4) {
  const word = String(text).toUpperCase().replace(/\s+/g, '');
  if (!/^[A-Z0-9]{2,9}$/.test(word) || !/\d/.test(word) || !board?.size || board.others?.has(word)) return [];
  const alike = word.replace(/[OQ](?=.*\d|[A-Z]?$)/g, '0').replace(/[IL](?=.*\d|[A-Z]$)/g, '1');
  if (board.has(alike)) return [alike];
  const root = /^\d+/.exec(word)?.[0], found = [];
  for (const number of board.keys()) {
    if (Math.abs(number.length - word.length) > 1) continue;
    const far = distance(word, number, 1);
    if (far <= 1) found.push([number, /^\d+/.exec(number)?.[0] === root ? 0 : 1]);
  }
  return found.sort((a, b) => a[1] - b[1] || byRank(board)(a[0], b[0])).slice(0, most).map(([number]) => number);
}
// Teams whose name is almost [text].
function nearNames(text, board, most = 3) {
  const word = plain(text), limit = allowed(word);
  if (!limit || !board?.size) return [];
  const found = [];
  for (const [name, number] of directory(board).names) { const far = distance(word, name, limit); if (far <= limit) found.push([number, far]); }
  return found.sort((a, b) => a[1] - b[1] || byRank(board)(a[0], b[0])).slice(0, most).map(([number]) => number);
}
const nearTeams = (text, board) => { const numbers = nearNumbers(text, board); return numbers.length ? numbers : nearNames(text, board); };

// ---- Words ----
// What people call each number → the column of the team table. The longest phrase found is used.
const METRICS = [
  ['adds', 'points added', 'adds', 'contribution', 'contributes', 'carry', 'carries'], ['gain', 'most improved', 'improved', 'improving', 'improvement', 'getting better'],
  ['edge', 'in form', 'form', 'hottest', 'hot', 'surprising', 'overperforming', 'beating the odds', 'beating the predictions'], ['high', 'high score', 'highest score', 'highest scores', 'best score', 'record score'],
  ['average', 'average score', 'average points', 'average', 'avg', 'scoring', 'offense', 'offence', 'offensive', 'points per match', 'points', 'score', 'scores'],
  ['dpr', 'defense', 'defence', 'defensive', 'defender', 'defenders', 'dpr'], ['opr', 'opr'], ['ccwm', 'ccwm'], ['spread', 'consistent', 'consistency', 'steady', 'steadiest', 'reliable'],
  ['coding', 'autonomous skills', 'auto skills', 'programming skills', 'programming', 'coding'], ['driver', 'driver skills', 'driver', 'drivers', 'driving'], ['auto', 'autonomous', 'auto', 'autos', 'auton', 'autons'],
  ['skills', 'skills score', 'skills', 'skill'], ['titles', 'titles', 'most wins', 'tournament wins', 'tournaments won', 'championships', 'trophies'], ['best', 'longest streak', 'winning streak', 'streak', 'streaks'],
  ['winRate', 'win rate', 'win percentage', 'win percent', 'winrate', 'record'], ['awards', 'awards', 'award'], ['opponents', 'hardest schedule', 'toughest schedule', 'schedule'], ['luck', 'luckiest', 'lucky', 'luck'],
  ['rating', 'openskill', 'rating', 'elo'], ['rank', 'rank', 'ranking', 'ranked', 'position', 'place', 'how good', 'good'],
].flatMap(([key, ...words]) => words.map((word) => [word, key])).sort((a, b) => b[0].length - a[0].length);
const SKILLS = ['skills', 'driver', 'coding', 'awards', 'rank', 'titles'];
const TOPICS = [['next', 'next event', 'next tournament', 'next', 'upcoming', 'when', 'where', 'playing', 'schedule', 'coming up'], ['last', 'last event', 'last matches', 'last', 'recent', 'recently', 'latest', 'results', 'doing lately', 'matches'],
  ['partners', 'partners', 'partner', 'alliance partner', 'teammates', 'played with'], ['events', 'events', 'tournaments', 'competitions']];
const LEADING = ['best', 'top', 'highest', 'most', 'strongest', 'leading', 'leaders', 'lowest', 'fewest', 'least', 'rankings', 'who', 'which', 'longest', 'hardest', 'toughest', 'biggest', 'luckiest', 'hottest', 'steadiest'];
const PLAYING = ['events', 'event', 'tournament', 'tournaments', 'competition', 'competitions', 'signature', 'signatures', 'championship', 'scrimmage', 'league', 'leagues', 'worlds'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const WINNING = ['win', 'wins', 'winner', 'winning', 'won', 'favorite', 'favorites', 'favourite', 'favourites', 'predict', 'prediction', 'predictions', 'odds', 'chance', 'chances', 'preview'];
const WATCHING = ['watch', 'livestream', 'livestreams', 'stream', 'streams', 'streaming', 'video', 'videos', 'webcast', 'recording', 'recordings', 'replay', 'replays'];
const FILLER = new Set(('a an the of in at on for to from by is are was were be do does did will would can could should me my show find give tell get list look search please what whats which who whos how many much than and or with ' +
  'team teams robot robots vex v5 v5rc season this that it its they their them there about right now i we us our im has have had going go near nearby around you up ever all any some one like versus vs against compare comparison between beat beats better play plays played playing together').split(' '));
const PLACES = {usa: 'united states', us: 'united states', america: 'united states', uk: 'united kingdom', england: 'united kingdom', nz: 'new zealand', korea: 'korea republic of', turkey: 'turkiye', bc: 'british columbia', nyc: 'new york', cali: 'california',
  'northern california': 'california region 2', norcal: 'california region 2', 'southern california': 'california region 4', socal: 'california region 4'};
const STATES = {al: 'alabama', az: 'arizona', ar: 'arkansas', ca: 'california', co: 'colorado', ct: 'connecticut', de: 'delaware', fl: 'florida', ga: 'georgia', hi: 'hawaii', ia: 'iowa', id: 'idaho', il: 'illinois', in: 'indiana', ks: 'kansas', ky: 'kentucky', la: 'louisiana', ma: 'massachusetts', md: 'maryland', me: 'maine', mi: 'michigan', mn: 'minnesota', mo: 'missouri', nc: 'north carolina', nd: 'north dakota', ne: 'nebraska', nh: 'new hampshire', nj: 'new jersey', nm: 'new mexico', nv: 'nevada', ny: 'new york', oh: 'ohio', ok: 'oklahoma', or: 'oregon', pa: 'pennsylvania', ri: 'rhode island', sc: 'south carolina', sd: 'south dakota', tn: 'tennessee', tx: 'texas', ut: 'utah', va: 'virginia', vt: 'vermont', wa: 'washington', wi: 'wisconsin', wv: 'west virginia', wy: 'wyoming'};
const has = (text, phrase) => (' ' + text + ' ').includes(' ' + phrase + ' ');
const hasAny = (text, words) => words.find((word) => has(text, word));
const LOSING = ['lose', 'loses', 'losing', 'lost', 'loss', 'losses'];
const VOCABULARY = [...new Set([...LOSING, ...METRICS.map(([word]) => word), ...TOPICS.flatMap(([, ...words]) => words), ...LEADING, ...PLAYING, ...WINNING, ...WATCHING, ...MONTHS, 'compare', 'versus', 'against', 'between', 'together', 'weekend', 'week', 'month', 'today', 'tomorrow', 'middle', 'school', 'near', 'nearby', 'region', 'stats', 'info', 'about']
  .flatMap((phrase) => phrase.split(' ')).filter((word) => word.length >= 4))];

// The first and last day meant by "this weekend", "next week", "in January" …, as days since 1970.
function period(text, now = Date.now()) {
  const local = new Date(now), today = Math.round(Date.UTC(local.getFullYear(), local.getMonth(), local.getDate()) / DAY), weekday = local.getDay();
  const saturday = weekday === 0 ? today - 1 : today + 6 - weekday, later = has(text, 'next') ? 7 : 0, gone = hasAny(text, ['last', 'past', 'previous']);
  const monthOf = (year, month) => [Date.UTC(year, month, 1) / DAY, Date.UTC(year, month + 1, 0) / DAY];
  if (has(text, 'today') || has(text, 'tonight')) return {from: today, to: today, name: 'today'};
  if (has(text, 'tomorrow')) return {from: today + 1, to: today + 1, name: 'tomorrow'};
  if (has(text, 'yesterday')) return {from: today - 1, to: today - 1, name: 'yesterday'};
  // On a Saturday or Sunday "last weekend" is the one before; on other days it is the one just over.
  if (gone && has(text, 'weekend')) return {from: saturday - 8, to: saturday - 6, name: 'last weekend'};
  if (gone && has(text, 'week')) return {from: today - (weekday + 6) % 7 - 7, to: today - (weekday + 6) % 7 - 1, name: 'last week'};
  if (gone && has(text, 'month')) { const [from, to] = monthOf(local.getFullYear(), local.getMonth() - 1); return {from, to, name: 'last month'}; }
  if (has(text, 'weekend')) return {from: saturday - 1 + later, to: saturday + 1 + later, name: later ? 'next weekend' : 'this weekend'};
  if (has(text, 'week')) return {from: later ? today - (weekday + 6) % 7 + 7 : today, to: today - (weekday + 6) % 7 + 6 + later, name: later ? 'next week' : 'this week'};
  if (has(text, 'month')) { const [from, to] = monthOf(local.getFullYear(), local.getMonth() + (later ? 1 : 0)); return {from: later ? from : today, to, name: later ? 'next month' : 'this month'}; }
  const month = MONTHS.findIndex((name) => has(text, name) && (name !== 'may' && name !== 'march' || has(text, 'in ' + name)));
  if (month < 0) return null;
  const [from, to] = monthOf(local.getFullYear() + (month < local.getMonth() ? 1 : 0), month);
  return {from, to, name: 'in ' + MONTHS[month][0].toUpperCase() + MONTHS[month].slice(1)};
}
const startDay = (event) => Math.floor(Date.parse(event.start) / DAY), endDay = (event) => Math.floor(Date.parse(event.end || event.start) / DAY);

// Every region and country that has teams or events, longest name first.
let regions = {};
function placesOf(board, calendar) {
  if (regions.board === board && regions.calendar === calendar) return regions.list;
  const list = new Map(), add = (name) => { const key = plain(name); if (key.length > 2) list.set(key, name); };
  for (const row of board?.values() || []) { add(row.region); add(row.country); add(row.eventRegion); }
  for (const event of calendar || []) { add(event.location?.region); add(event.location?.country); }
  regions = {board, calendar, list: [...list].sort((a, b) => b[0].length - a[0].length)};
  return regions.list;
}
function placeIn(text, board, calendar) {
  const short = /\bin ([a-z]{2})$/.exec(text)?.[1], places = placesOf(board, calendar);
  const alias = Object.keys(PLACES).sort((a, b) => b.length - a.length).find((name) => has(text, name)), meant = short && STATES[short] ? STATES[short] : alias ? PLACES[alias] : null;
  const found = meant ? places.find(([key]) => key === meant) : places.find(([key]) => has(text, key));
  if (found) return {key: found[0], name: found[1], said: meant ? short && STATES[short] ? short : alias : found[0]};
  // "Texs" and "Califronia" still count, after "in".
  const after = /\bin ([a-z ]{4,})$/.exec(text)?.[1];
  const close = after && places.find(([key]) => distance(after, key, allowed(after)) <= allowed(after));
  return close ? {key: close[0], name: close[1], said: after} : null;
}
// A name that is a place and nothing else: "tx", "texas", "Texas Region 2", "californa".
function placeNamed(words, board, calendar) {
  const text = words.replace(/\b(?:the|teams|team|from|robots)\b/g, '').replace(/\s+/g, ' ').trim(), key = STATES[text] || PLACES[text] || text, places = placesOf(board, calendar);
  const found = places.find(([name]) => name === key) || (key.length >= 4 ? places.find(([name]) => distance(key, name, allowed(key)) <= allowed(key)) : null);
  return found ? {key: found[0], name: found[1]} : null;
}
const inPlace = (row, place) => !place || [row.region, row.country, row.eventRegion, row.location?.region, row.location?.country].some((name) => plain(name) === place.key);

// ---- What a word means ----
const MEANINGS = [
  [['opr'], 'OPR', 'About how many points a team adds to its alliance, worked out from every score of the event or season.', '/#tools/numbers'],
  [['dpr'], 'DPR', 'About how many points the other alliance scores against a team. Lower is better.', '/#tools/numbers'],
  [['ccwm'], 'CCWM', 'OPR minus DPR: how much a team moves the margin of a match.', '/#tools/numbers'],
  [['solar score', 'solar rank', 'solar rating', 'solar ranking'], 'Solar score', 'How strong a team is overall, up to 100. It is made from its results, who they were against, its scores and its skills runs. The Solar rank is its place by that score.', '/#teams'],
  [['openskill', 'open skill'], 'OpenSkill', 'A rating that goes up with every win and down with every loss, more so when the result was a surprise.', '/#teams'],
  [['points added', 'adds'], 'Points added', 'How many points a team is likely to add to its alliance’s next score. New matches count most.', '/#tools/numbers'],
  [['awp', 'autonomous win point', 'auton win point'], 'AWP', 'Autonomous Win Point: an extra win point an alliance earns by finishing a set of tasks in autonomous, whoever wins the match.', '/#tools/points'],
  [['wp', 'win points', 'win point'], 'WP', 'Win points: 2 for a win, 1 for a tie. Teams are ranked by them first.', '/#tools/points'],
  [['ap', 'autonomous points'], 'AP', 'Autonomous points: earned by winning the autonomous period. They break ties in win points.', '/#tools/points'],
  [['sp', 'strength points', 'strength of schedule', 'strength of schedule points'], 'SP', 'Strength of schedule points: the losing alliance’s score in each of a team’s matches, added up. They come after win points and autonomous points.', '/#tools/points'],
];
const QUALIFYING = /\bqualif|\b(?:going|go|get|getting|make|made|making|got|spot)\b.*\b(?:worlds|championships?|states?|nationals)\b/;
// Questions a plain look-up gets wrong: what a word means, a place in the ranking, who is at an event, when and
// where it is, one team's losses … [known]: what read() has found so far. Null when it is none of these.
function readMore({text, words, teams, used, place, board, calendar, leading}) {
  const team = new Set(teams.map((one) => one.number)).size === 1 ? teams[0].number : null, rest = words.filter((word, at) => !used.has(at) && !FILLER.has(word) && !(place && has(place.said, word)));
  const unknown = (own = []) => rest.filter((word) => !own.includes(word) && !VOCABULARY.includes(word) && !LEADING.includes(word));
  const seat = /^(?:(?:who|what team|which team) (?:is )?|(?:the )?team )?(?:the )?(?:(?:number|no|rank|ranked|ranking|place|seed) (\d{1,5})|(\d{1,5})(?:st|nd|rd|th)(?: place| ranked| best)?)(?: team)?(?: in .+| overall)?$/.exec(text);
  if (seat && Number(seat[1] || seat[2]) > 0 && !(teams.length && /number|no /.test(text) && Number(seat[1]) > board.size) && !unknown(['number', 'st', 'nd', 'rd', 'th', seat[0]]).filter((word) => !/^\d+(st|nd|rd|th)?$/.test(word) && !['no', 'seed'].includes(word)).length) return {kind: 'seat', seat: Number(seat[1] || seat[2]), place};
  if (!teams.length) {
    const today = period('today');
    if (/^(?:whats? (?:is )?|who is )?(?:on|live|playing|happening)(?: right)? now$|^live(?: matches| events| games| now)?$|^(?:events|matches|games) (?:on |live |right )?now$/.test(text)) return {kind: 'events', level: '', place, when: {...today, name: 'today'}, near: false};
    if (/^(?:the )?(?:latest|recent|newest|last) (?:results|winners|champions|events)$|^results$/.test(text)) return {kind: 'events', level: '', place, when: {from: today.from - 10, to: today.from - 1, name: 'in the last ten days'}, near: false};
    const asks = /^(?:what|whats|define|explain|meaning)\b|\b(?:mean|means|meaning)\b/.test(text), term = asks && MEANINGS.find(([names]) => names.some((name) => has(text, name)));
    if (term && !rest.some((word) => !term[0].some((name) => has(name, word)) && !['mean', 'means', 'meaning', 'define', 'explain', 'whats', 'what'].includes(word))) return {kind: 'meaning', term};
    if (/\b(?:undefeated|unbeaten|perfect record|(?:not|never) lost|no losses|without a loss)\b/.test(text)) return {kind: 'unbeaten', place};
    if (/\bhow (?:long|many (?:seconds|minutes))\b.*\b(?:match|auto|auton|autonomous|driver|endgame|skills|run)\b|\b(?:worth|points for|point values?|scoring rules)\b/.test(text)) return {kind: 'points'};
    if (/^(?:the )?(?:whats? )?(?:is )?(?:the )?(?:average|typical|usual|normal|median) score(?: this (?:season|year))?$|^how many (?:teams|matches|events)(?: (?:are|have|were) (?:there|been played|played))?(?: this (?:season|year)| so far)?$|^season (?:stats|totals|facts)$/.test(text)) return {kind: 'season'};
  }
  if (team) {
    if (unknown(['qualify', 'qualified', 'qualifies', 'qualifying', 'make', 'made', 'spot', 'worlds', 'state', 'states', 'nationals', 'similar', 'like', 'alike', 'comparable', 'pick', 'choose', 'beat', 'beaten', 'beats', 'worst', 'games', 'many', 'last', ...WINNING]).length) return null;
    if (QUALIFYING.test(text)) return {kind: 'path', team};
    if (/\b(?:similar|alike|comparable)\b|\bteams like\b/.test(text)) return {kind: 'similar', team};
    if (/\bwho should\b|\b(?:pick|choose)\b/.test(text)) return {kind: 'team', team, topic: 'partners'};
    if (/\b(?:worst|biggest) loss(?:es)?\b/.test(text)) return {kind: 'games', team, want: 'worst'};
    if (hasAny(text, LOSING) || /\bwho (?:has |have |had )?(?:beat|beaten|beats)\b/.test(text)) return {kind: 'games', team, want: 'lost'};
    if (/\b(?:biggest|best|greatest) (?:win|wins|victory)\b|\bupsets?\b/.test(text)) return {kind: 'games', team, want: /\b(?:biggest|greatest) win/.test(text) ? 'biggest' : 'best'};
    if (/\bhow many (?:events|tournaments|competitions)\b.*\bwon?\b/.test(text)) return {kind: 'team', team, metric: 'titles'};
    if (/\bhow many (?:matches|games)\b/.test(text)) return {kind: 'team', team};
    const home = /\b(?:its|our|my|their|the) (?:own )?(?:region|state|country)\b/.test(text) && board.get(team), name = home && (has(text, 'country') ? home.country : home.region), where = place || (name ? {key: plain(name), name} : null);
    if (where && !hasAny(text, TOPICS.flatMap(([, ...own]) => own).filter((word) => !['where'].includes(word)))) return {kind: 'placed', team, place: where, metric: METRICS.find(([word]) => has(text, word))?.[1] || 'rank'};
    return null;
  }
  if (teams.length || hasAny(text, WATCHING)) return null;
  const about = rest.filter((word) => !VOCABULARY.includes(word) && !['going', 'attending', 'registered', 'strongest', 'date', 'location', 'address', 'venue', 'coming'].includes(word) && !LEADING.includes(word));
  if (!about.length || hasAny(text, WINNING)) return null;
  const event = /^(?:when|where|what day|what time)\b|\b(?:date|location|address|venue)\b/.test(text) || /\b(?:at|going|attending|registered|coming)\b/.test(text) || !leading && about.length > 1 && /\bteams$/.test(text) ? eventIn(about, calendar, text) : null;
  return !event ? null : /^(?:when|where|what day|what time)\b|\b(?:date|location|address|venue)\b/.test(text) ? {kind: 'info', event} : /\bteams?\b|\bwho\b/.test(text) || leading ? {kind: 'field', event} : null;
}

// ---- Reading the question ----
// Returns {kind, …} or null when the words are just a name to look up.
const EARLIER = /\b(?:last|past|previous|prior|earlier) (?:years?|seasons?|winners?|champions?)\b|\bhistory\b|\bin the past\b/;
function read(query, {board, calendar, own, videos}) {
  // "sunshine showdown last year": the same event, before this season.
  if (EARLIER.test(plain(query))) {
    const about = read(plain(query).replace(EARLIER, ' ') + ' winner', {board, calendar, own, videos});
    if (['winner', 'past'].includes(about?.kind)) return {...about, kind: 'past', text: plain(query)};
  }
  const book = directory(board), fixed = [];
  let words = plain(query).replace(/ in the (?:whole )?world$/, '').split(' ').filter(Boolean);
  // "98601 y" → "98601y".
  for (let at = 0; at < words.length - 1; at++) if (/^\d{2,6}$/.test(words[at]) && /^[a-z]$/.test(words[at + 1]) && board?.has((words[at] + words[at + 1]).toUpperCase())) words.splice(at, 2, words[at] + words[at + 1]);
  // Ordinary words with a slip in them, unless a team or event really is called that.
  if (words.length > 1 && !book.names.has(words.join(' '))) words = words.map((word, at) => {
    if (/\d/.test(word) || word.length < 4 || FILLER.has(word) || VOCABULARY.includes(word) || book.names.has(word) || (calendar || []).some((event) => has(plain(event.name), word))) return word;
    if (placesOf(board, calendar).some(([key]) => has(key, word))) return word;
    const meant = VOCABULARY.filter((other) => !LOSING.includes(other) && other[0] === word[0] && Math.abs(other.length - word.length) < 3).find((other) => distance(word, other, word.slice(0, 3) === other.slice(0, 3) && word.length > 6 ? 2 : allowed(word)) <= (word.slice(0, 3) === other.slice(0, 3) && word.length > 6 ? 2 : allowed(word)));
    if (meant) fixed.push([word, meant]);
    return meant || word;
  });
  const text = words.join(' ');
  // "texas vs california"
  const both = text.replace(/^(?:compare|is|are|who is better|which is better)\s+/, '').split(/ (?:vs|versus|v|against|and|or|with|to|better than|stronger than) /);
  if (both.length === 2) {
    const places = both.map((part) => placeNamed(part, board, calendar));
    if (places[0] && places[1] && places[0].key !== places[1].key) return {fixed: [], text, kind: 'regions', places};
  }
  // Teams, in the order they were written. Each has the words it came from.
  const teams = [], used = new Set();
  const add = (number, at, length, sure = true, typed) => { teams.push({number, at, sure, typed}); for (let index = at; index < at + length; index++) used.add(index); };
  for (let at = 0; at < words.length; at++) {
    if (used.has(at)) continue;
    const word = words[at], upper = word.toUpperCase();
    if (/^\d{1,6}[a-z]{1,2}$/.test(word)) {
      if (board?.has(upper) || board?.others?.has(upper)) { add(upper, at, 1); continue; }
      const near = /^\d{1,3}(st|nd|rd|th)$/.test(word) ? [] : nearNumbers(word, board);
      if (near.length) { add(near[0], at, 1, false, upper); fixed.push([upper, near[0], near.slice(1)]); }
      else if (/^\d{2,6}[a-z]$/.test(word)) add(upper, at, 1);
      continue;
    }
    if (/^\d{3,6}$/.test(word) && (board?.has(word) || board?.others?.has(word)) && !['top', 'best'].includes(words[at - 1])) { add(word, at, 1); continue; }
    if (/^[a-z]*\d[a-z\d]*$/.test(word) && word.length > 3 && nearNumbers(word, board).length === 1) { const number = nearNumbers(word, board)[0]; add(number, at, 1, false, upper); fixed.push([upper, number]); continue; }
    if (own && (word === 'we' || word === 'us' || word === 'our' || word === 'me' && !['show', 'tell', 'give', 'near'].includes(words[at - 1]) || word === 'my' && (words[at + 1] === 'team' || words.length > 1))) { add(own, at, word === 'my' && words[at + 1] === 'team' ? 2 : 1); }
  }
  const joined = hasAny(text, ['vs', 'versus', 'v', 'against', 'beat', 'beats', 'compare', 'comparison', 'between', 'together']) || /^compare/.test(text);
  const place = placeIn(text, board, calendar), when = period(text), metric = METRICS.find(([word]) => has(text, word)), leading = hasAny(text, LEADING);
  const more = board && readMore({text, words, teams, used, place, board, calendar, leading});
  if (more) return {fixed, text, ...more};
  // Names of teams count once the sentence is clearly about teams.
  const named = (exact) => {
    for (let size = Math.min(4, words.length); size > 0; size--) for (let at = 0; at + size <= words.length; at++) {
      const part = words.slice(at, at + size), name = part.join(' ');
      if (part.some((_, index) => used.has(at + index)) || name.length < 4 || part.every((word) => FILLER.has(word) || VOCABULARY.includes(word)) || place && has(name, place.said) || FILLER.has(part[0]) && !book.names.has(name)) continue;
      const number = exact ? book.names.get(name) : nearNames(name, board, 1)[0];
      if (!number) continue;
      add(number, at, size, exact, name);
      if (!exact) fixed.push([name, board.get(number).teamName + ' (' + number + ')']);
    }
    teams.sort((a, b) => a.at - b.at);
  };
  const meant = () => eventIn(words.filter((word, at) => !used.has(at) && !FILLER.has(word) && !WINNING.includes(word) && !VOCABULARY.includes(word)), calendar, text);
  let event = meant();
  // Something to watch has video, so "watch akron" is the last Akron event that was filmed, not the next one.
  if (hasAny(text, WATCHING) && videos) event = eventIn(words.filter((word, at) => !used.has(at) && !FILLER.has(word) && !VOCABULARY.includes(word)), calendar?.filter((entry) => videos.get(entry.sku)?.length && Date.parse(entry.start) < Date.now() + DAY)) || event;
  if (joined || teams.length === 1 && hasAny(text, ['and', 'with'])) { named(true); if (teams.length < 2) named(false); }
  else if (!teams.length && book.names.has(text)) add(book.names.get(text), 0, words.length);
  else if (!teams.length && !leading && !place && (metric || hasAny(text, TOPICS.flatMap(([, ...own]) => own)) || hasAny(text, ['stats', 'info'])) && !words.every((word) => FILLER.has(word) || VOCABULARY.includes(word))) { named(true); if (!teams.length && !event) named(false); }
  else if (!teams.length && !event && !leading && hasAny(text, WINNING)) {
    // "will Bulldogs win Sunshine Showdown": the team is the one whose words are not in the event's name.
    named(true);
    const lengths = (team) => team.typed.split(' ').length;
    for (const team of [...teams]) {
      used.clear();
      for (let at = team.at; at < team.at + lengths(team); at++) used.add(at);
      if (!meant()) continue;
      teams.splice(0, teams.length, team);
      break;
    }
  }
  if (teams.length) event = meant();
  const list = [...new Set(teams.map((team) => team.number))], base = {fixed, text};
  const split = words.findIndex((word) => ['vs', 'versus', 'v', 'against', 'beat', 'beats'].includes(word));
  if (list.length >= 2) {
    const left = split < 0 ? [] : teams.filter((team) => team.at < split).map((team) => team.number), right = split < 0 ? [] : teams.filter((team) => team.at > split).map((team) => team.number);
    if (list.length === 4 && left.length === 2 && right.length === 2) return {...base, kind: 'match', red: left, blue: right};
    if (list.length === 2 && split < 0 && hasAny(text, ['with', 'together', 'partner', 'partners', 'alliance', 'plus'])) return {...base, kind: 'together', teams: list};
    return {...base, kind: 'compare', teams: list.slice(0, 4)};
  }
  if (list.length === 1) {
    if (event && (hasAny(text, WINNING) || words.length > 2)) return {...base, kind: 'outlook', team: list[0], event};
    const topic = TOPICS.find(([, ...own]) => hasAny(text, own))?.[0];
    const rest = words.filter((word, at) => !used.has(at) && !FILLER.has(word));
    if (metric && !(topic === 'next' && has(text, 'schedule') && !leading)) return {...base, kind: 'team', team: list[0], metric: metric[1]};
    if (topic) return {...base, kind: 'team', team: list[0], topic};
    return !rest.length || hasAny(text, WINNING) || hasAny(text, ['stats', 'info', 'about', 'team']) ? {...base, kind: 'team', team: list[0]} : null;
  }
  const playing = hasAny(text, PLAYING);
  const near = hasAny(text, ['near me', 'nearby', 'near', 'around me', 'close to me']);
  if (hasAny(text, WATCHING) && (event || words.every((word) => FILLER.has(word) || WATCHING.includes(word) || ['live', 'match', 'matches', 'event', 'events'].includes(word)))) return {...base, kind: 'watch', event: event || null};
  // "Who won" an event that is still to come asks about the last time.
  if (event && hasAny(text, WINNING)) return {...base, kind: has(text, 'won') && Date.parse(event.end || event.start) > Date.now() ? 'past' : 'winner', event};
  if ((playing || near) && !(metric && leading) && (when || place || near || words.every((word) => FILLER.has(word) || VOCABULARY.includes(word)))) {
    const level = has(text, 'signature') || has(text, 'signatures') ? 'Signature' : hasAny(text, ['championship', 'championships']) ? 'Championship' : hasAny(text, ['league', 'leagues']) ? 'League' : has(text, 'scrimmage') ? 'Scrimmage' : has(text, 'worlds') ? 'Worlds' : '';
    return {...base, kind: 'events', level, place, when, near: Boolean(near)};
  }
  if (when && !event && words.every((word) => FILLER.has(word) || VOCABULARY.includes(word) || MONTHS.includes(word) || WINNING.includes(word))) return {...base, kind: 'events', level: '', place, when, near: false};
  const unknown = words.filter((word) => !FILLER.has(word) && !VOCABULARY.includes(word) && !/^\d+$/.test(word) && !(place && has(place.said, word)) && !LEADING.includes(word) && !METRICS.some(([phrase]) => has(phrase, word)));
  if ((leading || metric && place || place && hasAny(text, ['teams', 'team'])) && !unknown.length && (metric || leading !== 'who' && leading !== 'which')) {
    const least = Number(/\b(?:top|best) (\d{1,3})\b/.exec(text)?.[1]) || 10;
    return {...base, kind: 'ranking', metric: metric?.[1] || 'rank', place, most: Math.min(25, least), grade: has(text, 'middle school') ? 'Middle School' : has(text, 'high school') ? 'High School' : ''};
  }
  return null;
}
// The event meant by the words left over: all of them have to be in its name, and the closest date wins.
// Of two with the same name, "high school" or "middle school" in [text] picks.
function eventIn(words, calendar, text = '') {
  if (!words.length || !calendar || words.join('').length < 4) return null;
  const now = Date.now(), near = (event) => Math.abs(Date.parse(event.start) - now) + (Date.parse(event.end || event.start) + DAY < now ? 30 * DAY : 0);
  const grade = has(text, 'middle school') ? /\b(middle|ms)\b/ : has(text, 'high school') ? /\b(high|hs)\b/ : null, off = (event) => grade && !grade.test(plain(event.name)) ? 1 : 0;
  const matching = (test) => calendar.filter((event) => { const own = plain(event.name) + ' ' + plain(event.location?.venue) + ' ' + plain(event.location?.city); return words.every((word) => test(own, word)); }).sort((a, b) => off(a) - off(b) || near(a) - near(b))[0];
  return matching(has) || matching((own, word) => own.includes(word)) || matching((own, word) => allowed(word) && own.split(' ').some((other) => distance(word, other, allowed(word)) <= allowed(word))) || null;
}

// ---- Answers ----
const teamName = (board, number) => escape(board?.get(number)?.teamName || '');
const card = (title, body, link, name) => '<h2>' + title + '</h2>' + body + (link ? '<a class="more-link" href="' + escape(link) + '">' + escape(name) + '</a>' : '');
const facts = (rows) => '<dl class="answer-facts">' + rows.filter(([, value]) => value !== null && value !== undefined && value !== '—').map(([label, value]) => '<div><dt>' + label + '</dt><dd>' + value + '</dd></div>').join('') + '</dl>';
const value = (key, row, x) => { const found = key === 'rank' ? row?.rank || null : L.COLUMNS[key][2](row || {}, x) ?? null; return Number.isFinite(found) ? found : null; };
const said = (key, row, x) => { const found = value(key, row, x); return found === null ? '—' : key === 'rank' ? '#' + count(found) : L.COLUMNS[key][3](found, row, x); };
const NAMES = {rank: 'Solar rank', average: 'Average score', adds: 'Points it adds', gain: 'Change in 4 weeks', edge: 'Wins above expected, last 10', high: 'High score', dpr: 'DPR (lower is better)', opr: 'OPR', ccwm: 'CCWM', spread: 'Score spread (lower is steadier)', coding: 'Autonomous Skills', driver: 'Driver Skills', auto: 'Autonomous won',
  skills: 'Skills', titles: 'Tournaments won', best: 'Longest winning streak', winRate: 'Win rate', awards: 'Awards', opponents: 'Opponents’ OpenSkill', luck: 'Wins above expected', rating: 'OpenSkill', record: 'Record'};
const BEST = {rank: 'Best teams', average: 'Highest average scores', adds: 'Teams that add the most points', gain: 'Most improved teams', edge: 'Teams in form', high: 'Highest scores', dpr: 'Best defense', opr: 'Highest OPR', ccwm: 'Highest CCWM', spread: 'Most consistent teams', coding: 'Best Autonomous Skills', driver: 'Best Driver Skills', auto: 'Best in autonomous',
  skills: 'Best Skills', titles: 'Most tournaments won', best: 'Longest winning streaks', winRate: 'Best win rates', awards: 'Most awards', opponents: 'Hardest schedules', luck: 'Most wins above expected', rating: 'Highest OpenSkill'};
const lowFirst = (key) => key === 'rank' || Boolean(L.COLUMNS[key][4]);
// Ranks only mean something with enough matches behind them.
function ranked(key, {board, extras}, keep = () => true) {
  const low = lowFirst(key), least = SKILLS.includes(key) ? 0 : 10;
  return [...board.values()].filter((row) => (row.skill?.matches || 0) >= least && keep(row)).map((row) => ({row, number: row.teamNumber, x: extras?.get(row.teamNumber), value: value(key, row, extras?.get(row.teamNumber))}))
    .filter((entry) => entry.value !== null).sort((a, b) => (low ? a.value - b.value : b.value - a.value) || byRank(board)(a.number, b.number));
}
const eventRows = (events, season) => '<ol class="team-list events">' + events.map((event) => '<li><span>' + eventLink(event.sku, event.name, season) + '</span><small>' + escape([event.away === undefined ? '' : event.away, S.eventLevel(event.name) === 'Tournament' ? '' : S.eventLevel(event.name), locationText({city: event.location?.city, region: event.location?.region || event.location?.country})].filter(Boolean).join(' · ')) +
  '</small><b>' + (L.daysAway(event).startsWith('In') && startDay(event) - Date.now() / DAY > 13 ? escape(dateRange(event).replace(/, \d{4}$/, '')) : L.whenSaid(event)) + '</b></li>').join('') + '</ol>';
const miles = (a, b) => {
  const turn = Math.PI / 180, half = (x) => Math.sin(x * turn / 2) ** 2;
  return 7918 * Math.asin(Math.sqrt(half(b.latitude - a.latitude) + Math.cos(a.latitude * turn) * Math.cos(b.latitude * turn) * half(b.longitude - a.longitude)));
};
// Events still to come within a day's drive of [home], closest first.
function nearby(events, home, {within = 300, weeks = 10, grade} = {}) {
  if (!Number.isFinite(home?.latitude)) return [];
  const now = Date.now(), metric = !/united states/i.test(home.country || '');
  return events.filter((event) => Number.isFinite(event.location?.latitude) && Date.parse(event.end || event.start) + DAY > now && Date.parse(event.start) < now + weeks * 7 * DAY && !/cancell?ed/i.test(event.name) && (!grade || ['Blended', grade].includes(S.eventGrade(event.name))))
    .map((event) => ({...event, miles: miles(home, event.location)})).filter((event) => event.miles <= within).sort((a, b) => a.miles - b.miles)
    .map((event) => ({...event, away: event.miles < 10 ? 'Close by' : Math.round(event.miles * (metric ? 1.609 : 1)).toLocaleString('en-US') + (metric ? ' km' : ' miles')}));
}
const steps = (own) => facts([['Likely seed', M.span(own)], ['Reaches playoffs', M.likely(own.picked)], ['Semifinals', M.likely(own.semis)], ['Final', M.likely(own.final)], ['Wins it', M.likely(own.title)]]);
const rosterOf = (sku) => recentApi('event', {sku, roster: 1}, 30).then((rows) => Array.isArray(rows) ? rows.map((team) => team.number) : [], () => []);
const over = (event) => Date.parse(event.end || event.start) + DAY < Date.now();

// → {html, link, more(show)}: [more] fills in what needs another request, by calling show(html).
function reply(asked, data) {
  const {board, extras, calendar, season, trends} = data, page = (number) => teamPath(number, season), eventPage = (event, tab = '') => '/event/' + encodeURIComponent(event.sku) + '?season=' + season + tab;
  const matchesOf = (number) => recentApi('team', {seasonId: season, number}).then((found) => found.matches || [], () => null);
  if (asked.kind === 'compare') {
    const teams = asked.teams, rows = teams.map((number) => board.get(number)), known = teams.filter((number) => S.teamOf(board, number)), link = '/#insights/compare/' + teams.map(encodeURIComponent).join('/');
    const keys = ['rank', 'record', 'winRate', 'average', 'adds', 'high', 'opr', 'dpr', 'auto', 'skills', 'driver', 'coding', 'titles'];
    const table = '<div class="table-wrap"><table class="answer-table"><thead><tr><th></th>' + teams.map((number) => '<th scope="col">' + teamLink(number, season) + '<small>' + teamName(board, number) + '</small></th>').join('') + '</tr></thead><tbody>' + keys.map((key) => {
      const values = rows.map((row, index) => row ? value(key === 'record' ? 'winRate' : key, row, extras?.get(teams[index])) : null), numbers = values.filter((one) => one !== null);
      if (!numbers.length) return '';
      const best = lowFirst(key) ? Math.min(...numbers) : Math.max(...numbers), clear = new Set(numbers).size > 1 && numbers.length > 1;
      return '<tr><th scope="row">' + NAMES[key] + '</th>' + rows.map((row, index) => '<td class="' + (clear && values[index] === best ? 'best' : '') + '">' + (row ? said(key, row, extras?.get(teams[index])) : '—') + '</td>').join('') + '</tr>';
    }).join('') + '</tbody></table></div>';
    let title = teams.map(escape).join(' and '), odds = '';
    if (known.length === 2 && teams.length === 2) {
      const partner = {mean: 25, uncertainty: 25 / 3, value: 0, doubt: .05}, chance = S.winChance([S.teamOf(board, teams[0]), partner], [S.teamOf(board, teams[1]), partner]), better = chance >= .5 ? 0 : 1;
      title = Math.abs(chance - .5) < .02 ? escape(teams[0]) + ' and ' + escape(teams[1]) + ' are about even' : escape(teams[better]) + ' is stronger than ' + escape(teams[1 - better]);
      odds = T.chanceBar(chance, teams[0], teams[1], 'neutral') + '';
    }
    const missing = teams.filter((number) => !board.has(number));
    return {link, html: card(title, odds + table + (missing.length ? '<p class="answer-note">' + missing.map(escape).join(', ') + (missing.length === 1 ? ' has' : ' have') + ' no results this season.</p>' : '') + '<p class="answer-note" data-later></p>', link, 'Full comparison'),
      more: teams.length === 2 && known.length === 2 ? async (show) => {
        const matches = await matchesOf(teams[0]);
        if (!matches) return;
        const met = M.met(matches, teams[0], teams).get(teams[1]);
        const sum = (pair) => pair[0] + pair[1];
        show(!met || !sum(met.with) && !sum(met.against) ? 'They have not been in the same match this season.' : [sum(met.against) ? 'Against each other: ' + escape(teams[0]) + ' won ' + met.against[0] + ' of ' + sum(met.against) + '.' : '', sum(met.with) ? 'On the same side: ' + met.with[0] + ' of ' + sum(met.with) + ' won.' : '',
          '<a href="/#tools/matches/' + encodeURIComponent(teams[0]) + (sum(met.against) ? '/-/' : '/') + encodeURIComponent(teams[1]) + '">See the matches</a>'].filter(Boolean).join(' '));
      } : null};
  }
  if (asked.kind === 'regions') {
    const {places} = asked, lists = places.map((place) => [...board.values()].filter((row) => row.skill?.matches > 0 && inPlace(row, place)).sort((a, b) => (a.rank || 1e9) - (b.rank || 1e9))), link = '/#insights/regions';
    if (lists.some((list) => !list.length)) return {link, html: card(places.map((place) => escape(place.name)).join(' and '), '<p>No team from ' + escape(places[lists.findIndex((list) => !list.length)].name) + ' has played this season.</p>', link, 'All regions')};
    const mean = (list, read) => S.mean(list.map(read).filter(Number.isFinite)), row = (name, read, write, low) => { const all = lists.map(read), best = low ? Math.min(...all) : Math.max(...all); return '<tr><th scope="row">' + name + '</th>' + all.map((one) => '<td class="' + (all[0] !== all[1] && one === best ? 'best' : '') + '">' + (Number.isFinite(one) ? write(one) : '—') + '</td>').join('') + '</tr>'; };
    const table = '<div class="table-wrap"><table class="answer-table"><thead><tr><th></th>' + places.map((place, at) => '<th scope="col">' + escape(place.name) + '<small>' + count(lists[at].length) + (lists[at].length === 1 ? ' team' : ' teams') + '</small></th>').join('') + '</tr></thead><tbody>' +
      row('Average Solar score', (list) => mean(list, (team) => team.score), C.one) + row('Best five', (list) => mean(list.slice(0, 5), (team) => team.score), C.one) + row('In the top 100', (list) => list.filter((team) => team.rank <= 100).length, count) + row('Average score', (list) => mean(list, (team) => team.averagePoints), C.one) +
      '<tr><th scope="row">Best team</th>' + lists.map((list) => '<td>' + teamLink(list[0].teamNumber, season) + ' <small class="inline">#' + count(list[0].rank) + '</small></td>').join('') + '</tr></tbody></table></div>';
    return {link, html: card(places.map((place) => escape(place.name)).join(' and '), '<div data-later><p class="answer-note">Counting their matches…</p></div>' + table, link, 'All regions'), more: async (show) => {
      const found = await globalThis.solarResearch.games(season), of = (number) => { const team = board.get(number); return !team ? '' : (places.find((place) => inPlace(team, place)) || {name: '-'}).name; };
      const met = found && globalThis.solarRegional.tally(found.list, of).get(places[0].name)?.against.get(places[1].name);
      if (!met) return show('<p>They have not met this season.</p>');
      const ahead = met.wins >= met.losses ? 0 : 1;
      show('<p class="answer-big"><b>' + Math.max(met.wins, met.losses) + '–' + Math.min(met.wins, met.losses) + (met.ties ? '–' + met.ties : '') + '</b><span>' + (met.wins === met.losses ? 'Even when they meet' : escape(places[ahead].name) + ' is ahead when they meet') + (met.known && met.wins !== met.losses ? '<br>It was expected to win ' + percent((ahead ? met.known - met.expected : met.expected) / met.known) : '') + '</span></p>');
    }};
  }
  if (asked.kind === 'match' || asked.kind === 'together') {
    const red = asked.red || asked.teams, sides = [red, asked.blue || []].map((side) => side.map((number) => S.teamOf(board, number)));
    const missing = [...red, ...(asked.blue || [])].filter((number) => !S.teamOf(board, number)), link = '/#insights/predict/' + [...red, ...(asked.blue || [])].map(encodeURIComponent).join('/');
    if (missing.length) return {link, html: card('Not enough results yet', '<p>' + missing.map(escape).join(', ') + (missing.length === 1 ? ' has' : ' have') + ' not played this season.</p>', link, 'Open the predictor')};
    const [mine, theirs] = T.likelyScores(...(asked.blue ? sides : [sides[0], sides[0]]), board).map((score) => Number.isFinite(score) ? Math.round(score) : null);
    if (!asked.blue) {
      const average = {mean: 25, uncertainty: 25 / 3, value: 0, doubt: .05}, chance = S.winChance(sides[0], [average, average]);
      return {link, html: card(red.map(escape).join(' and ') + ' together', facts([['Likely score', mine], ['Beat an average alliance', percent(chance)]]) + '<p class="answer-note">' + red.map((number) => teamLink(number, season) + ' adds about ' + said('adds', board.get(number), extras?.get(number))).join(', ') + ' points.</p>', link, 'Choose opponents for them')};
    }
    const chance = S.winChance(...sides), better = chance >= .5 ? red : asked.blue;
    return {link, html: card(better.map(escape).join(' and ') + ' would probably win', T.chanceBar(chance, 'Red', 'Blue') + facts([['Likely score', mine === null ? null : '<span class="red">' + mine + '</span> to <span class="blue">' + theirs + '</span>']]), link, 'Open in the predictor')};
  }
  if (asked.kind === 'team') {
    const number = asked.team, row = board.get(number), x = extras?.get(number), link = page(number), title = teamLink(number, season) + ' <small>' + teamName(board, number) + '</small>';
    if (!row && !asked.topic) return null;
    const general = facts([['Solar rank', said('rank', row, x)], ['Record', said('record', row, x)], ['Average score', said('average', row, x)], ['Points it adds', said('adds', row, x)], ['Last 10', x && x.recentWins + x.recentLosses ? x.recentWins + '–' + x.recentLosses : null], ['Skills', said('skills', row, x)], ['Tournaments won', x?.titles || null]]);
    if (asked.metric) {
      const key = asked.metric, own = value(key, row, x), all = own === null ? [] : ranked(key, data), at = all.findIndex((entry) => entry.number === number);
      if (own === null) return {link, html: card(title, '<p>No ' + NAMES[key].toLowerCase() + ' yet this season.</p>', link, 'Team page')};
      return {link, html: card(title, '<p class="answer-big"><b>' + said(key, row, x) + '</b><span>' + NAMES[key] + (key === 'rank' ? ' of ' + count(all.length) + ' teams' : at >= 0 ? '<br>#' + count(at + 1) + ' of ' + count(all.length) + ' teams' + (SKILLS.includes(key) ? '' : ' with 10 or more matches') : '') + '</span></p>' + (key === 'rank' ? general : ''), link, 'Team page')};
    }
    const waiting = '<div data-later><p class="answer-note">Looking it up…</p></div>';
    if (asked.topic === 'next' || asked.topic === 'events') return {link, html: card(title, waiting, link, 'Team page'), more: async (show) => {
      const found = await globalThis.solarLists.nextEvents(season, number), events = (found || []).filter((event) => !over(event));
      show(!found ? '<p>The list of its events could not load. Try again in a moment.</p>' : events.length ? eventRows(events.slice(0, 5), season) : '<p>No event planned yet.</p>');
      if (!events.length || Date.parse(events[0].start) < Date.now()) return;
      const outlook = M.outlook(events[0], await rosterOf(events[0].sku), board)?.get(number);
      if (outlook) show(eventRows(events.slice(0, 5), season) + '<p class="answer-note">At ' + escape(shortEvent(events[0].name)) + ':</p>' + steps(outlook));
    }};
    if (asked.topic) return {link, html: card(title, waiting, link, 'Team page'), more: async (show) => {
      const matches = await matchesOf(number);
      if (!matches) return show('<p>Its matches could not load. Try again in a moment.</p>');
      C.markChances(matches, season);
      const own = S.teamSeason(matches, number, {ratings: C.ratingsOf(board)});
      if (!own.matches) return show('<p>No scored matches yet this season.</p>');
      if (asked.topic === 'partners') return show('<ol class="team-list">' + own.partnerList.sort((a, b) => b.wins - b.losses - a.wins + a.losses || b.average - a.average).slice(0, 6).map((other) => '<li>' + teamLink(other.number, season) + '<small>' + teamName(board, other.number) + '</small><b>' + other.wins + '–' + other.losses + '</b></li>').join('') + '</ol>');
      show('<ul class="match-lines">' + own.games.slice(-6).reverse().map((game) => C.matchLine(game, season, game.result === 'W' ? 'Won' : game.result === 'L' ? 'Lost' : 'Tied')).join('') + '</ul>');
    }};
    return {link, html: card(title, general, link, 'Team page')};
  }
  if (asked.kind === 'watch') {
    const W = globalThis.solarWatch, {event} = asked, link = event ? eventPage(event, '#watch') : '/#watch';
    return {link, html: card(event ? 'Watch ' + eventLink(event.sku, event.name, season) + ' <small>' + escape(dateRange(event)) + '</small>' : 'Events to watch', '<div data-later><p class="answer-note">Looking for videos…</p></div>', link, event ? 'Open the videos' : 'Every video'), more: async (show) => {
      const videos = await W.load(season), mine = event && (videos.get(event.sku) || []);
      if (event) return show('<p>' + (mine.length ? count(mine.length) + (mine.length === 1 ? ' video' : ' videos') + (W.jumps(mine) ? ', and ' + count(W.jumps(mine)) + ' matches you can jump straight to.' : '.') : over(event) ? 'No video of this event was found.' : 'No livestream has been posted yet.') + '</p>');
      const list = calendar.filter((entry) => videos.get(entry.sku)?.length && Date.parse(entry.start) < Date.now()).sort((a, b) => Date.parse(b.start) - Date.parse(a.start)).slice(0, 6);
      show('<ol class="team-list">' + list.map((entry) => '<li><a href="' + escape(eventPage(entry, '#watch')) + '">' + escape(shortEvent(entry.name)) + '</a><small>' + escape(dateRange(entry)) + '</small><b>' + (W.jumps(videos.get(entry.sku)) ? count(W.jumps(videos.get(entry.sku))) + ' matches' : '') + '</b></li>').join('') + '</ol>');
    }};
  }
  if (asked.kind === 'past') {
    const {event} = asked, link = eventPage(event, '#stats');
    return {link, html: card(eventLink(event.sku, event.name, season), '<div data-later><p class="answer-note">Loading…</p></div>', link, 'More about this event'), more: async (show) => {
      const rows = [];
      const draw = () => show('<ol class="team-list">' + rows.map(({id, name, event: then, found}) => '<li>' + eventLink(then.sku, P.gameOf(name), id) + '<small>' + (found.champions.length ? found.champions : found.winners.flatMap((row) => row.teams)).map((number) => teamLink(number, id)).join(' ') + '</small><b>' + escape(new Date(then.start).toLocaleDateString('en-US', {month: 'short', year: 'numeric', timeZone: 'UTC'})) + '</b></li>').join('') + '</ol><p class="answer-note">Champions</p>');
      const P = globalThis.solarPastYears;
      await P.history(event, (year) => { if (year.found && (year.found.champions.length || year.found.winners.length)) { rows.push(year); draw(); } });
      if (!rows.length) show('<p>No earlier years were found.</p>');
    }};
  }
  if (asked.kind === 'winner' || asked.kind === 'outlook') {
    const {event} = asked, link = eventPage(event, over(event) ? '' : '#stats'), title = eventLink(event.sku, event.name, season) + ' <small>' + escape(dateRange(event)) + '</small>';
    if (over(event)) { const past = L.eventFacts(event.sku, C.seasonEvents(trends), season); return {link, html: card(title, past ? '<p class="answer-past">' + past + '</p>' : '<p>This event is over.</p>', link, 'Results')}; }
    return {link, html: card(title, '<div data-later><p class="answer-note">Loading…</p></div>', link, 'Full preview'), more: async (show) => {
      const numbers = await rosterOf(event.sku), outlook = M.outlook(event, numbers, board);
      if (asked.kind === 'outlook' && numbers.length && !numbers.includes(asked.team)) return show('<p>' + escape(asked.team) + ' is not registered here.</p>');
      if (!outlook) return show('<p>' + (numbers.length ? count(numbers.length) + ' teams registered. Not enough results for a prediction.' : 'The teams have not been posted yet.') + '</p>');
      if (asked.kind === 'outlook') return show('<p><b>' + escape(asked.team) + '</b> wins it ' + M.likely(outlook.get(asked.team).title) + ' of the time.</p>' + steps(outlook.get(asked.team)));
      show('<ol class="team-list">' + [...outlook].sort((a, b) => b[1].title - a[1].title).slice(0, 6).map(([number, row]) => '<li>' + teamLink(number, season) + '<small>' + teamName(board, number) + '</small><b>' + M.likely(row.title) + '</b></li>').join('') + '</ol><p class="answer-note">Chance to win</p>');
    }};
  }
  if (asked.kind === 'ranking') {
    const key = asked.metric, grades = asked.grade ? data.grades[asked.grade] : null, rows = ranked(key, data, (row) => inPlace(row, asked.place) && (!grades || grades.has(row.teamNumber))).slice(0, asked.most);
    const link = SKILLS.slice(0, 3).includes(key) ? '/#skills' : '/#teams', where = (asked.place ? ' in ' + escape(asked.place.name) : '') + (asked.grade ? ', ' + asked.grade.toLowerCase() : '');
    if (!rows.length) return {link, html: card(BEST[key] + where, '<p>No teams found.</p>', link, 'All teams')};
    return {link, html: card(BEST[key] + where, '<ol class="team-list numbered">' + rows.map((entry) => '<li>' + teamLink(entry.number, season) + '<small>' + teamName(board, entry.number) + (asked.place ? '' : entry.row.region ? ' · ' + escape(entry.row.region) : '') + '</small><b>' + said(key, entry.row, entry.x) + '</b></li>').join('') + '</ol>' +
      '<p class="answer-note">' + [key === 'auto' ? 'Share of autonomous periods won.' : key === 'dpr' ? 'Points opponents score against the team. Lower is better.' : key === 'gain' ? 'How many more points it adds than four weeks ago.' : '', SKILLS.includes(key) ? '' : 'Teams with 10 or more matches.', ''].filter(Boolean).join(' ') + '</p>', link, 'All teams')};
  }
  if (asked.kind === 'events') {
    const {when, place, level} = asked, title = (level === 'Tournament' || !level ? 'Events' : level === 'Championship' ? 'Championships' : level + ' events') + (place ? ' in ' + escape(place.name) : '') + (when ? ' ' + when.name : '');
    const kept = calendar.filter((event) => (when ? startDay(event) <= when.to && endDay(event) >= when.from : !over(event)) && inPlace(event, place) && (!level || S.eventLevel(event.name) === level) && !/cancell?ed/i.test(event.name)).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    const today = period('today').from, held = when && when.to < today ? C.seasonEvents(trends) : null;
    if (held && !asked.near) {
      const rows = kept.filter((event) => endDay(event) <= when.to && held.get(event.sku)?.champions).sort((a, b) => held.get(b.sku).teams - held.get(a.sku).teams);
      return {link: '/#insights/weeks', html: card('Winners ' + when.name + (place ? ' in ' + escape(place.name) : ''), rows.length ? '<ol class="team-list events">' + rows.slice(0, 10).map((event) => '<li><span>' + eventLink(event.sku, shortEvent(event.name), season) + '</span><small>' + count(held.get(event.sku).teams) + ' teams</small><b>' + held.get(event.sku).champions.split(' ').map((number) => teamLink(number, season)).join(' ') + '</b></li>').join('') + '</ol>' + (rows.length > 10 ? '<p class="answer-note">The 10 biggest of ' + count(rows.length) + '.</p>' : '') : '<p>No results.</p>', '/#insights/weeks', 'Week by week')};
    }
    const list = (events, note = '') => (events.length ? eventRows(events.slice(0, 10), season) : '<p>None found.</p>') + '<p class="answer-note">' + (events.length > 10 ? 'The first 10 of ' + count(events.length) + '. ' : '') + note + '</p>';
    if (!asked.near) return {link: '/#events', html: card(title, list(kept), '/#events', 'All events')};
    if (!data.own) return {link: '/#map', html: card(title + ' near you', '<p>Sign in and choose your team first.</p>', '/#map', 'Open the map')};
    return {link: '/#map', html: card(title + ' near ' + escape(data.own), '<div data-later><p class="answer-note">Looking it up…</p></div>', '/#map', 'Open the map'), more: async (show) => {
      const home = (await recentApi('team', {seasonId: season, number: data.own}).catch(() => null))?.team;
      show(list(nearby(kept, home?.location, {grade: home?.grade}), 'Distances are from ' + escape(home?.location?.city || 'your team’s town') + ' in a straight line.'));
    }};
  }
  if (asked.kind === 'meaning') {
    const [names, name, words, link] = asked.term, own = data.own && board.get(data.own), read = {opr: 'opr', dpr: 'dpr', ccwm: 'ccwm', 'solar score': 'rank', openskill: 'rating', 'points added': 'adds'}[names[0]];
    // The other two rank by points of their own.
    if (!isVex(season) && ['awp', 'wp', 'ap', 'sp'].includes(names[0])) return null;
    return {link, html: card(name, '<p>' + words + '</p>' + (own && read ? facts([[escape(data.own), said(read, own, extras?.get(data.own))]]) : ''), link, names[0] === 'wp' || names[0] === 'ap' || names[0] === 'sp' || names[0] === 'awp' ? 'Points and times' : names[0] === 'solar score' || names[0] === 'openskill' ? 'Team rankings' : 'What is a good number')};
  }
  if (asked.kind === 'points') return {link: '/#tools/points', html: card('Points and times', '<p>What everything is worth, and how long each part of a match lasts.</p>', '/#tools/points', 'Open the list')};
  if (asked.kind === 'season') {
    const totals = trends?.totals;
    return !totals ? null : {link: '/#insights', html: card('This season', facts([['Teams', count(totals.teams)], ['Events', count(totals.events)], ['Matches', count(totals.matches)], ['Average score', C.one(totals.average)], ['Highest score', Math.max(0, ...(trends.records?.high?.[0]?.score || [])) || null]]), '/#insights', 'Season insights')};
  }
  if (asked.kind === 'seat' || asked.kind === 'placed') {
    const key = asked.metric || 'rank', all = ranked(key, data, (row) => inPlace(row, asked.place)), where = asked.place ? ' in ' + escape(asked.place.name) : '', link = '/#teams';
    if (asked.kind === 'seat') {
      if (!all.length) return null;
      const from = Math.max(0, Math.min(asked.seat, all.length) - 3), row = (entry, at) => '<li' + (from + at + 1 === asked.seat ? ' class="own"' : '') + '>' + teamLink(entry.number, season) + '<small>' + teamName(board, entry.number) + '</small><b>#' + count(from + at + 1) + '</b></li>', chosen = all[asked.seat - 1];
      return {link: chosen ? page(chosen.number) : link, html: card(chosen ? teamLink(chosen.number, season) + ' <small>' + teamName(board, chosen.number) + '</small>' : 'Only ' + count(all.length) + ' teams are ranked' + where, (chosen ? '<p class="answer-big"><b>#' + count(asked.seat) + '</b><span>Solar rank' + where + '<br>Record ' + said('record', chosen.row, chosen.x) + '</span></p>' : '') + '<ol class="team-list">' + all.slice(from, from + 5).map(row).join('') + '</ol>', link, 'All teams')};
    }
    const at = all.findIndex((entry) => entry.number === asked.team), title = teamLink(asked.team, season) + ' <small>' + teamName(board, asked.team) + '</small>';
    if (at < 0) return {link: page(asked.team), html: card(title, '<p>' + (inPlace(board.get(asked.team), asked.place) ? 'Not enough matches yet.' : 'This team is not from ' + escape(asked.place.name) + '.') + '</p>', page(asked.team), 'Team page')};
    return {link: page(asked.team), html: card(title, '<p class="answer-big"><b>#' + count(at + 1) + '</b><span>' + NAMES[key] + (key === 'rank' ? '' : ' (' + said(key, all[at].row, all[at].x) + ')') + '<br>of ' + count(all.length) + ' teams' + where + '</span></p>' + '<ol class="team-list">' + all.slice(Math.max(0, at - 2), at + 3).map((entry) => '<li' + (entry.number === asked.team ? ' class="own"' : '') + '>' + teamLink(entry.number, season) + '<small>' + teamName(board, entry.number) + '</small><b>#' + count(all.indexOf(entry) + 1) + '</b></li>').join('') + '</ol>', page(asked.team), 'Team page')};
  }
  if (asked.kind === 'unbeaten') {
    const rows = [...board.values()].filter((row) => inPlace(row, asked.place) && row.skill?.matches >= 5 && !row.skill.losses && !row.skill.draws).sort((a, b) => b.skill.wins - a.skill.wins || a.rank - b.rank);
    return {link: '/#teams', html: card('Unbeaten teams' + (asked.place ? ' in ' + escape(asked.place.name) : ''), rows.length ? '<ol class="team-list">' + rows.slice(0, 12).map((row) => '<li>' + teamLink(row.teamNumber, season) + '<small>' + teamName(board, row.teamNumber) + '</small><b>' + row.skill.wins + '–0</b></li>').join('') + '</ol><p class="answer-note">' + (rows.length > 12 ? 'The first 12 of ' + count(rows.length) + '. ' : '') + 'Teams with 5 or more matches.</p>' : '<p>Every team with 5 or more matches has lost one.</p>', '/#teams', 'All teams')};
  }
  if (asked.kind === 'similar') {
    const near = globalThis.solarExplore?.alike(asked.team, board, extras) || [], link = page(asked.team);
    return {link, html: card('Teams like ' + teamLink(asked.team, season), near.length ? '<ol class="team-list">' + near.map((entry) => '<li>' + teamLink(entry.number, season) + '<small>' + teamName(board, entry.number) + '</small><b>#' + count(entry.row.rank) + '</b></li>').join('') + '</ol><p class="answer-note">By how much they score, how steady they are and what they win.</p>' : '<p>Not enough matches to tell yet.</p>', link, 'Team page')};
  }
  if (asked.kind === 'path') {
    const link = page(asked.team);
    return {link, html: card(teamLink(asked.team, season) + ' <small>' + teamName(board, asked.team) + '</small>', '<div data-later><p class="answer-note">Looking it up…</p></div>', link, 'Team page'), more: async (show) => {
      const found = await globalThis.solarAwards.ownPath({team: asked.team, season, info: {grade: data.grades['Middle School'].has(asked.team) ? 'Middle School' : 'High School'}, calendar: Promise.resolve(calendar)}).catch(() => '');
      show(found ? found.replace(/<h2[^>]*>.*?<\/h2>/, '<p>Championship spot</p>') : '<p>No championship spot earned yet.</p>');
    }};
  }
  if (asked.kind === 'games') {
    const {team, want} = asked, link = page(team), title = {lost: 'Matches ' + escape(team) + ' lost', worst: 'Biggest losses of ' + escape(team), best: 'Best wins of ' + escape(team), biggest: 'Biggest wins of ' + escape(team)}[want];
    return {link, html: card(title, '<div data-later><p class="answer-note">Looking it up…</p></div>', link, 'Team page'), more: async (show) => {
      const matches = await matchesOf(team);
      if (!matches) return show('<p>Its matches could not load. Try again in a moment.</p>');
      C.markChances(matches, season);
      const own = S.teamSeason(matches, team, {ratings: C.ratingsOf(board)}), gap = (game) => game.own.score - game.other.score, games = own.games.filter((game) => game.result === (['best', 'biggest'].includes(want) ? 'W' : 'L'));
      const list = want === 'lost' ? games.reverse() : games.sort(want !== 'best' ? (a, b) => Math.abs(gap(b)) - Math.abs(gap(a)) : (a, b) => (a.chance ?? 1) - (b.chance ?? 1) || gap(b) - gap(a));
      show(list.length ? '<ul class="match-lines">' + list.slice(0, 6).map((game) => C.matchLine(game, season, want === 'best' && game.chance !== null ? percent(game.chance) + ' chance before' : 'By ' + Math.abs(gap(game)))).join('') + '</ul>' + (list.length > 6 ? '<p class="answer-note">6 of ' + count(list.length) + '.</p>' : '') : '<p>None this season.</p>');
    }};
  }
  if (asked.kind === 'info' || asked.kind === 'field') {
    const {event} = asked, link = eventPage(event), days = L.whenSaid({seasonId: season, ...event});
    const where = '<p><b>' + escape(dateRange(event)) + '</b>' + (over(event) ? '' : ', ' + days) + '</p><p>' + escape((asked.kind === 'info' ? [event.location?.venue, event.location?.address1, locationText(event.location)] : [locationText(event.location)]).filter(Boolean).join(', ')) + '</p>';
    return {link, html: card(eventLink(event.sku, event.name, season), where + '<div data-later><p class="answer-note">Loading the teams…</p></div>', link, 'Event page'), more: async (show) => {
      const numbers = await rosterOf(event.sku), known = numbers.filter((number) => board.get(number)?.rank).sort((a, b) => board.get(a).rank - board.get(b).rank);
      show(!numbers.length ? '<p>The teams have not been posted yet.</p>' : '<p>' + count(numbers.length) + (numbers.length === 1 ? ' team.' : ' teams.') + (known.length ? ' The strongest:' : '') + '</p><ol class="team-list">' + known.slice(0, asked.kind === 'field' ? 10 : 5).map((number) => '<li>' + teamLink(number, season) + '<small>' + teamName(board, number) + '</small><b>#' + count(board.get(number).rank) + '</b></li>').join('') + '</ol>');
    }};
  }
  return null;
}

// Everything the search needs to know, then the answer. Returns null when the words are not a question.
async function ask(query, season) {
  const own = globalThis.solarProfile?.team || '';
  const [board, extras, calendar, trends, high, middle] = await Promise.all([C.seasonBoard(season), C.seasonTeams(season), recentApi('events', {seasonId: season}, 10).catch(() => null), C.seasonFile('trends', season),
    ...['High School', 'Middle School'].map((gradeLevel) => recentApi('skills', {seasonId: season, gradeLevel}, 10).catch(() => [])), C.signedUp(season)]);
  if (!board?.size) return null;
  const grades = {'High School': new Set(high.map((row) => row.teamNumber)), 'Middle School': new Set(middle.map((row) => row.teamNumber))};
  const videos = hasAny(plain(query), WATCHING) ? await globalThis.solarWatch?.load(season).catch(() => null) : null;
  const asked = read(query, {board, calendar, own, videos});
  const answer = asked && reply(asked, {board, extras, calendar: calendar || [], trends, season, own, grades});
  if (!answer) return null;
  const fixes = asked.fixed.map(([typed, meant, others]) => 'Showing <b>' + escape(meant) + '</b> instead of “' + escape(typed) + '”.' + (others?.length ? ' Or did you mean ' + others.slice(0, 3).map((number) => '<button type="button" data-try="' + escape(query.replace(new RegExp(typed, 'i'), number)) + '">' + escape(number) + '</button>').join(' ') + '?' : ''));
  return {...answer, html: (fixes.length ? '<p class="answer-fix">' + fixes.join(' ') + '</p>' : '') + answer.html};
}
globalThis.solarAsk = {ask, read, nearTeams, nearNumbers, nearNames, distance, nearby};
})();
