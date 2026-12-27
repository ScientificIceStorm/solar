// Tools: practice alliance selection. You are a captain at an event that was really played, with the alliances
// before yours already made. After you pick, every choice shows its chance to win that event.
globalThis.solarDraft = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting, KEY = 'solar-draft:', LEAST = 24, OFFERED = 12;
// Events with enough teams whose playoffs were played, from the season's matches.
function events(found) {
  const seen = new Map();
  for (const game of found?.list || []) {
    const row = seen.get(game.sku) || seen.set(game.sku, {division: game.division, teams: new Set(), playoffs: false}).get(game.sku);
    if (row.division !== game.division) row.split = true;
    row.playoffs ||= game.playoff;
    for (const team of [...game.red, ...game.blue]) row.teams.add(team);
  }
  return [...seen].filter(([, row]) => !row.split && row.playoffs && row.teams.size >= LEAST).map(([sku]) => sku);
}
// One question: a captain among the first eight whose real partner is known. [strength] says how good a team is.
function question(ranked, real, strength, random = Math.random) {
  const rank = new Map(ranked.map((number, at) => [number, at + 1])), pairs = real.filter((row) => row.teams.length === 2 && row.teams.every((team) => rank.has(team)));
  if (pairs.length < 4 || pairs.length !== real.length) return null;
  const at = Math.floor(random() * Math.min(8, pairs.length)), taken = pairs.slice(0, at), mine = pairs[at], gone = new Set([...taken.flatMap((row) => row.teams), mine.teams[0]]);
  const free = ranked.filter((number) => !gone.has(number)), byStrength = [...free].sort((a, b) => strength(b) - strength(a));
  const offered = new Set([mine.teams[1], ...byStrength.slice(0, 7)]);
  for (const number of free) if (offered.size < OFFERED) offered.add(number);
  return {seat: at, captain: mine.teams[0], real: mine.teams[1], count: pairs.length, taken: taken.map((row) => row.teams), picks: Object.fromEntries(taken.map((row) => row.teams)), offered: ranked.filter((number) => offered.has(number)),
    // Only teams that played on: the others may have gone home before the selection.
    order: [...ranked.filter((number) => pairs.some((row) => row.teams.includes(number))), ...ranked.filter((number) => !pairs.some((row) => row.teams.includes(number)))]};
}
// Every offered partner with the chance to win the event, best first.
function answers(asked, strength, odds) {
  const M = globalThis.solarMatchday;
  return asked.offered.map((number) => ({number, title: odds(M.selection(asked.order, asked.count, {...asked.picks, [asked.captain]: number}, strength).alliances)[asked.seat]?.title ?? 0})).sort((a, b) => b.title - a.title);
}
function load(league) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY + league) || 'null'); } catch {}
  const asked = Number.isInteger(saved?.asked) && saved.asked > 0 ? saved.asked : 0;
  return asked ? {asked, points: Math.max(0, Math.min(asked, Number(saved.points) || 0)), best: Math.max(0, Math.min(asked, Math.floor(Number(saved.best)) || 0))} : {asked: 0, points: 0, best: 0};
}
const percent = (value) => value >= .995 ? '>99%' : value < .005 ? '<1%' : Math.round(100 * value) + '%';
async function open(body, league, season) {
  body.innerHTML = skeletonTable(['', '', '', '', ''], 8);
  const [found, board] = await Promise.all([globalThis.solarResearch.games(season), C.seasonBoard(season)]), here = () => body.isConnected && body.dataset.tool === 'draft';
  if (!here()) return;
  const pool = board ? events(found) : [], form = board?.form;
  let record = load(league), now = null, picked = '', turn = 0;
  const known = (number) => { const team = S.teamOf(board, number) || {mean: 25, uncertainty: 25 / 3, rating: 0}; return form && !Number.isFinite(team.value) ? {...team, ...S.formOf(form.teams, number, Date.now())} : team; };
  const strength = (number) => { const team = known(number); return Number.isFinite(team.value) ? S.powerOf(team) : team.rating ?? 0; };
  const odds = (list) => { const M = globalThis.solarMatchday, sides = list.map((row) => [known(row.captain), known(row.partner)]); return (league === 'ftc' && [2, 4, 6, 8].includes(list.length) ? M.doubleOdds : M.titleOdds)(list.length, (a, b) => S.winChance(sides[a], sides[b])); };
  async function next() {
    const own = ++turn;
    picked = ''; now = null;
    body.innerHTML = skeletonTable(['', '', '', '', ''], 8);
    for (let attempt = 0; attempt < 6 && pool.length; attempt++) {
      const [sku] = pool.splice(Math.floor(Math.random() * pool.length), 1), data = await recentApi('event', {sku}, 60).catch(() => null);
      if (!here() || own !== turn) return;
      const games = S.played(data?.matches || []), standings = data?.standings || [], ranked = standings.filter((row) => row.rank > 0).sort((a, b) => a.rank - b.rank).map((row) => row.team.number);
      const asked = data?.event && question(ranked, S.alliances(games, standings), strength);
      if (!asked) continue;
      const lines = new Map(S.teamLines(games.filter(({match}) => match.round === 'qualification'), standings, new Map(), {season}).map((row) => [row.number, row])), real = S.alliances(games, standings)[asked.seat];
      now = {...asked, event: data.event, lines, finish: real.finish, results: answers(asked, strength, odds)};
      break;
    }
    show();
  }
  const name = (number) => board?.get(number)?.teamName || '';
  function show() {
    if (!now) { body.innerHTML = '<p class="status">' + (!board || !found ? 'The season could not load.' : 'No more events to practice with. Open this page again to start over.') + '</p>'; return; }
    const {event, lines, results} = now, chance = new Map(results.map((row, at) => [row.number, {...row, at}])), best = results[0], mine = chance.get(picked), day = new Date(event.start).toLocaleDateString('en-US', {month: 'short', day: 'numeric', timeZone: 'UTC'});
    const rows = now.offered.map((number) => ({...lines.get(number), number})), some = (key) => rows.some((row) => Number.isFinite(row[key])), numeric = (key, label, format, more) => some(key) ? [{key, label, format: (row) => Number.isFinite(row[key]) ? format(row[key]) : '—', ...more}] : [];
    body.innerHTML = '<div class="draft"><p class="call-where">' + eventLink(event.sku, shortEvent(event.name), season) + ', ' + day + '</p><h2>You are ' + escape(now.captain) + ', captain of alliance ' + (now.seat + 1) + '. ' + (picked ? '' : 'Who do you pick?') + '</h2>' +
      (now.taken.length ? '<p class="draft-taken">' + now.taken.map((pair, at) => '<span><b>' + (at + 1) + '</b> ' + pair.map(escape).join(' ') + '</span>').join('') + '</p>' : '') +
      (mine ? '<div class="draft-answer event-section-enter"><p role="status"><b>' + (mine.at === 0 ? 'The best pick' : mine.title >= .85 * best.title ? 'A good pick' : 'There were better ones') + '</b></p><p>' + teamLink(picked, season) + ' gives you a ' + percent(mine.title) + ' chance to win the event' + (mine.at ? ', ' + teamLink(best.number, season) + ' ' + percent(best.title) : '') + '. ' + (picked === now.real ? 'They really did pick ' + escape(picked) : 'They really picked ' + teamLink(now.real, season)) + (now.finish ? ': ' + escape(now.finish.toLowerCase()) : '') + '.</p><button type="button" class="solid-button" data-next>Next event</button></div>' : '') +
      S.table(rows, [...(picked ? [{key: 'title', label: 'Wins it', sort: (row) => chance.get(row.number).title, format: (row) => '<b>' + percent(chance.get(row.number).title) + '</b>'}] : [{key: 'pick', label: '', text: true, sort: (row) => row.rank, format: (row) => '<button type="button" class="draft-pick" data-pick="' + escape(row.number) + '">Pick</button>'}]),
        {...C.teamColumn(season), format: (row) => (picked ? teamLink(row.number, season) : '<b>' + escape(row.number) + '</b>') + '<small>' + escape(name(row.number)) + (picked && row.number === now.real ? ' · their pick' : '') + '</small>'},
        {key: 'rank', label: 'Rank', low: true, format: (row) => String(row.rank ?? '—')}, {key: 'record', label: 'Record', sort: (row) => row.wins - row.losses, format: (row) => C.record(row)}, ...numeric('average', 'Avg', C.one, {title: 'Average alliance score'}), ...numeric('high', 'High', C.whole), ...numeric('opr', 'OPR', C.one, {title: 'Points it adds, worked out from every score there'}), ...numeric('dpr', 'DPR', C.one, {low: true, title: 'Points the other side gets against it'}),
        ...numeric('spread', 'Spread', (value) => '±' + C.one(value), {low: true, title: 'How much its scores change from match to match'}), ...(picked ? [{key: 'season', label: 'Solar rank', low: true, sort: (row) => board.get(row.number)?.rank ?? null, format: (row) => board.get(row.number)?.rank ? '#' + board.get(row.number).rank.toLocaleString('en-US') : '—'}] : []),
      ], {id: 'draft-' + (picked ? 'after' : 'before'), sort: picked ? 'title' : 'rank', down: Boolean(picked), rowAttributes: (row) => row.number === picked ? 'class="own"' : ''}) +
      (record.asked ? '<div class="stats stat-tiles">' + C.tile('Picks made', String(record.asked)) + C.tile('Average pick', Math.round(100 * record.points / record.asked) + '%', 'Your chance to win compared with the best pick’s', 'of the best') + C.tile('Best picks', String(record.best)) + '</div>' : '') + '</div>';
  }
  body.onclick = (event) => {
    const pick = event.target.closest('[data-pick]');
    if (pick && now && !picked) {
      picked = pick.dataset.pick;
      const row = now.results.find((entry) => entry.number === picked), best = now.results[0];
      record = {asked: record.asked + 1, points: record.points + (best.title ? row.title / best.title : 1), best: record.best + (row === best ? 1 : 0)};
      try { localStorage.setItem(KEY + league, JSON.stringify(record)); } catch {}
      S.forget?.('draft-after');
      show();
      body.scrollIntoView({block: 'nearest'});
      body.querySelector('[data-next]').focus({preventScroll: true});
    } else if (event.target.closest('[data-next]')) next();
  };
  next();
}
return {open, events, question, answers, load};
})();
