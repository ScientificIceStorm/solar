import assert from 'node:assert/strict';
import {test} from 'node:test';
import '../../site/stats.js';
import worker from '../../site/_worker.js';
import {matchRound, matchTime, readEvent, readList, teamCode, teamId, urgency, zoneOffset} from '../../scripts/find-recf.mjs';

const about = {'@context': 'https://schema.org', '@type': 'Event', name: 'Harbor Qualifier ', identifier: 'ACH20261234', startDate: '2026-12-05', endDate: '2026-12-05',
  location: {name: 'Harbor High', address: {streetAddress: '1 Pier Rd', addressLocality: 'Harbor', addressRegion: 'Texas', postalCode: '75001', addressCountry: 'United States'}, geo: {latitude: 32.9, longitude: -96.8}}};
const row = (...cells) => '<tr>' + cells.map((cell) => '<td class="x">' + cell + '</td>').join('') + '</tr>';
const grid = (heads, rows) => '<div class="table-responsive"><table class="table"><thead><tr>' + heads.map((head) => '<th>' + head + '</th>').join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
const page = (matches, rankings = '1-0-1', type = 'Tournament') => `<script type="application/ld&#x2B;json">${JSON.stringify(about)}</script>
<div id="details" class="event-facts-col event-section"><ul><li class="list-group-item d-flex"><span class="text-muted">Dates</span><span class="text-end">Sat, Dec 5, 2026 <span>CST</span></span></li>
<li class="list-group-item"><span class="text-muted">Grade levels</span><span>Middle School, High School</span></li><li class="list-group-item"><span class="text-muted">Region</span><span>Texas - Region 2</span></li><li class="list-group-item"><span class="text-muted">Event type</span><span>${type}</span></li></ul></div>
<div id="results" class="card event-section"><p class="text-muted" data-results-status role="status">Results from Competition Control · finalized by RECF staff 6 Dec</p>
<button id="results-tab-d7" data-results-tab="d7" type="button">Default Division</button><button data-results-tab="solo">Solo Matches</button>
<div class="tab-pane fade" id="results-pane-d7">${grid(['Match', 'Field', 'Time', 'Red', 'Blue', 'Score'], matches)}
<h3>Rankings</h3>${grid(['Rank', 'Team', '<abbr>W-L-T</abbr>', 'RP', 'Average', 'High'], [row('1', '<span>12A</span><span>Gulls</span>', rankings, '3', '50.5', '80'), row('2', '<span>56C</span><span>Terns</span>', rankings === '0-0-0' ? rankings : '0-1-1', '1', '21', '21')])}</div>
<div class="tab-pane fade" id="results-pane-solo">${grid(['Rank', 'Team', 'Total', 'Driving', 'Coding'], [row('1', '<span>12A</span><span>Gulls</span>', '90', '60', '30')])}</div>
<div class="tab-pane fade" id="results-pane-awards"><ul><li class="mb-2"><div class="fw-semibold">Tournament Champion</div><div><span class="font-monospace">Achieve_12A Gulls</span><span class="badge app-chip bg-x">spot at State</span></div></li></ul></div></div>
<div id="general-information" class="card event-section"><h2>General information</h2><p>Ask Pat at pat@example.org or 555-123-4567.</p><p>Doors at 7 &amp; food</p><a href="https://youtube.com/live/abc?feature=share">Stream</a></div>
<div id="teams" class="card event-section"><table><tbody><tr data-app-grid-row="Achieve_12A"><td data-label="Team">Achieve_12A Gulls</td><td class="d-none" data-label="Name">Gulls</td><td data-label="Organization">Harbor High</td></tr></tbody></table></div>`;
const matches = [row('Q1', 'North', 'Sat 9:15 am', '12A &amp; 34B', '56C &amp; 07935A', '80 &#x2013; 21'), row('Q2', 'North', 'Sat 1:05 pm', '12A &amp; 56C', '34B &amp; 7935A', '21'),
  row('Q3', 'North', 'Sat 1:10 pm', '12A &amp; 56C', '34B &amp; 7935A', '&#x2014;'), row('F 2-1', 'North', '', '12A &amp; 34B', '56C &amp; 7935A', '10 &#x2013; 44')];

