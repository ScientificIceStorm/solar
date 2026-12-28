// Writes the teams of a season that have signed up but are not in Solar's rankings yet, because no match of
// theirs has been posted. Without them the Teams page and the search know only the teams that have played.
//
//   node scripts/find-teams.mjs <folder with Solar's data> <season> [season …]
//
// VEX lists its registered teams (one page of 250 at a time, once a day). FTC and RECF teams are the ones on an
// event's list; FTCScout also has events without matches that Solar does not keep, asked for once a day.
import {mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {place} from './find-ftc.mjs';

const AGENT = 'SolarScout/1.0 (+https://skyloft.tech)', DAY = 864e5;
export const COLUMNS = ['teamNumber', 'teamId', 'teamName', 'organization', 'region', 'country', 'eventRegion', 'gradeLevel'];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const load = async (file) => { try { return JSON.parse(await readFile(file, 'utf8')); } catch { return null; } };
const clean = (text) => String(text ?? '').trim().replace(/^unknown$/i, '');
const plain = (text) => clean(text).toLowerCase();

// The region VEX ranks a team in, from the teams that have one: its club's, the only one of its state, or most
// teams' in its city. A country VEX does not split is its own region.
export function regionFinder(rows) {
  const clubs = new Map(), cities = new Map(), states = new Map(), countries = new Map();
  const count = (into, key, region) => { if (!into.has(key)) into.set(key, new Map()); into.get(key).set(region, (into.get(key).get(region) || 0) + 1); };
  const club = (number) => number.replace(/[A-Z]+$/, ''), stateOf = (team) => plain(team.country) + '|' + plain(team.region);
  for (const team of rows) if (team.eventRegion) {
    count(clubs, club(team.teamNumber), team.eventRegion);
    count(cities, stateOf(team) + '|' + plain(team.city), team.eventRegion);
    count(states, stateOf(team), team.eventRegion);
    count(countries, plain(team.country), team.eventRegion);
  }
  const most = (counts, among) => [...counts || []].filter(([region]) => !among || among.has(region)).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
  return (team) => {
    const inCountry = countries.get(plain(team.country)), inState = clean(team.region) ? states.get(stateOf(team)) : null;
    return inCountry && most(clubs.get(club(team.teamNumber)), inCountry) || (inState?.size === 1 ? [...inState.keys()][0] : '') || inState && most(cities.get(stateOf(team) + '|' + plain(team.city))) ||
      (inCountry?.size === 1 ? [...inCountry.keys()][0] : '') || (inCountry ? '' : clean(team.country));
  };
}

// The teams of [everyone] that [ranked] does not have, in the order of their numbers.
export function unranked(everyone, ranked) {
  const have = new Set(ranked), seen = new Map();
  for (const team of everyone) if (team.teamNumber && !have.has(team.teamNumber)) seen.set(team.teamNumber, team);
  return [...seen.values()].map((team) => ({...team, teamName: plain(team.teamName) === plain(team.teamNumber) ? '' : clean(team.teamName)}))
    .sort((a, b) => a.teamNumber.localeCompare(b.teamNumber, 'en', {numeric: true}));
}

// Every registered VEX team, or null when a page is missing: a part of the list would hide teams.
async function vexTeams() {
  const key = process.env.ROBOEVENTS_API_KEY;
  if (!key) return null;
  const teams = [];
  for (let at = 1, last = 1; at <= last; at++) {
    let page = null;
    for (let turn = 0; turn < 4 && !page; turn++) {
      if (at > 1 || turn) await wait(turn ? 20000 * turn : 1500);
      const answer = await fetch('https://events.vex.com/api/v2/teams?program[]=1&registered=true&per_page=250&page=' + at, {headers: {Authorization: 'Bearer ' + key, Accept: 'application/json', 'User-Agent': AGENT}, signal: AbortSignal.timeout(30000)}).catch(() => null);
      page = answer?.ok ? await answer.json().catch(() => null) : null;
    }
    if (!page?.data) return null;
    last = page.meta?.last_page || 1;
    for (const team of page.data) teams.push({teamNumber: team.number, teamId: team.id, teamName: team.team_name, organization: clean(team.organization), city: clean(team.location?.city), region: clean(team.location?.region), country: clean(team.location?.country), gradeLevel: team.grade || ''});
  }
  return teams;
}

async function askScout(query) {
  const answer = await fetch('https://api.ftcscout.org/graphql', {method: 'POST', headers: {'User-Agent': AGENT, 'Content-Type': 'application/json'}, body: JSON.stringify({query}), redirect: 'error', signal: AbortSignal.timeout(60000)}).catch(() => null);
  return answer?.ok ? (await answer.json().catch(() => null))?.data || null : null;
}
// FTC teams that are only on the list of an event Solar does not keep.
async function ftcTeams(year, known) {
  const found = await askScout(`{eventsSearch(season:${year},type:All,hasMatches:false){teams{teamNumber}}}`);
  if (!found) return null;
  const missing = [...new Set(found.eventsSearch.flatMap((event) => event.teams.map((team) => team.teamNumber)))].filter((number) => !known.has(String(number))), teams = [];
  for (let at = 0; at < missing.length; at += 50) {
    await wait(2000);
    const some = await askScout('{' + missing.slice(at, at + 50).map((number) => `t${number}:teamByNumber(number:${Number(number)}){number name schoolName location{city state country}}`).join(' ') + '}');
    if (!some) return null;
    for (const team of Object.values(some)) if (team) { const {region, country} = place(team.location); teams.push({teamNumber: String(team.number), teamId: 2e10 + team.number, teamName: team.name, organization: clean(team.schoolName), region, country, eventRegion: region || country, gradeLevel: ''}); }
  }
  return teams;
}

export async function signedUp(folder, season, now = Date.now()) {
  const file = join(folder, 'signed', season + '.json'), old = await load(file), ratings = await load(join(folder, 'ratings', season, 'all.json'));
  if (!ratings?.rows?.length) return null;
  const ranked = ratings.rows.map((row) => Object.fromEntries(ratings.columns.map((name, at) => [name, row[at]])));
  const before = (old?.rows || []).map((row) => Object.fromEntries(old.columns.map((name, at) => [name, row[at]])));
  const fresh = now - Date.parse(old?.asked || 0) < DAY - 36e5, league = season.startsWith('70') && season.length === 6 ? 'ftc' : season.startsWith('90') && season.length === 6 ? 'recf' : '';
  let everyone, asked = old?.asked || null;
  if (league) {
    const home = join(folder, league, season), listed = (await load(join(home, 'teams.json')))?.teams;
    if (!listed) return null;
    const ids = new Map(), have = new Set(ranked.map((row) => row.teamNumber));
    for (const name of await readdir(home)) if (/^(FTC|ACH)\w+\.json$/.test(name)) for (const team of (await load(join(home, name)))?.roster || []) if (!have.has(team.number)) ids.set(team.number, team.id);
    everyone = Object.entries(listed).map(([teamNumber, [teamName, organization, region, country]]) => ({teamNumber, teamId: ids.get(teamNumber), teamName, organization: clean(organization), region, country, eventRegion: region || country, gradeLevel: ''}));
    const more = league === 'ftc' && !fresh ? await ftcTeams(season.slice(2), new Set(Object.keys(listed))) : null;
    if (more) asked = new Date(now).toISOString();
    everyone = [...(more || before.filter((row) => !listed[row.teamNumber])), ...everyone];
  } else {
    const all = fresh ? null : await vexTeams();
    if (all) { const regionOf = regionFinder(ranked); everyone = all.map((team) => ({...team, eventRegion: regionOf(team)})); asked = new Date(now).toISOString(); }
    else if (old) everyone = before;
    else return null;
  }
  const rows = unranked(everyone, ranked.map((row) => row.teamNumber));
  await mkdir(join(folder, 'signed'), {recursive: true});
  await writeFile(file, JSON.stringify({season: Number(season), asked, columns: COLUMNS, rows: rows.map((team) => COLUMNS.map((name) => team[name] ?? null))}));
  return {ranked: ranked.length, more: rows.length};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [folder, ...seasons] = process.argv.slice(2);
  await Promise.all(seasons.map(async (season) => {
    const made = await signedUp(folder, season);
    console.log(season + ': ' + (made ? made.ranked + ' ranked teams and ' + made.more + ' that have not played' : 'left as it is'));
  }));
}
