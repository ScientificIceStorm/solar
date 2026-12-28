const routes = {
  '/api/seasons': [],
  '/api/skills': ['seasonId', 'gradeLevel'],
  '/api/events': ['seasonId'],
  '/api/webcasts': ['seasonId'],
  '/api/trends': ['seasonId'],
  '/api/team-stats': ['seasonId'],
  '/api/form': ['seasonId'],
  '/api/odds': ['seasonId'],
  '/api/matches': ['seasonId'],
  '/api/progress': ['seasonId'],
  '/api/streams': ['seasonId'],
  '/api/parts': ['seasonId'],
  '/api/awards': ['seasonId'],
  '/api/signed': ['seasonId'],
  '/api/openskill': ['seasonId', 'gradeLevel'],
  '/api/ratings': ['seasonId', 'gradeLevel'],
  '/api/team': ['seasonId', 'number', 'summary', 'upcoming', 'history', 'awp'],
  '/api/event': ['sku', 'division', 'information', 'roster', 'streams', 'history', 'scouting', 'seasonId'],
};

const SCORE_WAIT_MS = 4000;
// Worked out from the whole season by the scheduled job; the data service has no copy.
const seasonTotals = new Set(['/api/trends', '/api/team-stats', '/api/form', '/api/odds', '/api/matches', '/api/progress', '/api/streams', '/api/parts', '/api/awards', '/api/signed']);

const snapshotOrigin = 'https://raw.githubusercontent.com/ScientificIceStorm/solar/solar-score-data/';
const snapshotGrades = new Map([['All', 'all'], ['High School', 'high-school'],
  ['Middle School', 'middle-school'], ['College', 'college']]);

// Seasons worked out once with --archive-season (bin/solar_archive.dart).
const ARCHIVED = new Set(['197']);
function snapshotPath(url) {
  if (url.pathname === '/api/seasons') return 'seasons.json';
  const season = url.searchParams.get('seasonId');
  if (!season || !/^[1-9][0-9]{0,5}$/.test(season)) return null;
  if (url.pathname === '/api/events') return 'events/' + season + '.json';
  if (seasonTotals.has(url.pathname)) return url.pathname.slice(5) + '/' + season + '.json';
  const grade = snapshotGrades.get(url.searchParams.get('gradeLevel') ?? 'High School');
  if (!grade || !['/api/openskill', '/api/ratings', '/api/skills'].includes(url.pathname) ||
      (url.pathname === '/api/skills' && grade === 'all')) return null;
  // The RECF and FTC have one list of teams, not one for each grade.
  if (leagueOf(season) && url.pathname !== '/api/skills') return url.pathname.slice(5) + '/' + season + '/all.json';
  return url.pathname.slice(5) + '/' + season + '/' + grade + '.json';
}

// GitHub answers "busy, try again right away" to about one request in ten; the next try nearly always
// works. Only a 404 means the file is not there. [busy] tells the two apart.
const SNAPSHOT_TRIES = 4;
async function askSnapshot(path) {
  for (let attempt = 0; attempt < SNAPSHOT_TRIES; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 60 * attempt));
    try {
      const response = await fetch(new URL(path, snapshotOrigin), {
        signal: AbortSignal.timeout(4500),
        cf: {cacheEverything: true, cacheTtlByStatus: {'200-299': 180, '404': 30, '500-599': 0}},
      });
      if (response.status === 404) return {busy: false, answer: null};
      // GitHub serves repository text as text/plain. These paths only point to generated JSON.
      if (response.ok) return {busy: false, answer: new Response(response.body, {headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=120',
        'X-Solar-Data-Source': 'scheduled-snapshot',
      }})};
      if (response.status < 500) break;
    } catch (failure) {
      // One that takes this long would only keep the visitor waiting again.
      if (failure?.name === 'TimeoutError') break;
    }
  }
  return {busy: true, answer: null};
}

// ---------------------------------------------------------------------------------------
// RECF and FTC seasons. Everything comes from the files the scheduled job makes out of the RECF's public
// event pages (scripts/find-recf.mjs) and FTCScout's API (scripts/find-ftc.mjs), in the shapes the VEX
// answers have.
// ---------------------------------------------------------------------------------------
const LEAGUES = [
  {name: 'recf', season: /^90\d{4}$/, code: /^ACH(20\d\d)\d{4,6}$/, first: 902000, source: (page) => 'https://recfevents.org/Events/Details/' + page.event.id},
  {name: 'ftc', season: /^70\d{4}$/, code: /^FTC(20\d\d)[A-Z0-9-]{2,30}$/, first: 702000, source: (page) => 'https://ftc-events.firstinspires.org/' + page.event.sku.slice(3, 7) + '/' + encodeURIComponent(page.code)},
];
const leagueOf = (season) => LEAGUES.find((league) => league.season.test(season || ''));
const codeLeague = (sku) => LEAGUES.find((league) => league.code.test((sku || '').toUpperCase()));
async function leagueFile(path, url, env) {
  const {answer, busy} = await askSnapshot(path), found = answer || await env.ASSETS?.fetch(new URL('/data/' + path, url)).catch(() => null);
  if (found?.ok && found.headers.get('Content-Type')?.includes('json')) return found.json().catch(() => null);
  // Not the same as a file that is not there: the page asks again by itself.
  if (busy) throw new BusyError();
  return null;
}
class BusyError extends Error {}
const orBusy = (answer) => answer.catch((failure) => { if (failure instanceof BusyError) return error('Solar’s data service is temporarily unavailable.', 503); throw failure; });
const leagueAnswer = (body, seconds = 120) => Response.json(body, {headers: {'Cache-Control': 'public, max-age=' + seconds}});

async function leagueEvent(url, env) {
  const ask = (key) => url.searchParams.get(key) === '1', sku = url.searchParams.get('sku').toUpperCase();
  // An event's code names the year its season began.
  const league = codeLeague(sku), season = league.first + Number(league.code.exec(sku)[1]) % 100;
  const page = await leagueFile(league.name + '/' + season + '/' + sku + '.json', url, env);
  if (!page) return error('Event not found.', 404);
  const source = league.source(page);
  if (ask('information')) return leagueAnswer({source, sections: page.sections, webcasts: page.webcasts || []});
  // "Achieve_12" is only the RECF's own code for a club without a name.
  if (ask('roster')) return leagueAnswer(page.roster.map((team) => /^[a-z]+_\d+$/i.test(team.organization || '') ? {...team, organization: ''} : team));
  if (ask('scouting')) return leagueAnswer({skills: page.skills, awards: page.awards});
  // Odds come with the season's own file; neither links a match to a video.
  if (ask('streams') || ask('history')) return leagueAnswer({});
  const division = page.divisions.find((item) => String(item.id) === url.searchParams.get('division')) || page.divisions[0];
  const now = Date.now(), start = Date.parse(page.event.start) - 17 * 36e5, end = Date.parse(page.event.end) + 31 * 36e5;
  return leagueAnswer({event: {...page.event, kind: page.kind}, division: division ? {id: division.id, name: division.name} : page.event.divisions[0], active: now > start && now < end,
    standings: division?.standings || [], matches: division?.matches || [], matchesUpdatedAt: page.readAt, source, sourceStatus: page.status});
}