test('an RECF event page becomes the shapes Solar uses', () => {
  const found = readEvent(page(matches), {id: 9, season: 902026, now: Date.UTC(2026, 11, 20)});
  assert.equal(found.event.sku, 'ACH20261234');
  assert.equal(found.event.name, 'Harbor Qualifier');
  assert.deepEqual([found.region, found.final, found.event.location.city], ['Texas - Region 2', true, 'Harbor']);
  const [first, tie, final, ...more] = found.divisions[0].matches;
  assert.equal(more.length, 0, 'a match that was never played is left out');
  assert.equal(first.scheduled, '2026-12-05T15:15:00.000Z');
  assert.deepEqual(first.alliances.map((side) => [side.color, side.score, side.teams.map((team) => team.number).join()]), [['blue', 21, '56C,07935A'], ['red', 80, '12A,34B']]);
  assert.deepEqual(tie.alliances.map((side) => side.score), [21, 21], 'one number is a tie');
  assert.deepEqual([final.name, final.instance, final.matchNumber, final.scheduled], ['Final #1-2', 1, 2, null]);
  assert.equal(new Set(found.divisions[0].matches.map((match) => match.id)).size, 3);
  assert.deepEqual(globalThis.solarStats.played(found.divisions[0].matches).map((game) => game.match.round), ['qualification', 'qualification', 'finals'], 'a final without a time still comes last');
  const [standing] = found.divisions[0].standings;
  assert.deepEqual([standing.wins, standing.losses, standing.ties, standing.wp, standing.totalPoints], [1, 0, 1, 3, 101]);
  assert.deepEqual(found.skills.map((run) => [run.type, run.score]), [['driver', 60], ['programming', 30]]);
  assert.deepEqual(found.awards.map((award) => [award.title, award.recipients, award.qualifications]), [['Tournament Champion', ['12A'], ['spot at State']]]);
  assert.deepEqual(found.roster.map((team) => [team.number, team.teamName, team.organization]), [['12A', 'Gulls', 'Harbor High']]);
  assert.deepEqual(found.webcasts, ['https://youtube.com/live/abc?feature=share']);
});

test('rankings left at zero are counted from the matches', () => {
  const played = [row('Q1', 'North', 'Sat 9:15 am', '56C &amp; 34B', '12A &amp; 7935A', '80 &#x2013; 21'), row('Q2', 'North', 'Sat 9:25 am', '56C &amp; 12A', '34B &amp; 7935A', '30')];
  const {standings} = readEvent(page(played, '0-0-0'), {id: 9, season: 902026, now: Date.UTC(2026, 11, 20)}).divisions[0];
  assert.deepEqual(standings.map((team) => [team.rank, team.team.number, team.wins, team.losses, team.ties, team.averagePoints, team.highScore]), [[1, '56C', 1, 0, 1, 55, 80], [2, '12A', 0, 1, 1, 25.5, 30]]);
});

test('a league keeps the nights its page no longer shows', () => {
  const league = (matches) => page(matches, '1-0-1', 'League').replace('"startDate":"2026-12-05","endDate":"2026-12-05"', '"startDate":"2026-11-01","endDate":"2027-01-30"');
  const night = (a, b) => [row('Q1', 'North', 'Sat 9:00 am', a + ' &amp; 34B', b + ' &amp; 7935A', '80 &#x2013; 21'), row('Q2', 'North', 'Sat 9:10 am', a + ' &amp; 7935A', b + ' &amp; 34B', '9 &#x2013; 21')];
  const read = (html, day, known) => readEvent(html, {id: 9, season: 902026, now: Date.UTC(2026, 11, day, 20), known});
  const first = read(league(night('12A', '56C')), 5), again = read(league(night('12A', '56C')), 8, first), second = read(league(night('56C', '12A')), 12, again), third = read(league(night('77D', '12A')), 19, second), last = read(league(night('77D', '12A')), 20, third);
  assert.deepEqual([first, again, second, third, last].map((event) => event.divisions[0].matches.length), [2, 2, 4, 6, 6]);
  assert.deepEqual(last.divisions[0].matches.map((match) => match.scheduled.slice(0, 10)), ['2026-12-05', '2026-12-05', '2026-12-12', '2026-12-12', '2026-12-19', '2026-12-19']);
  assert.equal(new Set(last.divisions[0].matches.map((match) => match.id)).size, 6);
});

test('contact details stay on the RECF page', () => {
  const [general] = readEvent(page(matches), {id: 9, season: 902026}).sections;
  assert.match(general.text, /Doors at 7 & food/);
  assert.doesNotMatch(general.text, /@|555/);
});

test('a page that is not an event gives nothing', () => assert.equal(readEvent('<h1>Try again later</h1>', {id: 9, season: 902026}), null));

test('a match keeps its own week in a league that meets every Saturday', () => {
  const league = {startDate: '2026-11-01', endDate: '2027-01-30', zone: 'EST'};
  assert.equal(matchTime('Sat 10:00 am', league, Date.UTC(2026, 11, 12, 20)), '2026-12-12T15:00:00.000Z');
  assert.equal(matchTime('Sat 10:00 am', league, Date.UTC(2026, 11, 17)), '2026-12-12T15:00:00.000Z');
  assert.equal(matchTime('', league, Date.now()), null);
  assert.equal(zoneOffset('PDT', '2026-12-05'), -480, 'the zone follows the day, not the label');
  assert.equal(zoneOffset('UTC+8', '2026-12-05'), 480);
});

