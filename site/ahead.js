// Insights, Weeks tab: a week still to come. Its events with how strong each field is and who is likely to win,
// and where the best teams are going. Who has signed up comes one event at a time.
globalThis.solarAhead = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting, DAY = 864e5, STEP = 12;
const count = (value) => Number(value || 0).toLocaleString('en-US'), WEIGHT = {Worlds: 0, Signature: 1, Championship: 2, Tournament: 3, Qualifier: 3, League: 4, Scrimmage: 6, 'Skills only': 7};
const weight = (event) => WEIGHT[globalThis.solarLists.levelOf(event)] ?? 5, startOf = (event) => Date.parse(String(event.start).slice(0, 10)), endOf = (event) => Date.parse(String(event.end || event.start).slice(0, 10));
const real = (event) => event.sku && Number.isFinite(startOf(event)) && !/cancell?ed|workshop|volunteer|online challenge/i.test(event.name);
// The events on in the week that begins on the Monday [key], the biggest kinds first.
const during = (calendar, key, now = 0) => { const from = Date.parse(key), to = from + 7 * DAY; return calendar.filter((event) => real(event) && startOf(event) < to && endOf(event) >= from && endOf(event) - startOf(event) < 21 * DAY && endOf(event) + 1.5 * DAY > now).sort((a, b) => weight(a) - weight(b) || startOf(a) - startOf(b) || a.name.localeCompare(b.name)); };
// Mondays of the next [most] weeks that have an event, today's own week first.
function weeks(calendar, today, most = 6) {
  const found = [];
  for (let at = Date.parse(today); found.length < most && at < Date.parse(today) + 120 * DAY; at += 7 * DAY) { const key = new Date(at).toISOString().slice(0, 10); if (during(calendar, key, Date.parse(today)).length) found.push(key); }
  return found;
}
// How strong a field is: the average Solar score of its ten best teams.
function strength(numbers, board) {
  const scores = numbers.map((number) => board?.get(number)?.score).filter(Number.isFinite).sort((a, b) => b - a);
  return scores.length >= 6 ? S.mean(scores.slice(0, 10)) : null;
}
// Teams by rank with every event they go to in the week.
function going(rows, board) {
  const teams = new Map();
  for (const row of rows) for (const number of row.numbers || []) { const rank = board?.get(number)?.rank; if (rank > 0) (teams.get(number) || teams.set(number, {number, rank, events: []}).get(number)).events.push(row.event); }
  return [...teams.values()].sort((a, b) => a.rank - b.rank);
}
const rosters = new Map();
const rosterOf = (sku) => { if (!rosters.has(sku)) rosters.set(sku, recentApi('event', {sku, roster: 1}, 30).then((rows) => Array.isArray(rows) ? rows.map((team) => team.number).filter(Boolean) : null, () => null).then((found) => { if (!found) rosters.delete(sku); return found; })); return rosters.get(sku); };
let run = 0;
async function draw(slot, {season, key, calendar, board, started = false}) {
  const mine = ++run, M = globalThis.solarMatchday, own = globalThis.solarProfile?.team, all = during(calendar, key, Date.now()).map((event) => ({event}));
  let most = STEP;
  const day = (event) => new Date(startOf(event)).toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC'}), alive = () => run === mine && slot.isConnected;
  S.forget('ahead-' + key);
  function show(busy) {
    const rows = all.slice(0, most), known = rows.filter((row) => row.numbers), teams = going(known, board), top = teams.slice(0, 15);
    slot.innerHTML = (started ? '' : '<div class="stats stat-tiles">' + C.tile('Events', count(all.length)) + (known.length ? C.tile('Teams signed up', count(new Set(known.flatMap((row) => row.numbers)).size), known.length < all.length ? 'At the ' + known.length + ' events listed' : '') + C.tile('From the top 100', count(teams.filter((team) => team.rank <= 100).length)) : '') + '</div>') + '<div class="ahead">' +
      C.block(started ? 'Still to come' : 'Events', '', S.table(rows, [
        {key: 'event', label: 'Event', text: true, sort: (row) => all.indexOf(row), low: true, format: ({event}) => eventLink(event.sku, shortEvent(event.name), season) + '<small>' + escape([globalThis.solarLists.levelOf(event), locationText({city: event.location?.city, region: event.location?.region || event.location?.country})].filter(Boolean).join(' · ')) + '</small>'},
        {key: 'day', label: 'Starts', text: true, low: true, sort: ({event}) => startOf(event), format: ({event}) => escape(day(event))},
        {key: 'teams', label: 'Teams', sort: (row) => row.numbers?.length || null, format: (row) => row.numbers ? row.numbers.length ? String(row.numbers.length) : '—' : row.done ? '—' : '<span class="muted">…</span>'},
        {key: 'field', label: 'Field', title: 'The average Solar score of its ten best teams', sort: (row) => row.field ?? null, format: (row) => C.one(row.field)},
        {key: 'best', label: 'Favorites', text: true, sort: (row) => row.favorites?.[0]?.title ?? null, format: (row) => row.favorites?.length ? row.favorites.map((team) => '<span class="ahead-team">' + teamLink(team.number, season) + '<small>' + M.likely(team.title) + '</small></span>').join('') : '—'},
      ], {id: 'ahead-' + key, sort: busy ? 'event' : 'field', down: !busy})) + (all.length > most && !busy ? '<button type="button" class="show-more" data-ahead-more>Show more <span>' + rows.length + ' of ' + count(all.length) + '</span></button>' : '') +
      (top.length && !busy ? C.block('Best teams playing', '', '<ol class="team-list">' + top.map((team) => '<li' + (team.number === own ? ' class="own"' : '') + '>' + teamLink(team.number, season) + '<small>' + team.events.map((event) => eventLink(event.sku, shortEvent(event.name), season)).join(', ') + '</small><b>#' + count(team.rank) + '</b></li>').join('') + '</ol>') : '') + '</div>';
  }
  async function load() {
    const rows = all.slice(0, most).filter((row) => !row.done);
    show(true);
    // Three at a time, so that the event service is never hurried.
    const queue = [...rows];
    await Promise.all([1, 2, 3].map(async () => {
      while (queue.length && alive()) {
        const row = queue.shift();
        row.numbers = await rosterOf(row.event.sku);
        row.done = true;
        if (!alive()) return;
        if (row.numbers?.length) {
          row.field = strength(row.numbers, board);
          const odds = await M.outlookSoon({...row.event, seasonId: Number(season)}, row.numbers, board);
          row.favorites = odds ? [...odds].map(([number, chance]) => ({number, title: chance.title})).sort((a, b) => b.title - a.title).slice(0, 3).filter((team) => team.title >= .03) : [];
        }
      }
    }));
    if (alive()) { S.forget('ahead-' + key); show(false); }
  }
  slot.onclick = (event) => { if (event.target.closest('[data-ahead-more]')) { most += STEP; load(); } };
  if (!all.length) { slot.innerHTML = started ? '' : '<p class="status">No events this week.</p>'; return; }
  await load();
}
return {draw, weeks, during, strength, going};
})();
