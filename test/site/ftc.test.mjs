import assert from 'node:assert/strict';
import {test} from 'node:test';
import '../../site/stats.js';
import worker from '../../site/_worker.js';
import {awardTitle, eventId, place, placeKey, playoffRound, readEvent, sku, urgency, wanted} from '../../scripts/find-ftc.mjs';

const listed = {code: 'USTXQ1', name: ' Harbor Qualifier ', type: 'Qualifier', remote: false, hasMatches: true, start: '2026-12-05', end: '2026-12-05', updatedAt: '', timezone: 'America/Chicago', address: '1 Pier Rd',
  liveStreamURL: 'https://www.youtube.com/@harbor/live', webcasts: ['javascript:alert(1)'], location: {venue: 'Harbor High', city: 'Harbor', state: 'TX', country: 'USA'}};
const side = (totalPoints, autoPoints, penaltyPointsByOpp = 0) => ({totalPoints, autoPoints, dcPoints: totalPoints - autoPoints - penaltyPointsByOpp, penaltyPointsByOpp, swarmRp: true, pollinator1Rp: false, pollinator2Rp: false});
const game = (id, level, series, matchNum, red, blue, scores, dq) => ({id, hasBeenPlayed: Boolean(scores), scheduledStartTime: '2026-12-05T15:00:00.000Z', actualStartTime: scores && '2026-12-05T15:02:00.000Z', tournamentLevel: level, series, matchNum,
  teams: [...red.map((teamNumber, at) => ({alliance: 'Red', station: at ? 'Two' : 'One', teamNumber, dq: teamNumber === dq, onField: true})), ...blue.map((teamNumber, at) => ({alliance: 'Blue', station: at ? 'Two' : 'One', teamNumber, dq: teamNumber === dq, onField: true}))],
  scores: scores ? {red: scores[0], blue: scores[1]} : null});
const team = (teamNumber, stats) => ({teamNumber, team: {name: 'Team ' + teamNumber, schoolName: 'Harbor High', location: {city: 'Harbor', state: 'TX', country: 'USA'}}, stats});
const detail = {teams: [team(11, {rank: 2, rp: 1.5, wins: 1, losses: 1, ties: 0, qualMatchesPlayed: 2, avg: {totalPoints: 55.55, autoPoints: 20}, max: {totalPoints: 90}}), team(22, {rank: 1, rp: 4, wins: 2, losses: 0, ties: 0, qualMatchesPlayed: 2, avg: {totalPoints: 80, autoPoints: 30}, max: {totalPoints: 100}}), team(33, null)],
  awards: [{teamNumber: 11, type: 'Inspire', placement: 2}, {teamNumber: 22, type: 'Inspire', placement: 1}, {teamNumber: 11, type: 'Winner', placement: 2}, {teamNumber: 22, type: 'Winner', placement: 1}, {teamNumber: 33, type: 'DeansListFinalist', placement: 1, personName: 'A Student'}],
  matches: [game(1, 'Quals', 0, 1, [11, 22], [33, 44], [side(90, 36, 20), side(87, 0)], 33), game(2, 'Quals', 0, 2, [11, 33], [22, 44], null),
    game(21001, 'DoubleElim', 1, 1, [11, 22], [33, 44], [side(50, 10), side(40, 10)]), game(22001, 'DoubleElim', 2, 1, [55, 66], [77, 88], [side(50, 10), side(40, 10)]), game(26001, 'DoubleElim', 6, 1, [11, 22], [55, 66], [side(70, 10), side(40, 10)])]};

