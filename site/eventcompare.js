// Tools, Research, Compare events: up to four events side by side, to choose where to go. How strong each field
// is, who is likely to win, what your team can expect there, and which teams go to more than one of them.
globalThis.solarEventCompare = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting, MOST = 4, DAY = 864e5;
const count = (value) => Number(value || 0).toLocaleString('en-US'), plain = (text) => String(text || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const over = (event) => Date.parse(event.end || event.start) + DAY < Date.now();
// Events whose name, city or region has every word that was typed; the ones still to come first.
function found(calendar, text, taken = []) {
  const words = plain(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean), now = Date.now();
  if (!words.length || words.join('').length < 2) return [];
  const away = (event) => Math.abs(Date.parse(event.start) - now) + (over(event) ? 200 * DAY : 0);
  return calendar.filter((event) => event.sku && !taken.includes(event.sku) && !/cancell?ed/i.test(event.name) && (() => { const own = plain([event.name, event.sku, event.location?.city, event.location?.region, event.location?.country].join(' ')); return words.every((word) => own.includes(word)); })())
    .sort((a, b) => away(a) - away(b)).slice(0, 8);
}
// What a field of teams looks like: null without enough results.
function field(numbers, board) {
  const rows = numbers.map((number) => board?.get(number)).filter(Boolean), ranked = rows.filter((row) => row.rank > 0).sort((a, b) => a.rank - b.rank), scores = rows.map((row) => row.score).filter(Number.isFinite).sort((a, b) => b - a), skills = rows.map((row) => row.combinedScore).filter((score) => score > 0);
  return {teams: numbers.length, top: ranked.filter((row) => row.rank <= 100).length, best: ranked.slice(0, 3).map((row) => ({number: row.teamNumber, rank: row.rank})), strength: scores.length >= 6 ? S.mean(scores.slice(0, 10)) : null, median: ranked.length ? Math.round(S.median(ranked.map((row) => row.rank))) : null, skills: skills.length ? Math.max(...skills) : null};
}
// Teams on more than one of the lists, best first.
function shared(lists, board) {
  const at = new Map();
  lists.forEach((numbers, index) => { for (const number of new Set(numbers || [])) (at.get(number) || at.set(number, []).get(number)).push(index); });
  return [...at].filter(([, events]) => events.length > 1).map(([number, events]) => ({number, events, rank: board?.get(number)?.rank || null})).sort((a, b) => b.events.length - a.events.length || (a.rank || 1e9) - (b.rank || 1e9));
}
function open(body, season, args = []) {
  const M = globalThis.solarMatchday, L = globalThis.solarLists, T = globalThis.solarTools, about = new Map();
  let chosen = [...new Set(args.map((sku) => String(sku).toUpperCase()).filter((sku) => /^[A-Z0-9-]{5,30}$/.test(sku)))].slice(0, MOST), own = globalThis.solarProfile?.team || '', calendar, board, past, next = [], run = 0;
  body.innerHTML = '<div class="research"><div class="field-row event-picks"></div><div class="research-found">' + (chosen.length ? skeletonTable(['', '', ''], 8) : '') + '</div></div>';
  const top = body.querySelector('.event-picks'), out = body.querySelector('.research-found');
  const eventOf = (sku) => calendar?.find((event) => event.sku === sku);
  const nameOf = (event) => shortEvent(event.name) + (L.gradeNote(event) ? ' · ' + L.gradeNote(event) : '');
  function controls() {
    top.innerHTML = '<div class="named-field"><small>' + (chosen.length ? 'Add an event' : 'Event') + '</small><div class="team-field"><input type="text" data-event-find placeholder="Name, city or state" aria-label="Add an event" autocomplete="off" spellcheck="false"' + (chosen.length >= MOST ? ' disabled' : '') + '><small></small><div class="suggestions" hidden></div></div></div>' +
      '<div class="named-field"><small>Your team</small>' + T.field('team', own, board, 'Your team') + '</div>';
    T.wireFields(top.lastElementChild, board, (slot, value) => { own = value; document.activeElement?.blur(); controls(); draw(); load(); });
    const input = top.querySelector('[data-event-find]'), list = top.querySelector('.suggestions');
    input.oninput = () => {
      const rows = calendar ? found(calendar, input.value, chosen) : [];
      list.hidden = !rows.length;
      list.innerHTML = rows.map((event) => '<button type="button" data-event-pick="' + escape(event.sku) + '"><strong>' + escape(nameOf(event)) + '</strong><span></span><small>' + escape(dateRange(event)) + '</small></button>').join('');
    };
    input.onkeydown = (event) => {
      if (event.key === 'Enter') { event.preventDefault(); list.querySelector('button')?.click(); }
      else if (event.key === 'ArrowDown' && !list.hidden) { event.preventDefault(); list.querySelector('button').focus(); }
      else if (event.key === 'Escape') list.hidden = true;
    };
    list.onkeydown = (event) => {
      if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
      event.preventDefault();
      const items = [...list.querySelectorAll('button')], to = items.indexOf(document.activeElement) + (event.key === 'ArrowDown' ? 1 : -1);
      if (to < 0) input.focus(); else items[Math.min(to, items.length - 1)].focus();
    };
    input.onblur = () => setTimeout(() => { if (!list.contains(document.activeElement)) list.hidden = true; }, 150);
  }
  function choose(list) {
    chosen = [...new Set(list)].slice(0, MOST);
    history.replaceState(history.state, '', '/#tools/versus' + chosen.map((sku) => '/' + encodeURIComponent(sku)).join(''));
    routed = location.href;
    controls();
    draw();
    load();
  }
  const wait = '<span class="muted">…</span>', none = '—';
  // [name, what an event shows, a number to mark the best by (own team only)]
  const LINES = [
    ['When', ({event}) => escape(dateRange(event)) + '<small>' + (over(event) ? 'Finished' : L.whenSaid(event)) + '</small>'],
    ['Where', ({event}) => escape(locationText({city: event.location?.city, region: event.location?.region || event.location?.country}))],
    ['Kind', ({event}) => escape([L.levelOf(event), S.eventGrade(event.name) === 'Blended' ? '' : S.eventGrade(event.name)].filter(Boolean).join(', '))],
    ['Teams', ({field: row}) => row ? row.teams ? count(row.teams) : 'Not posted yet' : wait],
    ['From the top 100', ({field: row}) => row ? row.teams ? row.top : none : wait],
    ['Middle Solar rank', ({field: row}) => row ? row.median ? '#' + count(row.median) : none : wait],
    ['Ten best teams, Solar score', ({field: row}) => row ? C.one(row.strength) : wait],
    ['Best teams', ({field: row}) => row ? row.best.map(({number, rank}) => teamLink(number, season) + ' <span class="muted">#' + count(rank) + '</span>').join('<br>') || none : wait],
    [isRecf(season) ? 'Best Solo score going' : 'Best Skills score going', ({field: row}) => row ? row.skills ? C.whole(row.skills) : none : wait, null, () => !isFtc(season)],
    ['Likely winners', ({event, odds}) => over(event) ? none : odds === undefined ? wait : odds ? [...odds].sort((a, b) => b[1].title - a[1].title).slice(0, 3).map(([number, row]) => teamLink(number, season) + ' <span class="muted">' + M.likely(row.title) + '</span>').join('<br>') : none],
    ['seeds', ({event, mine}) => over(event) ? none : mine === undefined ? wait : mine ? M.span(mine) : none, ({mine}) => mine ? -(mine.low + mine.high) : null, () => own],
    ['makes playoffs', ({event, mine}) => over(event) ? none : mine === undefined ? wait : mine ? M.likely(mine.picked) : none, ({mine}) => mine ? mine.picked : null, () => own],
    ['wins it', ({event, mine}) => over(event) ? none : mine === undefined ? wait : mine ? M.likely(mine.title) : none, ({mine}) => mine ? mine.title : null, () => own],
    ['Average score', ({facts}) => facts ? C.whole(facts.average) : none, null, (rows) => rows.some(({facts}) => facts)],
    ['High score', ({facts}) => facts ? C.whole(facts.high) : none, null, (rows) => rows.some(({facts}) => facts)],
    ['Won by', ({facts}) => facts?.champions ? facts.champions.split(' ').map((number) => teamLink(number, season)).join(' ') : none, null, (rows) => rows.some(({facts}) => facts)],
    ['Last year’s champions', ({before}) => before === undefined ? wait : before ? before.teams.map((number) => teamLink(number, before.season)).join(' ') + (before.high ? '<small>High score ' + C.whole(before.high) + '</small>' : '') : none, null, (rows) => isVex(season) && rows.some(({before}) => before !== null)],
  ];
  function draw() {
    if (!calendar) return;
    if (!chosen.length) {
      out.innerHTML = next.length ? '<div class="list-starts"><small>Coming up</small><span class="picks">' + next.map((event) => '<button type="button" data-event-pick="' + escape(event.sku) + '">' + escape(nameOf(event)) + '</button>').join('') + '</span></div>' : '';
      return;
    }
    const rows = chosen.map((sku) => ({sku, event: eventOf(sku), facts: past?.get(sku), ...about.get(sku)})), known = rows.filter((row) => row.event);
    const cells = ([name, says, value, wanted]) => {
      if (wanted && !wanted(known)) return '';
      const values = value ? known.map(value) : [], best = values.filter(Number.isFinite).length > 1 && new Set(values.filter(Number.isFinite)).size > 1 ? Math.max(...values.filter(Number.isFinite)) : null;
      return '<tr><th scope="row">' + (value && own ? escape(own) + ' ' : '') + name + '</th>' + known.map((row, index) => '<td' + (best !== null && values[index] === best ? ' class="best"' : '') + '>' + says(row) + '</td>').join('') + '</tr>';
    };
    const both = shared(known.map((row) => row.numbers), board);
    out.innerHTML = '<div class="stat-table compare-table event-compare"><div class="table-wrap"><table><thead><tr><th scope="col"></th>' + known.map(({event}) => '<th scope="col">' + eventLink(event.sku, nameOf(event), season) + '<button type="button" class="clear-field" data-event-drop="' + escape(event.sku) + '" aria-label="Remove ' + escape(nameOf(event)) + '">×</button></th>').join('') + '</tr></thead><tbody>' + LINES.map(cells).join('') + '</tbody></table></div></div>' +
      '<p class="tool-actions"><button type="button" class="quiet-button" data-event-send>Copy link</button></p>' +
      (both.length ? C.block(known.length > 2 ? 'Going to more than one' : 'Going to both', '', S.table(both, [
        {...C.teamColumn(season), format: (row) => teamLink(row.number, season) + '<small>' + escape(board?.get(row.number)?.teamName || '') + '</small>'},
        {key: 'rank', label: 'Solar rank', low: true, sort: (row) => row.rank, format: (row) => row.rank ? '#' + count(row.rank) : none},
        ...(known.length > 2 ? [{key: 'events', label: 'Events', text: true, sort: (row) => row.events.length, format: (row) => row.events.map((index) => escape(nameOf(known[index].event))).join('<br>')}] : []),
      ], {id: 'event-both', sort: 'rank', limit: 12, rowAttributes: (row) => row.number === own ? 'class="own"' : ''})) : '');
  }
  async function load() {
    const mine = ++run, alive = () => mine === run && body.isConnected;
    await Promise.all(chosen.map(async (sku) => {
      const event = eventOf(sku), known = about.get(sku) || {};
      if (!event) return;
      const keep = (more) => { about.set(sku, {...about.get(sku), ...more}); if (alive()) draw(); };
      if (!known.numbers) {
        const roster = await recentApi('event', {sku, roster: 1}, 30).then((rows) => Array.isArray(rows) ? rows.map((team) => team.number).filter(Boolean) : [], () => []);
        keep({numbers: roster, field: field(roster, board)});
      }
      if (!alive()) return;
      const {numbers} = about.get(sku);
      if (!over(event) && about.get(sku).own !== own) {
        // The odds count the own team in, signed up or not.
        const odds = numbers.length ? await M.outlookSoon({...event, seasonId: Number(season)}, numbers, board) : null;
        const with_ = own && numbers.length && !numbers.includes(own) && board?.has(own) ? await M.outlookSoon({...event, seasonId: Number(season)}, [...numbers, own], board) : odds;
        keep({odds, mine: own ? with_?.get(own) || null : null, own});
      }
      if (alive() && isVex(season) && about.get(sku).before === undefined) {
        let before = null;
        await globalThis.solarPastYears.history({...event, seasonId: Number(season)}, (year) => { const teams = year.found?.champions.length ? year.found.champions : year.found?.winners.flatMap((row) => row.teams) || []; if (teams.length) before = {season: year.id, teams, high: year.found.high}; return false; }).catch(() => {});
        keep({before});
      }
    }));
  }
  body.onclick = (event) => {
    const pick = event.target.closest('[data-event-pick]'), drop = event.target.closest('[data-event-drop]');
    if (pick) choose([...chosen, pick.dataset.eventPick]);
    else if (drop) choose(chosen.filter((sku) => sku !== drop.dataset.eventDrop));
    else if (event.target.closest('[data-event-send]')) shareLink(event.target, location.origin + '/#tools/versus/' + chosen.join('/'), 'Events side by side');
  };
  S.forget('event-both');
  controls();
  Promise.all([C.seasonBoard(season), recentApi('events', {seasonId: season}, 10).catch(() => []), C.seasonFile('trends', season).catch(() => null)]).then(async ([ranks, events, trends]) => {
    if (!body.isConnected) return;
    [board, calendar, past] = [ranks, events || [], trends ? C.seasonEvents(trends) : null];
    chosen = chosen.filter(eventOf);
    next = L.biggest(calendar, 8);
    controls();
    draw();
    load();
    const coming = own ? await L.nextEvents(season, own).catch(() => []) : [];
    if (coming?.length && body.isConnected) { next = [...coming.map((event) => eventOf(event.sku)).filter(Boolean), ...next].filter((event, index, all) => all.findIndex((other) => other.sku === event.sku) === index).slice(0, 10); if (!chosen.length) draw(); }
  });
}
return {open, found, field, shared};
})();