async function leagueTeam(url, env) {
  const ask = (key) => url.searchParams.get(key) === '1', season = url.searchParams.get('seasonId'), number = (url.searchParams.get('number') || '').toUpperCase(), {name} = leagueOf(season);
  // Autonomous wins and past ratings are not part of what either posts.
  if (ask('awp')) return leagueAnswer({awp: null, countedDivisions: 0, missingDivisions: 0});
  if (ask('history')) return leagueAnswer({events: []});
  const teams = (await leagueFile(name + '/' + season + '/teams.json', url, env))?.teams;
  if (!teams) return error('Solar’s data service is temporarily unavailable.', 503);
  const row = Object.hasOwn(teams, number) ? teams[number] : null;
  if (!row) {
    // A team that is only signed up for an event Solar does not keep.
    const signed = await leagueFile('signed/' + season + '.json', url, env), at = signed?.columns ? (name) => signed.columns.indexOf(name) : null;
    const known = at && signed.rows.find((one) => one[at('teamNumber')] === number);
    if (known) {
      const team = {id: known[at('teamId')] ?? 0, number, teamName: known[at('teamName')] || '', organization: known[at('organization')] || '', robotName: '', location: {venue: '', address1: '', city: '', region: known[at('region')] || '', postcode: '', country: known[at('country')] || '', latitude: 0, longitude: 0}, grade: '', registered: true};
      return leagueAnswer(ask('upcoming') ? {events: []} : ask('summary') ? {team} : {team, events: [], matches: []});
    }
  }
  if (!row) return leagueAnswer(ask('upcoming') ? {events: []} : ask('summary') ? {team: null} : {team: {number}, events: [], matches: [], partial: true});
  const [teamName, organization, region, country, codes] = row;
  const pages = (await Promise.all(codes.slice(-40).map((sku) => leagueFile(name + '/' + season + '/' + sku + '.json', url, env)))).filter(Boolean);
  const id = pages.map((page) => page.roster.find((team) => team.number === number)?.id).find(Boolean) ?? 0;
  const team = {id, number, teamName, organization, robotName: '', location: {venue: '', address1: '', city: '', region, postcode: '', country, latitude: 0, longitude: 0}, grade: '', registered: true};
  if (ask('summary')) return leagueAnswer({team});
  if (ask('upcoming')) return leagueAnswer({events: pages.map((page) => page.event).filter((event) => Date.parse(event.start) > Date.now())});
  const matches = pages.flatMap((page) => page.divisions.flatMap((division) => division.matches)).filter((match) => match.alliances.some((side) => side.teams.some((member) => member.number === number)));
  return leagueAnswer({team, events: pages.map((page) => page.event), matches});
}

function error(message, status) {
  return Response.json({error: message}, {status, headers: {'Cache-Control': 'no-store'}});
}

// ---------------------------------------------------------------------------------------
// ScoutVision shared training data. Visitors who turn on sharing in the Match studio send the
// frames they checked plus their answers (never whole videos). Stored in the R2 bucket bound
// as CONTRIBUTIONS; the owner downloads them with tools/pull_contributions.py to retrain.
// ---------------------------------------------------------------------------------------
const GOAL_IDS = ['far-neutral', 'far-blue', 'left-neutral', 'left-red', 'midfield', 'right-blue',
  'right-neutral', 'near-red', 'near-neutral'];
const WALL_IDS = ['far', 'left', 'right', 'near'];
const MAX_BODY = 1_500_000, MAX_IMAGE = 700_000, PER_HOUR = 150;

const text = (value, max) => typeof value === 'string' ? value.slice(0, max) : '';
const unit = value => typeof value === 'number' && Number.isFinite(value) && value >= -0.5 && value <= 1.5;

function cleanGoals(goals) {
  if (!goals || typeof goals !== 'object') return null;
  const out = {};
  for (const id of GOAL_IDS) {
    if (!(id in goals)) continue;
    const counts = goals[id];
    if (counts === null) { out[id] = null; continue; }
    if (!Array.isArray(counts) || counts.length !== 3 ||
        !counts.every(n => Number.isInteger(n) && n >= 0 && n <= 12)) return null;
    out[id] = counts;
  }
  return out;
}

function cleanToggles(toggles) {
  if (!toggles || typeof toggles !== 'object') return null;
  const out = {};
  for (const wall of WALL_IDS) {
    if (!(wall in toggles)) continue;
    const owner = toggles[wall];
    if (owner !== null && ![0, 1, 2].includes(owner)) return null;
    out[wall] = owner;
  }
  return out;
}

async function tooMany(request) {
  // Rough per-visitor hourly limit using the edge cache (no IPs are stored anywhere).
  const visitor = request.headers.get('CF-Connecting-IP') || 'unknown';
  const hour = Math.floor(Date.now() / 3_600_000);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(visitor + ':' + hour));
  const key = new Request('https://scoutvision-rate.invalid/' + [...new Uint8Array(digest)].slice(0, 12)
    .map(b => b.toString(16).padStart(2, '0')).join(''));
  const cache = globalThis.caches?.default;
  if (!cache) return false;
  const count = Number(await (await cache.match(key))?.text() || 0);
  if (count >= PER_HOUR) return true;
  await cache.put(key, new Response(String(count + 1), {headers: {'Cache-Control': 'max-age=3600'}}));
  return false;
}

async function contribute(request, env, ctx) {
  if (!env.CONTRIBUTIONS) return error('Sharing is not set up yet.', 503);
  if (request.method !== 'POST') return error('Method not allowed.', 405);
  if (Number(request.headers.get('Content-Length') || 0) > MAX_BODY) return error('This upload is too large.', 413);
  if (await tooMany(request)) return error('Too many uploads. Try again in an hour.', 429);
  let body;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return error('This upload is too large.', 413);
    body = JSON.parse(raw);
  } catch { return error('Invalid upload.', 400); }
  if (body?.version !== 1 || !['scoring', 'robots'].includes(body.kind)) return error('Invalid upload.', 400);
  let image;
  try { image = Uint8Array.from(atob(text(body.image, MAX_IMAGE * 1.4)), c => c.charCodeAt(0)); }
  catch { return error('Invalid image.', 400); }
  if (image.length < 1000 || image.length > MAX_IMAGE || image[0] !== 0xff || image[1] !== 0xd8 || image[2] !== 0xff) {
    return error('Invalid image.', 400);
  }
  const record = {
    version: 1, kind: body.kind, receivedAt: new Date().toISOString(), country: request.cf?.country || null,
    event: text(body.event, 180), round: text(body.round, 100),
    teams: Array.isArray(body.teams) ? body.teams.slice(0, 4).map(team => text(team, 9)) : [],
    clip: /^[0-9a-f]{8,64}$/.test(body.clip || '') ? body.clip : null,
    at: typeof body.at === 'number' && Number.isFinite(body.at) ? body.at : null,
    width: Number.isInteger(body.width) && body.width <= 4096 ? body.width : null,
    height: Number.isInteger(body.height) && body.height <= 4096 ? body.height : null,
    source: text(body.source, 20),
  };
  if (body.kind === 'scoring') {
    const corners = Array.isArray(body.corners) && body.corners.length === 4 &&
      body.corners.every(c => Array.isArray(c) && c.length === 2 && c.every(unit)) ? body.corners : null;
    const goals = cleanGoals(body.goals), toggles = cleanToggles(body.toggles);
    if (!corners || !WALL_IDS.includes(body.wall) || !goals || !toggles) return error('Invalid answers.', 400);
    Object.assign(record, {corners, wall: body.wall, goals, toggles});
  } else {
    const boxes = Array.isArray(body.boxes) && body.boxes.length <= 12 && body.boxes.every(b =>
      b && [b.x, b.y, b.w, b.h].every(v => typeof v === 'number' && v >= 0 && v <= 1)) ? body.boxes : null;
    if (!boxes) return error('Invalid boxes.', 400);
    record.boxes = boxes.map(({x, y, w, h}) => ({x, y, w, h}));
  }
  const key = `v1/${body.kind}/${record.receivedAt.slice(0, 10)}/${crypto.randomUUID()}`;
  await env.CONTRIBUTIONS.put(key + '.jpg', image, {httpMetadata: {contentType: 'image/jpeg'}});
  await env.CONTRIBUTIONS.put(key + '.json', JSON.stringify(record), {httpMetadata: {contentType: 'application/json'}});
  return Response.json({ok: true, id: key}, {headers: {'Cache-Control': 'no-store'}});
}

