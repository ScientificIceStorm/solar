// Every award of a season with the teams that won it, for the Insights page.
//   node scripts/find-awards.mjs <season> <source> <events.json> <out.json> [--asks 60]
// [source] is a folder of event files (FTC, RECF), or the address of the site, which is asked for one VEX event
// at a time and only for events not known yet. Names of people are left out: many of them are students.
import {existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const DAY = 864e5, TEAM = /^(?=[A-Z0-9]*\d)[A-Z0-9]{1,8}$/;
const read = (path) => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; } };

// "Excellence Award - High School (V5)" → "Excellence Award, High School".
export function plainTitle(title) {
  return String(title || '').replace(/\((?:VRC|V5RC|V5|VEX ?U|VAIRC|RECF)[^)]*\)/gi, '').replace(/\s*\((High School|Middle School|Blended)\)/i, ', $1').replace(/\s+[-–]\s+(High School|Middle School|Blended)\b/i, ', $1').replace(/\s+/g, ' ').trim();
}
// [awards] of one event as [title, teams, spots earned], with every team number once.
export function awardRows(awards) {
  return (awards || []).map((award) => [plainTitle(award.title), [...new Set((award.recipients || []).map((name) => String(name?.number ?? name).toUpperCase()).filter((name) => TEAM.test(name)))], (award.qualifications || []).map((spot) => String(spot?.name ?? spot).replace(/^spot at\s+/i, '').slice(0, 120)).filter(Boolean)])
    .filter(([title, teams]) => title && teams.length);
}
// Titles and spots repeat at every event, so they are kept once and pointed at.
export function pack(season, events, asked) {
  const titles = [], spots = [], at = (list, value) => { const found = list.indexOf(value); return found >= 0 ? found : list.push(value) - 1; }, out = {};
  for (const [sku, {day, rows}] of Object.entries(events).sort(([a], [b]) => a < b ? -1 : 1)) if (rows.length) out[sku] = [day, rows.map(([title, teams, won]) => [at(titles, title), teams, ...(won.length ? [won.map((spot) => at(spots, spot))] : [])])];
  return {season, generated: new Date().toISOString(), titles, spots, events: out, ...(asked && {asked})};
}
export function unpack(file) {
  return Object.fromEntries(Object.entries(file?.events || {}).map(([sku, [day, rows]]) => [sku, {day, rows: rows.map(([title, teams, won]) => [file.titles[title], teams, (won || []).map((spot) => file.spots[spot])])}]));
}
// Events worth asking about: over, not known yet, and not asked about too recently. Awards are often posted days late.
export function waiting(events, known, asked, now = Date.now()) {
  return events.filter((event) => {
    const over = Date.parse(event.end || event.start || '') + DAY, last = asked[event.sku] || 0, today = Math.floor(now / DAY);
    if (!(over < now) || known[event.sku]) return false;
    return !last || now - over < 21 * DAY ? last < today : today - last > 14 && now - over < 90 * DAY;
  }).sort((a, b) => (asked[a.sku] || 0) - (asked[b.sku] || 0) || Date.parse(b.end || b.start) - Date.parse(a.end || a.start));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , season, source, list, out] = process.argv, asks = Number(process.argv[process.argv.indexOf('--asks') + 1]) || 60;
  const saved = read(out), known = unpack(saved), asked = {...saved?.asked}, day = (value) => String(value || '').slice(0, 10);
  const save = (web) => { mkdirSync(dirname(out), {recursive: true}); writeFileSync(out, JSON.stringify(pack(Number(season), known, web && asked))); };
  if (/^https?:/.test(source)) {
    const todo = waiting(read(list) || [], known, asked).slice(0, asks);
    let failed = 0, asking = 0;
    for (const event of todo) {
      const answer = await fetch(source + '/api/event?' + new URLSearchParams({sku: event.sku, seasonId: season, scouting: 1}), {headers: {'User-Agent': 'SolarScout/1.0 (+https://skyloft.tech)'}, signal: AbortSignal.timeout(25000)}).then((response) => response.ok ? response.json() : null).catch(() => null);
      // A service that is busy or down is left alone instead of asked again and again.
      if (!answer?.awards) { if (++failed >= 5) { console.log('No answers right now, stopping.'); break; } await new Promise((done) => setTimeout(done, 5000)); continue; }
      failed = 0;
      asked[event.sku] = Math.floor(Date.now() / DAY);
      const rows = awardRows(answer.awards);
      if (rows.length) known[event.sku] = {day: day(event.end || event.start), rows};
      if (++asking % 25 === 0) save(true);
      await new Promise((done) => setTimeout(done, 1200));
    }
    save(true);
    console.log(JSON.stringify({season, asked: asking, left: todo.length - asking, known: Object.keys(known).length}));
  } else if (existsSync(source)) {
    for (const name of readdirSync(source).filter((name) => /^[A-Z]{3}\d{4}.*\.json$/.test(name))) {
      const page = read(join(source, name)), rows = awardRows(page?.awards);
      if (rows.length) known[page.event.sku] = {day: day(page.event.end || page.event.start), rows};
    }
    save(false);
    console.log(JSON.stringify({season, known: Object.keys(known).length}));
  }
}
