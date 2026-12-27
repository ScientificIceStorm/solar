// Tools, Who wins?, Live event: call the winner of each match at a real event before it is played, and see
// whether you do better than Solar there. A call can be changed until the match has started.
globalThis.solarCalls = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting, KEY = 'solar-event-calls:', HOUR = 36e5, SHOWN = 8;
const sideOf = (match, color) => match.alliances?.find((entry) => entry.color?.toLowerCase() === color), timeOf = (match) => Date.parse(match.started || match.scheduled || '');
const teamsOf = (match, color) => (sideOf(match, color)?.teams || []).map((team) => String(team.number));
const counts = (match) => match.round !== 'practice' && match.round !== 'none' && ['red', 'blue'].every((color) => teamsOf(match, color).length);
const begun = (match, now = Date.now()) => Boolean(match.completed || match.started && Date.parse(match.started) <= now);
// {match id: {said, solar}} against the results: a tie counts for nobody, and a match Solar had no view on
// counts for you alone.
function settle(calls, matches) {
  const sum = {asked: 0, you: 0, both: 0, yours: 0, solar: 0, apart: 0, won: 0, waiting: 0, rows: []};
  for (const match of matches) {
    const call = calls[match.id];
    if (!call) continue;
    if (!match.completed) { sum.waiting++; continue; }
    const won = S.winnerOf(match), color = won && won.color.toLowerCase(), right = color ? call.said === color : null;
    sum.rows.push({match, call, color, right});
    if (!color) continue;
    sum.asked++; if (right) sum.you++;
    if (!call.solar) continue;
    sum.both++; if (right) sum.yours++; if (call.solar === color) sum.solar++;
    if (call.solar !== call.said) { sum.apart++; if (right) sum.won++; }
  }
  return sum;
}
function read(key) {
  let saved; try { saved = JSON.parse(localStorage.getItem(KEY + key) || '{}'); } catch {}
  return Object.fromEntries(Object.entries(saved && typeof saved === 'object' ? saved : {}).filter(([id, call]) => /^\d+$/.test(id) && ['red', 'blue'].includes(call?.said)).map(([id, call]) => [id, {said: call.said, solar: ['red', 'blue'].includes(call.solar) ? call.solar : null}]));
}
const write = (key, calls) => { try { localStorage.setItem(KEY + key, JSON.stringify(calls)); } catch {} };
// Events on now, or starting within a day. A league that began months ago goes last.
const onNow = (calendar, now = Date.now()) => (calendar || []).filter((event) => event.sku && !/cancell?ed|skills.?only/i.test(event.name) && Date.parse(event.start) - 24 * HOUR <= now && Date.parse(event.end || event.start) + 30 * HOUR >= now)
  .sort((a, b) => Math.abs(Date.parse(a.start) - now) - Math.abs(Date.parse(b.start) - now) || a.name.localeCompare(b.name));
const label = (match) => ({qualification: 'Q' + match.matchNumber, finals: 'Final ' + (match.instance > 1 ? match.instance + '-' : '') + match.matchNumber, semifinals: 'SF ' + match.instance + '-' + match.matchNumber, quarterfinals: 'QF ' + match.instance + '-' + match.matchNumber, round16: 'R16 ' + match.instance + '-' + match.matchNumber}[match.round]) || match.name;
const clock = (match) => Number.isFinite(timeOf(match)) ? new Date(timeOf(match)).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}) : '';