// Owner-only download: list and fetch stored contributions with the admin token.
async function contributions(request, env, url) {
  if (request.method !== 'GET') return error('Method not allowed.', 405);
  const token = env.SCOUTVISION_ADMIN_TOKEN;
  if (!env.CONTRIBUTIONS || !token) return error('Sharing is not set up yet.', 503);
  const given = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
  const a = new TextEncoder().encode(given), b = new TextEncoder().encode(token);
  let same = a.length === b.length ? 0 : 1;
  for (let i = 0; i < Math.min(a.length, b.length); i++) same |= a[i] ^ b[i];
  if (same) return error('Not allowed.', 401);
  const rest = url.pathname.slice('/api/scoutvision/contributions'.length).replace(/^\//, '');
  if (!rest) {
    const listing = await env.CONTRIBUTIONS.list({prefix: url.searchParams.get('prefix') || 'v1/',
      cursor: url.searchParams.get('cursor') || undefined, limit: 1000});
    return Response.json({objects: listing.objects.map(o => ({key: o.key, size: o.size, uploaded: o.uploaded})),
      cursor: listing.truncated ? listing.cursor : null}, {headers: {'Cache-Control': 'no-store'}});
  }
  const object = await env.CONTRIBUTIONS.get(decodeURIComponent(rest));
  if (!object) return error('Not found.', 404);
  return new Response(object.body, {headers: {'Content-Type': object.httpMetadata?.contentType || 'application/octet-stream',
    'Cache-Control': 'no-store'}});
}

// ---------------------------------------------------------------------------------------
// Published match analyses. Every match analysed in the ScoutVision Match studio (unless the
// person unticks "Publish to Solar") and every match imported on the owner's PC is stored in
// the KV namespace bound as MATCHES: the replay data (robot paths, goal states, plays) and
// who played, never a video file. Event and team pages list them; replays open from here.
//   match:<id>                full record            event:<SKU>:<id> / team:<NUMBER>:<id> /
//   recent:<descending time>:<id>   empty values whose metadata is the match summary
// ---------------------------------------------------------------------------------------
const MATCH_BODY = 4_000_000;
const SKU_PATTERN = /^(?:RE|VE)-[A-Z0-9]+-\d{2}-\d{2,6}$/;
const TEAM_PATTERN = /^[A-Z0-9]{1,8}$/;
const MATCH_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const VIDEO_HOSTS = new Set(['www.youtube.com', 'youtube.com', 'youtu.be', 'www.youtube-nocookie.com',
  'player.vimeo.com', 'vimeo.com']);
const score = value => Array.isArray(value) && value.length === 2 &&
  value.every(n => Number.isInteger(n) && n >= 0 && n <= 999) ? value : null;

function sameToken(given, token) {
  const a = new TextEncoder().encode(given || ''), b = new TextEncoder().encode(token || '');
  let same = a.length === b.length && b.length ? 0 : 1;
  for (let i = 0; i < Math.min(a.length, b.length); i++) same |= a[i] ^ b[i];
  return !same;
}

async function originJson(env, path) {
  const origin = new URL(env.SOLAR_API_ORIGIN);
  const headers = {Accept: 'application/json'};
  if (env.SOLAR_ORIGIN_TOKEN) headers['X-Solar-Origin-Token'] = env.SOLAR_ORIGIN_TOKEN;
  const response = await fetch(new URL(path, origin), {headers, signal: AbortSignal.timeout(20000)});
  return response.ok ? response.json() : null;
}

function cleanReplay(replay) {
  if (!replay || typeof replay !== 'object') return null;
  const {fps, duration, tracks, states, plays, goals} = replay;
  if (!(fps > 0 && fps <= 120) || !(duration > 0 && duration <= 600)) return null;
  if (!tracks || typeof tracks !== 'object' || Object.keys(tracks).length > 4) return null;
  for (const rows of Object.values(tracks)) {
    if (!Array.isArray(rows) || rows.length > fps * 600 + 10) return null;
    if (!rows.every(row => Array.isArray(row) && row.length <= 4 && row.every(v => typeof v === 'number' && Number.isFinite(v)))) return null;
  }
  if (!Array.isArray(states) || states.length > 40000 || !Array.isArray(plays) || plays.length > 4000 ||
      !Array.isArray(goals) || goals.length > 9) return null;
  return {...replay, videoFile: '', matchMetadata: undefined};
}

async function publishMatch(request, env) {
  if (Number(request.headers.get('Content-Length') || 0) > MATCH_BODY) return error('This analysis is too large.', 413);
  if (await tooMany(request)) return error('Too many uploads. Try again in an hour.', 429);
  let body;
  try {
    const raw = await request.text();
    if (raw.length > MATCH_BODY) return error('This analysis is too large.', 413);
    body = JSON.parse(raw);
  } catch { return error('Invalid analysis.', 400); }
  const meta = body?.meta || {};
  const sku = text(meta.sku, 40).toUpperCase();
  const division = Number.isInteger(meta.division) ? meta.division : Number(meta.division) || 1;
  const teams = Array.isArray(meta.teams) ? meta.teams.slice(0, 4).map(row => ({
    team: text(row?.team, 9).toUpperCase(), alliance: row?.alliance === 'blue' ? 'blue' : 'red'})) : [];
  // Red pair first, so listings (which keep only the team numbers) can show the alliances.
  teams.sort((a, b) => (a.alliance === 'blue') - (b.alliance === 'blue'));
  const replay = cleanReplay(body?.replay);
  if (body?.version !== 1 || !SKU_PATTERN.test(sku) || teams.length !== 4 || !replay ||
      !teams.every(row => TEAM_PATTERN.test(row.team)) ||
      teams.filter(row => row.alliance === 'red').length !== 2) {
    return error('Invalid analysis.', 400);
  }
  // Only real events and the teams registered at them; the official result comes from RobotEvents.
  let event;
  try { event = await originJson(env, `/api/event?sku=${encodeURIComponent(sku)}&division=${division}`); } catch {}
  if (!event?.event) return error('Solar could not find that event.', 400);
  let roster = [];
  try { roster = (await originJson(env, `/api/event?sku=${encodeURIComponent(sku)}&roster=1`)) || []; } catch {}
  const registered = new Set((Array.isArray(roster) ? roster : []).map(team => String(team.number).toUpperCase()));
  if (registered.size && !teams.every(row => registered.has(row.team))) {
    return error('Those teams are not all registered for this event.', 400);
  }
  const played = Number.isInteger(meta.matchId) ? (event.matches || []).find(match => match.id === meta.matchId) : null;
  const sides = played ? Object.fromEntries(played.alliances.map(side => [side.color, side])) : null;
  const sameTeams = sides && ['red', 'blue'].every(color =>
    sides[color]?.teams.map(team => team.number.toUpperCase()).sort().join() ===
    teams.filter(row => row.alliance === color).map(row => row.team).sort().join());
  let video = null;
  try {
    const link = new URL(text(meta.video, 300));
    if (link.protocol === 'https:' && VIDEO_HOSTS.has(link.hostname)) video = link.href;
  } catch {}
  const id = crypto.randomUUID();
  const at = new Date().toISOString();
  const record = {
    version: 1, id, publishedAt: at,
    meta: {
      sku, division, eventName: text(event.event.name, 160), seasonId: event.event.seasonId || null,
      matchId: sameTeams ? played.id : null,
      round: sameTeams ? played.name : text(meta.round, 60),
      teams, teamsConfirmed: meta.teamsConfirmed !== false,
      official: sameTeams ? [sides.red.score, sides.blue.score] : score(meta.finalScore),
      reading: score(meta.reading), source: meta.source === 'vexvision' ? 'vexvision' : 'studio', video,
    },
    replay,
  };
  const m = record.meta;
  const summary = {id, sku, ev: m.eventName.slice(0, 70), r: m.round, mid: m.matchId,
    t: teams.map(row => row.team).join(','), o: m.official, rd: m.reading, c: m.teamsConfirmed, at, s: m.source};
  await env.MATCHES.put(`match:${id}`, JSON.stringify(record));
  const descending = String(10 ** 13 - Date.now()).padStart(14, '0');
  await Promise.all([
    env.MATCHES.put(`event:${sku}:${id}`, '', {metadata: summary}),
    env.MATCHES.put(`recent:${descending}:${id}`, '', {metadata: summary}),
    ...teams.map(row => env.MATCHES.put(`team:${row.team}:${id}`, '', {metadata: summary})),
  ]);
  return Response.json({ok: true, id, url: `/scoutvision/replay/?match=${id}`, matched: Boolean(sameTeams)},
    {headers: {'Cache-Control': 'no-store'}});
}

const TEST_UPLOAD = /rate.?limit|\btest\b.*\bdelete\b|[<>]/i;

async function matches(request, env, url, ctx) {
  if (!env.MATCHES) return error('Published matches are not set up yet.', 503);
  const rest = url.pathname.slice('/api/scoutvision/matches'.length).replace(/^\//, '');
  if (!rest && request.method === 'POST') return publishMatch(request, env);
  if (rest && request.method === 'DELETE') {
    if (!MATCH_ID.test(rest)) return error('Not found.', 404);
    if (!sameToken((request.headers.get('Authorization') || '').replace(/^Bearer /, ''), env.SCOUTVISION_ADMIN_TOKEN)) {
      return error('Not allowed.', 401);
    }
    const record = await env.MATCHES.get(`match:${rest}`, 'json');
    if (!record) return error('Not found.', 404);
    const keys = [`match:${rest}`, `event:${record.meta.sku}:${rest}`, ...record.meta.teams.map(row => `team:${row.team}:${rest}`)];
    const recent = await env.MATCHES.list({prefix: 'recent:'});
    keys.push(...recent.keys.filter(key => key.name.endsWith(':' + rest)).map(key => key.name));
    await Promise.all(keys.map(key => env.MATCHES.delete(key)));
    return Response.json({ok: true}, {headers: {'Cache-Control': 'no-store'}});
  }
  if (request.method !== 'GET') return error('Method not allowed.', 405);
  const cache = globalThis.caches?.default;
  const cacheKey = new Request(new URL('/solar-matches-v3' + url.pathname + url.search, url.origin));
  const cached = cache ? await cache.match(cacheKey).catch(() => null) : null;
  if (cached) return cached;
  let response;
  if (rest) {
    if (!MATCH_ID.test(rest)) return error('Not found.', 404);
    const record = await env.MATCHES.get(`match:${rest}`);
    if (!record) return error('This analysis was not found.', 404);
    response = new Response(record, {headers: {'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=300'}});
  } else {
    const sku = (url.searchParams.get('sku') || '').toUpperCase();
    const team = (url.searchParams.get('team') || '').toUpperCase();
    const prefix = SKU_PATTERN.test(sku) ? `event:${sku}:` : TEAM_PATTERN.test(team) ? `team:${team}:` : 'recent:';
    // Test uploads, and matches with neither an official match nor a score, stay stored but are
    // not listed, and do not use up the 200 places.
    const listing = await env.MATCHES.list({prefix, limit: 1000});
    const rows = listing.keys.map(key => key.metadata).filter(row => row && (row.mid || row.o) && !TEST_UPLOAD.test(`${row.r} ${row.ev}`))
      .sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 200);
    response = Response.json({matches: rows}, {headers: {'Cache-Control': 'public, max-age=60'}});
  }
  if (cache) ctx.waitUntil(cache.put(cacheKey, response.clone()).catch(() => {}));
  return response;
}

// ---------------------------------------------------------------------------------------
// The newest videos of the channels that film an event, for a stream that began after the season's list
// was made (scripts/find-streams.mjs, its "filming" part). Read from YouTube's own channel feeds, which
// are meant for programs, at most once every 90 seconds per event. With a YouTube Data API key set as
// YOUTUBE_API_KEY it also says when each stream began, which places every match in it.
// ---------------------------------------------------------------------------------------
const unescaped = (text) => text.replace(/&(amp|lt|gt|quot|#39|apos);/g, (all, name) => ({amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'"})[name]);
async function liveVideos(request, env, ctx, url) {
  const sku = (url.searchParams.get('sku') || '').toUpperCase(), season = url.searchParams.get('seasonId') || '';
  if (!/^(?:(?:RE|VE)-[A-Z0-9-]{4,30}|(?:ACH|FTC)\d{4}[A-Z0-9_-]{2,30})$/.test(sku) || !/^[1-9][0-9]{0,5}$/.test(season)) return error('Invalid event.', 400);
  const cache = globalThis.caches?.default, key = new Request(new URL('/solar-live-v1/' + season + '/' + sku, url.origin));
  const saved = cache ? await cache.match(key).catch(() => null) : null;
  if (saved) return saved;
  const list = await route(new Request(new URL('/api/streams?seasonId=' + season, url)), env, ctx).then((response) => response.ok ? response.json() : null).catch(() => null);
  const channels = (list?.filming?.[sku] || []).filter((id) => /^UC[\w-]{22}$/.test(id)).slice(0, 6);
  const feeds = await Promise.all(channels.map((id) => fetch('https://www.youtube.com/feeds/videos.xml?channel_id=' + id, {signal: AbortSignal.timeout(5000)}).then((response) => response.ok ? response.text() : '', () => '')));
  const videos = feeds.flatMap((xml) => { const by = unescaped(/<author>\s*<name>([^<]*)/.exec(xml)?.[1] || ''); return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].slice(0, 6).map(([, entry]) => ({id: /<yt:videoId>([\w-]{11})</.exec(entry)?.[1], title: unescaped(/<title>([^<]*)/.exec(entry)?.[1] || ''), by, at: /<published>([^<]+)/.exec(entry)?.[1]})); })
    .filter((video) => video.id && Date.parse(video.at) > Date.now() - 14 * 864e5);
  if (videos.length && env.YOUTUBE_API_KEY) {
    const answer = await fetch('https://www.googleapis.com/youtube/v3/videos?' + new URLSearchParams({part: 'liveStreamingDetails', id: videos.map(({id}) => id).slice(0, 50).join(), key: env.YOUTUBE_API_KEY}), {signal: AbortSignal.timeout(5000)}).then((response) => response.ok ? response.json() : null, () => null);
    for (const item of answer?.items || []) {
      const video = videos.find(({id}) => id === item.id), times = item.liveStreamingDetails;
      if (video) Object.assign(video, {start: times?.actualStartTime || null, end: times?.actualEndTime || null});
    }
  }
  const response = Response.json({videos}, {headers: {'Cache-Control': 'public, max-age=90'}});
  if (cache) ctx.waitUntil(cache.put(key, response.clone()).catch(() => {}));
  return response;
}

// YouTube blocks page reads from Solar's API host, so the API lists an event
// channel's broadcasts through here. Only the API (holding the origin token)
// may call it, and only for a channel's public stream list. (Broadcast timing
// comes from the YouTube Data API: YouTube refuses watch pages here too.)
const youtubePage = /^\/(?:@[\w.-]{1,100}\/streams|(?:channel|c|user)\/[\w.-]{1,100}\/streams)$/;
async function youtubeRelay(request, env, url) {
  const token = env.SOLAR_ORIGIN_TOKEN;
  if (!token) return error('Not allowed.', 401);
  const a = new TextEncoder().encode(request.headers.get('X-Solar-Origin-Token') || '');
  const b = new TextEncoder().encode(token);
  let same = a.length === b.length ? 0 : 1;
  for (let i = 0; i < Math.min(a.length, b.length); i++) same |= a[i] ^ b[i];
  if (same) return error('Not allowed.', 401);
  let target;
  try { target = new URL(url.searchParams.get('url') || ''); } catch { return error('Invalid page.', 400); }
  if (target.protocol !== 'https:' || target.host !== 'www.youtube.com' || !youtubePage.test(target.pathname) ||
      target.search) {
    return error('Invalid page.', 400);
  }
  const page = await fetch(target, {headers: {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
    'Accept-Language': 'en-US,en;q=0.9',
    'Cookie': 'CONSENT=YES+1; SOCS=CAI',
  }, redirect: 'follow'});
  return new Response(page.body, {status: page.status,
    headers: {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store'}});
}

// ---------------------------------------------------------------------------------------
// Newsletter sign-ups from Vision UI and ScoutVision. Each address is one key in the MATCHES KV
// namespace (newsletter:<address>) with when and where it signed up in the key's metadata, so the
// owner's export (GET with the admin token) is a single listing. Nothing else is stored.
// ---------------------------------------------------------------------------------------
async function newsletter(request, env) {
  if (!env.MATCHES) return error('Sign-ups are not set up yet.', 503);
  if (request.method === 'GET') {
    if (!sameToken((request.headers.get('Authorization') || '').replace(/^Bearer /, ''), env.SCOUTVISION_ADMIN_TOKEN)) {
      return error('Not allowed.', 401);
    }
    const rows = [];
    let cursor;
    do {
      const page = await env.MATCHES.list({prefix: 'newsletter:', cursor});
      for (const key of page.keys) rows.push({email: key.name.slice(11), ...(key.metadata || {})});
      cursor = page.list_complete ? null : page.cursor;
    } while (cursor);
    return Response.json({count: rows.length, rows}, {headers: {'Cache-Control': 'no-store'}});
  }
  if (request.method !== 'POST') return error('Method not allowed.', 405);
  if (Number(request.headers.get('Content-Length') || 0) > 2000) return error('Invalid sign-up.', 413);
  if (await tooMany(request)) return error('Too many tries. Try again in an hour.', 429);
  let body;
  try { body = JSON.parse(await request.text()); } catch { return error('Invalid sign-up.', 400); }
  // A filled hidden field means a bot; answer like it worked and store nothing.
  if (text(body?.website, 200)) return Response.json({ok: true}, {headers: {'Cache-Control': 'no-store'}});
  const email = text(body?.email, 254).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return error('Enter a full email address, like you@example.com.', 400);
  const key = 'newsletter:' + email;
  if (await env.MATCHES.get(key) !== null) return Response.json({ok: true, already: true}, {headers: {'Cache-Control': 'no-store'}});
  const source = ['vision-ui', 'scoutvision', 'app'].includes(body?.source) ? body.source : 'site';
  await env.MATCHES.put(key, '', {metadata: {at: new Date().toISOString(), source}});
  return Response.json({ok: true}, {headers: {'Cache-Control': 'no-store'}});
}

// ---------------------------------------------------------------------------------------
// Where each match starts in its event's YouTube livestreams. The owner's PC reads the stream
// overlay with OCR (tools/stream_marks) and publishes, per match, the video and the second its
// autonomous period begins; nothing else, never video. One KV key per event:
//   stream-marks:<SKU>   {sku, eventId, generated, videos: {id: {...}}, matches: {matchId: {...}}}
// A mark is "verified" only when the overlay showed that match's name, its running clock and its
// teams; other marks are estimates from verified neighbours and say so.
// ---------------------------------------------------------------------------------------
const STREAM_MARKS_BODY = 1_000_000;
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const MARK_HOW = new Set(['auto', 'driver', 'estimate']);

function cleanStreamMarks(body) {
  if (!body || typeof body !== 'object' || !SKU_PATTERN.test(body.sku || '')) return null;
  const videos = {};
  for (const [id, info] of Object.entries(body.videos || {})) {
    if (!VIDEO_ID.test(id) || !info || typeof info !== 'object') return null;
    videos[id] = {
      title: text(info.title, 200),
      broadcastStart: Number.isFinite(info.broadcastStart) ? info.broadcastStart : null,
      duration: Number.isFinite(info.duration) ? info.duration : null,
      live: info.live === true,
    };
  }
  const matches = {};
  for (const [id, mark] of Object.entries(body.matches || {})) {
    if (!/^\d{1,12}$/.test(id) || !mark || typeof mark !== 'object') return null;
    if (!(mark.video in videos) || !Number.isInteger(mark.t) || mark.t < 0 || mark.t > 172800 ||
        typeof mark.verified !== 'boolean' || !MARK_HOW.has(mark.how)) return null;
    matches[id] = {video: mark.video, t: mark.t, verified: mark.verified, how: mark.how};
    if (Number.isInteger(mark.division)) matches[id].division = mark.division;
    if (mark.partial === true) matches[id].partial = true;
  }
  // What the results screen showed: [colored pins, yellow pins, robots in the midfield, bonus] for each
  // alliance, null where it could not be read for certain.
  const breakdowns = {}, side = (row) => Array.isArray(row) && row.length === 4 && row.every((value) => value === null || Number.isInteger(value) && value >= 0 && value <= 99);
  for (const [id, row] of Object.entries(body.breakdowns || {})) {
    if (!/^\d{1,12}$/.test(id) || !row || !(row.video in videos) || !side(row.red) || !side(row.blue)) return null;
    breakdowns[id] = {red: row.red, blue: row.blue, video: row.video};
    for (const key of ['shown', 'end']) if (Number.isInteger(row[key]) && row[key] >= 0 && row[key] <= 172800) breakdowns[id][key] = row[key];
  }
  const eventId = Number.isInteger(body.eventId) ? body.eventId : null;
  return {sku: body.sku, eventId, generated: text(body.generated, 40), videos, matches, breakdowns};
}

const STREAM_MARKS_INDEX = 'stream-marks-index';
const STREAM_STATUS_BODY = 32_768;
const STATUS_STATES = new Set(['indexing', 'live', 'checking', 'queued', 'waiting']);

// What the event lists need about one event's marks.
function streamMarksSummary(marks) {
  const verified = Object.values(marks.matches).filter((mark) => mark.verified);
  const used = [...new Set(verified.map((mark) => mark.video))];
  return {
    matches: verified.length, videos: used.length,
    live: used.some((id) => marks.videos[id]?.live === true),
    title: marks.videos[used[0]]?.title || '', updated: marks.generated || '',
  };
}

// Marks live in D1 (STREAM_DB) where bound: live streams publish every minute,
// beyond KV's free daily writes. KV (MATCHES) is the older store, still read.
async function saveStreamMarks(env, marks) {
  const summary = streamMarksSummary(marks);
  if (env.STREAM_DB) {
    await env.STREAM_DB.prepare(
      'INSERT INTO stream_marks (sku, body, matches, videos, live, title, updated) ' +
      'VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT(sku) DO UPDATE SET body = excluded.body, ' +
      'matches = excluded.matches, videos = excluded.videos, live = excluded.live, ' +
      'title = excluded.title, updated = excluded.updated',
    ).bind(marks.sku, JSON.stringify(marks), summary.matches, summary.videos, summary.live ? 1 : 0,
      summary.title, summary.updated).run();
    return;
  }
  await env.MATCHES.put('stream-marks:' + marks.sku, JSON.stringify(marks));
  let index;
  try { index = JSON.parse(await env.MATCHES.get(STREAM_MARKS_INDEX) || '{}'); } catch { index = {}; }
  const events = index && typeof index.events === 'object' && index.events ? index.events : {};
  if (summary.matches) events[marks.sku] = summary;
  else delete events[marks.sku];
  await env.MATCHES.put(STREAM_MARKS_INDEX, JSON.stringify({events}));
}

async function loadStreamMarks(env, sku) {
  if (env.STREAM_DB) {
    const row = await env.STREAM_DB.prepare('SELECT body FROM stream_marks WHERE sku = ?1').bind(sku).first();
    if (row) return row.body;
  }
  return env.MATCHES ? env.MATCHES.get('stream-marks:' + sku) : null;
}

// {events: {SKU: {matches, videos, live, title, updated}}, status: {..., at} | null}
async function streamMarksIndex(env) {
  const events = {};
  let status = null;
  if (env.STREAM_DB) {
    const {results} = await env.STREAM_DB.prepare(
      'SELECT sku, matches, videos, live, title, updated FROM stream_marks WHERE matches > 0',
    ).all();
    for (const row of results) {
      events[row.sku] = {matches: row.matches, videos: row.videos, live: row.live === 1,
        title: row.title, updated: row.updated};
    }
    const saved = await env.STREAM_DB.prepare('SELECT body, at FROM stream_status WHERE id = 1').first();
    if (saved) {
      try { status = {...JSON.parse(saved.body), at: saved.at}; } catch {}
    }
  } else if (env.MATCHES) {
    try { Object.assign(events, JSON.parse(await env.MATCHES.get(STREAM_MARKS_INDEX) || '{}').events || {}); } catch {}
  }
  return {events, status};
}

// The indexer's own report: what it is reading, following and checking now.
function cleanStreamStatus(body) {
  if (!body || typeof body !== 'object' || !Array.isArray(body.working)) return null;
  const working = [];
  for (const item of body.working.slice(0, 60)) {
    if (!item || typeof item !== 'object' || !STATUS_STATES.has(item.state)) return null;
    if (item.sku != null && !SKU_PATTERN.test(item.sku)) return null;
    if (item.video != null && !VIDEO_ID.test(item.video)) return null;
    working.push({state: item.state, sku: item.sku || null, video: item.video || null,
      title: text(item.title, 200), detail: text(item.detail, 120)});
  }
  const count = (value) => Number.isInteger(value) && value >= 0 ? value : 0;
  return {working, events: count(body.events), checked: count(body.checked),
    pastDone: count(body.pastDone), pastLeft: count(body.pastLeft),
    paused: count(body.paused),
    lastSearch: text(body.lastSearch, 40)};
}

async function streamMarks(request, env, url) {
  if (!env.STREAM_DB && !env.MATCHES) return error('Stream marks are not set up yet.', 503);
  const status = url.pathname === '/api/stream-marks/status';
  if (request.method === 'POST') {
    if (!sameToken((request.headers.get('Authorization') || '').replace(/^Bearer /, ''), env.STREAM_MARKS_TOKEN)) {
      return error('Not allowed.', 401);
    }
    const raw = await request.text();
    if (raw.length > (status ? STREAM_STATUS_BODY : STREAM_MARKS_BODY)) return error('Too large.', 413);
    let body;
    try { body = JSON.parse(raw); } catch { return error('Invalid marks.', 400); }
    if (status) {
      if (!env.STREAM_DB) return error('Status needs the database.', 503);
      const report = cleanStreamStatus(body);
      if (!report) return error('Invalid status.', 400);
      await env.STREAM_DB.prepare(
        'INSERT INTO stream_status (id, body, at) VALUES (1, ?1, ?2) ' +
        'ON CONFLICT(id) DO UPDATE SET body = excluded.body, at = excluded.at',
      ).bind(JSON.stringify(report), Date.now()).run();
      return Response.json({ok: true}, {headers: {'Cache-Control': 'no-store'}});
    }
    const marks = cleanStreamMarks(body);
    if (!marks) return error('Invalid marks.', 400);
    await saveStreamMarks(env, marks);
    return Response.json({ok: true, matches: Object.keys(marks.matches).length},
      {headers: {'Cache-Control': 'no-store'}});
  }
  if (request.method !== 'GET') return error('Method not allowed.', 405);
  if (status || !url.searchParams.has('sku')) {
    // Which events have match jumps (the app's event lists), and what the
    // indexer is working on (skyloft.tech/streams).
    return Response.json(await streamMarksIndex(env), {headers: {'Cache-Control': 'public, max-age=15'}});
  }
  const sku = url.searchParams.get('sku') || '';
  if (!SKU_PATTERN.test(sku)) return error('Invalid event.', 400);
  const stored = await loadStreamMarks(env, sku);
  return new Response(stored || JSON.stringify({sku, videos: {}, matches: {}}), {headers: {
    'Content-Type': 'application/json; charset=utf-8',
    // Live events gain marks every minute or two.
    'Cache-Control': 'public, max-age=30',
  }});
}

// An unexpected failure (a storage binding, say) still answers with JSON the pages understand.
// ---------------------------------------------------------------------------------------
// Link previews. Chat apps and search engines read a page's first answer only, so a link to a team or an
// event tells them there what it is about. Visitors get the plain page.
// ---------------------------------------------------------------------------------------
const PREVIEWERS = /bot\b|bot\/|facebookexternalhit|whatsapp|slack|telegram|embedly|preview|pinterest|skypeuri/i;
const inPage = (value) => String(value).replace(/[&<>"]/g, (letter) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[letter]);
// One record out of a file of megabytes, without reading the rest: from [start] to its closing bracket.
function piece(file, start) {
  let depth = 0, quoted = false;
  for (let at = start; at >= 0 && at < file.length && at < start + 6000; at++) {
    const letter = file[at];
    if (quoted) { if (letter === '\\') at++; else if (letter === '"') quoted = false; }
    else if (letter === '"') quoted = true;
    else if (letter === '[' || letter === '{') depth++;
    else if ((letter === ']' || letter === '}') && !--depth) { try { return JSON.parse(file.slice(start, at + 1)); } catch { return null; } }
  }
  return null;
}
async function linkCard(url, env) {
  const [, kind, code] = /^\/(team|event)\/([a-z0-9-]+)/i.exec(url.pathname), named = code.toUpperCase(), asked = url.searchParams.get('season') || '';
  const read = async (path) => { const {answer} = await askSnapshot(path), found = answer || await env.ASSETS?.fetch(new URL('/data/' + path, url)).catch(() => null); return found?.ok ? found.text() : ''; };
  let season = /^[1-9]\d{0,5}$/.test(asked) ? asked : '';
  const league = kind === 'event' && codeLeague(named);
  if (league) season = String(league.first + Number(league.code.exec(named)[1]) % 100);
  else if (!season) {
    const list = JSON.parse(await read('seasons.json') || '{}').seasons || [], year = /^(?:RE|VE)-[A-Z0-9]+-(\d\d)-/.exec(named)?.[1];
    season = String((year ? list.find((entry) => entry.name.includes('20' + year + '-')) : list[0])?.id || '');
    if (kind === 'team' && /^\d+$/.test(named)) season = String(702000 + Number(/20(\d\d)-/.exec(list[0]?.name || '')?.[1] || 26));
  }
  if (!season) return null;
  if (kind === 'team') {
    const file = await read('ratings/' + season + '/all.json'), row = piece(file, file.indexOf('["' + named + '",')), columns = piece(file, file.indexOf('[', file.indexOf('"columns":')));
    if (!row || !columns) return {title: named, about: ''};
    const team = Object.fromEntries(columns.map((name, at) => [name, row[at]])), [wins, losses, draws] = row.slice(columns.length + 3, columns.length + 6);
    return {number: named, name: team.teamName || '', rank: team.rank || null, record: wins + losses + draws ? [wins, losses, ...(draws ? [draws] : [])].join('–') : '', title: [named, team.teamName].filter(Boolean).join(' · '), about: [team.rank ? '#' + team.rank.toLocaleString('en-US') : '', wins + losses + draws ? wins + '–' + losses + (draws ? '–' + draws : '') : '', team.averagePoints ? Math.round(team.averagePoints) + ' points a match' : '', team.combinedScore ? (leagueOf(season)?.name === 'recf' ? 'Solo ' : 'Skills ') + team.combinedScore : '',
      [team.city, team.region || team.country].filter(Boolean).join(', ')].filter(Boolean).join(' · ')};
  }
  const file = await read('events/' + season + '.json'), at = file.indexOf('"sku":"' + named + '"'), event = at < 0 ? null : piece(file, file.lastIndexOf('{', at));
  if (!event) return null;
  const day = (value, more) => new Date(value).toLocaleDateString('en-US', {month: 'short', day: 'numeric', timeZone: 'UTC', ...more}), same = event.start?.slice(0, 10) === event.end?.slice(0, 10), place = event.location || {};
  return {title: event.name.replace(/[™®]/g, '').replace(/\s*:?\s*VEX V5 Robotics Competition\s*(?:Override)?/i, ' ').replace(/\s{2,}/g, ' ').trim() || event.name, about: [event.start ? (same || !event.end ? '' : day(event.start) + ' – ') + day(event.end || event.start, {year: 'numeric'}) : '', [place.city, place.region, place.country].filter(Boolean).join(', ')].filter(Boolean).join(' · ')};
}
// A team's place and record as a small picture for its own website: /api/badge/1698Z.svg?season=204&theme=dark.
const wide = (letter) => letter.codePointAt(0) > 0x2e7f ? 2 : 1;
function shortened(text, most) {
  let size = 0, out = '';
  for (const letter of text) { size += wide(letter); if (size > most) return out.trimEnd() + '…'; out += letter; }
  return out;
}
function badgeOf(card, dark) {
  const [paper, ink, soft] = dark ? ['#171c22', '#f3f5f7', '#9aa5b1'] : ['#f3f5f7', '#0f1722', '#5d6875'], facts = [card.rank ? ['#' + card.rank.toLocaleString('en-US'), 'Solar rank'] : null, card.record ? [card.record, 'Record'] : null].filter(Boolean);
  const width = 176 + facts.length * 92, text = (x, y, size, color, value, more = '') => '<text x="' + x + '" y="' + y + '" font-size="' + size + '" fill="' + color + '"' + more + '>' + inPage(value) + '</text>';
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="72" viewBox="0 0 ' + width + ' 72" role="img" font-family="Manrope,system-ui,-apple-system,Segoe UI,Roboto,sans-serif"><title>' + inPage([card.title, ...facts.map(([value, label]) => label + ' ' + value)].join(', ')) + '</title><rect width="' + width + '" height="72" rx="18" fill="' + paper + '"/>' +
    text(20, 34, 21, ink, card.number, ' font-weight="600"') + text(20, 53, 12, soft, shortened(card.name || 'SolarScout', 22)) + facts.map(([value, label], at) => text(222 + at * 92, 34, 17, ink, value, ' text-anchor="middle" font-weight="500"') + text(222 + at * 92, 53, 11.5, soft, label, ' text-anchor="middle"')).join('') + '</svg>';
}
async function badge(url, env) {
  const number = /^\/api\/badge\/([A-Z0-9]{1,12})\.svg$/i.exec(url.pathname)?.[1], season = url.searchParams.get('season') || '';
  if (!number || !/^\d{0,7}$/.test(season)) return error('Unknown badge.', 404);
  const card = await linkCard(new URL('/team/' + number + (season ? '?season=' + season : ''), url), env).catch(() => null);
  if (!card) return error('Solar’s data service is temporarily unavailable.', 503);
  return new Response(badgeOf({number: number.toUpperCase(), name: '', ...card}, url.searchParams.get('theme') === 'dark'), {headers: {'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'", 'Access-Control-Allow-Origin': '*'}});
}
async function previewPage(url, env) {
  const page = await env.ASSETS.fetch(new URL('/', url)), card = await linkCard(url, env).catch(() => null);
  if (!card || !page.ok) return page;
  const html = (await page.text()).replace(/<title>[^<]*<\/title>/, () => '<title>' + inPage(card.title) + ' · solarscout.</title>').replace(/(<meta property="og:title" content=")[^"]*/, (_, start) => start + inPage(card.title))
    .replace(/(<meta property="og:url" content=")[^"]*/, (_, start) => start + inPage(url.origin + url.pathname + url.search)).replace(/(<meta (?:name|property)="(?:og:)?description" content=")[^"]*/g, (whole, start) => card.about ? start + inPage(card.about) : whole);
  return new Response(html, {headers: {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'strict-origin-when-cross-origin'}});
}

export default {
  async fetch(request, env, ctx) {
    try {
      return await route(request, env, ctx);
    } catch (cause) {
      console.error('Solar worker request failed:', cause.name, cause.message);
      return error('Solar’s data service is temporarily unavailable.', 503);
    }
  },
};

// An event as a table a spreadsheet can read by itself: /api/sheet/standings.csv?sku=…&division=…, and matches.csv.
// A text that begins like a formula gets a quote before it, so that no cell runs anything.
const cell = (value) => { const text = typeof value === 'number' ? String(Math.round(value * 100) / 100) : String(value ?? '').replace(/^(?=[=@+\-\t\r])/, "'"); return /[",\n\r]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text; };
const SHORT_ROUNDS = {qualification: 'Q', practice: 'P', round128: 'R128 ', round64: 'R64 ', round32: 'R32 ', round16: 'R16 ', quarterfinals: 'QF ', semifinals: 'SF ', finals: 'F '};
function sheetRows(kind, data) {
  if (kind === 'standings') return [['Rank', 'Team', 'Wins', 'Losses', 'Ties', 'WP', 'AP', 'SP', 'High score', 'Average score', 'OPR', 'DPR', 'CCWM', 'OpenSkill'],
    ...(data.standings || []).filter((row) => row.team?.number).map((row) => [row.rank, row.team.number, row.wins, row.losses, row.ties, row.wp, row.ap, row.sp, row.highScore, row.averagePoints, row.opr, row.dpr, row.ccwm, row.skill?.rating])];
  const matches = data.matches || [], side = (match, color) => match.alliances?.find((entry) => entry.color?.toLowerCase() === color), size = Math.max(2, ...matches.flatMap((match) => (match.alliances || []).map((entry) => entry.teams?.length || 0)));
  const seats = (name) => Array.from({length: size}, (_, at) => name + ' ' + (at + 1));
  return [['Match', 'Scheduled (UTC)', 'Field', ...seats('Red'), ...seats('Blue'), 'Red score', 'Blue score', 'Winner'], ...matches.map((match) => {
    const red = side(match, 'red'), blue = side(match, 'blue'), teams = (entry) => Array.from({length: size}, (_, at) => entry?.teams?.[at]?.number), single = match.round === 'qualification' || match.round === 'practice';
    return [(SHORT_ROUNDS[match.round] ?? 'M ') + (single ? '' : (match.instance || 1) + '-') + match.matchNumber, String(match.scheduled || '').slice(0, 16).replace('T', ' '), match.field, ...teams(red), ...teams(blue),
      ...(match.completed ? [red?.score, blue?.score, red?.score === blue?.score ? 'tie' : red?.score > blue?.score ? 'red' : 'blue'] : ['', '', ''])];
  })];
}
// A team's events as a calendar a phone can follow: /api/calendar/1698Z.ics?seasonId=204. New events turn up by themselves.
const calendarText = (value) => String(value ?? '').replace(/[\\;,]/g, (mark) => '\\' + mark).replace(/\s*\r?\n\s*/g, ' ');
// Lines longer than 75 bytes go on in the next one, after a space.
const foldLine = (line) => { const out = ['']; let size = 0; for (const letter of line) { const own = new TextEncoder().encode(letter).length; if (size + own > 73) { out.push(' '); size = 1; } out[out.length - 1] += letter; size += own; } return out.join('\r\n'); };
function teamCalendar(number, events, origin) {
  const day = (value, more = 0) => { const at = new Date(String(value).slice(0, 10) + 'T00:00:00Z'); at.setUTCDate(at.getUTCDate() + more); return at.toISOString().slice(0, 10).replaceAll('-', ''); }, stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SolarScout//Team events//EN', 'X-WR-CALNAME:' + calendarText(number + ' events'), 'REFRESH-INTERVAL;VALUE=DURATION:PT12H', 'X-PUBLISHED-TTL:PT12H', ...events.filter((event) => event.sku && Date.parse(event.start)).flatMap((event) => {
    // A league runs for months: it is put on its first day only.
    const long = Date.parse(event.end || event.start) - Date.parse(event.start) > 10 * 864e5, last = long ? event.start : event.end || event.start, place = event.location || {};
    const where = [place.venue, place.address1, place.city, place.region, place.country].filter(Boolean).join(', ');
    return ['BEGIN:VEVENT', 'UID:' + event.sku + '-' + number + '@skyloft.tech', 'DTSTAMP:' + stamp, 'DTSTART;VALUE=DATE:' + day(event.start), 'DTEND;VALUE=DATE:' + day(last, 1), 'SUMMARY:' + calendarText(event.name.replace(/[™®]/g, '')) + (long ? ' (until ' + String(event.end).slice(0, 10) + ')' : ''),
      ...(where ? ['LOCATION:' + calendarText(where)] : []), 'URL:' + origin + '/event/' + encodeURIComponent(event.sku), 'TRANSP:TRANSPARENT', 'END:VEVENT'];
  }), 'END:VCALENDAR'].map(foldLine).join('\r\n') + '\r\n';
}
async function calendarFeed(url, env, ctx) {
  const number = /^\/api\/calendar\/([A-Z0-9]{1,12})\.ics$/i.exec(url.pathname)?.[1]?.toUpperCase(), season = url.searchParams.get('seasonId') || '';
  if (!number || !/^\d{1,7}$/.test(season)) return error('Unknown calendar.', 404);
  const ask = new URL('/api/team', url);
  ask.searchParams.set('seasonId', season);
  ask.searchParams.set('number', number);
  const answer = await route(new Request(ask), env, ctx);
  if (!answer.ok) return answer;
  const {events} = await answer.json();
  // An empty answer would take every event off the phone.
  if (!Array.isArray(events)) return error('Solar’s data service is temporarily unavailable.', 503);
  return new Response(teamCalendar(number, events, url.origin), {headers: {'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'public, max-age=3600'}});
}
async function sheet(url, env, ctx) {
  const kind = /^\/api\/sheet\/(standings|matches)\.csv$/.exec(url.pathname)?.[1], sku = url.searchParams.get('sku') || '', division = url.searchParams.get('division') || '';
  if (!kind || !/^[A-Z0-9-]{5,40}$/i.test(sku) || !/^\d{0,6}$/.test(division)) return error('Unknown table.', 404);
  const ask = new URL('/api/event', url);
  ask.searchParams.set('sku', sku.toUpperCase());
  if (division) ask.searchParams.set('division', division);
  const answer = await route(new Request(ask), env, ctx);
  if (!answer.ok) return answer;
  const text = sheetRows(kind, await answer.json()).map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
  return new Response(text, {headers: {'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'public, max-age=60', 'Access-Control-Allow-Origin': '*'}});
}

async function route(request, env, ctx) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/')) {
    if (/^\/(team\/[a-z0-9]+|event\/(?:(?:RE|VE)-[a-z0-9-]+|ACH\d+|FTC\d{4}[a-z0-9-]+))\/?$/i.test(url.pathname)) {
      return PREVIEWERS.test(request.headers.get('User-Agent') || '') ? previewPage(url, env) : env.ASSETS.fetch(new URL('/', url));
    }
    return env.ASSETS.fetch(request);
  }

  if (url.pathname === '/api/newsletter') return newsletter(request, env);
  if (url.pathname === '/api/stream-marks' || url.pathname === '/api/stream-marks/status') {
    return streamMarks(request, env, url);
  }
  if (url.pathname === '/api/youtube-relay') return youtubeRelay(request, env, url);
  if (url.pathname === '/api/scoutvision/contribute') return contribute(request, env, ctx);
  if (url.pathname === '/api/scoutvision/matches' || url.pathname.startsWith('/api/scoutvision/matches/')) {
    return matches(request, env, url, ctx);
  }
  if (url.pathname === '/api/scoutvision/contributions' || url.pathname.startsWith('/api/scoutvision/contributions/')) {
    return contributions(request, env, url);
  }
  if (request.method !== 'GET') return error('Method not allowed.', 405);
  if (url.pathname === '/api/map-config') {
    // A public (pk.) token only: it is sent to every visitor's browser.
    const token = env.MAPBOX_PUBLIC_TOKEN;
    if (!token?.startsWith('pk.')) return error('The map is awaiting setup.', 503);
    return Response.json({token}, {headers: {'Cache-Control': 'no-store'}});
  }
  if (url.pathname === '/api/profile-config') {
    if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) return error('Profile is awaiting setup.', 503);
    return Response.json({url: env.SUPABASE_URL, key: env.SUPABASE_PUBLISHABLE_KEY},
      {headers: {'Cache-Control': 'no-store'}});
  }
  if (url.pathname === '/api/live') return liveVideos(request, env, ctx, url);
  if (url.pathname.startsWith('/api/sheet/')) return sheet(url, env, ctx);
  if (url.pathname.startsWith('/api/calendar/')) return calendarFeed(url, env, ctx);
  if (url.pathname.startsWith('/api/badge/')) return badge(url, env);
  const keys = routes[url.pathname];
  if (!keys) return error('Unknown API route.', 404);
  if (url.search.length > 300) return error('Invalid filters.', 400);
  const league = leagueOf(url.searchParams.get('seasonId'));
  if (url.pathname === '/api/event' && codeLeague(url.searchParams.get('sku'))) return orBusy(leagueEvent(url, env));
  if (url.pathname === '/api/team' && league) return orBusy(leagueTeam(url, env));
  if (league && url.pathname === '/api/webcasts') return orBusy(leagueFile(league.name + '/' + url.searchParams.get('seasonId') + '/webcasts.json', url, env).then((found) => leagueAnswer(found || {})));
  if (league?.name === 'ftc' && url.pathname === '/api/skills') return leagueAnswer([]);
  if (league && url.pathname === '/api/skills' && url.searchParams.get('gradeLevel') !== 'High School') return leagueAnswer([]);
  const dataPath = snapshotPath(url);
  // A finished season does not change: its files are published with the site.
  if (dataPath && ARCHIVED.has(url.searchParams.get('seasonId'))) {
    const kept = await env.ASSETS?.fetch(new URL('/data/' + dataPath, url)).catch(() => null);
    if (kept?.ok && kept.headers.get('Content-Type')?.includes('json')) return new Response(kept.body, {headers: {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=3600'}});
  }
  if (dataPath) {
    const {answer, busy} = await askSnapshot(dataPath);
    if (answer) return answer;
    if (busy && league) return error('Solar’s data service is temporarily unavailable.', 503);
  }
  // The small form of the ratings only exists as a snapshot; the page asks for the full one instead.
  if (url.pathname === '/api/ratings') return error('Not available for this season.', 404);
  if (seasonTotals.has(url.pathname)) {
    // The copy published with the site stands in until the job has run.
    const saved = dataPath && await env.ASSETS?.fetch(new URL('/data/' + dataPath, url)).catch(() => null);
    return saved?.ok && saved.headers.get('Content-Type')?.includes('json') ? new Response(saved.body, {headers: {
      'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=120',
    }}) : error('Season stats are not available for this season.', 404);
  }
  if (league) return error('Not available for this season.', 404);
  let origin;
  try { origin = new URL(env.SOLAR_API_ORIGIN); } catch {}
  const local = ['localhost', '127.0.0.1'].includes(url.hostname) &&
    ['localhost', '127.0.0.1'].includes(origin?.hostname) && origin?.protocol === 'http:';
  if (!origin || origin.username || origin.password || origin.host === url.host ||
      (!local && (origin.protocol !== 'https:' || !env.SOLAR_ORIGIN_TOKEN))) {
    return error('Solar’s data service is not configured.', 503);
  }
  const target = new URL(url.pathname, origin);
  for (const key of keys) {
    if (url.searchParams.has(key)) target.searchParams.set(key, url.searchParams.get(key));
  }
  const headers = {Accept: 'application/json'};
  if (env.SOLAR_ORIGIN_TOKEN) headers['X-Solar-Origin-Token'] = env.SOLAR_ORIGIN_TOKEN;

  const eventResults = target.pathname === '/api/event' &&
    !['information', 'roster', 'streams', 'history', 'scouting'].some((key) => target.searchParams.get(key) === '1');
  const cacheNamespace = eventResults ? '/solar-event-results-v1' :
    url.pathname === '/api/openskill' ? '/solar-ratings-v5' : '/solar-cache-v2';
  const cacheUrl = new URL(cacheNamespace + target.pathname, url.origin);
  cacheUrl.search = target.search;
  const cacheKey = new Request(cacheUrl);
  const cache = !local && globalThis.caches?.default;
  const cached = cache ? await cache.match(cacheKey).catch(() => null) : null;
  const freshFor = url.pathname === '/api/seasons' ? 900 :
    url.pathname === '/api/openskill' ? 300 : 25;
  const refresh = async () => {
  try {
    const response = await fetch(target, {
      headers, redirect: 'manual', signal: AbortSignal.timeout(25000),
    });
    if ((response.status >= 300 && response.status < 400) ||
        !response.headers.get('Content-Type')?.includes('application/json')) {
      return error('Solar’s data service is temporarily unavailable.', 502);
    }
    const result = new Response(response.body, {
      status: response.status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': response.ok ? response.headers.get('Cache-Control') || 'no-store' : 'no-store',
        'X-Solar-Live': response.headers.get('X-Solar-Live') || '0',
        'X-Solar-Matches-Pending': response.headers.get('X-Solar-Matches-Pending') || '0',
      },
    });
    if (response.ok && cache && !response.headers.get('Cache-Control')?.includes('no-store')) {
      const entry = result.clone();
      // Kept a week: it's the fallback whenever the data service is slow or down.
      entry.headers.set('Cache-Control', 'public, max-age=604800');
      entry.headers.set('X-Solar-Cached-At', String(Date.now()));
      ctx.waitUntil(cache.put(cacheKey, entry).catch(() => {}));
    }
    return result;
  } catch (cause) {
    console.warn('Solar API request failed:', cause.name, cause.message);
    return error('Solar’s data service is temporarily unavailable.', 503);
  }
  };
  if (!cached) return refresh();
  const age = Date.now() - Number(cached.headers.get('X-Solar-Cached-At'));
  const live = cached.headers.get('X-Solar-Live') === '1';
  const finish = (pending) => ctx.waitUntil(pending.then((response) => response?.body?.cancel()));
  // A fresh answer counts only when it is complete; event results still being paged in keep
  // the saved copy, which the finished refresh replaces.
  const usable = (result) => result?.ok && (!eventResults || result.headers.get('X-Solar-Matches-Pending') !== '1');
  let savedResults = false;
  if (live && age > 5000) {
    const result = await refresh();
    if (usable(result)) return result;
    ctx.waitUntil(result.body?.cancel() ?? Promise.resolve());
    savedResults = eventResults;
  } else if ((eventResults && age > freshFor * 1000) || (url.pathname === '/api/team' && age > 60000)) {
    // Old match results are worth a short wait; the saved copy covers a slow data service.
    const pending = refresh();
    let timer;
    const result = await Promise.race([pending,
      new Promise((resolve) => { timer = setTimeout(resolve, SCORE_WAIT_MS); })]);
    clearTimeout(timer);
    if (usable(result)) return result;
    if (result) ctx.waitUntil(result.body?.cancel() ?? Promise.resolve());
    else finish(pending);
    savedResults = eventResults;
  } else if (age > freshFor * 1000) {
    finish(refresh());
  }
  return new Response(cached.body, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': live || eventResults ? 'no-store' : 'public, max-age=10',
      ...(savedResults ? {'X-Solar-Saved-Results': '1'} : {}),
    },
  });
}
