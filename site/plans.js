// Tools: match plans. One plan per match: the four teams and what to expect of them, a field from above to
// draw on with a robot for each, and notes. One sheet for each part of the match. Kept on this device; a link
// carries a whole plan to someone else.
globalThis.solarPlans = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting;
const SHEETS = [['auto', 'Autonomous'], ['driver', 'Driver control'], ['end', 'Endgame']];
const PENS = [['red', '#e5484d', 'Red'], ['blue', '#3b82f6', 'Blue'], ['yellow', '#f5c400', 'Yellow'], ['white', '#ffffff', 'White']];
const SIDES = ['red', 'red', 'blue', 'blue'], TITLE = {red: 'Red', blue: 'Blue'}, MOST = 60;
const FIELDS = {vex: ['/field/top.jpg', 'Override'], recf: ['/field/pinnacle/top.jpg', 'Pinnacle'], ftc: ['/field/biobuzz/top.jpg', 'BIOBUZZ']};
// Pinnacle robots start at their loaders.
const STARTS = {vex: [[.14, .38], [.14, .62], [.86, .38], [.86, .62]], ftc: [[.075, .28], [.075, .84], [.925, .16], [.925, .72]], recf: [[.1, .256], [.1, .744], [.9, .256], [.9, .744]]};
const leagueOf = (season) => isFtc(season) ? 'ftc' : isRecf(season) ? 'recf' : 'vex';
const tidy = (value) => String(value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12), inside = (value) => Math.round(1000 * Math.max(0, Math.min(1, value))) / 1000;
const emptySheet = (league) => ({lines: [], robots: STARTS[league].map((spot) => [...spot, 0]), notes: ''});
// Whatever was saved or came with a link is checked piece by piece.
function cleanSheet(sheet, league) {
  const empty = emptySheet(league);
  return {lines: (Array.isArray(sheet?.lines) ? sheet.lines : []).filter((line) => Array.isArray(line) && PENS.some(([name]) => name === line[0]) && line.length >= 3 && line.length % 2 && line.slice(1).every(Number.isFinite)).slice(0, 300).map(([pen, ...points]) => [pen, ...points.map(inside)]),
    robots: empty.robots.map((usual, at) => { const own = sheet?.robots?.[at]; return Array.isArray(own) && own.slice(0, 3).every(Number.isFinite) && own.length > 2 ? [inside(own[0]), inside(own[1]), ((Math.round(own[2] / 45) * 45) % 360 + 360) % 360] : usual; }), notes: String(sheet?.notes || '').slice(0, 2000)};
}
const clean = (plan, league) => ({name: String(plan?.name || '').slice(0, 60), teams: SIDES.map((_, at) => tidy(plan?.teams?.[at])), sheets: Object.fromEntries(SHEETS.map(([name]) => [name, cleanSheet(plan?.sheets?.[name], league)]))});
// Leaves out the points of a line that hardly bend it.
function simple([pen, ...flat], most = .002) {
  const points = Array.from({length: flat.length / 2}, (_, at) => [flat[2 * at], flat[2 * at + 1]]), keep = new Set([0, points.length - 1]), spans = [[0, points.length - 1]];
  while (spans.length) {
    const [from, to] = spans.pop(), [x, y] = points[from], [dx, dy] = [points[to][0] - x, points[to][1] - y], length = Math.hypot(dx, dy);
    let far = most, at = -1;
    for (let one = from + 1; one < to; one++) { const [px, py] = [points[one][0] - x, points[one][1] - y], away = length ? Math.abs(px * dy - py * dx) / length : Math.hypot(px, py); if (away > far) { far = away; at = one; } }
    if (at > 0) { keep.add(at); spans.push([from, at], [at, to]); }
  }
  return [pen, ...points.filter((_, at) => keep.has(at)).flat()];
}
// ---- A plan in a link ----
// Two letters for each place on the field; words as JSON.
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const spell = (value) => { const whole = Math.round(1000 * value); return LETTERS[whole >> 6] + LETTERS[whole & 63]; }, unspell = (text) => (64 * LETTERS.indexOf(text[0]) + LETTERS.indexOf(text[1])) / 1000;
const words = (value) => btoa(Array.from(new TextEncoder().encode(JSON.stringify(value)), (byte) => String.fromCharCode(byte)).join('')).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const pack = (plan) => [words([plan.name, plan.teams, SHEETS.map(([name]) => plan.sheets[name].notes)]), ...SHEETS.map(([name]) => { const {robots, lines} = plan.sheets[name]; return [robots.map(([x, y, turn]) => spell(x) + spell(y) + turn / 45).join(''), ...lines.map((line) => { const [pen, ...points] = simple(line); return PENS.findIndex(([known]) => known === pen) + points.map(spell).join(''); })].join('~'); })].join('.');
function unpack(text, league) {
  try {
    const [said, ...sheets] = String(text).split('.'), [name, teams, notes] = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(said.replaceAll('-', '+').replaceAll('_', '/')), (letter) => letter.charCodeAt(0)))), places = (line) => (line.match(/../g) || []).map(unspell);
    if (sheets.length !== SHEETS.length) return null;
    return clean({name, teams, sheets: Object.fromEntries(SHEETS.map(([key], at) => { const [robots, ...lines] = sheets[at].split('~'); return [key, {notes: notes[at], robots: (robots.match(/.{5}/g) || []).map((one) => [...places(one.slice(0, 4)), 45 * Number(one[4])]), lines: lines.map((line) => [PENS[Number(line[0])]?.[0], ...places(line.slice(1))])}]; }))}, league);
  } catch { return null; }
}
// ---- What is kept ----
const read = (key) => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } };
const fresh = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
function load(league) {
  const saved = read('solar-plans:' + league), list = (Array.isArray(saved?.plans) ? saved.plans : []).filter((plan) => /^[\w-]{1,30}$/.test(plan?.id)).slice(0, MOST).map((plan) => ({id: plan.id, ...clean(plan, league)}));
  // The one field drawn on before there were plans.
  if (!saved) { const old = read('solar-board-' + league); list.push({id: fresh(), ...clean({sheets: old?.sheets}, league)}); }
  if (!list.length) list.push({id: fresh(), ...clean({}, league)});
  return {plans: list, open: list.some((plan) => plan.id === saved?.open) ? saved.open : list[0].id, sheet: SHEETS.some(([name]) => name === saved?.sheet) ? saved.sheet : 'auto', pen: PENS.some(([name]) => name === saved?.pen) ? saved.pen : 'red'};
}
const blank = (plan) => !plan.name && !plan.teams.some(Boolean) && SHEETS.every(([name]) => !plan.sheets[name].lines.length && !plan.sheets[name].notes);
const titleOf = (plan) => { const [red, blue] = [plan.teams.slice(0, 2), plan.teams.slice(2)].map((side) => side.filter(Boolean).join(' ')); return [plan.name, red || blue ? (red || '?') + ' vs ' + (blue || '?') : ''].filter(Boolean).join(' · ') || 'New plan'; };
// Finds the plan [args] of an address ask for, or adds it: "share/<code>" or four teams and a name.
function asked(book, args, league) {
  const wanted = args[0] === 'share' ? unpack(args[1], league) : args.some(Boolean) ? clean({teams: args.slice(0, 4).map((team) => team === '-' ? '' : team), name: args[4]}, league) : null;
  if (!wanted) return false;
  const same = args[0] === 'share' ? book.plans.find((plan) => pack(plan) === pack(wanted)) : book.plans.find((plan) => plan.name === wanted.name && plan.teams.join() === wanted.teams.join());
  if (same) { book.open = same.id; return true; }
  const plan = {id: fresh(), ...wanted};
  book.plans = [plan, ...book.plans.filter((one) => !blank(one))].slice(0, MOST);
  book.open = plan.id;
  return true;
}
const link = (teams, name) => '/#tools/board/' + [...teams, name].map((part) => encodeURIComponent(part || '-')).join('/');