async function open(body, bar, season, sku, leave) {
  body.onclick = (happened) => { const to = happened.target.closest('[data-mode]')?.dataset.mode; if (to && to !== 'live') leave(to); };
  body.innerHTML = bar('') + skeletonTable(['', '', ''], 6);
  const [calendar, board] = await Promise.all([recentApi('events', {seasonId: season}, 10).catch(() => []), C.seasonBoard(season).catch(() => null)]);
  if (!body.isConnected || body.dataset.mode !== 'live') return;
  const near = onNow(calendar), named = sku && calendar?.find((event) => event.sku === sku);
  if (named && !near.includes(named)) near.unshift(named);
  if (!near.length) { body.innerHTML = bar('') + '<p class="status">No events today.</p>'; return; }
  let event = named || near[0], division = '', data = null, failed = false, calls = {}, most = SHOWN, run = 0;
  const key = () => event.sku;
  const place = () => { history.replaceState(history.state, '', '/#tools/calls/' + encodeURIComponent(event.sku)); routed = location.href; };
  async function load(fresh) {
    const mine = ++run;
    if (fresh) { data = null; failed = false; calls = read(key()); most = SHOWN; draw(); }
    const answer = await api('event', {sku: event.sku, ...(division ? {division} : {})}).catch(() => null);
    if (mine !== run || !body.isConnected || body.dataset.mode !== 'live') return;
    if (!answer) { failed = !data; if (failed) draw(); return; }
    data = answer;
    await C.seasonChances(season).then((known) => S.setChances(data.matches, known), () => {});
    if (mine === run && body.isConnected && body.dataset.mode === 'live' && !body.contains(document.activeElement?.closest?.('select'))) draw();
  }
  const button = (match, color) => '<button type="button" class="' + color + '" data-call="' + escape(match.id) + '" data-side="' + color + '" aria-pressed="' + (calls[match.id]?.said === color) + '" aria-label="' + (color === 'red' ? 'Red' : 'Blue') + ' wins: ' + escape(teamsOf(match, color).join(' and ')) + '">' +
    teamsOf(match, color).map((number) => '<span><b>' + escape(number) + '</b>' + (board?.get(number)?.rank ? '<small>#' + board.get(number).rank.toLocaleString('en-US') + '</small>' : '') + '</span>').join('') + '</button>';
  const solarSays = (match) => { const chance = S.redChance(match); return chance === null || chance === .5 || chance === undefined ? null : chance > .5 ? 'red' : 'blue'; };
  function says(match) {
    const call = calls[match.id], chance = S.redChance(match);
    if (!call) return '';
    if (!call.solar) return '<span>Called</span>';
    return '<span>Solar: <b class="' + call.solar + '">' + (call.solar === 'red' ? 'Red' : 'Blue') + '</b>' + (Number.isFinite(chance) ? ' ' + percent(call.solar === 'red' ? chance : 1 - chance) : '') + '</span>';
  }
  function draw() {
    const several = near.length > 1 ? '<label class="explore-pick"><small>Event</small><select data-choose="event" aria-label="Event">' + near.map((one) => '<option value="' + escape(one.sku) + '"' + (one === event ? ' selected' : '') + '>' + escape(shortEvent(one.name)) + '</option>').join('') + '</select></label>' : '';
    const divisions = event.divisions?.length > 1 ? '<label class="explore-pick"><small>Division</small><select data-choose="division" aria-label="Division">' + event.divisions.map((one) => '<option value="' + escape(one.id) + '"' + (String(one.id) === String(division || event.divisions[0].id) ? ' selected' : '') + '>' + escape(one.name) + '</option>').join('') + '</select></label>' : '';
    const top = bar(several + divisions);
    if (!data) { body.innerHTML = top + (failed ? '<p class="status">This event could not load.</p>' : skeletonTable(['', '', ''], 6)); return; }
    const matches = (data.matches || []).filter(counts), next = matches.filter((match) => !begun(match)).sort((a, b) => (timeOf(a) || Infinity) - (timeOf(b) || Infinity) || a.id - b.id), sum = settle(calls, matches), done = sum.rows.sort((a, b) => timeOf(b.match) - timeOf(a.match));
    const share = (part, all) => all ? percent(part / all) : '—';
    body.innerHTML = top + '<p class="call-at">' + eventLink(event.sku, event.name, season) + '</p>' +
      (sum.asked ? '<div class="stats stat-tiles">' + C.tile('You', share(sum.you, sum.asked), '', sum.you + ' of ' + sum.asked) + (sum.both ? C.tile('Solar', share(sum.solar, sum.both), '', sum.solar + ' of ' + sum.both) : '') + (sum.apart ? C.tile('When you disagreed', sum.won + '–' + (sum.apart - sum.won), 'Your calls against Solar’s, where they were different') : '') + C.tile('Still to play', String(sum.waiting)) + '</div>' : '') +
      (next.length ? '<section class="stat-block"><h2>Up next</h2><ul class="call-list">' + next.slice(0, most).map((match) => '<li><span class="call-when"><b>' + escape(label(match)) + '</b><small>' + escape(clock(match)) + '</small></span>' + button(match, 'red') + button(match, 'blue') + '<span class="call-solar-says">' + says(match) + '</span></li>').join('') + '</ul>' + (next.length > most ? '<button type="button" class="quiet-button" data-more-calls>Show ' + Math.min(20, next.length - most) + ' more</button>' : '') + '</section>' :
        '<p class="status">' + (matches.length ? 'Every match has been played.' : 'No matches yet.') + '</p>') +
      (done.length ? '<section class="stat-block"><h2>Your calls</h2>' + S.table(done, [
        {key: 'match', label: 'Match', text: true, sort: (row) => timeOf(row.match) || 0, file: (row) => label(row.match), format: (row) => escape(label(row.match))},
        {key: 'you', label: 'You', text: true, sort: (row) => Number(row.right), format: (row) => (row.call.said === 'red' ? 'Red' : 'Blue') + (row.right === null ? '' : row.right ? ' ✓' : ' ✗')},
        {key: 'solar', label: 'Solar', text: true, sort: (row) => Number(row.call.solar === row.color), format: (row) => row.call.solar ? (row.call.solar === 'red' ? 'Red' : 'Blue') + (row.color ? row.call.solar === row.color ? ' ✓' : ' ✗' : '') : '—'},
        {key: 'red', label: 'Red', text: true, format: (row) => teamsOf(row.match, 'red').map((number) => teamLink(number, season)).join(' ')},
        {key: 'score', label: 'Score', format: (row) => '<b class="red">' + sideOf(row.match, 'red').score + '</b>–<b class="blue">' + sideOf(row.match, 'blue').score + '</b>'},
        {key: 'blue', label: 'Blue', text: true, format: (row) => teamsOf(row.match, 'blue').map((number) => teamLink(number, season)).join(' ')},
      ], {id: 'event-calls', sort: 'match', down: true, limit: 25}) + '</section>' : '');
  }
  body.onclick = (happened) => {
    const pressed = happened.target.closest('button');
    if (pressed?.dataset.mode) { if (pressed.dataset.mode !== 'live') { run++; clearInterval(timer); leave(pressed.dataset.mode); } }
    else if (pressed?.dataset.call) {
      const match = data.matches.find((one) => String(one.id) === pressed.dataset.call), {side} = pressed.dataset;
      if (!match || begun(match)) { load(); return; }
      if (calls[match.id]?.said === side) delete calls[match.id]; else calls[match.id] = {said: side, solar: solarSays(match)};
      write(key(), calls); draw();
      body.querySelector('[data-call="' + match.id + '"][data-side="' + side + '"]')?.focus({preventScroll: true});
    } else if (pressed?.matches('[data-more-calls]')) { most += 20; draw(); }
  };
  body.onchange = (happened) => {
    const {choose} = happened.target.dataset;
    if (choose === 'event') { event = near.find((one) => one.sku === happened.target.value); division = ''; place(); load(true); }
    else if (choose === 'division') { division = happened.target.value; load(true); }
  };
  place(); load(true);
  const timer = setInterval(() => { if (!body.isConnected) clearInterval(timer); else if (!document.hidden && body.dataset.mode === 'live' && Date.parse(event.end || event.start) + 30 * HOUR > Date.now()) load(); }, 60000);
}
return {open, settle, onNow, begun};
})();
