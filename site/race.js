// Insights, Weeks, The race: where the best teams of today stood in every week of the season, by the points
// each one adds to an alliance. From the season's history (progress/<season>.json).
globalThis.solarRace = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting, DAY = 864e5;
const count = (value) => Number(value || 0).toLocaleString('en-US');
// [paths]: number → [{at, value}…] oldest first. For each week's end the place of every team with [least]
// events by then.
function standings(paths, ends, least = 2) {
  const now = new Map(), next = new Map([...paths.keys()].map((number) => [number, 0]));
  return ends.map((end) => {
    for (const [number, steps] of paths) {
      let at = next.get(number);
      while (at < steps.length && steps[at].at < end) at++;
      next.set(number, at);
      if (at >= least) now.set(number, steps[at - 1].value);
    }
    return new Map([...now].sort((a, b) => b[1] - a[1]).map(([number], index) => [number, index + 1]));
  });
}
// The top places evenly spaced, everything below closer and closer together: 0 at first, 1 at [worst].
const TOP = .72;
const height = (rank, shown, worst) => rank <= shown ? TOP * (rank - 1) / Math.max(1, shown - 1) : TOP + (1 - TOP) * Math.log(rank / shown) / Math.log(Math.max(worst, shown + 1) / shown);
// Who was ahead for how long.
function held(weeks, most) {
  const found = new Map();
  for (const ranks of weeks) for (const [number, rank] of ranks) { if (rank > most) break; found.set(number, (found.get(number) || 0) + 1); }
  return [...found].sort((a, b) => b[1] - a[1]);
}
// The biggest climbs over the last [back] weeks into the first [within] places.
function climbs(weeks, back = 4, within = 100) {
  const now = weeks.at(-1), before = weeks.at(-1 - back);
  return !before ? [] : [...now].filter(([number, rank]) => rank <= within && before.get(number) > rank).map(([number, rank]) => ({number, rank, from: before.get(number)})).sort((a, b) => b.from / b.rank - a.from / a.rank);
}

const homeOf = (row) => row?.eventRegion || row?.region || row?.country || '', chosen = {season: 0, region: '', shown: 10}, kept = new Map();
async function historyOf(season) {
  if (!kept.has(season)) {
    const file = await C.seasonFile('progress', season);
    if (!file?.teams) return null;
    const {path, last} = S.openProgress(file), paths = new Map(Object.keys(file.teams).map((number) => [number, path(number)]).filter(([, steps]) => steps.length));
    const from = Math.min(...[...paths.values()].map((steps) => steps[0].at)), ends = [];
    // Weeks end with their Sunday.
    for (let end = Date.parse(globalThis.solarWeeks.mondayOf(from + 12 * 36e5)) + 7 * DAY; end < last + 7 * DAY; end += 7 * DAY) ends.push(end);
    kept.set(season, {paths, ends});
  }
  return kept.get(season);
}
const day = (time) => new Date(time).toLocaleDateString('en-US', {month: 'short', day: 'numeric', timeZone: 'UTC'});
const weekOf = (end) => globalThis.solarWeeks.named(new Date(end - 7 * DAY).toISOString().slice(0, 10));