// The address of a match's plan, and the plan itself once something is in it: {notes: [[phase, words]…], drawn}.
const teamsOf = (match) => ['red', 'blue'].flatMap((color) => { const side = globalThis.solarStats.side(match, color); return [0, 1].map((at) => side?.teams[at]?.number || ''); });
const linkFor = (match) => link(teamsOf(match), shortMatch(match));
function made(match, plans) {
  const name = shortMatch(match), teams = teamsOf(match).join(), plan = plans.find((one) => one.name === name && one.teams.join() === teams);
  if (!plan) return null;
  const notes = SHEETS.map(([key, label]) => [label, plan.sheets[key].notes.trim()]).filter(([, words]) => words), drawn = SHEETS.some(([key]) => plan.sheets[key].lines.length);
  return notes.length || drawn ? {notes, drawn} : null;
}

let watcher;
function open(body, season, args = []) {
  const T = globalThis.solarTools, league = leagueOf(season), key = 'solar-plans:' + league, book = load(league);
  let board, teams, notes, storing;
  const plan = () => book.plans.find((one) => one.id === book.open), sheet = () => plan().sheets[book.sheet];
  const store = (now) => { clearTimeout(storing); const put = () => { try { localStorage.setItem(key, JSON.stringify(book)); } catch {} }; if (now) put(); else storing = setTimeout(put, 250); };
  if (asked(book, args, league)) store(true);
  if (args.length) { history.replaceState(history.state, '', '/#tools/board'); routed = location.href; }
  body.onkeydown = body.onsubmit = null;
  body.innerHTML = '<div class="plan-tools"><div class="plan-which"></div><span class="tool-actions"><button type="button" class="quiet-button" data-new>New plan</button><button type="button" class="quiet-button" data-share-plan>Share</button><button type="button" class="quiet-button" data-delete>Delete</button></span></div><div class="plan-teams"></div>' +
    '<div class="tool-play drawing"><div><div class="tool-bar"><span class="picks" role="group" aria-label="Part of the match">' + SHEETS.map(([name, label]) => '<button type="button" data-sheet="' + name + '">' + label + '</button>').join('') + '</span></div><div class="draw-field ' + league + '"><img src="' + FIELDS[league][0] + '" alt="' + FIELDS[league][1] + ' field from above" draggable="false"><canvas aria-label="Draw on the field"></canvas>' +
    SIDES.map((side, at) => '<button type="button" class="draw-robot ' + side + '" data-robot="' + at + '"><i></i><b></b></button>').join('') + '</div>' +
    '<div class="plan-pens"><div class="pens">' + PENS.map(([name, color, label]) => '<button type="button" data-pen="' + name + '" aria-label="' + label + ' pen" aria-pressed="' + (name === book.pen) + '"><i style="background:' + color + '"></i></button>').join('') + '</div><span class="tool-actions"><button type="button" class="quiet-button" data-undo>Undo</button><button type="button" class="quiet-button" data-clear>Clear</button><button type="button" class="quiet-button" data-picture>Save picture</button></span></div></div>' +
    '<div class="tool-column"><div class="plan-odds"></div><label class="draw-notes"><span>Notes</span><textarea rows="7" placeholder="Auton plan, who plays defense, what to watch for"></textarea></label></div></div>';
  const [which, sides, odds, field] = ['.plan-which', '.plan-teams', '.plan-odds', '.draw-field'].map((name) => body.querySelector(name)), canvas = field.querySelector('canvas'), text = body.querySelector('textarea'), tokens = [...field.querySelectorAll('.draw-robot')];
  const trace = (paint, size, lines) => {
    paint.lineCap = paint.lineJoin = 'round';
    paint.lineWidth = Math.max(3, size / 150);
    for (const [pen, ...points] of lines) {
      paint.strokeStyle = paint.fillStyle = PENS.find(([name]) => name === pen)[1];
      paint.beginPath();
      if (points.length === 2) { paint.arc(points[0] * size, points[1] * size, paint.lineWidth / 2, 0, 7); paint.fill(); continue; }
      paint.moveTo(points[0] * size, points[1] * size);
      for (let at = 2; at < points.length; at += 2) paint.lineTo(points[at] * size, points[at + 1] * size);
      paint.stroke();
    }
  };
  const nameOf = (at) => plan().teams[at] || String(at % 2 + 1);
  function draw() {
    const size = field.clientWidth, ratio = devicePixelRatio || 1;
    if (!size) return;
    if (canvas.width !== Math.round(size * ratio)) canvas.width = canvas.height = Math.round(size * ratio);
    const paint = canvas.getContext('2d');
    paint.setTransform(ratio, 0, 0, ratio, 0, 0);
    paint.clearRect(0, 0, size, size);
    trace(paint, size, sheet().lines);
    tokens.forEach((token, at) => { const [x, y, turn] = sheet().robots[at]; token.style.left = 100 * x + '%'; token.style.top = 100 * y + '%'; token.style.setProperty('--turn', turn + 'deg'); });
    body.querySelector('[data-undo]').disabled = !sheet().lines.length;
  }
  function showSheet() {
    body.querySelectorAll('[data-sheet]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.sheet === book.sheet)));
    text.value = sheet().notes;
    draw();
  }
  const showName = () => { const option = which.querySelector('option:checked'); if (option) option.textContent = titleOf(plan()); };
  function showTeams() {
    const own = plan().teams;
    sides.innerHTML = [0, 2].map((from) => '<div class="' + SIDES[from] + '">' + [from, from + 1].map((at) => T.field(at, own[at], board, TITLE[SIDES[at]] + ' ' + (at % 2 + 1))).join('') + '</div>').join('');
    sides.querySelectorAll('input').forEach((input) => { input.placeholder = 'Team'; });
    T.wireFields(sides, board, (slot, value) => { own[slot] = tidy(value); store(); document.activeElement?.blur(); showName(); showTeams(); if (value) sides.querySelector('.team-field input:placeholder-shown')?.focus(); });
    tokens.forEach((token, at) => { token.querySelector('b').textContent = nameOf(at); token.classList.toggle('named', nameOf(at).length > 2); token.setAttribute('aria-label', TITLE[SIDES[at]] + ' robot ' + nameOf(at) + '. Drag to move, tap to turn'); });
    const known = own.map((number) => number && S.teamOf(board, number)), all = board && known.every(Boolean) && new Set(own).size === 4, chance = all ? S.winChance(known.slice(0, 2), known.slice(2)) : null, scores = all ? T.likelyScores(known.slice(0, 2), known.slice(2), board) : [];
    const rows = own.map((number, at) => ({number, at, side: SIDES[at], row: board?.get(number), extra: teams?.get(number)})).filter((row) => row.number), written = rows.filter((row) => notes?.get(row.number)?.notes.length);
    odds.innerHTML = (chance === null ? '' : T.chanceBar(chance, 'Red', 'Blue') + (scores.every(Number.isFinite) ? '<p class="stat-note">Likely score ' + Math.round(scores[0]) + ' to ' + Math.round(scores[1]) + '</p>' : '')) +
      (board && rows.length ? S.table(rows, [
        {key: 'at', label: 'Team', text: true, className: 'match-cell', format: (row) => '<span class="' + row.side + '">' + teamLink(row.number, season) + '</span><small>' + escape(row.row?.teamName || '') + '</small>'},
        {key: 'rank', label: 'Rank', title: 'Solar rank', low: true, sort: (row) => row.row?.rank ?? null, format: (row) => row.row?.rank ? '#' + row.row.rank.toLocaleString('en-US') : '—'},
        {key: 'adds', label: 'Adds', title: 'Points it is likely to add to its alliance', sort: (row) => row.extra?.adds ?? null, format: (row) => C.one(row.extra?.adds)},
        {key: 'auto', label: 'Auto', title: 'Share of autonomous periods won this season', sort: (row) => row.extra?.autoPoints ?? null, format: (row) => C.autoText(row.extra?.autoPoints, season)},
        {key: 'high', label: 'High', title: 'Best alliance score this season', sort: (row) => row.extra?.high ?? null, format: (row) => C.whole(row.extra?.high)},
      ], {sort: 'at'}) : '') +
      (written.length ? '<section class="own-notes"><h3>Your notes on them</h3><dl>' + written.map((row) => '<dt class="' + row.side + '">' + escape(row.number) + '</dt><dd>' + notes.get(row.number).notes.slice(-3).reverse().map((note) => escape(note.text)).join('<br>') + '</dd>').join('') + '</dl></section>' : '');
  }
  function show() {
    which.innerHTML = '<select aria-label="Plan">' + book.plans.map((one) => '<option value="' + one.id + '"' + (one.id === book.open ? ' selected' : '') + '>' + escape(titleOf(one)) + '</option>').join('') + '</select><input type="text" data-name maxlength="60" placeholder="Name, like Q12" aria-label="Name of this plan" autocomplete="off" value="' + escape(plan().name) + '">';
    which.classList.toggle('single', book.plans.length < 2);
    body.querySelector('[data-delete]').hidden = book.plans.length < 2 && blank(plan());
    showTeams();
    showSheet();
  }
  const at = (event) => { const place = field.getBoundingClientRect(); return [(event.clientX - place.left) / place.width, (event.clientY - place.top) / place.height].map(inside); }, held = (value) => Math.max(.06, Math.min(.94, value));
  let line;
  canvas.onpointerdown = (event) => { if (event.button) return; canvas.setPointerCapture(event.pointerId); line = [book.pen, ...at(event)]; sheet().lines.push(line); draw(); };
  canvas.onpointermove = (event) => { if (!line) return; const [x, y] = at(event); if (Math.hypot(x - line.at(-2), y - line.at(-1)) < .004) return; line.push(x, y); draw(); };
  canvas.onpointerup = canvas.onpointercancel = () => { if (line) { const {lines} = sheet(), place = lines.indexOf(line); if (place >= 0) lines[place] = simple(line); line = undefined; store(); draw(); } };
  tokens.forEach((token, robot) => {
    let from;
    token.onpointerdown = (event) => { if (event.button) return; token.setPointerCapture(event.pointerId); from = [event.clientX, event.clientY, false]; };
    token.onpointermove = (event) => { if (!from) return; if (!from[2] && Math.hypot(event.clientX - from[0], event.clientY - from[1]) < 5) return; from[2] = true; const [x, y] = at(event); sheet().robots[robot][0] = held(x); sheet().robots[robot][1] = held(y); draw(); };
    token.onpointerup = () => { if (from && !from[2]) sheet().robots[robot][2] = (sheet().robots[robot][2] + 45) % 360; from = undefined; draw(); store(); };
    token.onpointercancel = () => { from = undefined; };
    token.onkeydown = (event) => {
      const move = {ArrowLeft: [-.02, 0], ArrowRight: [.02, 0], ArrowUp: [0, -.02], ArrowDown: [0, .02]}[event.key], own = sheet().robots[robot];
      if (move) { event.preventDefault(); own[0] = held(own[0] + move[0]); own[1] = held(own[1] + move[1]); }
      else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); own[2] = (own[2] + 45) % 360; } else return;
      draw(); store();
    };
  });
  body.oninput = (event) => {
    if (event.target === text) { sheet().notes = text.value; store(); }
    else if (event.target.matches('[data-name]')) { plan().name = event.target.value.slice(0, 60); store(); showName(); }
  };
  body.onchange = (event) => { if (event.target.matches('.plan-which select')) { book.open = event.target.value; store(); show(); } };
  body.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button || button.dataset.robot || !body.contains(button)) return;
    if (button.dataset.sheet) { book.sheet = button.dataset.sheet; store(); showSheet(); }
    else if (button.dataset.pen) { book.pen = button.dataset.pen; body.querySelectorAll('[data-pen]').forEach((item) => item.setAttribute('aria-pressed', String(item === button))); store(); }
    else if (button.matches('[data-undo]')) { sheet().lines.pop(); store(); draw(); }
    else if (button.matches('[data-clear]')) { const {notes: said} = sheet(); plan().sheets[book.sheet] = {...emptySheet(league), notes: said}; store(); draw(); }
    else if (button.matches('[data-new]')) { if (!blank(plan())) { const next = {id: fresh(), ...clean({}, league)}; book.plans = [next, ...book.plans].slice(0, MOST); book.open = next.id; store(); show(); } which.querySelector('[data-name]').focus(); }
    else if (button.matches('[data-delete]')) {
      // The second press does it.
      if (!button.sure) { button.sure = true; button.textContent = 'Delete this plan?'; setTimeout(() => { button.sure = false; button.textContent = 'Delete'; }, 3500); return; }
      const place = book.plans.indexOf(plan());
      book.plans.splice(place, 1);
      if (!book.plans.length) book.plans.push({id: fresh(), ...clean({}, league)});
      book.open = book.plans[Math.min(place, book.plans.length - 1)].id;
      button.sure = false; button.textContent = 'Delete';
      store(); show();
    }
    else if (button.matches('[data-share-plan]')) shareLink(button, location.origin + '/#tools/board/share/' + pack(plan()), titleOf(plan()));
    else if (button.matches('[data-picture]')) savePicture();
  };
  function savePicture() {
    const size = 1200, now = sheet(), picture = document.createElement('canvas'), paint = picture.getContext('2d');
    picture.width = picture.height = size;
    paint.drawImage(field.querySelector('img'), 0, 0, size, size);
    trace(paint, size, now.lines);
    now.robots.forEach(([x, y, turn], robot) => {
      const half = size * .055, name = nameOf(robot);
      paint.save();
      paint.translate(x * size, y * size);
      paint.rotate(turn * Math.PI / 180);
      paint.fillStyle = SIDES[robot] === 'red' ? '#c8364a' : '#2f5fd8';
      paint.fillRect(-half, -half, 2 * half, 2 * half);
      paint.fillStyle = '#fff';
      paint.fillRect(-half * .5, -half, half, half * .16);
      paint.rotate(-turn * Math.PI / 180);
      paint.font = '600 ' + (name.length > 2 ? half * .5 : half) + 'px Manrope, sans-serif';
      paint.textAlign = 'center';
      paint.textBaseline = 'middle';
      paint.fillText(name, 0, 2, 1.8 * half);
      paint.restore();
    });
    picture.toBlob((blob) => { const file = document.createElement('a'); file.href = URL.createObjectURL(blob); file.download = [plan().name.replace(/[^\w-]+/g, '-') || 'plan', book.sheet].join('-') + '.png'; file.click(); setTimeout(() => URL.revokeObjectURL(file.href), 4000); });
  }
  watcher?.disconnect();
  watcher = new ResizeObserver(draw);
  watcher.observe(field);
  show();
  Promise.all([C.seasonBoard(season), C.seasonTeams(season)]).then((found) => {
    if (!body.isConnected) return;
    [board, teams] = found;
    notes = globalThis.solarResearch.written(season);
    if (!sides.contains(document.activeElement)) showTeams();
  });
}
return {open, load, clean, simple, pack, unpack, asked, link, linkFor, made, titleOf, blank};
})();
