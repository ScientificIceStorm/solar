// Which livestreams and recordings each event has, and whether YouTube lets them play on other sites.
//
//   node scripts/find-streams.mjs <season id> <file to update> [--channels file.json]
//
// Three places are read, all meant for programs: the links events post on RobotEvents (through
// skyloft.tech), the recordings the stream reader matched (tools/stream_marks), and each organizer
// channel's own feed (youtube.com/feeds). A video from a feed only counts when its title fits the event
// or the event itself links to that channel. Whether a video may play elsewhere comes from YouTube's
// oEmbed answer: an owner who switched that off is respected, and Solar links to YouTube instead.
// What was found before is kept, since feeds only list a channel's newest videos.
//
// Where a match is in a video needs no video either. RobotEvents says when each match began, and a
// stream runs a steady few seconds behind that clock, so one number per video (its [clock]: when second
// 0 was, by the official match clock) places every match. It comes from matches already placed, or,
// with a YouTube Data API key, from the start time YouTube itself gives for a finished or running stream.
import {readFile, readdir, writeFile, mkdir} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const SITE = 'https://skyloft.tech/api/', DAY = 864e5, VIDEO = /^[\w-]{11}$/, CHANNEL = /^UC[\w-]{22}$/;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const COMMON = new Set(('the and for of at in on a an to with by vex v5 v5rc vrc robotics robotic robot robots competition tournament event events season signature qualifier qualifying official live livestream stream ' +
  'high school middle hs ms blended only day override 2026 2027 26 27 presented division field match matches finals skills league meet session annual challenge teams team open invitational').split(' '));

