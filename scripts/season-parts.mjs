// What wins matches in a season: for every part of the score, how winners compare with losers, how often the
// side with the edge won, and what scores of each size are made of. Read by the Insights page.
//   node scripts/season-parts.mjs <season> <source> <out.json>
// [source] is a folder of event files (FTC) or the address of a site to ask for events (VEX, whose parts come
// from site/data/breakdowns).
import {mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';

const site = new URL('../site/', import.meta.url);
function readers() {
  const page = {console, isFtc: (season) => season === 702026, isRecf: (season) => season === 902026, isVex: (season) => season < 7e5};
  page.globalThis = page;
  vm.createContext(page);
  for (const name of ['stats.js', 'parts.js', 'advance.js']) vm.runInContext(readFileSync(new URL(name, site), 'utf8'), page);
  return page;
}
const page = readers();
const round = (value) => Math.round(value * 10) / 10, mean = (list) => list.length ? list.reduce((sum, value) => sum + value, 0) / list.length : 0;

// [games]: {red, blue} sides as solarParts.of gives them, with [scores].
export function summarize(games, league) {
  const keys = [...page.solarParts.PARTS[league].map(([key]) => key)], ownPoints = (side) => keys.reduce((sum, key) => sum + side[key], 0);
  const decided = games.filter(({scores}) => scores[0] !== scores[1]), winners = decided.map((game) => game.scores[0] > game.scores[1] ? game.red : game.blue), losers = decided.map((game) => game.scores[0] > game.scores[1] ? game.blue : game.red);
  const edges = keys.map((key) => {
    const uneven = decided.map((game, at) => winners[at][key] - losers[at][key]).filter((gap) => gap);
    return {key, uneven: uneven.length, won: uneven.filter((gap) => gap > 0).length};
  });
  const sides = games.flatMap((game) => [game.red, game.blue]), size = league === 'ftc' ? 40 : 50, bands = [];
  for (let from = 0; from < 1000; from += size) {
    const here = sides.filter((side) => { const total = ownPoints(side); return total >= from && total < from + size; });
    if (here.length >= 20) bands.push({from, to: from + size - 1, sides: here.length, parts: keys.map((key) => round(mean(here.map((side) => side[key]))))});
  }
  return {matches: games.length, decided: decided.length, winners: keys.map((key) => round(mean(winners.map((side) => side[key])))), losers: keys.map((key) => round(mean(losers.map((side) => side[key])))), edges, bands, keys};
}

const side = (match, color) => match.alliances.find((entry) => entry.color === color);
export function gamesOf(matches, season, file) {
  return matches.flatMap((match) => { const sides = page.solarParts.of(match, season, file); return sides && match.round !== 'practice' ? [{...sides, scores: ['red', 'blue'].map((color) => side(match, color).score)}] : []; });
}

// The best advancement totals of one finished FTC event after its number of teams: [28, 97, 88, …].
export function advanceTotals(file) {
  const event = {...file.event, kind: file.kind}, [division] = file.divisions || [];
  if (!page.solarAdvance.counts(event) || !/qualifier|league tournament/i.test(file.kind) || !(file.awards?.length > 2) || !division?.standings?.length) return null;
  const rows = page.solarAdvance.rows({...division, awards: file.awards});
  return rows.some((row) => row.playoffs === 40) ? [rows.length, ...rows.slice(0, 16).map((row) => row.total)] : null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [season, source, out] = [Number(process.argv[2]), process.argv[3], process.argv[4]], games = [], advance = [];
  let events = 0;
  const add = (matches, file) => { const found = gamesOf(matches, season, file); games.push(...found); if (found.length) events++; };
  if (/^https?:/.test(source)) {
    const known = JSON.parse(readFileSync(new URL('data/breakdowns/' + season + '.json', site), 'utf8')).events, waiting = Object.keys(known);
    const next = async () => {
      for (let sku = waiting.shift(); sku; sku = waiting.shift()) {
        const answer = await fetch(source + '/api/event?' + new URLSearchParams({sku, seasonId: season}), {signal: AbortSignal.timeout(20000)}).then((response) => response.ok ? response.json() : null).catch(() => null);
        if (!answer?.matches) { console.log('No answer for ' + sku); continue; }
        let {matches} = answer;
        for (const division of (answer.event?.divisions || []).slice(1)) matches = matches.concat((await fetch(source + '/api/event?' + new URLSearchParams({sku, seasonId: season, division: division.id})).then((response) => response.json()).catch(() => ({}))).matches || []);
        add([...new Map(matches.map((match) => [match.id, match])).values()], known[sku]);
      }
    };
    await Promise.all([next(), next(), next()]);
  } else for (const name of readdirSync(source).filter((name) => /^[A-Z]+\d{4}.*\.json$/.test(name))) {
    const file = JSON.parse(readFileSync(join(source, name), 'utf8')), totals = advanceTotals(file);
    add(file.divisions.flatMap((division) => division.matches || []));
    if (totals) advance.push(totals);
  }
  if (games.length < 200) { console.log('Only ' + games.length + ' matches with known parts; left as it was.'); process.exit(0); }
  mkdirSync(dirname(out), {recursive: true});
  writeFileSync(out, JSON.stringify({season, events, ...summarize(games, season === 702026 ? 'ftc' : 'vex'), ...(advance.length && {advance})}));
  console.log(JSON.stringify({season, events, matches: games.length}));
}