test('teams and rounds are told apart', () => {
  assert.equal(teamCode('Achieve_40217S Scourge'), '40217S');
  assert.notEqual(teamId('07935A'), teamId('7935A'));
  assert.notEqual(teamId('1A'), teamId('1B'));
  // The names the bracket and the statistics go by.
  assert.deepEqual(['R32 1-1', 'R16 1-1', 'QF 1-1', 'SF 1-1', 'F 1-1'].map((text) => matchRound(text).round), ['round32', 'round16', 'quarterfinals', 'semifinals', 'finals']);
  assert.deepEqual([matchRound('R16 1-8').name, matchRound('QF 3-2').name, matchRound('Q12').name, matchRound('Solo')], ['R16 #8-1', 'QF #2-3', 'Qualifier #12', null]);
});

test('the list gives each event once, with its page count', () => {
  const html = '<div class="col event-card"><a class="stretched-link" href="/Events/Details/77">Bay &amp; Co</a><span>Ended</span><p class="ec-code text-body">ACH20269541 </p></div><p>Page 1 of 16</p>';
  assert.deepEqual(readList(html), {events: [{id: 77, name: 'Bay & Co', code: 'ACH20269541', ended: true}], pages: 16});
});

test('final results are left alone, events that are on come first', () => {
  const now = Date.UTC(2026, 11, 12, 18), saved = (day, hours, final = false) => ({final, readAt: new Date(now - hours * 36e5).toISOString(), event: {start: day + 'T05:00:00.000Z', end: day + 'T05:00:00.000Z'}});
  assert.equal(urgency(saved('2026-12-12', 2), {}, now), 0);
  assert.equal(urgency(saved('2026-12-12', .5), {}, now), null);
  assert.equal(urgency(undefined, {ended: true}, now), 1);
  assert.equal(urgency(saved('2026-12-09', 20), {}, now), 2);
  assert.equal(urgency(saved('2026-12-05', 100, true), {}, now), null);
});

test('RECF events and teams are answered from the published files, never by the VEX service', async (t) => {
  const event = readEvent(page(matches), {id: 9, season: 902026, now: Date.UTC(2026, 11, 20)});
  const files = {'recf/902026/ACH20261234.json': event, 'recf/902026/teams.json': {teams: {'12A': ['Gulls', 'Harbor High', 'Texas', 'United States', ['ACH20261234']]}}};
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    const path = String(url).split('/solar-score-data/')[1];
    asked.push(String(url));
    return files[path] ? new Response(JSON.stringify(files[path])) : new Response('', {status: 404});
  });
  const get = async (path) => { const answer = await worker.fetch(new Request('https://skyloft.tech/api/' + path), {SOLAR_API_ORIGIN: 'https://data.example', SOLAR_ORIGIN_TOKEN: 'x'}, {waitUntil() {}}); return [answer.status, await answer.json()]; };
  const [status, body] = await get('event?sku=ACH20261234');
  assert.deepEqual([status, body.matches.length, body.standings.length, body.active], [200, 3, 2, false]);
  assert.equal((await get('event?sku=ACH20261234&roster=1'))[1].length, 1);
  assert.equal((await get('event?sku=ACH20261234&scouting=1'))[1].awards.length, 1);
  assert.equal((await get('event?sku=ACH20269999'))[0], 404);
  const [, team] = await get('team?seasonId=902026&number=12a');
  assert.deepEqual([team.team.teamName, team.matches.length, team.events.length], ['Gulls', 3, 1]);
  assert.equal((await get('team?seasonId=902026&number=99Z&summary=1'))[1].team, null);
  assert.deepEqual(await get('skills?seasonId=902026&gradeLevel=Middle%20School'), [200, []]);
  assert.equal((await get('openskill?seasonId=902026&gradeLevel=All'))[0], 404);
  assert.ok(asked.every((url) => !url.includes('data.example')));
});

test('ranking points are not mistaken for autonomous points, and empty columns go', () => {
  const row = {wins: 3, losses: 1, ties: 0, wp: 8};
  assert.equal(globalThis.solarStats.autoWinPoints(row, false, 204), 2);
  assert.equal(globalThis.solarStats.autoWinPoints(row, false, 902026), null);
  const cols = [{key: 'team', label: 'Team', format: (entry) => entry.team}, {key: 'awp', label: 'AWP', format: (entry) => entry.awp ?? '—'}];
  assert.doesNotMatch(globalThis.solarStats.table([{team: '1A'}, {team: '2B'}], cols), /AWP/);
  assert.match(globalThis.solarStats.table([{team: '1A'}, {team: '2B', awp: 0}], cols), /AWP/);
});
