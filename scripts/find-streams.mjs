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
import {readFile, writeFile, mkdir} from 'node:fs/promises';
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
  if (!wanted.length) return 0;
  const hits = wanted.filter((word) => said.has(word)).length;
  return hits < Math.min(2, wanted.length) ? 0 : hits / wanted.length;
}
const about = (title) => /\b(vex|v5|v5rc|vrc|robot\w*|override)\b/i.test(title);
const other = (title) => /\b((?:vex\s?)?iq|viqrc|viqc|vex\s?go|vex\s?123|vex\s?aim|level up|mix (?:&|and) match|ftc|frc|first tech|first robotics|vex\s?u|vurc|basketball|football|volleyball|wrestling|soccer|graduation|concert|church)\b/i.test(title);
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
export function readFeed(xml) {
  const plain = (text) => text.replace(/&(amp|lt|gt|quot|#39|apos);/g, (all, name) => ({amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'"})[name]);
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
export function startClock(video, matches, divisions = []) {
  const start = Date.parse(video.start || '') / 1000, end = Date.parse(video.end || '') / 1000 || null;
  if (!Number.isFinite(start)) return null;
  const title = String(video.title || '').toLowerCase(), named = divisions.filter((division) => new RegExp('\\b' + String(division.name || '').toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(title) || new RegExp('\\bdiv(?:ision)?\\.?\\s*' + division.id + '\\b').test(title));
  if (divisions.length > 1 && named.length !== 1) return null;
  const divs = named.length === 1 && divisions.length > 1 ? [named[0].id] : [], inside = matches.filter((match) => { const began = Date.parse(match.started || '') / 1000; return began > start && began < (end || Infinity) && (!divs.length || divs.includes(match.division?.id)); });
  return {clock: [Math.round(start - BEHIND), Math.round(start), end && Math.round(end)], ...(divs.length && {divs}), placed: inside.length, official: true};
}

// With a YouTube Data API key (free, YOUTUBE_API_KEY) channel names can be looked up and a channel's
// last 50 videos read instead of 15. Without one, only channels whose id is known are read.
export function youtubeApi(key, ask = fetch) {
  const get = async (path, params) => { const answer = await ask('https://www.googleapis.com/youtube/v3/' + path + '?' + new URLSearchParams({...params, key}), {signal: AbortSignal.timeout(20000)}).catch(() => null); return answer?.ok ? answer.json() : null; };
  return {
    channel: async (page) => { const name = /^\/(?:user\/|c\/)?@?([^/]+)$/.exec(page)?.[1]; if (!name) return ''; const found = await get('channels', {part: 'id', ...(page.startsWith('/user/') ? {forUsername: name} : {forHandle: '@' + name})}); return found?.items?.[0]?.id || ''; },
    // When each stream really began and ended, 50 videos to a question.
    times: async (ids) => { const out = {}; for (let at = 0; at < ids.length; at += 50) { const found = await get('videos', {part: 'liveStreamingDetails,status,snippet', id: ids.slice(at, at + 50).join(',')}); for (const item of found?.items || []) out[item.id] = {start: item.liveStreamingDetails?.actualStartTime, end: item.liveStreamingDetails?.actualEndTime, live: item.snippet?.liveBroadcastContent === 'live', plays: item.status?.embeddable !== false, title: item.snippet?.title, by: item.snippet?.channelTitle, channel: item.snippet?.channelId}; } return out; },
    // A search costs a hundredth of the day's free allowance, so callers count them. null: refused.
    search: async (words, after, before, live) => { const found = await get('search', {part: 'snippet', type: 'video', eventType: live ? 'live' : 'completed', maxResults: '15', q: words, ...(!live && {publishedAfter: new Date(after).toISOString(), publishedBefore: new Date(before).toISOString()})}); return found && (found.items || []).map((item) => ({id: item.id?.videoId, title: item.snippet?.title || '', published: item.snippet?.publishedAt, channel: item.snippet?.channelId})).filter((video) => VIDEO.test(video.id || '')); },
    videos: async (channel) => { const found = await get('playlistItems', {part: 'snippet,contentDetails', playlistId: 'UU' + channel.slice(2), maxResults: '50'}); return found && (found.items || []).map((item) => ({id: item.snippet?.resourceId?.videoId, title: item.snippet?.title || '', published: item.contentDetails?.videoPublishedAt || item.snippet?.publishedAt})).filter((video) => VIDEO.test(video.id || '')); },
  };
}

// The key from the environment, or on a developer's PC from the settings file that stays off GitHub
// (assets/config/solar.local.json, "youtubeApiKey"), looked for here and in the folders above.
async function youtubeKey() {
  if (process.env.YOUTUBE_API_KEY) return process.env.YOUTUBE_API_KEY;
  for (let folder = dirname(fileURLToPath(import.meta.url)); folder !== dirname(folder); folder = dirname(folder)) {
    const settings = await readFile(join(folder, 'assets/config/solar.local.json'), 'utf8').then(JSON.parse).catch(() => null);
    if (typeof settings?.youtubeApiKey === 'string' && settings.youtubeApiKey.trim()) return settings.youtubeApiKey.trim();
  }
  return '';
}

async function main() {
  const [season, file, ...rest] = process.argv.slice(2);
  if (!/^\d+$/.test(season || '') || !file) throw new Error('Usage: node scripts/find-streams.mjs <season id> <file> [--channels file.json]');
  const get = async (path) => { const answer = await fetch(SITE + path, {signal: AbortSignal.timeout(40000)}); if (!answer.ok) throw new Error(path + ': ' + answer.status); return answer.json(); };
  const saved = await readFile(file, 'utf8').then(JSON.parse, () => ({}));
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
  // Events nobody posted a link for: a few searches a run, the ones on now first, then the biggest.
  const searched = {...saved.searched}, today = Math.floor(Date.now() / DAY);
  if (official) {
    const on = (event) => Date.parse(event.start) < Date.now() + DAY / 4 && Date.parse(event.end || event.start) + DAY > Date.now(), big = (event) => /signature/i.test(event.name) ? 1 : 0;
    const due = [...events.values()].filter((event) => eventWords(event.name).length && Date.parse(event.start) < Date.now() && !/^cancel/i.test(event.name) && !(found.get(event.sku)?.size) && (on(event) ? searched[event.sku] !== today : today - (searched[event.sku] || 0) > 21))
      .sort((a, b) => on(b) - on(a) || big(b) - big(a) || Date.parse(b.start) - Date.parse(a.start)).slice(0, Number(process.env.YOUTUBE_SEARCHES) || 7);
    for (const event of due) {
      const list = await official.search(eventWords(event.name).slice(0, 7).join(' ') + ' vex', Date.parse(event.start) - 2 * DAY, Date.parse(event.end || event.start) + 5 * DAY, on(event));
      if (!list) break;
      searched[event.sku] = today;
      for (const video of list) if (titleFit(video.title, event.name) >= .6 && belongs(video, event)) { add(event.sku, {id: video.id, title: video.title, at: video.published, from: 'search'}); follow(video.channel); }
    }
  }
  let feeds = 0, refused = 0;
  const near = [...events.values()].filter((event) => Date.parse(event.start) < Date.now() + 21 * DAY);
  for (const [channel, skus] of channels) {
    // Refused twice in a row means YouTube wants a pause; what is already known stays.
    if (refused > 2) break;
    let list = await official?.videos(channel);
    if (!list) {
      const answer = await fetch('https://www.youtube.com/feeds/videos.xml?channel_id=' + channel, {signal: AbortSignal.timeout(20000)}).catch(() => null);
      await wait(700);
      if (!answer?.ok) { if (answer?.status !== 404) refused++; continue; }
      list = readFeed(await answer.text());
    }
    refused = 0; feeds++;
    for (const video of list) {
      const fits = near.map((event) => ({event, posted: skus.has(event.sku), fit: titleFit(video.title, event.name)})).filter(({event, posted: linked}) => belongs(video, event, linked));
      if (!fits.length) continue;
      const best = Math.max(...fits.map(({fit}) => fit)), mine = fits.filter(({fit}) => fit === best);
      // A title that fits several events by name says nothing about which.
      if (mine.length > 1 && mine.filter(({posted: linked}) => linked).length !== 1) continue;
      const {event} = mine.find(({posted: linked}) => linked) || mine[0];
      if (!found.get(event.sku)?.has(video.id)) add(event.sku, {id: video.id, from: 'channel', ...(skus.has(event.sku) && {linked: true})});
      add(event.sku, {id: video.id, title: video.title, at: video.published});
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
  const started = [...found].filter(([sku]) => Date.parse(events.get(sku).start) < Date.now()), ids = [...new Set(started.flatMap(([, list]) => [...list.values()].filter((video) => video.id && !video.read && !video.gone && (!video.official || !video.clock?.[2])).map((video) => video.id)))];
  const times = official ? await official.times(ids) : {};
  let worked = 0;
  for (const [sku, list] of started) {
    const event = events.get(sku), videos = [...list.values()].filter((video) => (video.id || video.vimeo) && !video.gone), fresh = Date.parse(event.end || event.start) + 4 * DAY > Date.now();
    const wanted = videos.some((video) => (times[video.id]?.start && !video.read && !video.official) || (!video.clock && !(video.vimeo && video.placed) && video.tried !== today) || video.matches > (video.placed || 0));
    if (!videos.length || !(wanted || fresh) || worked >= (Number(process.env.STREAM_EVENTS) || 60)) continue;
    worked++;
    const data = await get('event?sku=' + sku).catch(() => null), matches = (data?.matches || []).filter((match) => match.started);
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
    for (const video of videos) { const time = times[video.id], mine = list.get(video.id); if (!mine || mine.read || !time) continue; if (time.title) Object.assign(mine, {title: time.title, by: time.by}); mine.plays = time.plays; const clock = startClock({...time, title: time.title || mine.title}, matches, divisions); if (clock?.placed) { delete mine.divs; Object.assign(mine, clock); } }
    await wait(200);
  }
  // One link on three or more events is an old one copied from form to form.
  const uses = new Map();
  for (const list of found.values()) for (const video of list.values()) if (video.id) uses.set(video.id, (uses.get(video.id) || 0) + 1);
  const out = {season: Number(season), generated: new Date().toISOString(), ...(Object.keys(searched).length && {searched}), pages, channels: [...channels.keys()].sort(), events: {}};
  for (const [sku, list] of [...found].sort(([a], [b]) => a.localeCompare(b))) {
    const event = events.get(sku), keep = [...list.values()].filter((video) => video.matches || video.placed > 9 || video.from === 'fans' || !(event && wrongVideo(video.title || '', event.name, event.start)) && !(uses.get(video.id) > 2)).map(({gone, ...video}) => gone ? {...video, gone} : video).sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0) || String(a.title || '').localeCompare(String(b.title || ''), 'en', {numeric: true}));
    if (event && keep.length) out.events[sku] = keep;
  }
  await mkdir(dirname(file), {recursive: true});
  await writeFile(file, JSON.stringify(out) + '\n');
  const usable = Object.entries(out.events).filter(([, list]) => list.some((video) => !video.gone)), past = [...events.values()].filter((event) => Date.parse(event.end || event.start) < Date.now());
  console.log(JSON.stringify({events: usable.length, pastWithVideo: past.filter((event) => usable.some(([sku]) => sku === event.sku)).length, past: past.length, videos: usable.flatMap(([, list]) => list).length, feeds, channels: channels.size, asked, matches: usable.flatMap(([, list]) => list).reduce((sum, video) => sum + (video.placed || video.matches || 0), 0), eventsWithMatches: usable.filter(([, list]) => list.some((video) => video.placed || video.matches)).length, worked, officialKey: Boolean(official), pagesWithoutId: [...unknown]}));
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