// The words that tell one event from another.
export function eventWords(name) {
  return [...new Set(String(name).toLowerCase().normalize('NFKD').replace(/[̀-ͯ'’]/g, '').split(/[^a-z0-9]+/).filter((word) => word.length > 1 && !COMMON.has(word) || /^\d$/.test(word)))];
}
// How much of the event's own name a video's title repeats, 0 to 1. One shared word is never enough
// when the event has more.
export function titleFit(title, name) {
  const wanted = eventWords(name).filter((word) => !/^\d$/.test(word)), said = new Set(eventWords(title));
  // A name of nothing but common words ("Scrimmage") fits everything, so it fits nothing.
  if (wanted.every((word) => WHEN.has(word))) return 0;
  const hits = wanted.filter((word) => said.has(word)).length;
  return hits < Math.min(2, wanted.length) ? 0 : hits / wanted.length;
}
const about = (title) => /\b(vex|v5|v5rc|vrc|robot\w*|override)\b/i.test(title);
const other = (title) => /\b((?:vex\s?)?iq|viqrc|viqc|vex\s?go|vex\s?123|vex\s?aim|level up|mix (?:&|and) match|biobuzz|ftc|frc|first tech|first robotics|vex\s?u|vurc|recf|achieve|pinnacle|basketball|football|volleyball|wrestling|soccer|graduation|concert|church)\b/i.test(title);
// Last season's video: an older game's name, or only an older year. Events often leave old links up.
const stale = (title, year) => /\b(push back|high stakes|over under|spin up|tipping point|change up)\b/i.test(title) ||
  (/\b20[12]\d\b/.test(title) && !(title.match(/\b20[12]\d\b/g) || []).some((said) => Number(said) >= year));
const ORDINALS = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'];
const annual = (text) => { const said = /\b(?:(\d+)(?:st|nd|rd|th)|([a-z]+))\s+annual\b/i.exec(text); return !said ? 0 : Number(said[1]) || Math.max(0, ORDINALS.indexOf(said[2].toLowerCase())); };
export function wrongVideo(title, name, start) {
  const year = new Date(start).getUTCMonth() < 5 ? new Date(start).getUTCFullYear() - 1 : new Date(start).getUTCFullYear(), [a, b] = [annual(title), annual(name)];
  const [mine, theirs] = [grade(name), grade(title)];
  return Boolean(mine && theirs && mine !== theirs) || other(title) || stale(title, year) || Boolean(a && b && a !== b);
}
const grade = (text) => { const ms = /\b(ms|middle school)\b/i.test(text), hs = /\b(hs|high school)\b/i.test(text); return ms === hs ? '' : ms ? 'ms' : 'hs'; };
// Whether a channel's video belongs to an event. [posted]: the event itself links to the channel.
export function belongs(video, event, posted) {
  const start = Date.parse(event.start), end = Date.parse(event.end || event.start), at = Date.parse(video.published);
  if (!Number.isFinite(at) || wrongVideo(video.title, event.name, event.start)) return false;
  const fit = titleFit(video.title, event.name), during = at > start - 1.5 * DAY && at < end + 2.5 * DAY;
  if (fit >= .6 && about(video.title + ' ' + event.name)) return at > start - 30 * DAY && at < end + 12 * DAY;
  return Boolean(posted) && during && about(video.title);
}
// Words that say when or what part, not where: sharing one of these ties a video to nothing.
const WHEN = new Set(('morning afternoon evening am pm rounds round qualification qualifications qualifiers playoff playoffs championship championships alliance selection awards ceremony opening closing elimination eliminations practice final test part full ' +
  'winter fall autumn spring holiday halloween christmas january february march august september october november december saturday sunday friday thursday monday tuesday wednesday 1st 2nd 3rd 4th classic first second third city state county north south east west new center hosted technical academy college university elementary night early late bird bash bots battle showdown clash scrim scrimmage relay mega super state fair local division day days champion champions cup games game kick kickoff best new under over').split(' '));
const placeWords = (text) => eventWords(text).filter((word) => !WHEN.has(word) && !/^\d{1,2}$/.test(word) && (word.length > 3 || /[^a-z\d]/.test(word)));
// Events a stream could be, by when it ran and the rare words its title or channel shares with the
// event's name, town and venue: the likeliest first. The match times have the last word (holds).
const placed = new WeakMap();
// [homes]: channel name → the regions of the events it is already known to film.
// [wrong]: whether a title rules an event out.
export function nearEvents(video, events, homes = new Map(), wrong = wrongVideo) {
  if (!placed.has(events)) {
    const text = (event, full) => [full && event.name, event.location?.city, event.location?.venue].filter(Boolean).join(' '), uses = new Map(), own = new Map(events.map((event) => [event, {all: new Set(placeWords(text(event, true))), spot: new Set(placeWords(text(event)))}]));
    for (const {all} of own.values()) for (const word of all) uses.set(word, (uses.get(word) || 0) + 1);
    placed.set(events, {uses, own});
  }
  const {uses, own} = placed.get(events), said = new Set(placeWords((video.title || '') + ' ' + (video.by || ''))), start = Date.parse(video.start || ''), home = homes.get(video.by);
  if (!Number.isFinite(start)) return [];
  return events.filter((event) => start > Date.parse(event.start) - DAY && start < Date.parse(event.end || event.start) + 1.5 * DAY && !wrong(video.title || '', event.name, event.start) && (!home?.size || home.has(event.location?.region)))
    .map((event) => { const {all, spot} = own.get(event), region = new Set(eventWords(event.location?.region || '')), shared = [...all].filter((word) => said.has(word) && uses.get(word) < 9 && !region.has(word)); return {event, shared, sure: shared.length > 1 || shared.some((word) => spot.has(word)) || Boolean(home?.size && shared.length) || titleFit(video.title || '', event.name) >= .6, score: shared.reduce((sum, word) => sum + 1 / uses.get(word), titleFit(video.title || '', event.name))}; })
    .filter(({sure}) => sure).sort((a, b) => b.score - a.score);
}
// Whether a stream shows an event: at least eight of its matches began while it ran, the first of them
// in its first two and a half hours, and not in a stretch far longer than the matches it holds.
export function holds(video, matches) {
  const start = Date.parse(video.start || ''), end = Date.parse(video.end || '') || Date.now(), inside = matches.map((match) => Date.parse(match.started || '')).filter((time) => time > start && time < end).sort((a, b) => a - b);
  return inside.length >= 8 && inside[0] - start < 2.5 * 36e5 && end - inside.at(-1) < 3.5 * 36e5;
}
// The one match a short upload shows, when its title names it: "Q17", "Finals 2", "SF 1-2". Null unless
// exactly one match of the event has that name.
export function clipMatch(video, matches) {
  if (video.start || !(video.length > 0 && video.length < 900)) return null;
  const title = String(video.title || ''), found = [], take = (pattern, test) => { for (const said of title.matchAll(pattern)) found.push(test(...said.slice(1).map(Number))); };
  take(/\bq(?:uals?|ualifier|ualification)?(?:\s+match)?\s*#?\s*(\d{1,3})\b/gi, (number) => (match) => match.round === 'qualification' && match.matchNumber === number);
  take(/\b(?:sf|semi-?\s?finals?)(?:\s+match)?\s*#?\s*(\d)\s*-\s*(\d)\b/gi, (instance, number) => (match) => match.round === 'semifinals' && match.instance === instance && match.matchNumber === number);
  take(/\b(?:qf|quarter-?\s?finals?)(?:\s+match)?\s*#?\s*(\d)\s*-\s*(\d)\b/gi, (instance, number) => (match) => match.round === 'quarterfinals' && match.instance === instance && match.matchNumber === number);
  take(/\b(?:r16|round of 16)\s*#?\s*(\d)\s*-\s*(\d)\b/gi, (instance, number) => (match) => match.round === 'round16' && match.instance === instance && match.matchNumber === number);
  take(/\bf\s?1\s*-\s*(\d)\b/gi, (number) => (match) => match.round === 'finals' && match.matchNumber === number);
  take(/(?<!semi-?\s?|quarter-?\s?)\bfinals?(?:\s+match)?\s*#?\s*(?:1\s*-\s*)?(\d)\b(?!\s*[-/])/gi, (number) => (match) => match.round === 'finals' && match.matchNumber === number);
  if (found.length !== 1) return null;
  const fits = matches.filter(found[0]);
  return fits.length === 1 ? fits[0] : null;
}
const seconds = (length) => { const [, d, h, m, s] = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(length || '') || []; return (Number(d) || 0) * 86400 + (Number(h) || 0) * 3600 + (Number(m) || 0) * 60 + (Number(s) || 0); };
const plain = (text) => text.replace(/&(amp|lt|gt|quot|#39|apos);/g, (all, name) => ({amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'"})[name]);
export function readFeed(xml) {
  return [...String(xml).matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, entry]) => ({id: /<yt:videoId>([^<]+)/.exec(entry)?.[1], title: plain(/<title>([^<]*)/.exec(entry)?.[1] || ''), published: /<published>([^<]+)/.exec(entry)?.[1]})).filter((video) => VIDEO.test(video.id || ''));
}
export function readLink(link) {
  let url;
  try { url = new URL(/^https?:/i.test(link) ? link : 'https://' + link); } catch { return null; }
  const host = url.hostname.replace(/^(www|m)\./, ''), parts = url.pathname.split('/').filter(Boolean);
  if (host === 'youtu.be' && VIDEO.test(parts[0] || '')) return {video: parts[0]};
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const id = url.searchParams.get('v') || (['live', 'embed', 'shorts'].includes(parts[0]) ? parts[1] : '');
    if (VIDEO.test(id || '')) return {video: id};
    if (parts[0] === 'channel' && CHANNEL.test(parts[1] || '')) return {channel: parts[1]};
    return parts.length && parts[0] !== 'playlist' && parts[0] !== 'watch' ? {page: '/' + parts.slice(0, ['c', 'user', 'channel'].includes(parts[0]) ? 2 : 1).join('/')} : null;
  }
  if (host === 'twitch.tv') return /^\w{3,25}$/.test(parts[0] || '') && parts[0] !== 'videos' ? {twitch: parts[0].toLowerCase()} : null;
  if (host === 'vimeo.com' || host === 'player.vimeo.com') { const id = parts.find((part) => /^\d{6,12}$/.test(part)); return id ? {vimeo: id, hash: /^[0-9a-f]{8,12}$/.exec(parts[parts.indexOf(id) + 1] || '')?.[0]} : null; }
  return null;
}

// Seconds a stream runs behind the official clock (the middle of 59 streams whose overlay was read),
// how early the server's links start, and how early the overlay reader's do.
export const BEHIND = 8, SERVER_LEAD = 35, READER_LEAD = 5;
const middle = (list) => { const sorted = [...list].sort((a, b) => a - b); return sorted[sorted.length >> 1]; };
// {video id: {clock: [second zero, first match, last match], divs, placed, read}} from where an event's
// matches already are. [read]: match id → {video, t} from the overlay; [links]: match id → embed address.
export function videoClocks(matches, read = {}, links = {}) {
  const videos = new Map();
  for (const match of matches) {
    const began = Date.parse(match.started || '') / 1000, seen = read[match.id], link = /embed\/([\w-]{11})\?(?:.*&)?start=(\d+)/.exec(links[match.id] || '');
    const place = seen && VIDEO.test(seen.video || '') ? {id: seen.video, at: seen.t + READER_LEAD, read: true} : link && Number(link[2]) > 0 ? {id: link[1], at: Number(link[2]) + SERVER_LEAD + BEHIND} : null;
    if (!place || !Number.isFinite(began)) continue;
    const video = videos.get(place.id) || {zeros: [], began: [], divs: new Set(), read: false};
    video.zeros.push([began - place.at, place.read]); video.began.push(began); video.read ||= Boolean(place.read);
    if (match.division?.id) video.divs.add(match.division.id);
    videos.set(place.id, video);
  }
  return Object.fromEntries([...videos].filter(([, video]) => video.zeros.length > 2).map(([id, video]) => [id, {
    clock: [Math.round(middle(video.zeros.filter(([, sure]) => sure === video.read || !video.read).map(([zero]) => zero))), Math.min(...video.began), Math.max(...video.began)],
    divs: [...video.divs].sort((a, b) => a - b), placed: video.zeros.length, ...(video.read && {read: true})}]));
}
// The clock of a stream whose start YouTube gave, and how many of the event's matches it holds. A
// stream of an event with several divisions counts only when its title says which one it shows.
// A stream that dropped out is shorter than the time it ran, and everything after the hole comes
// earlier in the video. How much is known from the length, not where; the site allows for it.
export function hole(video) {
  const gap = video.end && video.length ? Math.round((Date.parse(video.end) - Date.parse(video.start)) / 1000 - video.length) : 0;
  return Math.abs(gap) > 15 ? {gap, length: video.length} : {};
}
// A guess from a channel named after another state ("Oregon Robotics" for Hillsboro, Ohio), with no match to show for it.
const STATES = ['Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado', 'Connecticut', 'Florida', 'Georgia', 'Hawaii', 'Idaho', 'Illinois', 'Indiana', 'Iowa', 'Kansas', 'Kentucky', 'Louisiana', 'Maine', 'Maryland', 'Massachusetts', 'Michigan', 'Minnesota', 'Mississippi', 'Missouri', 'Montana', 'Nebraska', 'Nevada', 'New Hampshire', 'New Jersey', 'New Mexico', 'New York', 'North Carolina', 'North Dakota', 'Ohio', 'Oklahoma', 'Oregon', 'Pennsylvania', 'South Carolina', 'South Dakota', 'Tennessee', 'Texas', 'Utah', 'Vermont', 'Wisconsin', 'Wyoming'];
export function otherState(video, event) {
  const by = String(video.by || '').toLowerCase(), region = event?.location?.region;
  return video.from === 'channel' && !video.linked && !video.placed && !video.matches && STATES.includes(region) && !by.includes(region.toLowerCase()) && STATES.some((state) => new RegExp('\\b' + state.toLowerCase() + '\\b').test(by));
}
// A stream that ran on other days than the event (often last year's, still linked), or stopped within ten
// minutes without showing a match: sound checks and false starts.
export function strayStream(video, event, placed = 0) {
  const start = Date.parse(video?.start || ''), end = Date.parse(video?.end || '');
  if (!Number.isFinite(start) || placed) return false;
  if (start < Date.parse(event.start) - 2 * DAY || start > Date.parse(event.end || event.start) + 3 * DAY) return true;
  return Number.isFinite(end) && end - start < 6e5;
}
export function startClock(video, matches, divisions = []) {
  const start = Date.parse(video.start || '') / 1000, end = Date.parse(video.end || '') / 1000 || null;
  if (!Number.isFinite(start)) return null;
  const title = String(video.title || '').toLowerCase(), named = divisions.filter((division) => new RegExp('\\b' + String(division.name || '').toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(title) || new RegExp('\\bdiv(?:ision)?\\.?\\s*' + division.id + '\\b').test(title));
  if (divisions.length > 1 && named.length !== 1) return null;
  const divs = named.length === 1 && divisions.length > 1 ? [named[0].id] : [], inside = matches.filter((match) => { const began = Date.parse(match.started || '') / 1000; return began > start && began < (end || Infinity) && (!divs.length || divs.includes(match.division?.id)); });
  return {clock: [Math.round(start - BEHIND), Math.round(start), end && Math.round(end)], ...hole(video), ...(divs.length && {divs}), placed: inside.length, official: true};
}

// With a YouTube Data API key (free, YOUTUBE_API_KEY) channel names can be looked up and a channel's
// last 50 videos read instead of 15. Without one, only channels whose id is known are read.
export function youtubeApi(key, ask = fetch) {
  const get = async (path, params) => { const answer = await ask('https://www.googleapis.com/youtube/v3/' + path + '?' + new URLSearchParams({...params, key}), {signal: AbortSignal.timeout(20000)}).catch(() => null); return answer?.ok ? answer.json() : null; };
  return {
    channel: async (page) => { const name = /^\/(?:user\/|c\/)?@?([^/]+)$/.exec(page)?.[1]; if (!name) return ''; const found = await get('channels', {part: 'id', ...(page.startsWith('/user/') ? {forUsername: name} : {forHandle: '@' + name})}); return found?.items?.[0]?.id || ''; },
    // When each stream really began and ended, 50 videos to a question.
    times: async (ids) => { const out = {}; for (let at = 0; at < ids.length; at += 50) { const found = await get('videos', {part: 'liveStreamingDetails,status,snippet,contentDetails', id: ids.slice(at, at + 50).join(',')}); for (const item of found?.items || []) out[item.id] = {start: item.liveStreamingDetails?.actualStartTime, end: item.liveStreamingDetails?.actualEndTime, live: item.snippet?.liveBroadcastContent === 'live', plays: item.status?.embeddable !== false, title: item.snippet?.title, by: item.snippet?.channelTitle, channel: item.snippet?.channelId, length: seconds(item.contentDetails?.duration)}; } return out; },
    // A search costs a hundredth of the day's free allowance and brings up to 50 streams of anybody's,
    // so callers count them. null: refused. [next]: where the following 50 are.
    search: async (words, {after, before, live, next} = {}) => { const found = await get('search', {part: 'snippet', type: 'video', eventType: live ? 'live' : 'completed', maxResults: '50', q: words, ...(after && {publishedAfter: new Date(after).toISOString()}), ...(before && {publishedBefore: new Date(before).toISOString()}), ...(next && {pageToken: next})}); return found && {next: found.nextPageToken, videos: (found.items || []).map((item) => ({id: item.id?.videoId, title: plain(item.snippet?.title || ''), by: plain(item.snippet?.channelTitle || ''), published: item.snippet?.publishedAt, channel: item.snippet?.channelId})).filter((video) => VIDEO.test(video.id || ''))}; },
    // A channel's newest videos: 50, or with [since] up to 200 going back that far.
    videos: async (channel, since = Infinity) => { const all = []; let next; do { const found = await get('playlistItems', {part: 'snippet,contentDetails', playlistId: 'UU' + channel.slice(2), maxResults: '50', ...(next && {pageToken: next})}); if (!found) { if (all.length) break; return null; } all.push(...found.items || []); next = found.nextPageToken; } while (next && all.length < 200 && Date.parse(all.at(-1)?.snippet?.publishedAt) > since); return all.map((item) => ({id: item.snippet?.resourceId?.videoId, title: item.snippet?.title || '', published: item.contentDetails?.videoPublishedAt || item.snippet?.publishedAt})).filter((video) => VIDEO.test(video.id || '')); },
  };
}

// The key from the environment, or on a developer's PC from the settings file that stays off GitHub
// (assets/config/solar.local.json, "youtubeApiKey"), looked for here and in the folders above.
export async function youtubeKey() {
  if (process.env.YOUTUBE_API_KEY) return process.env.YOUTUBE_API_KEY;
  for (let folder = dirname(fileURLToPath(import.meta.url)); folder !== dirname(folder); folder = dirname(folder)) {
    const settings = await readFile(join(folder, 'assets/config/solar.local.json'), 'utf8').then(JSON.parse).catch(() => null);
    if (typeof settings?.youtubeApiKey === 'string' && settings.youtubeApiKey.trim()) return settings.youtubeApiKey.trim();
  }
  return '';
}

// Two lists of the same season as one. The job online and a run at home find different videos, and what
// either found stays found. Of a video both know, the one that places more matches counts.
export function joined(one, two) {
  if (!one?.events || !two?.events) return one?.events ? one : two || {};
  const [old, fresh] = String(one.generated || '') < String(two.generated || '') ? [one, two] : [two, one], events = {...old.events};
  const idOf = (video) => video.id || video.vimeo || video.twitch, worth = (video) => video.gone ? -1 : Math.max(video.placed || 0, video.matches || 0);
  for (const [sku, list] of Object.entries(fresh.events)) {
    const all = new Map((events[sku] || []).map((video) => [idOf(video), video]));
    for (const video of list) if (!all.has(idOf(video)) || worth(video) >= worth(all.get(idOf(video)))) all.set(idOf(video), video);
    events[sku] = [...all.values()].sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0));
  }
  return {...old, ...fresh, ...((old.swept || fresh.swept) && {swept: {...old.swept, ...fresh.swept}}), pages: {...old.pages, ...fresh.pages}, channels: [...new Set([...old.channels || [], ...fresh.channels || []])].sort(), events};
}
// Channels that film the other leagues' events: whoever has a camera at one often has it at all of them.
export async function otherChannels(file, season) {
  const all = new Set();
  for (const folder of new Set([dirname(file), fileURLToPath(new URL('../site/data/streams', import.meta.url))])) for (const name of await readdir(folder).catch(() => [])) {
    if (!/^\d+\.json$/.test(name) || name === season + '.json') continue;
    for (const channel of (await readFile(join(folder, name), 'utf8').then(JSON.parse).catch(() => null))?.channels || []) if (CHANNEL.test(channel)) all.add(channel);
  }
  return [...all];
}
// The list to go on from: the one being updated, and the one kept with the code.
export async function savedStreams(file, season) {
  const read = (path) => readFile(path, 'utf8').then(JSON.parse).catch(() => null);
  return joined(await read(file), await read(new URL('../site/data/streams/' + season + '.json', import.meta.url))) || {};
}

async function main() {
  const [season, file, ...rest] = process.argv.slice(2);
  if (!/^\d+$/.test(season || '') || !file) throw new Error('Usage: node scripts/find-streams.mjs <season id> <file> [--channels file.json]');
  const get = async (path) => { const answer = await fetch(SITE + path, {signal: AbortSignal.timeout(40000)}); if (!answer.ok) throw new Error(path + ': ' + answer.status); return answer.json(); };
  const saved = await savedStreams(file, season);
  const extra = rest[0] === '--channels' ? JSON.parse(await readFile(rest[1], 'utf8')) : {};
  // Channel pages like /@name have no feed address of their own, so their ids are kept once known.
  const pages = {...saved.pages, ...extra};
  const [calendar, posted, index] = await Promise.all([get('events?seasonId=' + season), get('webcasts?seasonId=' + season), get('stream-marks')]);
  const events = new Map((Array.isArray(calendar) ? calendar : calendar.events || []).map((event) => [event.sku, event])), found = new Map(), channels = new Map();
  const add = (sku, video) => { if (!events.has(sku)) return; const list = found.get(sku) || new Map(); const key = video.id || video.vimeo || video.twitch; list.set(key, {...list.get(key), ...video}); found.set(sku, list); };
  const follow = (channel, sku) => { if (!CHANNEL.test(channel || '')) return; const list = channels.get(channel) || new Set(); if (sku) list.add(sku); channels.set(channel, list); };
  for (const [sku, list] of Object.entries(saved.events || {})) for (const video of list) if (events.has(sku) && (video.from !== 'channel' || !video.at || belongs({title: '', ...video, published: video.at}, events.get(sku), video.linked))) add(sku, video);
  for (const channel of saved.channels || []) follow(channel);
  for (const channel of Object.values(pages)) follow(channel);
  const unknown = new Set();
  for (const [sku, links] of Object.entries(posted)) for (const link of links) {
    const read = readLink(link);
    if (read?.video) add(sku, {id: read.video, from: 'event'});
    else if (read?.vimeo) add(sku, {vimeo: read.vimeo, ...(read.hash && {hash: read.hash}), from: 'event', plays: true});
    else if (read?.twitch) add(sku, {twitch: read.twitch, from: 'event', plays: true});
    else if (read?.channel) follow(read.channel, sku);
    else if (read?.page) { if (pages[read.page]) follow(pages[read.page], sku); else unknown.add(read.page); }
  }
  // Finals and other uploads by fans, picked and checked by hand.
  const picked = JSON.parse(await readFile(new URL('extra-streams.json', import.meta.url), 'utf8'));
  for (const [sku, list] of Object.entries(picked)) for (const video of list) add(sku, {...video, from: 'fans'});
  for (const sku of Object.keys(index.events || {})) {
    if (!events.has(sku)) continue;
    const marks = await get('stream-marks?sku=' + sku).catch(() => null), counts = {};
    for (const mark of Object.values(marks?.matches || {})) counts[mark.video] = (counts[mark.video] || 0) + 1;
    for (const [id, matches] of Object.entries(counts)) if (VIDEO.test(id)) add(sku, {id, matches, ...(marks.videos?.[id]?.title && {title: marks.videos[id].title}), from: found.get(sku)?.get(id)?.from || 'reader'});
    await wait(120);
  }
  // Solar's own server can look inside a channel page, for events that only linked to one.
  for (const [sku, links] of Object.entries(posted)) {
    const event = events.get(sku);
    if (!event || Date.parse(event.start) > Date.now() || [...found.get(sku)?.values() || []].some((video) => video.matches) || !links.some((link) => { const read = readLink(link); return read?.page || read?.channel; })) continue;
    const starts = await get('event?sku=' + sku + '&streams=1').catch(() => null), counts = {};
    for (const link of Object.values(starts || {})) { const id = /embed\/([\w-]{11})/.exec(link)?.[1]; if (id) counts[id] = (counts[id] || 0) + 1; }
    for (const [id, timed] of Object.entries(counts)) if (timed > 2) add(sku, {id, timed, from: 'event'});
    await wait(500);
  }
  const key = await youtubeKey();
  let official = key ? youtubeApi(key) : null;
  // A key that is turned down would only slow the rest of the run.
  if (official && !Object.keys(await official.times(['dQw4w9WgXcQ'])).length) { official = null; console.error('YouTube turned the API key down: check that YouTube Data API v3 is switched on for it.'); }
  if (official) for (const page of [...unknown]) {
    const channel = await official.channel(page);
    if (!CHANNEL.test(channel)) continue;
    pages[page] = channel; unknown.delete(page);
    for (const [sku, links] of Object.entries(posted)) if (links.some((link) => readLink(link)?.page === page)) follow(channel, sku);
  }
  // Everybody's VEX streams, a week at a time, for events nobody posted a link for: what is on now first,
  // then the last three weeks once a day, then each older week once.
  const swept = {...saved.swept}, today = Math.floor(Date.now() / DAY), loose = new Map(), WORDS = ['vex v5 override', 'vex robotics tournament', 'v5rc competition'];
  const near = [...events.values()].filter((event) => Date.parse(event.start) < Date.now() + 21 * DAY);
  // A video whose title fits one event goes there; the others wait for the match times to decide.
  const sort = (video, skus = new Set()) => {
    const fits = near.map((event) => ({event, posted: skus.has(event.sku), fit: titleFit(video.title, event.name)})).filter(({event, posted: linked}) => belongs(video, event, linked));
    // A title that fits several events by name says nothing about which.
    const best = Math.max(...fits.map(({fit}) => fit)), mine = fits.filter(({fit}) => fit === best);
    if (!fits.length || mine.length > 1 && mine.filter(({posted: linked}) => linked).length !== 1) { if (![...found.values()].some((list) => list.has(video.id))) loose.set(video.id, {...loose.get(video.id), ...video}); return; }
    const {event} = mine.find(({posted: linked}) => linked) || mine[0];
    if (!found.get(event.sku)?.has(video.id)) add(event.sku, {id: video.id, from: 'channel', ...(skus.has(event.sku) && {linked: true})});
    add(event.sku, {id: video.id, title: video.title, at: video.published});
    if (video.channel) follow(video.channel);
  };
  let searches = Number(process.env.YOUTUBE_SEARCHES) || 6;
  if (official) {
    const first = Math.min(...[...events.values()].map((event) => Date.parse(event.start)).filter(Number.isFinite)), weeks = [];
    for (let week = Math.floor(today / 7); week * 7 * DAY > first - 7 * DAY; week--) weeks.push(week);
    const jobs = [...(near.some((event) => Math.abs(Date.parse(event.start) - Date.now()) < DAY) ? [{words: WORDS[0], live: true}, {words: WORDS[1], live: true}] : []),
      ...weeks.flatMap((week, back) => WORDS.map((words, at) => ({words, key: week + '.' + at, after: week * 7 * DAY, before: Math.min(Date.now(), (week + 1) * 7 * DAY), due: back < 3 ? swept[week + '.' + at] !== today : !swept[week + '.' + at]}))).filter((job) => job.due)];
    for (const job of jobs) {
      for (let next, page = 0; page < 3 && (page === 0 || next) && searches > 0; page++) {
        searches--;
        const answer = await official.search(job.words, {...job, next});
        if (!answer) { searches = 0; break; }
        for (const video of answer.videos) sort(video);
        next = answer.next;
        if (job.key && (!next || page === 2)) swept[job.key] = today;
      }
      if (searches <= 0) break;
    }
  }
  let feeds = 0, refused = 0;
  const opened = Math.min(...[...events.values()].map((event) => Date.parse(event.start)).filter(Number.isFinite)) - 7 * DAY, others = official ? (await otherChannels(file, season)).filter((channel) => !channels.has(channel)).map((channel) => [channel, new Set()]) : [];
  for (const [channel, skus] of [...channels, ...others]) {
    // Refused twice in a row means YouTube wants a pause; what is already known stays.
    if (refused > 2) break;
    let list = await official?.videos(channel, opened);
    if (!list) {
      const answer = await fetch('https://www.youtube.com/feeds/videos.xml?channel_id=' + channel, {signal: AbortSignal.timeout(20000)}).catch(() => null);
      await wait(700);
      if (!answer?.ok) { if (answer?.status !== 404) refused++; continue; }
      list = readFeed(await answer.text());
    }
    refused = 0; feeds++;
    for (const video of list) sort({...video, channel}, skus);
  }
  const homes = new Map();
  for (const [sku, list] of found) for (const video of list.values()) if (video.by && video.from !== 'times' && events.get(sku).location?.region) homes.set(video.by, (homes.get(video.by) || new Set()).add(events.get(sku).location.region));
  const hand = new Set(Object.values(picked).flat().map((video) => video.id));
  // Guesses from before are held to today's rule, and looked at again when they fail it.
  for (const [sku, list] of found) for (const [key, video] of list) {
    if (video.from === 'times' && hand.has(video.id)) { list.delete(key); continue; }
    if (video.from !== 'times' || !video.clock || nearEvents({...video, start: new Date(video.clock[1] * 1000).toISOString()}, near, homes).some(({event}) => event.sku === sku)) continue;
    list.delete(key); loose.set(video.id, {id: video.id, title: video.title, by: video.by, published: video.at, again: true});
  }
  // The rest: a stream that ran while an event was played, named after its town or host, is that event's
  // when the official match times fit inside it. Old uploads are looked at once.
  const details = new Map(), detail = async (sku) => { if (!details.has(sku)) details.set(sku, await get('event?sku=' + sku).catch(() => null)); return details.get(sku); };
  let timed = 0;
  if (official) {
    const since = saved.looked ? (saved.looked - 3) * DAY : 0, year = new Date([...events.values()][0]?.start).getUTCFullYear(), rest = [...loose.values()].filter((video) => (video.again || Date.parse(video.published) > since) && !other(video.title) && !stale(video.title, year));
    const known = await official.times(rest.map((video) => video.id)), tried = [...near.filter((event) => Date.parse(event.start) < Date.now())];
    for (const video of rest) {
      const full = {...video, ...known[video.id]};
      if (!full.start) continue;
      const passed = [];
      for (const {event, score} of nearEvents(full, tried, homes).slice(0, 4)) { const data = await detail(event.sku); if (holds(full, data?.matches || [])) passed.push({event, score}); }
      if (!passed.length || passed[1] && passed[1].score > passed[0].score * .7) continue;
      timed++;
      add(passed[0].event.sku, {id: video.id, title: full.title, by: full.by, at: video.published, from: 'times'});
      follow(full.channel);
    }
  }
  // Each new video is asked about once; ones that were fine or refused are asked again every few days.
  let asked = 0;
  for (const list of found.values()) for (const video of list.values()) {
    if (!video.id || video.seen && Date.now() - video.seen * DAY < (video.plays ? 6 : 2) * DAY) continue;
    const answer = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + video.id), {signal: AbortSignal.timeout(20000)}).catch(() => null);
    await wait(250); asked++;
    if (!answer || answer.status === 429 || answer.status >= 500) continue;
    video.seen = Math.floor(Date.now() / DAY);
    video.gone = [400, 403, 404].includes(answer.status);
    video.plays = answer.ok;
    if (answer.ok) { const body = await answer.json().catch(() => ({})); video.title = body.title || video.title; video.by = body.author_name; }
  }
  // Where the matches are. An event is worked out again while it is new, or when it gained a video.
  const started = [...found].filter(([sku]) => Date.parse(events.get(sku).start) < Date.now()), ids = [...new Set(started.flatMap(([, list]) => [...list.values()].filter((video) => video.id && !video.gone && !video.match && (!video.read || !video.channel)).map((video) => video.id)))], ahead = [...new Set([...found].filter(([sku]) => Date.parse(events.get(sku).start) >= Date.now()).flatMap(([, list]) => [...list.values()].filter((video) => video.id && !video.gone).map((video) => video.id)))];
  const times = official ? await official.times([...new Set([...ids, ...ahead])]) : {};
  let worked = 0;
  for (const [sku, list] of started) {
    const event = events.get(sku), videos = [...list.values()].filter((video) => (video.id || video.vimeo) && !video.gone), fresh = Date.parse(event.end || event.start) + 4 * DAY > Date.now();
    const wanted = videos.some((video) => (times[video.id]?.start && !video.read && !video.official) || (!video.clock && !(video.vimeo && video.placed) && !video.match && video.tried !== today) || video.matches > (video.placed || 0));
    if (!videos.length || !(wanted || fresh || process.env.STREAM_ALL) || worked >= (Number(process.env.STREAM_EVENTS) || 60)) continue;
    worked++;
    const data = await detail(sku), matches = (data?.matches || []).filter((match) => match.started && match.completed !== false);
    if (!matches.length) continue;
    const divisions = data.event?.divisions || [...new Map(matches.map((match) => [match.division?.id, match.division])).values()].filter(Boolean), links = {};
    let whole = true;
    for (const division of divisions.length > 1 ? divisions.map(({id}) => id) : ['']) Object.assign(links, await get('event?sku=' + sku + '&streams=1' + (division === '' ? '' : '&division=' + division)).catch(() => { whole = false; return {}; }));
    // A server that did not answer is asked again next time.
    if (whole) for (const video of videos) video.tried = today;
    const vimeo = {};
    for (const link of Object.values(links)) { const [, id, hash] = /player\.vimeo\.com\/video\/(\d+)(?:\?(?:.*&)?h=([0-9a-f]+))?/.exec(link) || []; if (id) vimeo[id] = {vimeo: id, ...(hash && {hash}), placed: (vimeo[id]?.placed || 0) + 1, from: 'event', plays: true}; }
    for (const video of Object.values(vimeo)) add(sku, video);
    if (Object.keys(vimeo).length) for (const [key, video] of list) if (video.vimeo && !video.placed) list.delete(key);
    const marks = videos.some((video) => video.matches) ? await get('stream-marks?sku=' + sku).catch(() => null) : null, clocks = videoClocks(matches, marks?.matches, links);
    for (const [id, clock] of Object.entries(clocks)) { const known = list.get(id); if (known?.official && !clock.read) continue; add(sku, {id, from: known?.from || 'event', ...clock}); }
    for (const video of videos) { const time = times[video.id], mine = list.get(video.id); if (!mine || mine.read || !time) continue; const shown = clipMatch({...time, title: time.title || mine.title}, data.matches || []); if (shown) { Object.assign(mine, {match: shown.id, placed: 1}); continue; } if (time.title) Object.assign(mine, {title: time.title, by: time.by}); mine.plays = time.plays; const clock = startClock({...time, title: time.title || mine.title}, matches, divisions); if (clock?.placed) { delete mine.divs; delete mine.gap; Object.assign(mine, clock); }
      // A guess from a channel that ran while none of the event's matches were played is of something else.
      else if (clock && mine.from === 'channel' && !mine.linked && !mine.matches && time.end && !time.live && matches.length > 7) list.delete(video.id); }
    await wait(200);
  }
  for (const list of found.values()) for (const video of list.values()) {
    const time = times[video.id];
    if (!time) continue;
    if (time.channel) video.channel = time.channel;
    if (!video.official || !time.end) continue;
    delete video.gap; delete video.length;
    Object.assign(video, hole(time));
  }
  // Two cameras on the same matches: only the one that covers the other counts them.
  for (const list of found.values()) for (const video of list.values()) {
    const covers = (other) => other !== video && other.official && !other.gone && other.placed && !other.divs?.length && other.clock[1] <= video.clock[1] + 120 && (other.clock[2] || Infinity) >= (video.clock[2] || Infinity) - 120 && (other.placed > video.placed || other.placed === video.placed && other.id < video.id);
    if (video.official && video.placed && !video.divs?.length && [...list.values()].some(covers)) video.placed = 0;
  }
  // Which channels to watch while an event is on: the ones it links to, and the ones that filmed it or
  // another event in the same town. Solar's server asks them for a new stream every minute or two.
  const filming = {}, town = (event) => [event.location?.city, event.location?.region].filter(Boolean).join(), towns = new Map();
  for (const [sku, list] of found) for (const video of list.values()) if (video.channel && video.from !== 'fans' && town(events.get(sku))) towns.set(town(events.get(sku)), (towns.get(town(events.get(sku))) || new Set()).add(video.channel));
  for (const event of events.values()) {
    if (Date.parse(event.start) > Date.now() + 14 * DAY || Date.parse(event.end || event.start) < Date.now() - DAY) continue;
    const own = [...[...channels].filter(([, skus]) => skus.has(event.sku)).map(([channel]) => channel), ...[...(found.get(event.sku)?.values() || [])].filter((video) => video.from !== 'fans').map((video) => video.channel), ...(towns.get(town(event)) || [])];
    const list = [...new Set(own.filter(Boolean))].slice(0, 6);
    if (list.length) filming[event.sku] = list;
  }
  // One link on three or more events is an old one copied from form to form.
  const uses = new Map();
  for (const list of found.values()) for (const video of list.values()) if (video.id) uses.set(video.id, (uses.get(video.id) || 0) + 1);
  const out = {season: Number(season), generated: new Date().toISOString(), swept, ...(official && {looked: today}), pages, channels: [...channels.keys()].sort(), filming, events: {}};
  for (const [sku, list] of [...found].sort(([a], [b]) => a.localeCompare(b))) {
    const event = events.get(sku), keep = [...list.values()].filter((video) => !otherState(video, event) && !(event && strayStream(times[video.id], event, video.placed || video.matches || video.timed))).filter((video) => video.matches || video.placed > 9 || video.from === 'fans' || !(event && wrongVideo(video.title || '', event.name, event.start)) && !(uses.get(video.id) > 2)).map(({gone, ...video}) => gone ? {...video, gone} : video).sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0) || String(a.title || '').localeCompare(String(b.title || ''), 'en', {numeric: true}));
    if (event && keep.length) out.events[sku] = keep;
  }
  await mkdir(dirname(file), {recursive: true});
  await writeFile(file, JSON.stringify(out) + '\n');
  const usable = Object.entries(out.events).filter(([, list]) => list.some((video) => !video.gone)), past = [...events.values()].filter((event) => Date.parse(event.end || event.start) < Date.now());
  console.log(JSON.stringify({events: usable.length, pastWithVideo: past.filter((event) => usable.some(([sku]) => sku === event.sku)).length, past: past.length, videos: usable.flatMap(([, list]) => list).length, feeds, channels: channels.size, asked, matches: usable.flatMap(([, list]) => list).reduce((sum, video) => sum + (video.placed || video.matches || 0), 0), eventsWithMatches: usable.filter(([, list]) => list.some((video) => video.placed || video.matches)).length, worked, timed, searchesLeft: searches, officialKey: Boolean(official), pagesWithoutId: [...unknown]}));
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
