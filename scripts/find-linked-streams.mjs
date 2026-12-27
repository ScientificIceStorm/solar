// Where each FTC or RECF match is in its event's livestream.
//
//   YOUTUBE_API_KEY=… node scripts/find-linked-streams.mjs <folder with Solar's data> <season id> <file to update>
//
// Events post links to their streams and the results say when each match began; YouTube says when each stream
// began. Together that places every match. A video or channel counts when the event links to it, when a
// channel known to film in that region names the event in a title, or when a search finds a stream that is
// named after the event and ran while its matches were played. Videos are only linked to, never downloaded.
import {mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {eventWords, hole, holds, nearEvents, otherChannels, readLink, savedStreams, startClock, strayStream, youtubeApi, youtubeKey} from './find-streams.mjs';

const DAY = 864e5;
export const homeOf = (season) => Number(season) >= 9e5 ? ['recf', String(season)] : ['ftc', String(season)];
const load = async (file) => { try { return JSON.parse(await readFile(file, 'utf8')); } catch { return null; } };

// How much of an event's name a title repeats, 0 to 1, words every event has left out.
const EVERY = new Set(['ftc', 'first', 'tech', 'biobuzz', 'recf', 'achieve', 'pinnacle', 'engage', 'state', 'regional', 'super', 'at', 'ii', 'iii']);
export function nameFit(title, name) {
  const wanted = eventWords(name).filter((word) => !EVERY.has(word) && !/^\d$/.test(word)), said = new Set(eventWords(title));
  return wanted.length ? wanted.filter((word) => said.has(word)).length / wanted.length : 0;
}
const numeral = (text) => ({i: 1, ii: 2, iii: 3, iv: 4})[/\b(i{1,3}|iv)\s*$/i.exec(text.trim())?.[1]?.toLowerCase()] || Number(/(?:#|\bno\.?\s*|\s)(\d)\s*$/.exec(text.trim())?.[1]) || 0;
const about = (title) => /\b(ftc|first tech|robot\w*|biobuzz|qualifier|league|scrimmage|recf|pinnacle|engage|achieve|championship)\b/i.test(title) && !(/\b(fll|frc|first lego|vex iq|viqrc|explore)\b/i.test(title) && !/\bftc\b/i.test(title));
// Which event a channel's video shows. [events]: the ones played while it ran, as {page, own, holds}; [together]:
// whether the channel ran another stream at the same time. Null when the title does not settle it.
export function shownEvent(title, events, together = false) {
  if (!about(title)) return null;
  const rows = events.map((entry) => ({...entry, fit: nameFit(title, entry.page.event.name) - (numeral(title) && numeral(entry.page.event.name) && numeral(title) !== numeral(entry.page.event.name) ? 1 : 0)})).sort((a, b) => b.fit - a.fit), [best, next] = rows;
  if (!best || !best.holds || next && next.fit >= best.fit) return null;
  return best.fit >= .5 || best.own && best.fit >= 0 && !together && !next ? best.page : null;
}

// What people call these streams, and titles that belong to another league or an older season.
const WORDS = {ftc: ['ftc qualifier', 'ftc league meet', 'first tech challenge biobuzz'], recf: ['recf robotics', 'recf achieve robotics', 'recf pinnacle robotics']};
const OLDER = /\b(decode|into the deep|centerstage|power ?play|freight frenzy|ultimate goal|skystone|push back|high stakes|over under)\b/i, FOREIGN = {ftc: /\b(override|vex|v5rc|vrc|viqrc|recf|frc|fll|lego)\b/i, recf: /\b(biobuzz|override|vex|v5rc|vrc|viqrc|ftc|first tech|frc|fll|lego)\b/i};
export const foreign = (kind) => (title, name, start) => {
  const date = new Date(start), year = date.getUTCMonth() < 7 ? date.getUTCFullYear() - 1 : date.getUTCFullYear(), said = title.match(/\b20[12]\d\b/g) || [];
  return !about(title) && !/\b(ftc|recf|robot\w*)\b/i.test(title) || FOREIGN[kind].test(title) && !new RegExp('\\b' + kind + '\\b', 'i').test(title) || OLDER.test(title) || said.length > 0 && !said.some((one) => Number(one) >= year) ||
    Boolean(numeral(title) && numeral(name) && numeral(title) !== numeral(name));
};
// The one event a stream found by searching shows: named after it, its town or its venue, and running while
// its matches were played. Null when a second event fits nearly as well.
export function searchedEvent(video, events, homes, kind) {
  const pages = new Map(events.map((page) => [page.event, page])), list = events.list ||= [...pages.keys()];
  const fits = nearEvents(video, list, homes, foreign(kind)).slice(0, 6).filter(({event}) => holds(video, pages.get(event).divisions.flatMap((division) => division.matches).filter((match) => match.completed)));
  return !fits.length || fits[1] && fits[1].score > fits[0].score * .7 ? null : pages.get(fits[0].event);
}

// The videos of one event: [links] it posted itself, [known] id → what YouTube says, [filmed] videos of channels.
export function eventVideos(page, posted, filmed, known) {
  const matches = page.divisions.flatMap((division) => division.matches).filter((match) => match.completed && match.started), out = [];
  const divisions = page.divisions.length > 1 ? page.divisions.map(({id, name}) => ({id, name})) : [];
  for (const id of new Set([...posted, ...filmed])) {
    const video = known[id];
    if (!video?.start || strayStream(video, page.event, 0)) continue;
    const clock = startClock(video, matches, divisions);
    if (!clock) { if (posted.includes(id)) out.push({id, title: video.title, by: video.by, at: video.start, from: 'event', plays: video.plays, channel: video.channel}); continue; }
    if (!clock.placed && !video.live && !posted.includes(id)) continue;
    out.push({id, title: video.title, by: video.by, at: video.start, from: posted.includes(id) ? 'event' : 'channel', plays: video.plays, channel: video.channel, ...hole(video), ...clock});
  }
  // Two cameras on the same matches: only the longer one counts them.
  for (const video of out) if (out.some((other) => other !== video && other.placed && video.placed && !video.divs && !other.divs && other.clock[1] <= video.clock[1] + 120 && (other.clock[2] || Infinity) >= (video.clock[2] || Infinity) - 120 && (other.placed > video.placed || other.placed === video.placed && other.id < video.id))) video.placed = 0;
  return out.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

async function main() {
  const [folder, season, file] = process.argv.slice(2);
  if (!file) throw new Error('Usage: node scripts/find-linked-streams.mjs <data folder> <season id> <file>');
  // What a run elsewhere found goes in even when this one cannot ask YouTube anything.
  const base = await savedStreams(file, season);
  if (base.events) { await mkdir(dirname(file), {recursive: true}); await writeFile(file, JSON.stringify(base) + '\n'); }
  const key = await youtubeKey();
  if (!key) { console.log('No YouTube key: nothing to do.'); return; }
  const youtube = youtubeApi(key), saved = base, kind = homeOf(season)[0], home = join(folder, ...homeOf(season)), now = Date.now(), pages = {...saved.pages};
  // A run costs about 150 of the 10,000 questions a day the key may ask, most of which the VEX search needs.
  if (now - Date.parse(saved.generated || 0) < 5 * 36e5 && !process.env.STREAM_ALL) { console.log('Looked less than five hours ago.'); return; }
  const events = [];
  for (const name of await readdir(home).catch(() => [])) {
    const page = /^[A-Z]{3}\d{4}[A-Z0-9_-]+\.json$/.test(name) ? await load(join(home, name)) : null;
    if (page?.event && Date.parse(page.event.start) < now + DAY && page.divisions.some((division) => division.matches.length)) events.push(page);
  }
  const posted = new Map(), follows = new Map(), channels = new Map(), unknown = new Set();
  const follow = (channel, page, own) => { if (!channel) return; if (own) follows.set(page.event.sku, [...follows.get(page.event.sku) || [], channel]); const regions = channels.get(channel) || new Set(); if (page.event.location?.region) regions.add(page.event.location.region); channels.set(channel, regions); };
  for (const page of events) {
    const read = (page.webcasts || []).map(readLink).filter(Boolean);
    posted.set(page.event.sku, read.filter((link) => link.video).map((link) => link.video));
    for (const link of read) if (link.channel) follow(link.channel, page, true); else if (link.page) { if (pages[link.page]) follow(pages[link.page], page, true); else if (pages[link.page] === undefined) unknown.add(link.page); }
  }
  for (const link of unknown) {
    pages[link] = await youtube.channel(link) || '';
    for (const page of events) if (pages[link] && (page.webcasts || []).some((address) => readLink(address)?.page === link)) follow(pages[link], page, true);
  }
  const known = await youtube.times([...new Set([...posted.values()].flat())]);
  if (!Object.keys(known).length && [...posted.values()].flat().length) { console.log('YouTube did not answer. Nothing changed.'); return; }
  // Who filmed an event films its other days, and often its neighbours.
  for (const page of events) for (const id of posted.get(page.event.sku)) if (known[id]?.channel && !strayStream(known[id], page.event)) follow(known[id].channel, page, true);
  for (const channel of saved.channels || []) if (!channels.has(channel)) channels.set(channel, new Set());
  // Everybody's streams of this league, a week at a time: the last two weeks once a day, older ones once.
  const swept = {...saved.swept}, today = Math.floor(now / DAY), loose = new Set();
  let searches = Number(process.env.YOUTUBE_SEARCHES) || 3;
  const first = Math.min(...events.map((page) => Date.parse(page.event.start)).filter(Number.isFinite)), jobs = [];
  for (let week = Math.floor(today / 7), back = 0; week * 7 * DAY > first - 7 * DAY; week--, back++) {
    if (!events.some((page) => Math.floor(Date.parse(page.event.start) / DAY / 7) === week)) continue;
    WORDS[kind].forEach((words, at) => { const key = week + '.' + at; if (back < 2 ? swept[key] !== today : !swept[key]) jobs.push({words, key, after: week * 7 * DAY, before: Math.min(now, (week + 1) * 7 * DAY)}); });
  }
  for (const job of jobs) {
    let next, page = 0;
    do {
      if (searches-- <= 0) break;
      const answer = await youtube.search(job.words, {...job, next});
      if (!answer) { searches = 0; break; }
      for (const video of answer.videos) loose.add(video.id);
      next = answer.next; page++;
      if (!next || page === 2) swept[job.key] = today;
    } while (next && page < 2);
    if (searches <= 0) break;
  }
  Object.assign(known, await youtube.times([...loose].filter((id) => !known[id])));
  const uploads = new Map();
  const reading = [...new Set([...channels.keys(), ...await otherChannels(file, season)])];
  await Promise.all(Array.from({length: 4}, async () => { for (let channel = reading.shift(); channel; channel = reading.shift()) uploads.set(channel, await youtube.videos(channel, first - 7 * DAY) || []); }));
  Object.assign(known, await youtube.times([...new Set([...uploads.values()].flat().map((video) => video.id))].filter((id) => !known[id])));
  const out = {season: Number(season), generated: new Date().toISOString(), swept, pages, channels: [], filming: {}, events: {}};
  // Each channel's streams go to the one event they show; a video some event posted itself stays with it.
  const linked = new Set([...posted.values()].flat()), shown = new Map(), span = (video) => [Date.parse(video.start), Date.parse(video.end || '') || now];
  for (const [channel, videos] of uploads) for (const {id} of videos) {
    const video = known[id];
    if (!video?.start || linked.has(id)) continue;
    const [from, to] = span(video), near = events.filter((page) => { const at = Date.parse(page.event.start); return from > at - DAY && from < Date.parse(page.event.end || page.event.start) + 2 * DAY; })
      .map((page) => ({page, own: (follows.get(page.event.sku) || []).includes(channel), region: channels.get(channel)?.has(page.event.location?.region)})).filter(({own, region}) => own || region)
      .map((entry) => ({...entry, holds: holds(video, entry.page.divisions.flatMap((division) => division.matches))}));
    const together = videos.some((other) => { if (other.id === id || !known[other.id]?.start) return false; const [start, end] = span(known[other.id]); return Math.min(end, to) - Math.max(start, from) > 18e5; });
    const page = shownEvent(video.title || '', near, together);
    if (page) shown.set(page.event.sku, [...shown.get(page.event.sku) || [], id]);
  }
  // What is left over: found by searching, or on a channel that did not name the event its usual way.
  const taken = new Set([...linked, ...[...shown.values()].flat()]), homes = new Map(), names = new Map(Object.values(known).filter((video) => video.channel).map((video) => [video.channel, video.by])), searched = new Set();
  for (const [channel, regions] of channels) if (regions.size && names.get(channel)) homes.set(names.get(channel), regions);
  for (const id of new Set([...loose, ...[...uploads.values()].flat().map((video) => video.id)])) {
    const page = !taken.has(id) && known[id]?.start ? searchedEvent(known[id], events, homes, kind) : null;
    if (!page) continue;
    searched.add(id); shown.set(page.event.sku, [...shown.get(page.event.sku) || [], id]); follow(known[id].channel, page, false);
  }
  out.channels = [...channels.keys()].sort();
  for (const page of events) {
    const {sku, start, end} = page.event, own = follows.get(sku) || [], filmed = shown.get(sku) || [];
    // What was found before stays when YouTube forgot to mention it this time.
    const found = eventVideos(page, posted.get(sku), filmed, known), before = (saved.events?.[sku] || []).filter((video) => video.id && (!known[video.id] || video.searched && !taken.has(video.id)) && !found.some(({id}) => id === video.id));
    for (const video of found) if (searched.has(video.id)) video.searched = true;
    if (found.length + before.length) out.events[sku] = [...found, ...before];
    if (own.length && Date.parse(end || start) + DAY > now) out.filming[sku] = [...new Set(own)].slice(0, 6);
  }
  await mkdir(dirname(file), {recursive: true});
  await writeFile(file, JSON.stringify(out) + '\n');
  const lists = Object.values(out.events);
  console.log(JSON.stringify({season: Number(season), events: lists.length, played: events.length, videos: lists.flat().length, matches: lists.flat().reduce((sum, video) => sum + (video.placed || 0), 0), playHere: lists.flat().filter((video) => video.plays).length, channels: channels.size}));
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