function draw(holder, weeks, ends, numbers, {own, season, shown, tip}) {
  const wide = holder.clientWidth, small = wide < 600, left = small ? 34 : 46, right = small ? 74 : 132, top = 16, tall = top + 34 * (shown - 1) / TOP + 34, inner = tall - top - 34;
  const worst = Math.max(shown + 1, ...weeks.flatMap((ranks) => numbers.map((number) => ranks.get(number) || 0))), x = (at) => left + (wide - left - right) * (ends.length > 1 ? at / (ends.length - 1) : 1), y = (rank) => top + inner * height(rank, shown, worst);
  const places = numbers.map((number) => ({number, points: weeks.map((ranks, at) => ({at, rank: ranks.get(number)})).filter((point) => point.rank)}));
  const line = (points) => points.map((point, index) => { const before = points[index - 1]; if (!before) return 'M' + x(point.at).toFixed(1) + ' ' + y(point.rank).toFixed(1); const middle = ((x(before.at) + x(point.at)) / 2).toFixed(1); return 'C' + middle + ' ' + y(before.rank).toFixed(1) + ' ' + middle + ' ' + y(point.rank).toFixed(1) + ' ' + x(point.at).toFixed(1) + ' ' + y(point.rank).toFixed(1); }).join('');
  const marks = [1, ...(shown > 5 ? [5] : []), shown, 50, 100, 500, 1000, 5000].filter((rank, index, all) => rank <= worst && all.indexOf(rank) === index && (rank <= shown || y(rank) - y(shown) > 16)).filter((rank, index, all) => !index || y(rank) - y(all[index - 1]) > 13);
  const months = ends.map((end, at) => ({at, name: new Date(end - 7 * DAY).toLocaleDateString('en-US', {month: 'short', timeZone: 'UTC'})})).filter((entry, index, all) => !index || entry.name !== all[index - 1].name).filter((entry, index, all) => !all[index + 1] || x(all[index + 1].at) - x(entry.at) > 30);
  const tone = (number) => number === own ? ' own' : numbers.indexOf(number) < 3 ? ' first' : '';
  holder.style.height = tall + 'px';
  holder.innerHTML = '<svg width="' + wide + '" height="' + tall + '" role="img" aria-label="Place of ' + escape(numbers.join(', ')) + ' in each week of the season">' +
    marks.map((rank) => '<line class="grid" x1="' + left + '" x2="' + (wide - right) + '" y1="' + y(rank).toFixed(1) + '" y2="' + y(rank).toFixed(1) + '"/><text x="' + (left - 12) + '" y="' + (y(rank) + 4).toFixed(1) + '" text-anchor="end">' + count(rank) + '</text>').join('') +
    months.map((month) => '<text x="' + x(month.at).toFixed(1) + '" y="' + (tall - 6) + '">' + month.name + '</text>').join('') +
    [...places].reverse().map(({number, points}) => '<g class="runner' + tone(number) + '" data-runner="' + escape(number) + '"><path pathLength="1" d="' + line(points) + '"/>' + points.map((point) => '<circle cx="' + x(point.at).toFixed(1) + '" cy="' + y(point.rank).toFixed(1) + '" r="' + (point === points.at(-1) ? 4 : 2.4) + '"/>').join('') + '</g>').join('') + '</svg>' +
    places.map(({number, points}) => { const at = points.at(-1); return '<a class="runner-name' + tone(number) + '" data-runner="' + escape(number) + '" href="' + teamPath(number, season) + '" style="left:' + (wide - right + 14) + 'px;top:' + y(at.rank).toFixed(1) + 'px">' + escape(number) + '<small>#' + count(at.rank) + '</small></a>'; }).join('') + '<div class="race-tip" hidden></div>';
  const note = holder.querySelector('.race-tip');
  let lit = '', said = '';
  const light = (number) => { if (number === lit) return; lit = number; holder.classList.toggle('lit', Boolean(number)); holder.querySelectorAll('[data-runner]').forEach((item) => item.classList.toggle('on', item.dataset.runner === number)); };
  const clear = () => { light(''); note.hidden = true; said = ''; };
  holder.onpointermove = (event) => {
    const name = event.target.closest?.('.runner-name');
    if (name) { light(name.dataset.runner); note.hidden = true; said = ''; return; }
    const box = holder.getBoundingClientRect(), px = event.clientX - box.left, py = event.clientY - box.top;
    // The nearest place of any team, with a little pull towards the line already lit.
    let best = null;
    for (const {number, points} of places) for (const point of points) { const gap = Math.hypot((px - x(point.at)) * .8, py - y(point.rank)) - (number === lit ? 5 : 0); if (!best || gap < best.gap) best = {gap, number, point}; }
    if (!best || best.gap > 34) { clear(); return; }
    light(best.number);
    const key = best.number + best.point.at;
    if (key !== said) {
      said = key;
      note.innerHTML = '<b>' + escape(best.number) + '</b> #' + count(best.point.rank) + '<small>' + weekOf(ends[best.point.at]) + '</small>' + (tip(best.number, best.point.at) || '');
      note.hidden = false;
      const across = Math.max(0, Math.min(wide - note.offsetWidth, x(best.point.at) - note.offsetWidth / 2)), up = y(best.point.rank) - note.offsetHeight - 12;
      note.style.transform = 'translate(' + across.toFixed(0) + 'px,' + (up < 0 ? y(best.point.rank) + 14 : up).toFixed(0) + 'px)';
    }
  };
  holder.onpointerleave = clear;
  holder.onfocusin = (event) => { const name = event.target.closest('.runner-name'); if (name) light(name.dataset.runner); };
  holder.onfocusout = clear;
}