test('an FTC event becomes the shapes Solar uses', () => {
  const found = readEvent(listed, detail, Date.UTC(2026, 11, 5, 18), {'harbor|tx|usa': [29.9, -95.1]});
  assert.equal(found.event.sku, 'FTC2026USTXQ1');
  assert.deepEqual([found.event.name, found.event.seasonId, found.kind, found.region], ['Harbor Qualifier', 702026, 'Qualifier', 'Texas']);
  assert.deepEqual([found.event.location.latitude, found.event.location.country], [29.9, 'United States']);
  assert.deepEqual(found.webcasts, ['https://www.youtube.com/@harbor/live']);
  const [first, waiting, ...playoffs] = found.divisions[0].matches;
  const [blue, red] = first.alliances;
  assert.deepEqual([red.score, red.parts], [90, {auto: 36, driver: 34, penalty: 20}]);
  assert.equal(red.parts.auto + red.parts.driver + red.parts.penalty, red.score);
  assert.deepEqual(red.bonuses, ['Swarm']);
  assert.deepEqual(blue.disqualifiedTeamIds, [2e10 + 33]);
  assert.equal(waiting.completed, false);
  assert.equal(waiting.alliances[0].score, -1);
  // Four alliances: match 6 is the final.
  assert.deepEqual(playoffs.map((match) => match.name), ['Playoff #1', 'Playoff #2', 'Final #1-1']);
  assert.deepEqual(found.divisions[0].standings.map((row) => [row.rank, row.team.number, row.wp, row.rp, row.averagePoints]), [[1, '22', 8, 4, 80], [2, '11', 3, 1.5, 55.6]]);
  assert.equal(found.roster.length, 3);
  assert.deepEqual(found.awards.map((award) => [award.title, award.recipients]), [['Inspire Award', ['22']], ['Inspire Award, 2nd place', ['11']], ['Winning Alliance', ['22', '11']], ['Dean’s List Finalist', ['33']]]);
  assert.ok(!JSON.stringify(found).includes('A Student'));
  assert.ok(found.divisions[0].matches.every((match) => Number.isSafeInteger(match.id)));
});
test('a match that was never played goes away after the event', () => {
  assert.equal(readEvent(listed, detail, Date.UTC(2026, 11, 20)).divisions[0].matches.length, 4);
});
test('playoffs count when nobody was marked as on the field', () => {
  const absent = {...detail, matches: detail.matches.map((match) => ({...match, teams: match.teams.map((team) => ({...team, onField: match.tournamentLevel === 'Quals'}))}))};
  assert.equal(readEvent(listed, absent, Date.UTC(2026, 11, 20)).divisions[0].matches.length, 4);
});
test('the final of a double elimination follows from the number of alliances', () => {
  for (const [alliances, final] of [[2, 2], [4, 6], [6, 10], [8, 14]]) {
    assert.equal(playoffRound('DoubleElim', final - 1, 1, alliances).round, 'semifinals');
    assert.equal(playoffRound('DoubleElim', final, 1, alliances).name, 'Final #1-1');
    assert.equal(playoffRound('DoubleElim', final + 1, 1, alliances).name, 'Final #1-2');
  }
  assert.equal(playoffRound('Finals', 1, 2, 2).name, 'Final #1-2');
});
test('an FTC final goes to the alliance that lost less, and a disqualified alliance loses', () => {
  const {alliances, played, winnerOf} = globalThis.solarStats, champions = (matches) => alliances(played(readEvent(listed, {...detail, matches}, Date.UTC(2026, 11, 20)).divisions[0].matches)).filter((row) => row.champion).map((row) => row.teams.join());
  const a = [11, 22], b = [33, 44], c = [55, 66], win = [side(50, 10), side(40, 10)], lose = [win[1], win[0]];
  const road = [game(21001, 'DoubleElim', 1, 1, b, c, win), game(22001, 'DoubleElim', 2, 1, a, [77, 88], win), game(23001, 'DoubleElim', 3, 1, c, [77, 88], win), game(24001, 'DoubleElim', 4, 1, a, b, win), game(25001, 'DoubleElim', 5, 1, b, c, win)];
  const first = game(26001, 'DoubleElim', 6, 1, a, b, lose), second = game(27001, 'DoubleElim', 7, 1, a, b, win);
  assert.deepEqual(champions([...road, first]), []);
  assert.deepEqual(champions([...road, first, second]), ['11,22']);
  assert.deepEqual(champions([...road, first, {...second, teams: second.teams.map((team) => ({...team, dq: a.includes(team.teamNumber)}))}]), ['33,44']);
  const sides = (dq) => ({completed: true, round: 'finals', alliances: [{color: 'red', score: 9, teams: [{id: 1}, {id: 2}], disqualifiedTeamIds: dq}, {color: 'blue', score: 5, teams: [{id: 3}]}]});
  assert.deepEqual([winnerOf(sides([])).color, winnerOf(sides([1])).color, winnerOf(sides([1, 2])).color], ['red', 'red', 'blue']);
});
test('places, codes and award names', () => {
  assert.deepEqual([place({city: 'Oslo', state: '03', country: 'Norway'}).region, place({city: 'Perth', state: 'WA', country: 'Australia'}).region, place({city: 'Perth', state: 'ON', country: 'Canada'}).region], ['', '', 'Ontario']);
  assert.equal(placeKey({city: ' Harbor ', state: 'TX', country: 'USA'}), 'harbor|tx|usa');
  assert.equal(placeKey({city: '', state: 'TX', country: 'USA'}), '');
  assert.equal(sku('ustxq1'), 'FTC2026USTXQ1');
  assert.notEqual(eventId('USTXQ1'), eventId('USTXQ2'));
  assert.equal(awardTitle({type: 'Think', placement: 1}), 'Think Award');
});
test('events that are on are read first, finished ones seldom', () => {
  const now = Date.UTC(2026, 11, 5, 18), saved = (hours) => ({readAt: new Date(now - hours * 36e5).toISOString(), divisions: [{matches: [1]}]});
  assert.equal(urgency(undefined, listed, now), 1);
  assert.equal(urgency(saved(2), listed, now), 0);
  assert.equal(urgency(saved(.5), listed, now), null);
  assert.equal(urgency(saved(30), {...listed, start: '2026-10-01', end: '2026-10-01'}, now), null);
  assert.equal(wanted({...listed, type: 'Kickoff'}), false);
  assert.equal(wanted({...listed, hasMatches: false, end: '2026-11-01'}), true);
  const old = {...listed, start: '2026-10-01', end: '2026-10-01'}, won = {...saved(30), awards: [{title: 'Winning Alliance'}], divisions: [{matches: [{roundCode: 2}]}]};
  assert.equal(urgency(won, old, now), 2);
  assert.equal(urgency({...won, divisions: [{matches: [{roundCode: 2}, {roundCode: 5}]}]}, old, now), null);
});

