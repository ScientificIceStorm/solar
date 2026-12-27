// The Skills tab of an event: every team's best runs, how they compare with its season, and what your team needs
// to pass the ones above. Before the first run: what the registered teams have scored this season.
globalThis.solarSkillsDay = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting, TRIES = 3;
const {tile, whole} = C;
// One row per team, driver and autonomous side by side, ranked as the event ranks them.
function rowsOf(skills) {
  const teams = new Map();
  for (const run of skills || []) {
    if (!run.team?.number || !['driver', 'programming'].includes(run.type)) continue;
    const row = teams.get(run.team.number) || teams.set(run.team.number, {number: run.team.number, rank: Infinity, driver: null, programming: null}).get(run.team.number);
    if (run.rank > 0) row.rank = Math.min(row.rank, run.rank);
    if (!row[run.type] || run.score > row[run.type].score) row[run.type] = run;
  }
  return [...teams.values()].map((row) => ({...row, score: (row.driver?.score || 0) + (row.programming?.score || 0), tries: (row.driver?.attempts || 0) + (row.programming?.attempts || 0)})).sort((a, b) => a.rank - b.rank || b.score - a.score);
}
const left = (run) => Math.max(0, TRIES - (run?.attempts || 0));
// The teams right above [number] and what it takes to pass each, nearest first.
function toPass(rows, number, most = 3) {
  const at = rows.findIndex((row) => row.number === number);
  return at < 1 ? [] : rows.slice(0, at).reverse().filter((row, index, all) => row.score >= rows[at].score && all.findLastIndex((other) => other.score === row.score) === index).slice(0, most).map((row) => ({...row, needs: row.score - rows[at].score + 1}));
}
function html({event, skills, board, roster, mine, over}) {
  const season = event.seasonId, auto = autoWord(season), rows = rowsOf(skills), best = (number) => board?.get(number)?.combinedScore || null, name = (number) => board?.get(number)?.teamName || '';
  const team = {...C.teamColumn(season), format: (row) => teamLink(row.number, season) + '<small>' + escape(name(row.number)) + '</small>'};
  if (!rows.length) {
    const coming = over || !board ? [] : (roster || []).map(({number}) => ({number, row: board.get(number)})).filter(({number}) => best(number));
    return '<p class="status" role="status">' + (over ? 'No skills runs have been posted.' : Date.parse(event.start) > Date.now() ? 'Skills runs are posted once the event starts.' : 'No skills runs posted yet.') + '</p>' + (coming.length < 2 ? '' : C.block('Season bests of the teams coming', '', S.table(coming, [team,
      {key: 'score', label: 'Score', sort: ({row}) => row.combinedScore, format: ({row}) => '<b>' + whole(row.combinedScore) + '</b>'}, {key: 'driver', label: 'Driver', sort: ({row}) => row.driverScore ?? null, format: ({row}) => whole(row.driverScore)},
      {key: 'auto', label: auto, sort: ({row}) => row.programmingScore ?? null, format: ({row}) => whole(row.programmingScore)}], {id: 'skills-coming-' + event.sku, sort: 'score', down: true, limit: 25})));
  }
  const most = (read) => rows.reduce((top, row) => read(row) > read(top) ? row : top), driver = most((row) => row.driver?.score || 0), programming = most((row) => row.programming?.score || 0), tries = S.sum(rows.map((row) => row.tries));
  const tiles = '<div class="stats stat-tiles">' + tile('Teams with a run', rows.length) + tile('Best score', rows.reduce((top, row) => Math.max(top, row.score), 0)) + tile('Best driver', driver.driver?.score ?? 0, '', driver.number) + tile('Best ' + auto.toLowerCase(), programming.programming?.score ?? 0, '', programming.number) + tile('Middle score', whole(S.median(rows.map((row) => row.score)))) + (tries ? tile('Runs', tries) : '') + '</div>';
  const own = rows.find((row) => row.number === mine), open = !over && isVex(season), ahead = own && !over ? toPass(rows, mine) : [];
  const ownBlock = own && !over ? C.block(teamLink(mine, season) + ' here', '', '<div class="skills-own"><p><b>' + (Number.isFinite(own.rank) ? '#' + own.rank : '—') + '</b> with ' + own.score + (open ? '. Runs left: ' + left(own.driver) + ' driver, ' + left(own.programming) + ' ' + auto.toLowerCase() : '') + '.</p>' +
    (ahead.length ? '<ul>' + ahead.map((row) => '<li><b>+' + row.needs + '</b> passes ' + teamLink(row.number, season) + (Number.isFinite(row.rank) ? ' <small class="inline">#' + row.rank + '</small>' : '') + '</li>').join('') + '</ul>' : '') + '</div>') : '';
  const run = (entry) => entry ? '<span class="skills-run"><b>' + escape(entry.score) + '</b>' + (entry.attempts == null ? '' : '<small>' + (open ? left(entry) + ' left' : escape(entry.attempts) + (entry.attempts === 1 ? ' attempt' : ' attempts')) + '</small>') + '</span>' : '—';
  const known = rows.some((row) => best(row.number));
  return tiles + ownBlock + C.block('Every team', '', S.table(rows.map((row) => ({...row, best: best(row.number)})), [
    {key: 'rank', label: 'Rank', low: true, sort: (row) => Number.isFinite(row.rank) ? row.rank : null, format: (row) => Number.isFinite(row.rank) ? String(row.rank) : '—'}, team, {key: 'score', label: 'Score', format: (row) => '<b>' + row.score + '</b>'},
    {key: 'driver', label: 'Driver', sort: (row) => row.driver?.score ?? null, format: (row) => run(row.driver)}, {key: 'programming', label: auto, sort: (row) => row.programming?.score ?? null, format: (row) => run(row.programming)},
    ...(known ? [{key: 'best', label: 'Season best', format: (row) => row.best ? board.get(row.number).eventSku === event.sku || row.best <= row.score ? '<span class="muted">Here</span>' : whole(row.best) : '—'}] : []),
  ], {id: 'skills-' + event.sku, sort: 'rank', limit: 50, rowAttributes: (row) => row.number === mine ? 'class="own"' : ''}));
}
// ---- Excellence Award ----
// Where every team stands in the three rankings judges look at, as a share of the teams there, and the weakest of
// the three. At past events of the 2026-27 season with one Excellence Award, 33 of 38 VEX winners and 42 of 49 RECF
// winners had all three within 40%.
const REACH = .4;
function excellence(standings, skills) {
  const ranked = (standings || []).filter((row) => row.rank > 0 && row.team?.number), size = ranked.length, runs = rowsOf(skills);
  if (size < 8 || !runs.length) return [];
  const places = (read) => { const all = runs.map(read); return new Map(runs.map((row) => [row.number, 1 + all.filter((score) => score > read(row)).length])); };
  const total = places((row) => row.score), auto = places((row) => row.programming?.score || 0), scored = new Set(runs.filter((row) => row.programming?.score > 0).map((row) => row.number));
  return ranked.map((row) => {
    const number = row.team.number, own = [row.rank, total.get(number) ?? null, scored.has(number) ? auto.get(number) : null];
    return {number, matches: own[0], skills: own[1], auto: own[2], size, weakest: own.includes(null) ? null : Math.max(...own) / size};
  }).sort((a, b) => (a.weakest ?? 9) - (b.weakest ?? 9) || a.matches - b.matches);
}
function excellenceHtml({event, standings, skills, awards, board, mine}) {
  const season = event.seasonId, given = (awards || []).filter((award) => /^excellence/i.test(award.title || ''));
  // One division and one award for everyone: what the numbers above were checked on.
  if (isFtc(season) || event.divisions?.length > 1 || given.length > 1) return '';
  const rows = excellence(standings, skills), winners = new Set(given.flatMap((award) => award.recipients || [])), top = (value) => Math.max(1, Math.round(100 * value)) + '%';
  if (!rows.some((row) => row.weakest)) return '';
  const place = (key, label, title) => ({key, label, title, low: true, sort: (row) => row[key], format: (row) => row[key] ? '#' + row[key] + '<small>top ' + top(row[key] / row.size) + '</small>' : '—'});
  return C.block('Excellence Award: how teams stand', (winners.size ? [...winners].filter((number) => rows.some((row) => row.number === number)).map((number) => teamLink(number, season) + ' won it here. ').join('') : '') + 'At ' + (isRecf(season) ? '42 of 49' : '33 of 38') + ' events checked, the winner was in the top 40% of all three rankings.', S.table(rows, [
    {...C.teamColumn(season), format: (row) => teamLink(row.number, season) + '<small>' + (winners.has(row.number) ? 'Won it' : escape(board?.get(row.number)?.teamName || '')) + '</small>'},
    {key: 'weakest', label: 'Weakest', title: 'The lowest of its three places, as a share of the teams here', low: true, sort: (row) => row.weakest, format: (row) => row.weakest ? row.weakest <= REACH ? '<b>top ' + top(row.weakest) + '</b>' : '<span class="muted">top ' + top(row.weakest) + '</span>' : '—'},
    place('matches', 'Matches', 'Qualification ranking'), place('skills', isRecf(season) ? 'Solo' : 'Skills', 'Best driver and autonomous runs together'), place('auto', isRecf(season) ? 'Auto solo' : 'Auto skills', 'Best autonomous run, above zero'),
  ], {id: 'excellence-' + event.sku, sort: 'weakest', limit: 15, rowAttributes: (row) => row.number === mine ? 'class="own"' : ''}));
}
return {html, rowsOf, toPass, excellence, excellenceHtml};
})();
