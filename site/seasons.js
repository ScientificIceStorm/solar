// Tools, Research, Season to season: where last year's best teams are now, and who rose or fell the most. Only
// seasons whose every match Solar has can be chosen.
globalThis.solarSeasons = (() => {
const S = globalThis.solarStats, P = S.plots, C = globalThis.solarScouting, BANDS = [[1, 10], [11, 50], [51, 100], [101, 250], [251, 500], [501, 1000]], LEAST = 5;
const count = (value) => Number(value || 0).toLocaleString('en-US'), homeOf = (row) => row?.eventRegion || row?.region || '';
const shortSeason = (name) => (/(\d{4})\D+\d{2}(\d{2})/.exec(name) || []).slice(1).join('–') || name, gameOf = (name) => shortSeason(name) + (/:\s*(.+)$/.exec(name)?.[1] ? ' ' + /:\s*(.+)$/.exec(name)[1].trim() : '');
// Every team ranked in both seasons with at least a few matches in each: {number, now, then, change}, change being
// places won. One that only played the older one has now: null.
function pairs(now, then, least = LEAST) {
  const enough = (row) => row?.rank > 0 && (row.skill?.matches || 0) >= least, rows = [];
  for (const [number, row] of then) if (enough(row)) { const today = now.get(number); rows.push({number, then: row, now: enough(today) ? today : null, change: enough(today) ? row.rank - today.rank : null}); }
  return rows;
}
// For each band of places then: how many of those teams still play, where the middle one is now, and how many
// are in the best 100.
function bands(rows) {
  return BANDS.map(([from, to]) => {
    const all = rows.filter((row) => row.then.rank >= from && row.then.rank <= to), still = all.filter((row) => row.now);
    return {from, to, teams: all.length, still: still.length, middle: still.length ? Math.round(S.median(still.map((row) => row.now.rank))) : null, top: still.filter((row) => row.now.rank <= 100).length};
  }).filter((row) => row.teams);
}
// Every team of both seasons as a dot: its Solar score then across, now up.
function scatter(rows, year, own) {
  const list = rows.filter((row) => row.now && Number.isFinite(row.now.score) && Number.isFinite(row.then.score)).sort((a, b) => Math.min(a.now.rank, a.then.rank) - Math.min(b.now.rank, b.then.rank)).slice(0, 2500);
  if (list.length < 20) return '';
  const dot = (row) => ({x: row.then.score, y: row.now.score, tip: row.number + (row.now.teamName ? ' · ' + row.now.teamName : '') + '\n' + year + ': ' + C.one(row.then.score) + ', #' + count(row.then.rank) + '\nNow: ' + C.one(row.now.score) + ', #' + count(row.now.rank)}), mine = list.filter((row) => row.number === own);
  const axis = {min: 0, max: 100, ticks: [0, 25, 50, 75, 100].map((at) => [at, String(at)])};
  return P.figure({height: 440, label: 'Solar score now against ' + year, x: {...axis, title: 'Solar score in ' + year}, y: {min: 0, max: 100, unit: 'Solar score now'}, key: [['dot', 'One team'], ['stroke dotted-key', 'Same score as then'], ...(mine.length ? [['dot sun', own]] : [])], note: count(list.length) + ' teams.',
    layers: [{type: 'line', tone: 'dotted', points: [[0, 0], [100, 100]]}, {type: 'dots', size: list.length > 600 ? 2 : 2.8, data: list.filter((row) => row.number !== own).map((row) => ({...dot(row), tone: 'main'}))}, ...(mine.length ? [{type: 'dots', size: 5.5, data: mine.map((row) => ({...dot(row), tone: 'sun'}))}] : [])]});
}
const VIEWS = [['now', 'Best now'], ['then', 'Best then'], ['rose', 'Rose most'], ['fell', 'Fell most'], ['new', 'New this season']];
const state = {than: '', region: '', view: 'now'};
async function open(body, season) {
  body.innerHTML = '<div class="research"><div class="explore-tools"></div><div class="research-found">' + skeletonTable(['', '', '', '', ''], 10) + '</div></div>';
  const tools = body.querySelector('.explore-tools'), out = body.querySelector('.research-found'), own = globalThis.solarProfile?.team;
  const list = (await recentApi('seasons', {}, 600).catch(() => null))?.seasons || [], at = list.findIndex(({id}) => id === Number(season));
  const [now, ...olders] = await Promise.all([C.seasonBoard(season), ...(at < 0 ? [] : list.slice(at + 1, at + 4)).map(async (one) => ({...one, board: await C.seasonBoard(one.id)}))]);
  if (!body.isConnected) return;
  const known = olders.filter((one) => one.board?.size);
  if (!now?.size || !known.length) { out.innerHTML = '<p class="status">No earlier season to compare with yet.</p>'; return; }
  if (!known.some(({id}) => String(id) === state.than)) state.than = String(known[0].id);
  const regions = [...new Set([...now.values()].map(homeOf).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  if (!regions.includes(state.region)) state.region = '';
  const pick = (key, label, options) => '<label class="explore-pick"><small>' + label + '</small><select data-choose="' + key + '" aria-label="' + label + '">' + options.map(([value, name]) => '<option value="' + escape(value) + '"' + (String(value) === state[key] ? ' selected' : '') + '>' + escape(name) + '</option>').join('') + '</select></label>';
  tools.innerHTML = '<div class="picks" role="group" aria-label="Which teams">' + VIEWS.map(([key, name]) => '<button type="button" data-view="' + key + '">' + name + '</button>').join('') + '</div>' + (known.length > 1 ? pick('than', 'Next to', known.map((one) => [one.id, gameOf(one.name)])) : '') + pick('region', 'Region', [['', 'Everywhere'], ...regions.map((name) => [name, name])]);
  function show() {
    const than = known.find(({id}) => String(id) === state.than), then = than.board, year = shortSeason(than.name), all = pairs(now, then), here = (row) => !state.region || homeOf(row.now || row.then) === state.region;
    tools.querySelectorAll('[data-view]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.view === state.view)));
    const fresh = () => [...now].filter(([number, row]) => row.rank > 0 && (row.skill?.matches || 0) >= LEAST && !then.has(number)).map(([number, row]) => ({number, now: row, then: null, change: null}));
    const both = all.filter((row) => row.now && here(row)), rows = state.view === 'new' ? fresh().filter(here) : state.view === 'then' ? all.filter(here) : both;
    const [sort, down] = {now: ['now', false], then: ['then', false], rose: ['change', true], fell: ['change', false], new: ['now', false]}[state.view];
    const top = both.filter((row) => row.now.rank <= 100).length, stayed = both.filter((row) => row.now.rank <= 100 && row.then.rank <= 100).length, mine = all.find((row) => row.number === own);
    const place = (row) => row?.rank ? '#' + count(row.rank) : '—', score = (row) => Number.isFinite(row?.score) ? C.one(row.score) : '—';
    S.forget('season-pairs');
    out.innerHTML = '<div class="stats stat-tiles">' + C.tile('Teams in both seasons', count(both.length)) + (state.region ? '' : C.tile('Top 100 then and now', count(stayed), 'Teams in the best 100 of both seasons')) + C.tile('Top 100 now, outside it then', count(top - stayed)) +
      (mine?.now ? C.tile(escape(own), place(mine.now), '', 'was ' + place(mine.then)) : '') + '</div>' +
      S.table(rows, [
        {...C.teamColumn(season), format: (row) => teamLink(row.number, row.now ? season : than.id) + '<small>' + escape(row.now?.teamName || row.then?.teamName || '') + '</small>'},
        {key: 'now', label: 'Now', low: true, sort: (row) => row.now?.rank || null, format: (row) => '<b>' + place(row.now) + '</b>'},
        ...(state.view === 'new' ? [] : [{key: 'then', label: year, low: true, sort: (row) => row.then?.rank || null, format: (row) => place(row.then)},
          {key: 'change', label: 'Places', title: 'Places won since then', sort: (row) => row.change, file: (row) => row.change, format: (row) => row.change === null ? '—' : row.change > 0 ? '+' + count(row.change) : row.change < 0 ? '−' + count(-row.change) : '0'}]),
        {key: 'score', label: 'Solar score', sort: (row) => row.now?.score ?? null, format: (row) => score(row.now)},
        ...(state.view === 'new' ? [] : [{key: 'before', label: 'Then', title: 'Solar score in ' + year, sort: (row) => row.then?.score ?? null, format: (row) => score(row.then)}]),
        {key: 'record', label: 'Record', sort: (row) => row.now?.skill?.matches ? row.now.skill.wins / row.now.skill.matches : null, format: (row) => row.now?.skill?.matches ? C.record({wins: row.now.skill.wins, losses: row.now.skill.losses, ties: row.now.skill.draws}) : '—'},
        ...(state.view === 'new' ? [] : [{key: 'past', label: 'Record then', sort: (row) => row.then?.skill?.matches ? row.then.skill.wins / row.then.skill.matches : null, format: (row) => row.then?.skill?.matches ? C.record({wins: row.then.skill.wins, losses: row.then.skill.losses, ties: row.then.skill.draws}) : '—'}]),
        {key: 'region', label: 'Region', text: true, sort: (row) => homeOf(row.now || row.then) || null, format: (row) => escape(homeOf(row.now || row.then) || '—')},
      ], {id: 'season-pairs', sort, down, limit: 25, rowAttributes: (row) => row.number === own ? 'class="own"' : ''}) +
      C.block('Then and now', '', scatter(both, year, own)) +
      (state.region ? '' : C.block('Where the best of ' + year + ' are now', 'A number stays with its club, so the students can be different.', S.table(bands(all), [
        {key: 'from', label: 'Place then', text: true, format: (row) => '#' + row.from + ' to ' + count(row.to)},
        {key: 'still', label: 'Still playing', sort: (row) => row.still / row.teams, format: (row) => Math.round(100 * row.still / row.teams) + '%'},
        {key: 'middle', label: 'Middle place now', low: true, format: (row) => row.middle ? '#' + count(row.middle) : '—'},
        {key: 'top', label: 'In the top 100 now', sort: (row) => row.still ? row.top / row.still : null, format: (row) => row.still ? Math.round(100 * row.top / row.still) + '%' : '—'},
      ], {id: 'season-bands', sort: 'from'})));
  }
  tools.onclick = (event) => { const button = event.target.closest('[data-view]'); if (button) { state.view = button.dataset.view; show(); } };
  tools.onchange = (event) => { const key = event.target.dataset.choose; if (key) { state[key] = event.target.value; show(); } };
  show();
}
return {open, pairs, bands, shortSeason, gameOf};
})();
