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
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {dirname} from 'node:path';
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

// With a YouTube Data API key (free, YOUTUBE_API_KEY) channel names can be looked up and a channel's
// last 50 videos read instead of 15. Without one, only channels whose id is known are read.
export function youtubeApi(key, ask = fetch) {
  const get = async (path, params) => { const answer = await ask('https://www.googleapis.com/youtube/v3/' + path + '?' + new URLSearchParams({...params, key}), {signal: AbortSignal.timeout(20000)}).catch(() => null); return answer?.ok ? answer.json() : null; };
  return {
    channel: async (page) => { const name = /^\/(?:user\/|c\/)?@?([^/]+)$/.exec(page)?.[1]; if (!name) return ''; const found = await get('channels', {part: 'id', ...(page.startsWith('/user/') ? {forUsername: name} : {forHandle: '@' + name})}); return found?.items?.[0]?.id || ''; },
    videos: async (channel) => { const found = await get('playlistItems', {part: 'snippet,contentDetails', playlistId: 'UU' + channel.slice(2), maxResults: '50'}); return found && (found.items || []).map((item) => ({id: item.snippet?.resourceId?.videoId, title: item.snippet?.title || '', published: item.contentDetails?.videoPublishedAt || item.snippet?.publishedAt})).filter((video) => VIDEO.test(video.id || '')); },
  };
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
  const official = process.env.YOUTUBE_API_KEY ? youtubeApi(process.env.YOUTUBE_API_KEY) : null;
  if (official) for (const page of [...unknown]) {
    const channel = await official.channel(page);
    if (!CHANNEL.test(channel)) continue;
    pages[page] = channel; unknown.delete(page);
    for (const [sku, links] of Object.entries(posted)) if (links.some((link) => readLink(link)?.page === page)) follow(channel, sku);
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
  // One link on three or more events is an old one copied from form to form.
  const uses = new Map();
  for (const list of found.values()) for (const video of list.values()) if (video.id) uses.set(video.id, (uses.get(video.id) || 0) + 1);
  const out = {season: Number(season), generated: new Date().toISOString(), pages, channels: [...channels.keys()].sort(), events: {}};
  for (const [sku, list] of [...found].sort(([a], [b]) => a.localeCompare(b))) {
    const event = events.get(sku), keep = [...list.values()].filter((video) => video.matches || video.from === 'fans' || !(event && wrongVideo(video.title || '', event.name, event.start)) && !(uses.get(video.id) > 2)).map(({gone, ...video}) => gone ? {...video, gone} : video).sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0) || String(a.title || '').localeCompare(String(b.title || ''), 'en', {numeric: true}));
    if (event && keep.length) out.events[sku] = keep;
  }
  await mkdir(dirname(file), {recursive: true});
  await writeFile(file, JSON.stringify(out) + '\n');
  const usable = Object.entries(out.events).filter(([, list]) => list.some((video) => !video.gone)), past = [...events.values()].filter((event) => Date.parse(event.end || event.start) < Date.now());
  console.log(JSON.stringify({events: usable.length, pastWithVideo: past.filter((event) => usable.some(([sku]) => sku === event.sku)).length, past: past.length, videos: usable.flatMap(([, list]) => list).length, feeds, channels: channels.size, asked, pagesWithoutId: [...unknown]}));
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