async function tab(body, state, head) {
  const {season} = state;
  if (chosen.season !== season) Object.assign(chosen, {season, region: ''});
  if (!kept.has(season)) body.innerHTML = head('race') + skeletonTable(['', '', '', ''], 9);
  const [history, board] = await Promise.all([historyOf(season), C.seasonBoard(season)]);
  if (!body.isConnected || state.tab !== 'weeks' || state.args[0] !== 'race') return;
  if (!history) { body.innerHTML = head('race') + '<p class="status">The history is available from the 2026–2027 season on.</p>'; return; }
  const own = globalThis.solarProfile?.team, homes = new Map();
  for (const number of history.paths.keys()) { const home = homeOf(board?.get(number)); if (home) homes.set(home, (homes.get(home) || 0) + 1); }
  const regions = [...homes].filter(([, teams]) => teams >= 10).map(([name]) => name).sort((a, b) => a.localeCompare(b));
  const ready = body.querySelector('.race-out')?.dataset.season === String(season);
  if (!ready) body.innerHTML = head('race', '<select data-race="region" aria-label="Region"><option value="">Everywhere</option>' + regions.map((name) => '<option' + (name === chosen.region ? ' selected' : '') + '>' + escape(name) + '</option>').join('') + '</select><select data-race="shown" aria-label="Teams">' + [5, 10, 15, 20].map((size) => '<option value="' + size + '"' + (size === chosen.shown ? ' selected' : '') + '>Top ' + size + '</option>').join('') + '</select>') + '<div class="week-body stats-page event-section-enter"><div class="race-out"></div></div>';
  const out = body.querySelector('.race-out');
  out.dataset.season = season;
  const show = () => {
    const paths = chosen.region ? new Map([...history.paths].filter(([number]) => homeOf(board?.get(number)) === chosen.region)) : history.paths;
    // The race starts once enough teams have two events behind them.
    const all = standings(paths, history.ends), start = Math.max(0, all.findIndex((ranks) => ranks.size >= Math.min(30, 2 * chosen.shown))), weeks = all.slice(start), ends = history.ends.slice(start), last = weeks.at(-1);
    if (!last?.size || weeks.length < 2) { out.innerHTML = '<p class="status">Not enough events yet.</p>'; return; }
    const best = [...last.keys()].slice(0, chosen.shown), numbers = own && last.has(own) && !best.includes(own) ? [...best, own] : best;
    const list = (title, rows, value, note) => rows.length ? '<section><h3>' + title + '</h3><ol class="team-list">' + rows.map((row) => '<li' + (row.number === own ? ' class="own"' : '') + '>' + teamLink(row.number, season) + '<small>' + note(row) + '</small><b>' + value(row) + '</b></li>').join('') + '</ol></section>' : '';
    const name = (row) => escape(board?.get(row.number)?.teamName || ''), weeksHeld = (most) => held(weeks, most).slice(0, 8).map(([number, times]) => ({number, times})), said = (row) => row.times + (row.times === 1 ? ' week' : ' weeks');
    out.innerHTML = '<section class="stat-block"><h2>By points added</h2><p class="stat-note">How many points a team adds to its alliance, after each week.</p><div class="race"></div></section><div class="insight-columns race-lists">' + list('In first place', weeksHeld(1), said, name) + list('In the top ' + chosen.shown, weeksHeld(chosen.shown), said, name) +
      list('Biggest climbs', climbs(weeks).slice(0, 8), (row) => '#' + count(row.rank), (row) => 'from #' + count(row.from) + ' four weeks ago') + '</div>';
    const holder = out.querySelector('.race'), stepsOf = (number, end) => (history.paths.get(number) || []).filter((step) => step.at < end);
    // Drawn from the first week that has one of these teams.
    const first = Math.min(weeks.length - 2, Math.max(0, weeks.findIndex((ranks) => numbers.some((number) => ranks.has(number))))), seenWeeks = weeks.slice(first), seenEnds = ends.slice(first);
    const paint = () => draw(holder, seenWeeks, seenEnds, numbers, {own, season, shown: Math.min(chosen.shown, best.length), tip: (number, at) => { const step = stepsOf(number, seenEnds[at]).at(-1); return step ? '<small>Adds ' + C.one(step.adds) + '</small>' : ''; }});
    paint();
    let seen = holder.clientWidth;
    new ResizeObserver((_, watcher) => { if (!holder.isConnected) { watcher.disconnect(); return; } if (holder.clientWidth !== seen && holder.clientWidth) { seen = holder.clientWidth; paint(); } }).observe(holder);
  };
  if (!ready) show();
  body.onchange = (event) => { const key = event.target.dataset.race; if (!key) return; chosen[key] = key === 'shown' ? Number(event.target.value) : event.target.value; show(); };
}
return {tab, standings, height, held, climbs};
})();
