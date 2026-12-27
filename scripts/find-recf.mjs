// Reads the RECF's public event pages into the files Solar uses for its RECF seasons.
//
//   node scripts/find-recf.mjs <folder with Solar's data> [--pages 150]
//
// The RECF has no public data feed yet (its staff say one is coming), so this reads the two kinds of
// page that recfevents.org/robots.txt opens to programs: the event list and each event's own page. One
// page every two seconds, a fixed number per run, and it stops at the first sign that the site is busy.
// Events that are on now come first, then new results, then the rest, oldest reading first. An event
// whose results are final is only looked at again now and then.
//
// Contact details on the pages (names, emails, phone numbers of organizers) are left out.
import {mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const SITE = 'https://recfevents.org', AGENT = 'SolarScout/1.0 (+https://skyloft.tech)';
const HOUR = 36e5, DAY = 864e5, PAUSE = 2000;
// Solar keeps each competition as a season of its own. VEX numbers its seasons from 1, far below these.
export const PROGRAMS = [
  {type: 2, season: 902026, prefix: 'Achieve_', name: 'RECF Achieve 2026-2027: Pinnacle', program: 'RECF Achieve'},
];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const NAMED = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', bull: '•', hellip: '…', middot: '·', copy: '©', reg: '®', trade: '™', eacute: 'é'};
export const decode = (text) => text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, number, name) => {
  const code = hex ? parseInt(hex, 16) : Number(number);
  return name ? NAMED[name] ?? all : code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
});
export const plain = (html) => decode(html.replace(/<(script|style)\b.*?<\/\1>/gis, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const lines = (html) => decode(html.replace(/<(script|style)\b.*?<\/\1>/gis, '').replace(/\s+/g, ' ').replace(/<li\b[^>]*>/gi, '\n• ').replace(/<(?:br|\/p|\/div|\/h\d|\/tr|\/ul|\/ol)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, ''))
  .split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).filter((line) => line && line !== '•').join('\n');
const number = (text) => { const value = Number(String(text ?? '').replace(/,/g, '').trim() || NaN); return Number.isFinite(value) ? value : null; };

// Every table in a piece of the page: its heads, and its rows as pieces of html.
function tables(html) {
  return [...html.matchAll(/<table\b.*?<\/table>/gis)].map(([table]) => ({
    heads: [...table.matchAll(/<th\b[^>]*>(.*?)<\/th>/gis)].map((cell) => plain(cell[1])),
    rows: [...table.matchAll(/<tr\b[^>]*>(.*?)<\/tr>/gis)].map((row) => [...row[1].matchAll(/<td\b[^>]*>(.*?)<\/td>/gis)].map((cell) => cell[1])).filter((row) => row.length),
  }));
}
// The part of the page between an element with this id and the next element of its kind.
function part(html, id, next) {
  const at = html.indexOf('id="' + id + '"');
  if (at < 0) return '';
  const from = html.indexOf('>', at) + 1, end = html.slice(from).search(next);
  return html.slice(from, end < 0 ? undefined : from + end);
}
const SECTION = /<div[^>]*\bclass="[^"]*\bevent-section\b/i, PANE = /<div[^>]*\bclass="tab-pane\b|<div[^>]*\bclass="[^"]*\bevent-section\b/i;

// A number for a team, since the RECF shows none: the same team always gets the same one.
export function teamId(code) {
  const [, digits, letters] = /^(\d{1,6})([A-Z]{0,2})$/.exec(code) || [];
  if (!digits) return 0;
  // 07935A and 7935A are two teams.
  const zeros = digits.length - String(Number(digits)).length;
  return 10_000_000 + (Number(digits) + zeros * 1e6) * 703 + [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0);
}
export function teamCode(text) {
  return /^\s*(?:[A-Za-z]+_)?(\d{1,6}[A-Z]{0,2})\b/i.exec(text)?.[1].toUpperCase() || '';
}
const teamRef = (code) => ({id: teamId(code), number: code, name: code});

const ZONES = {E: 'America/New_York', C: 'America/Chicago', M: 'America/Denver', P: 'America/Los_Angeles', AK: 'America/Anchorage', H: 'Pacific/Honolulu', A: 'America/Halifax'};
// Minutes from UTC at a place on a day. [zone] is what the event page prints: "EST", "PDT", "UTC+8".
export function zoneOffset(zone, day) {
  const fixed = /^(?:UTC|GMT)\s*(?:([+−-])\s*(\d{1,2})(?::?(\d{2}))?)?$/i.exec(zone || '');
  if (fixed) return (fixed[1] && fixed[1] !== '+' ? -1 : 1) * (Number(fixed[2] || 0) * 60 + Number(fixed[3] || 0));
  const area = ZONES[/^(AK|[ECMPHA])[SD]?T$/i.exec(zone || '')?.[1]?.toUpperCase()];
  if (!area) return null;
  const said = new Intl.DateTimeFormat('en-US', {timeZone: area, timeZoneName: 'longOffset'}).formatToParts(new Date(day + 'T17:00:00Z')).find((piece) => piece.type === 'timeZoneName').value;
  return zoneOffset(said, day);
}
const WEEK = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
// "Sat 9:15 am" at an event. A league meets on many Saturdays: the last one that has begun is meant,
// so a time that was read before is kept by the caller.
export function matchTime(text, event, now) {
  const [, day, hour, minute, half] = /^(?:([a-z]{3})[a-z]*,?\s+)?(\d{1,2}):(\d{2})\s*([ap])\.?m/i.exec(text) || [];
  if (!hour || !event.startDate) return null;
  const first = Date.parse(event.startDate + 'T00:00:00Z'), last = Date.parse((event.endDate || event.startDate) + 'T00:00:00Z');
  const fits = [];
  for (let at = first; at <= last && fits.length < 400; at += DAY) if (!day || WEEK[new Date(at).getUTCDay()] === day.toLowerCase()) fits.push(at);
  if (!fits.length) return null;
  const chosen = fits.findLast((at) => at <= now + 14 * HOUR) ?? fits[0], date = new Date(chosen).toISOString().slice(0, 10);
  const offset = zoneOffset(event.zone, date) ?? Math.round((event.longitude ?? -75) / 15) * 60;
  return new Date(chosen + ((Number(hour) % 12 + (half.toLowerCase() === 'p' ? 12 : 0)) * 60 + Number(minute) - offset) * 6e4).toISOString();
}

const ROUNDS = {P: [1, 'practice', 'Practice'], Q: [2, 'qualification', 'Qualifier'], QF: [3, 'quarterfinals', 'QF'], SF: [4, 'semifinals', 'SF'], F: [5, 'finals', 'Final'], R16: [6, 'round16', 'R16'], R32: [7, 'round32', 'R32']};
// "Q12" or "QF 2-3": the second time the third pairing of the quarterfinals plays, after a tie. Solar, as
// VEX does, says the pairing first.
export function matchRound(text) {
  const [, kind, first, second] = /^(R32|R16|QF|SF|F|Q|P)\s*#?(\d+)(?:-(\d+))?$/i.exec(text.trim()) || [];
  const round = ROUNDS[kind?.toUpperCase()];
  if (!round) return null;
  if (round[0] <= 2) return {roundCode: round[0], round: round[1], instance: 1, matchNumber: Number(first), name: round[2] + ' #' + first};
  const [instance, matchNumber] = second ? [Number(second), Number(first)] : [Number(first), 1];
  return {roundCode: round[0], round: round[1], instance, matchNumber, name: round[2] + ' #' + instance + '-' + matchNumber};
}

// The events of one page of the list, and how many pages there are.
export function readList(html) {
  const cards = html.split(/<div class="col event-card"/).slice(1).map((card) => {
    const link = /<a[^>]*\bstretched-link\b[^>]*href="\/Events\/Details\/(\d+)"[^>]*>(.*?)<\/a>/is.exec(card);
    return link && {id: Number(link[1]), name: plain(link[2]), code: /\b[A-Z]{3}\d{6,10}\b/.exec(plain(/class="ec-code[^>]*>(.*?)<\/p>/is.exec(card)?.[1] || ''))?.[0] || '', ended: />\s*Ended\s*</.test(card)};
  }).filter((card) => card?.code);
  return {events: cards, pages: Number(/Page\s+\d+\s+of\s+(\d+)/i.exec(plain(html))?.[1]) || 1};
}

const sensitive = (text) => text.replace(/[^\s<>()|;,:]+@[^\s<>()|;,]+\.[a-z]{2,}/gi, '').replace(/(?:\+?1[\s.-]*)?\(?\b\d{3}\)?[\s.-]+\d{3}[\s.-]+\d{4}\b/g, '');
const facts = (html) => Object.fromEntries([...html.matchAll(/<li\b[^>]*list-group-item[^>]*>\s*<span[^>]*text-muted[^>]*>(.*?)<\/span>(.*?)<\/li>/gis)].map((row) => [plain(row[1]), plain(row[2])]));

// Everything Solar shows about an event, from its page. [known]: what was read last time.
const lineUp = (match) => match.alliances.map((side) => side.teams.map((team) => team.number).join()).join('|');
// A league's page shows its latest night only, and starts at Q1 again each time. Solar keeps the nights
// it has seen. [EARLIER] and up are the numbers of matches from nights before.
const EARLIER = 1e12;
function earlierNights(before, matches) {
  if (!before || !matches.length) return [];
  const shown = new Map(matches.map((match) => [match.id, lineUp(match)]));
  const kept = before.matches.filter((match) => match.id >= EARLIER), latest = before.matches.filter((match) => match.id < EARLIER && match.completed);
  // The same night again, perhaps with a team corrected.
  if (latest.filter((match) => shown.get(match.id) === lineUp(match)).length * 2 >= latest.length) return kept;
  const night = Math.floor(Math.max(...latest.map((match) => Date.parse(match.scheduled) || 0)) / DAY) - 20000;
  return night > 0 ? [...kept, ...latest.map((match) => ({...match, id: match.id + night * EARLIER}))] : kept;
}
// Some events post every match and leave the rankings at zero. Those are counted here, by points per
// match and then average score.
// Playoffs are often posted without a time. [after] is the time of the last match that has one: enough to
// put them in order, and never shown.
export function placeUntimed(matches, day) {
  const last = matches.reduce((latest, match) => match.scheduled > latest ? match.scheduled : latest, day + 'T12:00:00.000Z');
  return matches.map((match) => match.scheduled ? match : {...match, after: last});
}
export function countRankings(standings, matches) {
  const teams = new Map();
  for (const match of matches) if (match.roundCode === 2 && match.completed) for (const side of match.alliances) for (const {number} of side.teams) {
    const other = match.alliances.find((entry) => entry !== side).score, team = teams.get(number) || {wins: 0, losses: 0, ties: 0, scores: []};
    team[side.score > other ? 'wins' : side.score < other ? 'losses' : 'ties']++;
    team.scores.push(side.score);
    teams.set(number, team);
  }
  if (!teams.size || standings.some((row) => row.wins + row.losses + row.ties > 0)) return standings;
  const worth = (row) => row.wins + row.losses + row.ties ? (2 * row.wins + row.ties) / (row.wins + row.losses + row.ties) : -1;
  return standings.map((row) => {
    const {scores, ...record} = teams.get(row.team.number) || {scores: []}, total = scores.reduce((sum, score) => sum + score, 0);
    return scores.length ? {...row, ...record, highScore: Math.max(...scores), averagePoints: Math.round(10 * total / scores.length) / 10, totalPoints: total} : row;
  }).sort((a, b) => worth(b) - worth(a) || b.averagePoints - a.averagePoints).map((row, at) => ({...row, rank: at + 1}));
}

export function readEvent(html, {id, season, now = Date.now(), known} = {}) {
  let data;
  for (const [, body] of html.matchAll(/<script type="application\/ld(?:\+|&#x2B;)json">(.*?)<\/script>/gis)) {
    try { const found = JSON.parse(body); if (found['@type'] === 'Event') data = found; } catch { /* Another block may be whole. */ }
  }
  const sku = data?.identifier;
  if (!/^[A-Z]{3}\d{6,10}$/.test(sku || '') || !data.startDate) return null;
  const place = data.location || {}, address = place.address || {}, side = facts(part(html, 'details', SECTION));
  const zone = /\b(?:AK[SD]?T|[ECMPHA][SD]?T|(?:UTC|GMT)(?:\s*[+−-]\s*\d{1,2}(?::?\d{2})?)?)$/.exec(side.Dates || '')?.[0] || '';
  const when = {startDate: data.startDate.slice(0, 10), endDate: (data.endDate || data.startDate).slice(0, 10), zone, longitude: place.geo?.longitude};
  const cancelled = /Cancelled/i.test(data.eventStatus || '') && !/cancel/i.test(data.name);
  const brief = {id, sku: '', name: plain(data.name)};
  const results = part(html, 'results', SECTION);
  const status = plain(/data-results-status[^>]*>(.*?)<\/p>/is.exec(results)?.[1] || '');
  const labels = [...results.matchAll(/data-results-tab="d(\d+)"[^>]*>(.*?)<\/button>/gis)].map((tab) => ({id: Number(tab[1]), name: plain(tab[2]).replace(/^Default Division$/i, 'Default')}));

  const times = new Map((known?.divisions || []).flatMap((division) => division.matches.map((match) => [match.id, match])));
  const names = new Map();
  const league = /league/i.test(side['Event type'] || '');
  const divisions = labels.map((division, place) => {
    const matches = [], standings = [];
    for (const {heads, rows} of tables(part(results, 'results-pane-d' + division.id, PANE))) {
      const at = (head) => heads.findIndex((name) => name.toLowerCase() === head);
      if (at('match') === 0) {
        for (const row of rows) {
          const cell = (head) => plain(row[at(head)] ?? ''), round = matchRound(cell('match'));
          if (!round) continue;
          const sides = ['red', 'blue'].map((color) => cell(color).split('&').map(teamCode).filter(Boolean));
          if (!sides.every((side) => side.length)) continue;
          // A tie is posted as one number.
          const [, red, blue = red] = /^(\d+)(?:\s*[–-]\s*(\d+))?$/.exec(cell('score')) || [];
          // Days later, a match without a score is one that was never played.
          if (red === undefined && now > Date.parse(when.endDate) + 3 * DAY) continue;
          // Past every match number VEX uses, so the two never meet in what a browser saves.
          const key = 5e9 + id * 1e5 + place * 1e4 + round.roundCode * 1000 + (round.roundCode > 2 ? round.instance * 20 : 0) + round.matchNumber;
          const before = times.get(key), line = [sides[1], sides[0]].map((side) => side.join()).join('|');
          // A league's next night is often a week later to the minute, with other teams.
          const scheduled = before?.scheduled && (!league || lineUp(before) === line) && sameClock(before.scheduled, cell('time'), when, now) ? before.scheduled : matchTime(cell('time'), when, now);
          matches.push({id: key, event: brief, division: {id: division.id, name: division.name}, field: cell('field'), scheduled, started: red === undefined ? null : scheduled, ...round,
            alliances: [['blue', blue, sides[1]], ['red', red, sides[0]]].map(([color, score, teams]) => ({color, score: score === undefined ? -1 : Number(score), teams: teams.map(teamRef)})), completed: red !== undefined});
        }
      } else if (at('w-l-t') > 0) {
        for (const row of rows) {
          const cell = (head) => plain(row[at(head)] ?? ''), code = teamCode(cell('team')), record = /(\d+)-(\d+)-(\d+)/.exec(cell('w-l-t'));
          if (!code || !record) continue;
          names.set(code, cell('team').slice(code.length).trim());
          const [wins, losses, ties] = record.slice(1).map(Number), average = number(cell('average')) ?? 0;
          standings.push({id: id * 1000 + standings.length, team: teamRef(code), rank: Number(cell('rank')) || standings.length + 1, wins, losses, ties, wp: number(cell('rp')) ?? 0,
            highScore: number(cell('high')) ?? 0, averagePoints: average,
            // The average is rounded, which after ten matches no longer gives the exact total.
            totalPoints: wins + losses + ties < 10 ? Math.round(average * (wins + losses + ties)) : null});
        }
      }
    }
    const nights = league ? earlierNights(known?.divisions.find((entry) => entry.id === division.id), matches) : [];
    return {...division, matches: [...nights, ...placeUntimed(matches, when.endDate)], standings: countRankings(standings, matches)};
  });

  const skills = [];
  for (const {heads, rows} of tables(part(results, 'results-pane-solo', PANE))) {
    const at = (head) => heads.findIndex((name) => name.toLowerCase() === head);
    if (at('total') < 0) continue;
    for (const row of rows) {
      const cell = (head) => plain(row[at(head)] ?? ''), code = teamCode(cell('team')), rank = Number(cell('rank')) || 0;
      if (!code) continue;
      names.set(code, cell('team').slice(code.length).trim());
      for (const [type, head] of [['driver', 'driving'], ['programming', 'coding']]) skills.push({id: id * 10000 + skills.length, type, rank, score: number(cell(head)) ?? 0, attempts: null, team: teamRef(code), event: brief});
    }
  }

  const awards = [...part(results, 'results-pane-awards', PANE).matchAll(/<div class="fw-semibold">(.*?)<\/div>(.*?)<\/li>/gis)].map((award, order) => ({
    id: id * 1000 + order, order, title: plain(award[1]), event: brief,
    qualifications: [...new Set([...award[2].matchAll(/\bapp-chip\b[^>]*>(.*?)<\/span>/gis)].map((chip) => plain(chip[1])))],
    recipients: [...award[2].matchAll(/font-monospace[^>]*>(.*?)<\/span>/gis)].map((winner) => teamCode(plain(winner[1])) || plain(winner[1])).filter(Boolean),
  }));

  const roster = new Map();
  const place2 = {venue: '', address1: '', city: '', region: '', postcode: '', country: '', latitude: 0, longitude: 0};
  const join1 = (code, name, organization) => { if (code && !roster.get(code)?.organization) roster.set(code, {id: teamId(code), number: code, teamName: name || names.get(code) || '', organization: /^[a-z]+_\d+$/i.test(organization || '') ? '' : organization || '', robotName: '', location: place2, grade: '', registered: true}); };
  for (const [, code, row] of part(html, 'teams', SECTION).matchAll(/<tr data-app-grid-row="([^"]*)">(.*?)<\/tr>/gis)) {
    const cell = (label) => plain(new RegExp('<td[^>]*data-label="' + label + '"[^>]*>(.*?)</td>', 'is').exec(row)?.[1] || '');
    join1(teamCode(decode(code)), cell('Name'), cell('Organization'));
  }
  for (const {heads, rows} of tables(part(results, 'results-pane-teams', PANE))) if (heads[0] === 'Team') for (const row of rows) join1(teamCode(plain(row[0])), plain(row[1] ?? ''), plain(row[2] ?? ''));

  const sections = [['general-information', 'General information'], ['agenda', 'Agenda'], ['judging-format', 'Judging format'], ['awards', 'Awards offered']].map(([key, title]) => {
    const body = part(html, key, SECTION);
    return {title, text: key === 'awards' ? [...body.matchAll(/\bapp-chip\b[^>]*>(.*?)<\/span>/gis)].map((chip) => plain(chip[1])).join('\n') : sensitive(lines(body.replace(/<h2\b.*?<\/h2>/is, '')))};
  }).filter((section) => section.text);
  const capacity = /(\d+)\s*\/\s*(\d+)/.exec(side.Capacity || '');
  return {
    event: {id, sku, name: plain(data.name) + (cancelled ? ' (Cancelled)' : ''), start: when.startDate + 'T05:00:00.000Z', end: when.endDate + 'T05:00:00.000Z', seasonId: season,
      location: {venue: plain(place.name || ''), address1: plain(address.streetAddress || ''), city: plain(address.addressLocality || ''), region: plain(address.addressRegion || ''), postcode: plain(address.postalCode || ''),
        country: plain(address.addressCountry || ''), latitude: place.geo?.latitude ?? 0, longitude: place.geo?.longitude ?? 0},
      divisions: labels.length ? labels : [{id: 1, name: 'Default'}], livestreamLink: ''},
    region: side.Region || '', grades: side['Grade levels'] || '', kind: side['Event type'] || '', capacity: capacity ? Number(capacity[2]) : null, fee: side['Entry fee'] || '',
    final: /final/i.test(status) && !/when RECF staff finalize/i.test(status), status,
    webcasts: [...new Set([...decode(part(html, 'general-information', SECTION) + part(html, 'agenda', SECTION)).matchAll(/https:\/\/(?:www\.)?(?:youtube\.com|youtu\.be|twitch\.tv)\/[^\s"'<>]+/gi)].map(([link]) => link))].slice(0, 8),
    divisions, skills, awards, roster: [...roster.values()], sections, readAt: new Date(now).toISOString(),
  };
}
// Whether a time that was read before still says the same day and hour, so a league's match stays on its own week.
function sameClock(saved, text, event, now) {
  const fresh = matchTime(text, event, now);
  return Boolean(fresh) && (Date.parse(fresh) - Date.parse(saved)) % (7 * DAY) === 0;
}

// How much an event wants to be read again: 0 is now, null is not yet.
export function urgency(saved, listed, now) {
  if (!saved) return listed.ended ? 1 : 3;
  const age = now - Date.parse(saved.readAt), start = Date.parse(saved.event.start) - 17 * HOUR, end = Date.parse(saved.event.end) + 31 * HOUR;
  if (now > start && now < end) return age > (Date.parse(saved.event.end) - Date.parse(saved.event.start) > 5 * DAY ? 6 * HOUR : HOUR) ? 0 : null;
  if (now >= end && !saved.final) return age > (now - end < 7 * DAY ? 12 * HOUR : now - end < 30 * DAY ? 3 * DAY : 14 * DAY) ? 2 : null;
  return age > (now >= end ? 30 * DAY : start - now < 7 * DAY ? DAY : 7 * DAY) ? 4 : null;
}

async function load(file) { try { return JSON.parse(await readFile(file, 'utf8')); } catch { return null; } }

async function main() {
  const [folder, ...rest] = process.argv.slice(2);
  if (!folder) throw new Error('Say which folder holds the data.');
  const option = (name, fallback) => { const at = rest.indexOf('--' + name); return at < 0 ? fallback : Number(rest[at + 1]); };
  let left = option('pages', 150), asked = 0;
  const page = async (path) => {
    if (left-- <= 0) return null;
    if (asked++) await wait(PAUSE);
    const answer = await fetch(SITE + path, {headers: {'User-Agent': AGENT, Accept: 'text/html'}, redirect: 'manual', signal: AbortSignal.timeout(30000)}).catch(() => null);
    // Busy or refusing: the rest waits for the next run.
    if (!answer || answer.status === 429 || answer.status === 403 || answer.status >= 500) { left = 0; console.log('recfevents.org answered ' + (answer?.status ?? 'nothing') + '. Stopping here.'); return null; }
    return answer.ok ? await answer.text() : null;
  };
  for (const program of PROGRAMS) {
    const home = join(folder, 'recf', String(program.season)), now = Date.now();
    await mkdir(home, {recursive: true});
    const saved = new Map();
    for (const name of await readdir(home)) if (/^[A-Z]{3}\d+\.json$/.test(name)) { const event = await load(join(home, name)); if (event?.event) saved.set(event.event.id, event); }
    const listed = new Map();
    let whole = true;
    // Without a view the list holds what is on or still open; "past" and "upcoming" are the rest.
    for (const view of ['', '&view=upcoming', '&view=past']) {
      for (let number = 1, pages = 1; number <= pages; number++) {
        const html = await page('/Events/ApprovedEvents?programTypeId=' + program.type + view + (number > 1 ? '&page=' + number : ''));
        if (!html) { whole = false; break; }
        const list = readList(html);
        pages = Math.min(list.pages, 80);
        for (const event of list.events) listed.set(event.id, event);
      }
    }
    // An event that left the list still has its page.
    if (!listed.size) for (const [id, event] of saved) listed.set(id, {id, code: event.event.sku, ended: true});
    const queue = [...listed.values()].map((event) => ({...event, rank: urgency(saved.get(event.id), event, now)})).filter((event) => event.rank !== null)
      .sort((a, b) => a.rank - b.rank || String(saved.get(a.id)?.readAt || '').localeCompare(String(saved.get(b.id)?.readAt || '')) || b.id - a.id);
    let read = 0;
    for (const {id} of queue) {
      const html = await page('/Events/Details/' + id);
      if (left < 0) break;
      const known = saved.get(id), event = html && readEvent(html, {id, season: program.season, known});
      if (!event) continue;
      // A page that lost its results for a moment does not take away the ones Solar has.
      if (known?.divisions.some((division) => division.matches.length) && !event.divisions.some((division) => division.matches.length)) { known.readAt = event.readAt; Object.assign(event, known); }
      await writeFile(join(home, event.event.sku + '.json'), JSON.stringify(event));
      read++;
    }
    console.log(program.program + ': ' + listed.size + ' events listed' + (whole ? '' : ' (part of the list)') + ', ' + read + ' read, ' + Math.max(0, queue.length - read) + ' left for the next run.');
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