const asked = async (path, files) => {
  const before = globalThis.fetch;
  globalThis.fetch = async (url) => { const found = files[String(url).split('/solar-score-data/')[1]]; return found ? Response.json(found) : new Response('', {status: 404}); };
  try { return await worker.fetch(new Request('https://solar.test' + path), {}, {waitUntil() {}}); } finally { globalThis.fetch = before; }
};
test('the site answers for FTC events and teams', async () => {
  const page = readEvent(listed, detail, Date.UTC(2026, 11, 5, 18)), at = 'ftc/702026/';
  const files = {[at + 'FTC2026USTXQ1.json']: page, [at + 'teams.json']: {teams: {11: ['Team 11', 'Harbor High', 'Texas', 'United States', ['FTC2026USTXQ1']]}}, [at + 'webcasts.json']: {FTC2026USTXQ1: ['https://www.youtube.com/@harbor/live']}};
  const event = await (await asked('/api/event?sku=FTC2026USTXQ1', files)).json();
  assert.equal(event.matches.length, 5);
  assert.equal(event.source, 'https://ftc-events.firstinspires.org/2026/USTXQ1');
  const found = await (await asked('/api/team?seasonId=702026&number=11', files)).json();
  assert.deepEqual([found.team.teamName, found.matches.length, found.events.length], ['Team 11', 4, 1]);
  assert.deepEqual(await (await asked('/api/skills?seasonId=702026&gradeLevel=High%20School', files)).json(), []);
  assert.deepEqual(Object.keys(await (await asked('/api/webcasts?seasonId=702026', files)).json()), ['FTC2026USTXQ1']);
  assert.equal((await asked('/api/event?sku=FTC2026NOPE', files)).status, 404);
});

test('a busy data store is asked again and never reads as a missing event', async () => {
  const page = readEvent(listed, detail, Date.UTC(2026, 11, 5, 18)), before = globalThis.fetch, statuses = async (answers) => {
    let asks = 0;
    globalThis.fetch = async () => { const status = answers[Math.min(asks++, answers.length - 1)]; return status === 200 ? Response.json(page) : new Response('', {status}); };
    try { return [(await worker.fetch(new Request('https://solar.test/api/event?sku=FTC2026USTXQ1'), {}, {waitUntil() {}})).status, asks]; } finally { globalThis.fetch = before; }
  };
  assert.deepEqual(await statuses([503, 503, 200]), [200, 3]);
  assert.deepEqual(await statuses([503]), [503, 4]);
  assert.deepEqual(await statuses([404]), [404, 1]);
});
