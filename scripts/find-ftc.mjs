// Reads FIRST Tech Challenge results from FTCScout's public API into the files Solar uses for FTC.
//
//   node scripts/find-ftc.mjs <folder with Solar's data> [--asks 150]
//
// FTCScout (ftcscout.org) is a free, open-source service that passes on the results FIRST posts. Its terms
// (ftcscout.org/api/terms): nobody may earn money from the data, at most one or two requests a second, no
// heavy queries, and say who is asking. Solar asks once every two seconds, a fixed number of times per run,
// and stops at the first sign that the service is busy.
//
// The names of people who won awards are left out: many of them are students.
import {mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const API = 'https://api.ftcscout.org/graphql', AGENT = 'SolarScout/1.0 (+https://skyloft.tech)';
const HOUR = 36e5, DAY = 864e5, PAUSE = 2000;
// Solar keeps each competition as a season of its own. VEX numbers its seasons from 1, far below these.
export const SEASON = {year: 2026, season: 702026};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// What Solar calls each kind of event. Kinds without matches (kickoffs, workshops) are not listed.
export const KINDS = {LeagueMeet: 'League meet', Qualifier: 'Qualifier', NonAdvancement: 'Scrimmage', Scrimmage: 'Scrimmage', OffSeason: 'Off-season', LeagueTournament: 'League tournament',
  SuperQualifier: 'Super qualifier', Championship: 'Championship', Premier: 'Premier event', FIRSTChampionship: 'World championship', Other: 'Other'};

const STATES = Object.fromEntries(('AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC District of Columbia|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|' +
  'KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|' +
  'NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|PR Puerto Rico|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|' +
  'WV West Virginia|WI Wisconsin|WY Wyoming').split('|').map((row) => [row.slice(0, 2), row.slice(3)]));
const PROVINCES = {AB: 'Alberta', BC: 'British Columbia', MB: 'Manitoba', NB: 'New Brunswick', NL: 'Newfoundland and Labrador', NS: 'Nova Scotia', NT: 'Northwest Territories', NU: 'Nunavut', ON: 'Ontario', PE: 'Prince Edward Island', QC: 'Quebec', SK: 'Saskatchewan', YT: 'Yukon'};
export function place(location) {
  const {venue, city, state, country} = location || {}, code = (state || '').trim();
  const nation = /^(USA?|United States.*)$/i.test(country || '') ? 'United States' : (country || '').trim();
  const region = nation === 'United States' ? STATES[code.toUpperCase()] || code : nation === 'Canada' ? PROVINCES[code.toUpperCase()] || code : /^\d*$/.test(code) || code.length <= 3 ? '' : code;
  return {venue: (venue || '').trim(), address1: '', city: (city || '').trim(), region, postcode: '', country: nation, latitude: 0, longitude: 0};
}

// Where each city is, looked up beforehand (scripts/find-places.mjs).
export const placeKey = ({city, state, country} = {}) => city?.trim() && country ? [city, state || '', country].map((part) => part.trim().toLowerCase()).join('|') : '';
const located = (listed, places) => { const [latitude, longitude] = places[placeKey(listed.location)] || [0, 0]; return {latitude, longitude}; };

export const sku = (code) => 'FTC' + SEASON.year + code.toUpperCase();
// FTC names its events with letters; Solar and what browsers save need numbers. The same code always
// gives the same one, past every number VEX and the RECF have.
export function eventId(code) {
  let hash = 0x811c9dc5;
  for (const letter of code.toUpperCase()) hash = Math.imul(hash ^ letter.charCodeAt(0), 0x01000193) >>> 0;
  return 1e10 + hash;
}
const teamRef = (number) => ({id: 2e10 + number, number: String(number), name: String(number)});

const AWARDS = {DeansListFinalist: 'Dean’s List Finalist', DeansListSemiFinalist: 'Dean’s List Semi-Finalist', DeansListWinner: 'Dean’s List Winner', JudgesChoice: 'Judges’ Choice Award', DivisionFinalist: 'Division Finalist', DivisionWinner: 'Division Winner',
  ConferenceFinalist: 'Conference Finalist', TopRanked: 'Top Ranked', Winner: 'Winning Alliance', Finalist: 'Finalist Alliance', Compass: 'Compass Award', Promote: 'Promote Award'};
const AWARD_ORDER = ['Inspire', 'Winner', 'Finalist', 'DivisionWinner', 'DivisionFinalist', 'ConferenceFinalist', 'TopRanked', 'Think', 'Connect', 'Innovate', 'Design', 'Control', 'Motivate', 'Reach', 'Sustain'];
const PLACES = ['', '', ', 2nd place', ', 3rd place'];
export function awardTitle({type, placement}) {
  // The numbers of an alliance's award say captain, first pick and second pick, not places.
  return (AWARDS[type] || type.replace(/([a-z])([A-Z])/g, '$1 $2') + ' Award') + (AWARDS[type] ? '' : PLACES[placement] ?? '');
}

// Playoffs are double elimination and numbered straight through. With n alliances the final is match
// 2n − 2, and one more follows when the alliance without a loss is beaten there.
export function playoffRound(level, series, matchNum, alliances) {
  const final = level === 'Finals' ? 1 : level === 'DoubleElim' ? 2 * alliances - 2 : Infinity;
  if (level === 'Finals') return {roundCode: 5, round: 'finals', instance: 1, matchNumber: matchNum, name: 'Final #1-' + matchNum};
  if (series >= final) return {roundCode: 5, round: 'finals', instance: 1, matchNumber: (series - final) * 10 + matchNum, name: 'Final #1-' + (series - final + 1)};
  return {roundCode: 4, round: 'semifinals', instance: series, matchNumber: matchNum, name: 'Playoff #' + series + (matchNum > 1 ? '-' + matchNum : '')};
}

const total = (side) => ({auto: side.autoPoints, driver: side.dcPoints, penalty: side.penaltyPointsByOpp});
// How a side made its points, short because every match carries one: hive tips and hive points in autonomous, then
// tips, pieces left in the cells and hive points while driving, flowers, garden, the opponents' minor and major
// fouls; and for each robot, in the order of the teams, whether it left the start and parked in autonomous and at the end.
export const DETAIL = ['autoHiveTips', 'autoHivePoints', 'dcHiveTips', 'dcHivePollenNectar', 'dcHivePoints', 'dcFlowerPoints', 'dcGardenPoints', 'minorsByOpp', 'majorsByOpp'];
const ROBOT = ['autoLeave', 'autoParkPoints', 'dcParkPoints'];
const howScored = (side, teams) => Number.isFinite(side.dcHiveTips) ? {detail: [DETAIL.map((key) => side[key] ?? 0), teams.map((team) => ROBOT.map((key) => side[key + (team.station === 'Two' ? 2 : 1)] ? 1 : 0))]} : {};
const BONUSES = [['swarmRp', 'Swarm'], ['pollinator1Rp', 'Pollinator 1'], ['pollinator2Rp', 'Pollinator 2']];
export function readEvent(listed, detail, now = Date.now(), places = {}) {
  const id = eventId(listed.code), code = sku(listed.code), brief = {id, sku: '', name: listed.name.trim()}, over = Date.parse(listed.end) + 3 * DAY < now;
  const pairs = new Set((detail.matches || []).filter((match) => match.tournamentLevel === 'DoubleElim').flatMap((match) => ['Red', 'Blue'].map((color) => match.teams.filter((team) => team.alliance === color).map((team) => team.teamNumber).sort().join())).filter(Boolean));
  const matches = (detail.matches || []).flatMap((match) => {
    const played = match.hasBeenPlayed && match.scores?.red && match.scores?.blue;
    // Days later, a match without a score is one that was never played.
    if (!played && over) return [];
    const alliances = ['Blue', 'Red'].map((color) => {
      // Some organizers mark nobody of an alliance as on the field; then all of it played.
      const all = match.teams.filter((team) => team.alliance === color), there = all.filter((team) => team.onField || match.tournamentLevel === 'Quals');
      const teams = (there.length ? there : all).sort((a, b) => (a.station === 'Two') - (b.station === 'Two')), side = played && match.scores[color.toLowerCase()];
      const out = teams.filter((team) => team.dq).map((team) => teamRef(team.teamNumber).id);
      return {color: color.toLowerCase(), score: side ? side.totalPoints : -1, teams: teams.map((team) => teamRef(team.teamNumber)), ...(out.length ? {disqualifiedTeamIds: out} : {}),
        ...(side ? {parts: total(side), ...howScored(side, teams), bonuses: BONUSES.filter(([key]) => side[key]).map(([, name]) => name)} : {})};
    });
    if (!alliances.every((side) => side.teams.length)) return [];
    const round = match.tournamentLevel === 'Quals' ? {roundCode: 2, round: 'qualification', instance: 1, matchNumber: match.matchNum, name: 'Qualifier #' + match.matchNum} : playoffRound(match.tournamentLevel, match.series, match.matchNum, pairs.size);
    return [{id: (id - 1e10) * 1e5 + 1e15 + match.id, event: brief, division: {id: 1, name: 'Default'}, field: '', scheduled: match.scheduledStartTime, started: played ? match.actualStartTime || match.scheduledStartTime : null, ...round, alliances, completed: Boolean(played)}];
  }).sort((a, b) => a.roundCode - b.roundCode || a.instance - b.instance || a.matchNumber - b.matchNumber);
  const standings = detail.teams.filter((row) => row.stats?.rank).sort((a, b) => a.stats.rank - b.stats.rank).map(({teamNumber, stats}, at) => {
    const played = stats.qualMatchesPlayed || 0;
    return {id: id + at, team: {...teamRef(teamNumber)}, rank: stats.rank, wins: stats.wins, losses: stats.losses, ties: stats.ties, wp: Math.round(stats.rp * played * 100) / 100, rp: Math.round(stats.rp * 100) / 100,
      highScore: stats.max?.totalPoints ?? 0, averagePoints: Math.round(10 * (stats.avg?.totalPoints ?? 0)) / 10, totalPoints: Math.round((stats.avg?.totalPoints ?? 0) * played), autoAverage: Math.round(10 * (stats.avg?.autoPoints ?? 0)) / 10};
  });
  const groups = new Map();
  for (const award of detail.awards || []) {
    const title = awardTitle(award);
    if (!groups.has(title)) groups.set(title, {rank: AWARD_ORDER.includes(award.type) ? AWARD_ORDER.indexOf(award.type) + (AWARDS[award.type] ? 0 : (award.placement || 1) / 10) : 99, recipients: []});
    groups.get(title).recipients.push([award.placement || 1, String(award.teamNumber)]);
  }
  const awards = [...groups].sort((a, b) => a[1].rank - b[1].rank || a[0].localeCompare(b[0])).map(([title, {recipients}], order) => ({id: id + order, order, title, event: brief, qualifications: [], recipients: recipients.sort((a, b) => a[0] - b[0]).map(([, number]) => number)}));
  const webcasts = [...new Set([listed.liveStreamURL, ...(listed.webcasts || [])].filter((link) => /^https:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be|twitch\.tv)\//i.test(link || '')))].slice(0, 8);
  const kind = KINDS[listed.type];
  return {
    event: {id, sku: code, name: listed.name.trim(), start: listed.start + 'T05:00:00.000Z', end: listed.end + 'T05:00:00.000Z', seasonId: SEASON.season,
      location: {...place(listed.location), address1: (listed.address || '').trim(), ...located(listed, places)}, divisions: [{id: 1, name: 'Default'}], livestreamLink: ''},
    code: listed.code, region: place(listed.location).region, grades: '', kind, webcasts,
    divisions: [{id: 1, name: 'Default', matches, standings}], skills: [], awards,
    roster: detail.teams.map(({teamNumber, team}) => ({...teamRef(teamNumber), teamName: (team?.name || '').trim(), organization: (team?.schoolName || '').trim().replace(/^unknown$/i, ''), robotName: '', location: {...place(team?.location), city: ''}, grade: ''})).map(({name, ...team}) => team),
    sections: [{title: 'About', text: kind + (listed.timezone ? '\nTime zone: ' + listed.timezone.replace(/_/g, ' ') : '')}],
    updatedAt: listed.updatedAt, readAt: new Date(now).toISOString(),
  };
}

// How much an event wants to be asked about again: 0 is now, null is not yet.
export function urgency(saved, listed, now) {
  const start = Date.parse(listed.start) - 14 * HOUR, end = Date.parse(listed.end) + 36 * HOUR;
  if (!saved) return listed.hasMatches ? 1 : 3;
  const age = now - Date.parse(saved.readAt);
  if (now > start && now < end) return age > HOUR ? 0 : null;
  if (listed.hasMatches && !saved.divisions[0].matches.length) return 0;
  // It has a winner, so its playoffs were played.
  if (age > 5 * HOUR && saved.awards?.some((award) => award.title === 'Winning Alliance') && saved.divisions[0].matches.length && !saved.divisions[0].matches.some((match) => match.roundCode > 2)) return 2;
  // Read before Solar kept how the points were made.
  if (now >= end && saved.divisions[0].matches.some((match) => match.completed) && !saved.divisions[0].matches.some((match) => match.alliances[0].detail)) return 2;
  if (now >= end) return age > (now - end < 7 * DAY ? DAY : now - end < 30 * DAY ? 7 * DAY : 60 * DAY) ? 2 : null;
  return age > (start - now < 7 * DAY ? DAY : 14 * DAY) ? 4 : null;
}
// Events of the season where teams meet, also the ones that never posted a match.
export const wanted = (event) => Boolean(KINDS[event.type]) && !event.remote;

const LIST = `{eventsSearch(season:${SEASON.year},type:All){code name type remote hasMatches start end updatedAt timezone address liveStreamURL webcasts location{venue city state country}}}`;
const ROSTER = 'teams{teamNumber team{name schoolName location{city state country}} stats{... on TeamEventStats2026{rank rp wins losses ties qualMatchesPlayed avg{totalPoints autoPoints} max{totalPoints}}}}';
const SIDE = '{totalPoints autoPoints dcPoints penaltyPointsByOpp swarmRp pollinator1Rp pollinator2Rp ' + DETAIL.join(' ') + ' ' + ROBOT.flatMap((key) => [key + '1', key + '2']).join(' ') + '}';
const FULL = ROSTER + ` awards{teamNumber type placement} matches{id hasBeenPlayed scheduledStartTime actualStartTime tournamentLevel series matchNum teams{alliance station teamNumber dq onField} scores{... on MatchScores2026{red${SIDE} blue${SIDE}}}}`;

async function load(file) { try { return JSON.parse(await readFile(file, 'utf8')); } catch { return null; } }

let asked = 0;
async function ask(query) {
  if (asked++) await wait(PAUSE);
  const answer = await fetch(API, {method: 'POST', headers: {'User-Agent': AGENT, 'Content-Type': 'application/json'}, body: JSON.stringify({query}), redirect: 'error', signal: AbortSignal.timeout(60000)}).catch(() => null);
  const data = answer?.ok ? (await answer.json().catch(() => null))?.data : null;
  // Busy or refusing: the rest waits for the next run.
  if (!data) console.log('FTCScout answered ' + (answer?.status ?? 'nothing') + '. Stopping here.');
  return data || null;
}
export const listEvents = async () => (await ask(LIST))?.eventsSearch.filter((event) => /^[A-Z0-9_-]{2,30}$/i.test(event.code)) || [];

async function main() {
  const [folder, ...rest] = process.argv.slice(2);
  if (!folder) throw new Error('Say which folder holds the data.');
  const at = rest.indexOf('--asks');
  let left = at < 0 ? 150 : Number(rest[at + 1]);
  const home = join(folder, 'ftc', String(SEASON.season)), now = Date.now();
  await mkdir(home, {recursive: true});
  const saved = new Map();
  for (const name of await readdir(home)) if (/^FTC\d{4}[A-Z0-9_-]+\.json$/.test(name)) { const event = await load(join(home, name)); if (event?.event) saved.set(event.event.sku, event); }
  const listed = (await listEvents()).filter((event) => wanted(event)), places = await load(new URL('../deploy/ftc/places.json', import.meta.url)) || {};
  if (!listed.length) return;
  // Cities that were looked up since an event was read.
  for (const event of listed) {
    const page = saved.get(sku(event.code)), spot = located(event, places);
    if (!page || page.event.location.latitude === spot.latitude && page.event.location.longitude === spot.longitude) continue;
    Object.assign(page.event.location, spot);
    await writeFile(join(home, page.event.sku + '.json'), JSON.stringify(page));
  }
  const queue = listed.map((event) => ({event, known: saved.get(sku(event.code))})).map((row) => ({...row, rank: urgency(row.known, row.event, now)})).filter((row) => row.rank !== null)
    .sort((a, b) => a.rank - b.rank || String(a.known?.readAt || '').localeCompare(String(b.known?.readAt || '')) || b.event.start.localeCompare(a.event.start));
  let read = 0;
  while (queue.length && left-- > 0) {
    // Teams of events to come are little to ask for, so ten share one request.
    const first = queue.shift(), together = [first], full = first.event.hasMatches || first.rank === 0;
    if (!full) for (let i = 0; i < queue.length && together.length < 10;) if (queue[i].event.hasMatches) i++; else together.push(...queue.splice(i, 1));
    const data = await ask('{' + together.map(({event}, index) => `e${index}:eventByCode(season:${SEASON.year},code:${JSON.stringify(event.code)}){${full ? FULL : ROSTER}}`).join(' ') + '}');
    if (!data) break;
    for (const [index, {event, known}] of together.entries()) {
      const detail = data['e' + index];
      if (!detail) continue;
      const page = readEvent(event, detail, now, places);
      // An event that lost its results for a moment does not take away the ones Solar has.
      const next = known?.divisions[0].matches.length && !page.divisions[0].matches.length ? {...known, readAt: page.readAt} : page;
      await writeFile(join(home, page.event.sku + '.json'), JSON.stringify(next));
      read++;
    }
  }
  console.log('FTC: ' + listed.length + ' events listed, ' + read + ' read, ' + queue.length + ' left for the next run.');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
