// Who scouts what: hands an event's robots out to a team's scouts, match by match. Opened from the Scout tab
// (scout.js); kept on this device. Matches and names come from there.
globalThis.solarShifts = (() => {
const KEY = 'solar-shifts:', MOST = 24;
const read = (sku) => { let saved = null; try { saved = JSON.parse(localStorage.getItem(KEY + sku) || 'null'); } catch {} return {names: '', length: 6, own: '', ...saved}; };
const write = (sku, saved) => { try { localStorage.setItem(KEY + sku, JSON.stringify(saved)); } catch {} };
const namesOf = (text) => [...new Set(String(text || '').split(/[\n,;]+/).map((name) => name.trim().slice(0, 30)).filter(Boolean))].slice(0, MOST);
// [games]: [{robots: [number…]}] in the order played. Each scout stays on for [length] matches and then
// makes room for whoever has scouted least. With fewer scouts than robots, the robots seen least come
// first; a scout is given robots new to them, so that nobody's view of a team rests on one person.
function assign(games, names, {length = 6, own = ''} = {}) {
  const watched = new Map(), done = new Map(names.map((name) => [name, 0])), met = new Map(names.map((name) => [name, new Map()]));
  let duty = [], since = 0;
  return games.map((game) => {
    // Your own robot needs no scout, and in your own matches the others still do.
    const robots = game.robots.filter((robot) => robot !== own), wanted = Math.min(robots.length, names.length);
    if (!wanted) return {...game, jobs: []};
    if (!duty.length || since >= length || duty.length < wanted) {
      const before = duty;
      duty = [...names].sort((a, b) => done.get(a) - done.get(b) || before.includes(a) - before.includes(b) || names.indexOf(a) - names.indexOf(b)).slice(0, Math.max(wanted, Math.min(4, names.length)));
      since = 0;
    }
    since++;
    const chosen = robots.map((robot, at) => ({robot, at})).sort((a, b) => (watched.get(a.robot) || 0) - (watched.get(b.robot) || 0) || a.at - b.at).slice(0, wanted).sort((a, b) => a.at - b.at).map(({robot}) => robot);
    const free = [...duty].sort((a, b) => done.get(a) - done.get(b)).slice(0, wanted), jobs = [];
    for (const robot of chosen) {
      free.sort((a, b) => (met.get(a).get(robot) || 0) - (met.get(b).get(robot) || 0) || duty.indexOf(a) - duty.indexOf(b));
      const scout = free.shift();
      jobs.push({robot, scout});
      watched.set(robot, (watched.get(robot) || 0) + 1);
      done.set(scout, done.get(scout) + 1);
      met.get(scout).set(robot, (met.get(scout).get(robot) || 0) + 1);
    }
    return {...game, jobs};
  });
}
const clock = (match) => { const at = Date.parse(match.scheduled || match.started || ''); return at ? new Date(at).toLocaleString([], {weekday: 'short', hour: 'numeric', minute: '2-digit'}) : ''; };
// [state]: the event page's; [games]: its matches in order; [noted]: whether a robot of a match has a note.
function open(holder, {event, games, noted, go}) {
  const saved = read(event.sku);
  let only = '';
  saved.own ||= globalThis.solarProfile?.team || '';
  holder.innerHTML = '<div class="shift-setup"><label>Scouts<textarea rows="4" data-names placeholder="One name on each line" spellcheck="false">' + escape(saved.names) + '</textarea></label><div class="shift-choices"><label>Your team<input type="text" data-own value="' + escape(saved.own) + '" placeholder="None" maxlength="12" autocomplete="off"></label><label>Matches in a row<select data-length aria-label="Matches in a row">' +
    [3, 4, 6, 8, 10, 15].map((length) => '<option' + (length === Number(saved.length) ? ' selected' : '') + '>' + length + '</option>').join('') + '</select></label></div></div><div class="shift-plan"></div>';
  const out = holder.querySelector('.shift-plan');
  function draw() {
    const names = namesOf(saved.names), list = games().filter((match) => match.round === 'qualification').map((match) => ({match, robots: ['red', 'blue'].flatMap((color) => (globalThis.solarStats.side(match, color)?.teams || []).map((team) => team.number))}));
    if (!list.length) { out.innerHTML = '<p class="status">The match schedule has not been posted yet.</p>'; return; }
    if (!names.length) { out.innerHTML = ''; return; }
    if (!names.includes(only)) only = '';
    const plan = assign(list, names, {length: Number(saved.length), own: saved.own}), jobs = plan.flatMap((game) => game.jobs), times = (name) => jobs.filter((job) => job.scout === name).length;
    const cell = (game, color, at) => { const robot = globalThis.solarStats.side(game.match, color)?.teams[at]?.number; if (!robot) return '<td></td>'; const job = game.jobs.find((entry) => entry.robot === robot); return '<td class="' + color + (only && job?.scout !== only ? ' other' : '') + '"><button type="button" data-job="' + escape(game.match.id) + '" data-robot-at="' + escape(robot) + '"><b>' + escape(robot) + '</b><small>' + (job ? escape(job.scout) + (noted(game.match, robot) ? ' ✓' : '') : robot === saved.own ? 'your robot' : '—') + '</small></button></td>'; };
    const most = Math.max(...list.map((game) => Math.max(...['red', 'blue'].map((color) => globalThis.solarStats.side(game.match, color)?.teams.length || 0)))), seats = Array.from({length: most}, (_, at) => at);
    out.innerHTML = '<div class="tool-bar"><span class="picks" role="group" aria-label="Whose matches"><button type="button" data-only="" aria-pressed="' + !only + '">Everyone</button>' + names.map((name) => '<button type="button" data-only="' + escape(name) + '" aria-pressed="' + (name === only) + '">' + escape(name) + ' <small>' + times(name) + '</small></button>').join('') + '</span><span class="tool-actions"><button type="button" class="quiet-button" data-copy-plan>Copy</button><button type="button" class="quiet-button" data-forms title="A page for each scout to fill in by hand">Paper forms</button><button type="button" class="quiet-button" data-print-plan>Print</button></span></div>' +
      '<div class="table-wrap"><table class="shift-table"><thead><tr><th>Match</th>' + ['Red', 'Blue'].map((name) => '<th colspan="' + most + '">' + name + '</th>').join('') + '</tr></thead><tbody>' + plan.filter((game) => !only || game.jobs.some((job) => job.scout === only)).map((game) => '<tr><th scope="row">' + escape(shortMatch(game.match)) + '<small>' + escape(clock(game.match)) + '</small></th>' + ['red', 'blue'].map((color) => seats.map((at) => cell(game, color, at)).join('')).join('') + '</tr>').join('') + '</tbody></table></div>';
    out.plan = plan;
  }
  let typing;
  holder.oninput = (input) => {
    if (input.target.matches('[data-names]')) saved.names = input.target.value; else if (input.target.matches('[data-own]')) saved.own = input.target.value.trim().toUpperCase(); else return;
    write(event.sku, saved);
    clearTimeout(typing);
    typing = setTimeout(draw, 250);
  };
  holder.onchange = (change) => { if (change.target.matches('[data-length]')) { saved.length = Number(change.target.value); write(event.sku, saved); draw(); } };
  holder.onclick = async (click) => {
    const button = click.target.closest('button');
    if (!button) return;
    if (button.matches('[data-forms]')) paper(matchForms(event, out.plan, only ? [only] : namesOf(saved.names)));
    else if ('only' in button.dataset) { only = button.dataset.only; draw(); }
    else if (button.dataset.job) go(button.dataset.job, button.dataset.robotAt);
    else if (button.matches('[data-print-plan]')) printed(event, out.querySelector('.table-wrap').innerHTML, only);
    else if (button.matches('[data-copy-plan]')) {
      const text = out.plan.filter((game) => game.jobs.some((job) => !only || job.scout === only)).map((game) => shortMatch(game.match) + ' ' + clock(game.match) + ': ' + game.jobs.filter((job) => !only || job.scout === only).map((job) => job.scout + ' – ' + job.robot).join(', ')).join('\n');
      await navigator.clipboard.writeText(text).then(() => { button.textContent = 'Copied'; }, () => { button.textContent = 'Could not copy'; });
      setTimeout(() => { button.textContent = 'Copy'; }, 1600);
    }
  };
  draw();
}
// ---- On paper ----
const scoutSheet = (event) => globalThis.solarScout.sheetOf(event.seasonId, event.sku);
const picksLine = (sheet) => sheet.filter(([, , kind]) => kind === 'pick').map(([, , , names, short]) => '<b>' + escape(short) + '</b> ' + names.map((name, at) => at + ' ' + name.toLowerCase()).join(', ')).join('. ');
// A page for each scout: the robots they watch, with a box for everything the form on the site asks.
function matchForms(event, plan, names) {
  const {sheet} = scoutSheet(event);
  return names.map((name) => {
    const rows = plan.flatMap((game) => game.jobs.filter((job) => job.scout === name).map((job) => ({game, robot: job.robot, side: globalThis.solarStats.side(game.match, 'red')?.teams.some((team) => team.number === job.robot) ? 'Red' : 'Blue'})));
    return !rows.length ? '' : '<section class="paper-form"><header><b>' + escape(name) + '</b> ' + escape(shortEvent(event.name)) + '<small>' + picksLine(sheet) + '</small></header><table><thead><tr><th>Match</th><th>Robot</th>' + sheet.map(([, , , , short]) => '<th>' + escape(short) + '</th>').join('') + '<th class="words">Notes</th></tr></thead><tbody>' +
      rows.map(({game, robot, side}) => '<tr><td>' + escape(shortMatch(game.match)) + '</td><td><b>' + escape(robot) + '</b> ' + side + '</td>' + sheet.map(([, , kind]) => '<td>' + (kind === 'tick' ? '<i class="tick-box"></i>' : '') + '</td>').join('') + '<td></td></tr>').join('') + '</tbody></table></section>';
  }).join('');
}
// Every team at the event with what to ask in the pits. [teams]: [[number, name]…].
function pitForms(event, teams) {
  const {able, asked} = scoutSheet(event);
  return '<section class="paper-form pit-form"><header><b>Robots</b> ' + escape(shortEvent(event.name)) + '</header><table><thead><tr><th>Team</th>' + able.map((name) => '<th>' + escape(name) + '</th>').join('') + asked.map(([, name]) => '<th>' + escape(name) + '</th>').join('') + '<th class="words">Notes</th></tr></thead><tbody>' +
    teams.map(([number, name]) => '<tr><td><b>' + escape(number) + '</b> ' + escape(name) + '</td>' + able.map(() => '<td><i class="tick-box"></i></td>').join('') + asked.map(([, , kind]) => '<td>' + (kind === 'tick' ? '<i class="tick-box"></i>' : '') + '</td>').join('') + '<td></td></tr>').join('') + '</tbody></table></section>';
}
// Every team of an event with its season, by number, with room to write: to carry around the pits.
// [rows]: those of the Teams tab.
function guide(event, rows, own = '') {
  const C = globalThis.solarScouting, solo = isRecf(event.seasonId), skilled = rows.some(({row}) => row?.combinedScore), ranks = rows.map(({row}) => row?.rank).filter(Boolean).sort((a, b) => a - b), best = new Set(ranks.slice(0, 10));
  const record = (row) => row?.skill?.matches ? row.skill.wins + '–' + row.skill.losses + (row.skill.draws ? '–' + row.skill.draws : '') : '';
  const columns = [['Rank', ({row}) => row?.rank ? '#' + row.rank.toLocaleString('en-US') : ''], ['Record', ({row}) => record(row)], ['Avg', ({row}) => Number.isFinite(row?.averagePoints) ? C.one(row.averagePoints) : ''], ['High', ({extra}) => extra?.high ?? ''], ['Adds', ({extra}) => Number.isFinite(extra?.adds) ? C.one(extra.adds) : ''],
    ['Auto', ({extra}) => Number.isFinite(extra?.autoPoints) ? C.autoText(extra.autoPoints, event.seasonId) : ''], ...(skilled ? [[solo ? 'Solo' : 'Skills', ({row}) => row?.combinedScore ? row.combinedScore + ' <small>' + (row.driverScore ?? 0) + '+' + (row.programmingScore ?? 0) + '</small>' : '']] : []), ['Titles', ({extra}) => extra?.titles || '']];
  return '<section class="paper-form team-guide"><header><b>' + escape(shortEvent(event.name)) + '</b><small>' + rows.length + ' teams. Bold: the ten highest in the season ranking.</small></header><table><thead><tr><th>Team</th>' + columns.map(([label]) => '<th>' + label + '</th>').join('') + '<th class="words">Notes</th></tr></thead><tbody>' +
    [...rows].sort((a, b) => a.number.localeCompare(b.number, undefined, {numeric: true})).map((entry) => '<tr' + (entry.number === own ? ' class="own"' : '') + '><td' + (best.has(entry.row?.rank) ? ' class="best"' : '') + '><b>' + escape(entry.number) + '</b> ' + escape(entry.team?.teamName || entry.row?.teamName || '') + '</td>' + columns.map(([, read]) => '<td>' + read(entry) + '</td>').join('') + '<td></td></tr>').join('') + '</tbody></table></section>';
}
let shown;
const guideButton = (event, rows) => { shown = {event, rows}; return '<p class="guide-line"><button type="button" class="quiet-button" data-team-guide>Print team guide</button></p>'; };
globalThis.document?.addEventListener('click', (click) => { if (shown && click.target.closest?.('[data-team-guide]')) paper(guide(shown.event, shown.rows, globalThis.solarProfile?.team)); });
function paper(html) {
  document.querySelector('.match-sheets')?.remove();
  const sheet = document.createElement('div');
  sheet.className = 'match-sheets';
  sheet.innerHTML = html;
  document.body.append(sheet);
  document.documentElement.classList.add('print-sheets');
  addEventListener('afterprint', () => { document.documentElement.classList.remove('print-sheets'); sheet.remove(); }, {once: true});
  print();
}
function printed(event, table, only) {
  document.querySelector('.match-sheets')?.remove();
  const sheet = document.createElement('div');
  sheet.className = 'match-sheets shift-print';
  sheet.innerHTML = '<header><b>' + (only ? escape(only) : 'Scouting') + '</b> ' + escape(shortEvent(event.name)) + '</header>' + table;
  document.body.append(sheet);
  document.documentElement.classList.add('print-sheets');
  addEventListener('afterprint', () => { document.documentElement.classList.remove('print-sheets'); sheet.remove(); }, {once: true});
  print();
}
return {assign, namesOf, open, matchForms, pitForms, paper, guide, guideButton};
})();
