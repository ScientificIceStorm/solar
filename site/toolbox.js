// Tools: a match calculator for each game, a match timer with field sounds, and a field to draw plans on.
// Everything is kept in this browser. The rules live in scoring.js.
globalThis.solarToolbox = (() => {
const G = globalThis.solarScoring, S = globalThis.solarStats;
const SIDES = ['red', 'blue'], TITLE = {red: 'Red', blue: 'Blue', tie: 'Tied'};
const keep = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
const kept = (key) => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } };
const leagueOf = (season) => isFtc(season) ? 'ftc' : isRecf(season) ? 'recf' : 'vex';
const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
// The tools in four groups; each keeps its own address, so a link opens the group it is in.
const groupsOf = (league) => [
  ['Calculators', [['score', 'Match calculator'], league === 'ftc' ? ['advance', 'Advancement points'] : ['skills', league === 'recf' ? 'Solo calculator' : 'Skills calculator'], ['points', 'Points and times'], ['gears', 'Gear ratios']]],
  ['Event day', [['timer', 'Timer'], ['board', 'Field notes'], ['checklist', 'Checklists'], ['batteries', 'Batteries']]],
  ['Practice', [['path', 'Autonomous planner'], ['practice', 'Practice log'], ['cycles', 'Cycle timer'], ['scrimmage', 'Scrimmage'], ['interview', 'Interview'], ['count', 'Quick score'], ['calls', 'Who wins?']]],
  ['Research', globalThis.solarResearch?.tabs || []],
];
const tabsOf = (league) => groupsOf(league).flatMap(([, tools]) => tools);
const step = (key, value, most, label) => '<span class="stepper"><button type="button" data-step="' + key + '" data-by="-1" aria-label="Less: ' + escape(label) + '"' + (value > 0 ? '' : ' disabled') + '>−</button><output>' + value + '</output>' +
  '<button type="button" data-step="' + key + '" data-by="1" aria-label="More: ' + escape(label) + '"' + (value < most ? '' : ' disabled') + '>+</button></span>';
const choices = (name, options, chosen) => '<span class="picks" role="group" aria-label="' + escape(name) + '">' + options.map(([value, label, className = '']) => '<button type="button" class="' + className + '" data-pick="' + escape(value) + '" aria-pressed="' + (value === String(chosen)) + '">' + escape(label) + '</button>').join('') + '</span>';
const scoreLine = (red, blue) => '<p class="tool-score" aria-live="polite"><b class="red">' + red + '</b><i>–</i><b class="blue">' + blue + '</b></p>';
const verdict = (red, blue) => red === blue ? 'Tied' : (red > blue ? 'Red' : 'Blue') + ' by ' + Math.abs(red - blue);

// ---- The Override field ----
// Pictures made from VEX's own CAD, all from one angle without perspective, so a pin can stand anywhere by moving
// its picture (the app's solar_field_art.dart uses the same numbers).
const TILT = 42 * Math.PI / 180, FRAME = {left: -74, up: 60, width: 148, height: 110}, PITCH = 6.476, TALL = {neutral: 5.769, red: 3.249, blue: 3.249, midfield: 8.769};
const IN_MIDFIELD = {red: [[-16.5, 4], [-10, -15]], blue: [[16.5, 4], [10, -15]]};
const lift = (y, z) => y * Math.cos(TILT) - z * Math.sin(TILT);
const percent = (value, of) => (100 * value / of).toFixed(3) + '%';
const box = (x, up, width, height, frame = FRAME) => 'left:' + percent(x - frame.left, frame.width) + ';top:' + percent(frame.up - up, frame.height) + ';width:' + percent(width, frame.width) + ';height:' + percent(height, frame.height);
const SPOTS = {far: [0, -71.5, 30, 7], right: [71.5, 0, 7, 24], near: [0, 71.5, 30, 7], left: [-71.5, 0, 7, 24]};
const COLOR = {r: 'red', b: 'blue', y: 'yellow'};
function fieldPicture(field, chosen, dropped, robots = true) {
  // Far goals first, so nearer stacks stand in front.
  const order = G.GOALS.map((_, at) => at).sort((a, b) => G.GOALS[a].z - G.GOALS[b].z);
  return '<div class="play-field"><img src="/field/field.webp" alt="Override field" draggable="false">' +
    Object.entries(SPOTS).map(([wall, [x, z, width, height]]) => { const side = field.toggles[wall]; return side ? '<img class="field-part" src="/field/toggle_' + wall + '_' + side + '.webp" alt="" style="' + box(x - width / 2, lift(13.2, z) + height / 2, width, height) + '">' : ''; }).join('') +
    // The near toggle is seen from behind: paint the side that counts over it.
    '<i class="near-toggle ' + (field.toggles.near || 'yellow') + '" style="' + box(-13.4, lift(13.2, 71.5) + 1.3, 26.8, 2.5) + '"></i>' +
    '<i class="goal-ring" style="' + box(G.GOALS[chosen].x - 7.5, lift(0, G.GOALS[chosen].z) + 5, 15, 10) + '"></i>' +
    [...order.map((at) => { const goal = G.GOALS[at]; return [goal.z, [...field.goals[at]].map((half, level) => '<img class="field-part' + (dropped?.goal === at && dropped.level === level ? ' drop' : '') + '" src="/field/' + (level ? 'stack' : 'seat') + '_' + COLOR[half] + '.webp" alt="" style="' +
      box(goal.x - 2.5, lift(TALL[goal.kind] + .08 + level * PITCH, goal.z) + 4.5, 5, level ? 11 : 9) + '">').join('')]; }),
      ...(robots ? SIDES : []).flatMap((side) => IN_MIDFIELD[side].slice(0, field.parked[side]).map(([x, z], robot) => [z, '<img class="field-part' + (dropped?.robot === side && robot === field.parked[side] - 1 ? ' drop' : '') + '" src="/field/robot_' + side + '.webp" alt="" style="' + box(x - 10, lift(0, z) + 17, 20, 24) + '">']))].sort((a, b) => a[0] - b[0]).map(([, html]) => html).join('') +
    Object.entries(SPOTS).map(([wall, [x, z, width, height]]) => '<button type="button" class="field-spot" data-wall="' + wall + '" style="' + box(x - width / 2, lift(13.2, z) + height / 2, width, height) + '" aria-label="' + G.WALLS[wall].name + ' toggle: ' + (field.toggles[wall] || 'yellow') + '"></button>').join('') +
    G.GOALS.map((goal, at) => '<button type="button" class="field-spot" data-goal="' + at + '" style="' + box(goal.x - 6.5, lift(4, goal.z) + 6.5, 13, 13) + '" aria-pressed="' + (at === chosen) + '" aria-label="' + goal.name + ', ' + field.goals[at].length + ' halves"></button>').join('') + '</div>';
}
const halfRow = (letter, field, chosen) => '<div class="half-row"><img src="/field/pin_' + COLOR[letter] + '.webp" alt=""><span>' + TITLE_OF[letter] + '</span><span class="stepper"><button type="button" data-half="' + letter + '" data-by="-1" aria-label="Take off a ' + COLOR[letter] + ' half"' + (G.how(field.goals[chosen], letter) ? '' : ' disabled') + '>−</button><output>' + G.how(field.goals[chosen], letter) +
  '</output><button type="button" data-half="' + letter + '" data-by="1" aria-label="Add a ' + COLOR[letter] + ' half"' + (field.goals[chosen].length < 14 ? '' : ' disabled') + '>+</button></span></div>';
const TITLE_OF = {r: 'Red', b: 'Blue', y: 'Yellow'};
const tick = (done, text) => '<li class="' + (done ? 'met' : 'unmet') + '"><i aria-hidden="true">' + (done ? '✓' : '') + '</i>' + text + '</li>';
const sumRows = (rows) => '<table class="breakdown"><tbody>' + rows.map(([name, each, red, blue]) => '<tr><td class="red"><b>' + red + '</b></td><th scope="row">' + name + (each ? '<small>' + each + '</small>' : '') + '</th><td class="blue"><b>' + blue + '</b></td></tr>').join('') + '</tbody></table>';

function vexScore(body, args) {
  const saved = kept('solar-calculator') || {}, linked = G.openField(args[0]);
  const state = {phase: linked ? args[1] === 'auto' ? 'auto' : 'end' : saved.phase === 'auto' ? 'auto' : 'end', auto: G.openField(saved.auto) || G.emptyField(), end: G.openField(saved.end) || G.emptyField(), big: Boolean(saved.big), goal: 4, past: []};
  if (linked) state[state.phase] = linked;
  let dropped;
  const field = () => state[state.phase];
  const store = () => {
    keep('solar-calculator', {phase: state.phase, auto: G.packField(state.auto), end: G.packField(state.end), big: state.big});
    if (args[0]) { args = []; place('score'); }
  };
  const change = (edit) => { state.past.push([state.phase, G.packField(field())]); if (state.past.length > 60) state.past.shift(); edit(field()); store(); draw(); };
  function side() {
    const now = field(), goal = G.GOALS[state.goal], owner = G.ownerOf(now, state.goal, {auto: state.phase === 'auto'});
    return '<h2>' + goal.name + '</h2><p class="tool-note">' + (owner ? 'Yellow counts for ' + owner : goal.wall ? 'Turn the ' + G.WALLS[goal.wall].name.toLowerCase() + ' toggle to claim yellow' : state.phase === 'auto' ? 'Yellow counts for nobody until the match ends' : 'Yellow goes to whoever has more robots here') + '</p>' +
      ['r', 'b', 'y'].map((letter) => halfRow(letter, now, state.goal)).join('');
  }
  function auto() {
    const now = field(), result = G.vexAuto(now, state.big), {need} = result;
    return '<div class="tool-column">' + scoreLine(result.red.total, result.blue.total) + '<p class="tool-note">' + (result.bonus === 'tie' ? 'Tied: 6 points each' : result.bonus ? TITLE[result.bonus] + ' gets the 12-point bonus' : 'Nobody gets the bonus') + '</p>' + side() +
      '<div class="win-points">' + SIDES.map((name) => { const own = result[name]; return '<div><h3 class="' + name + '">' + TITLE[name] + ' win point</h3><ul class="ticks">' +
        tick(own.halves >= need.halves, own.halves + ' of ' + need.halves + ' halves') + tick(own.goals >= need.goals, own.goals + ' of ' + need.goals + ' goals with two') +
        '<li class="' + (own.clear ? 'met' : 'unmet') + '"><button type="button" data-flag="touching" data-side="' + name + '" aria-pressed="' + own.clear + '"><i aria-hidden="true">' + (own.clear ? '✓' : '') + '</i>Off the wall</button></li>' +
        '<li class="' + (own.clean ? 'met' : 'unmet') + '"><button type="button" data-flag="foul" data-side="' + name + '" aria-pressed="' + own.clean + '"><i aria-hidden="true">' + (own.clean ? '✓' : '') + '</i>No violation</button></li></ul></div>'; }).join('') + '</div>' +
      '<button type="button" class="switch" role="switch" data-big aria-checked="' + state.big + '"><i aria-hidden="true"></i><span>Signature or championship</span></button>' +
      '<button type="button" class="solid-button" data-carry>Continue to the match</button></div>';
  }
  function end() {
    const now = field(), {red, blue} = G.vexMatch(now), losing = red.total === blue.total ? null : red.total < blue.total ? 'red' : 'blue';
    const flips = losing ? [losing] : SIDES;
    return '<div class="tool-column">' + scoreLine(red.total, blue.total) + '<p class="tool-note">' + verdict(red.total, blue.total) + '</p>' + side() +
      '<div class="tool-row"><span>Autonomous</span>' + choices('Autonomous', [['red', 'Red', 'red'], ['tie', 'Tie'], ['blue', 'Blue', 'blue']], now.bonus).replace(/data-pick/g, 'data-bonus') + '</div>' +
      '<div class="tool-row"><span>Robots in midfield</span><span class="two-steps">' + SIDES.map((name) => '<span class="' + name + '">' + step('parked.' + name, now.parked[name], 2, TITLE[name] + ' robots in midfield') + '</span>').join('') + '</span></div></div>' +
      '<div class="tool-more"><section><h2>Points</h2>' + sumRows([['Colored halves', '5 each', red.pins * G.PIN, blue.pins * G.PIN], ['Yellow halves', '10 each', red.yellow * G.YELLOW, blue.yellow * G.YELLOW], ['Midfield', '8 each', red.parked * G.PARK, blue.parked * G.PARK], ['Autonomous', '', red.bonus, blue.bonus]]) + '</section>' +
      flips.map((name) => { const {behind, moves} = G.vexMoves(now, name); return '<section><h2>' + (behind ? 'How ' + name + ' comes back' : 'Next for ' + name) + '</h2><ol class="team-list moves">' + moves.slice(0, 5).map((move) => '<li><span>' + move.text + '</span><small>' + (behind ? move.wins ? 'wins it' : move.ties ? 'ties it' : '' : '') + '</small><b>+' + move.gain + '</b></li>').join('') + '</ol></section>'; }).join('') + '</div>';
  }
  function draw() {
    const focus = document.activeElement?.closest?.('.tool-body') && pathOf(document.activeElement);
    body.innerHTML = '<div class="tool-bar">' + choices('Part of the match', [['auto', 'Autonomous'], ['end', 'End of match']], state.phase).replace(/data-pick/g, 'data-phase') +
      '<span class="tool-actions"><button type="button" class="quiet-button" data-undo' + (state.past.length ? '' : ' disabled') + '>Undo</button><button type="button" class="quiet-button" data-clear>Clear</button><button type="button" class="quiet-button" data-link>Share</button></span></div>' +
      '<div class="tool-play">' + fieldPicture(field(), state.goal, dropped) + (state.phase === 'auto' ? auto() : end()) + '</div>';
    dropped = undefined;
    if (focus) body.querySelector(focus)?.focus({preventScroll: true});
  }
  const half = (letter, by) => change((now) => {
    const goal = now.goals[state.goal];
    if (by > 0) { if (goal.length < 14) { dropped = {goal: state.goal, level: goal.length}; now.goals[state.goal] += letter; } }
    else { const at = goal.lastIndexOf(letter); if (at >= 0) now.goals[state.goal] = goal.slice(0, at) + goal.slice(at + 1); }
  });
  body.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const {goal, wall, half: letter, by, step: key, bonus, phase, flag, side: name} = button.dataset;
    if (goal !== undefined) { state.goal = Number(goal); draw(); }
    else if (wall) change((now) => { now.toggles[wall] = {null: 'red', red: 'blue', blue: null}[now.toggles[wall]]; });
    else if (letter) half(letter, Number(by));
    else if (key) change((now) => { now.parked[key.slice(7)] = Math.max(0, Math.min(2, now.parked[key.slice(7)] + Number(by))); if (by > 0) dropped = {robot: key.slice(7)}; });
    else if (bonus) change((now) => { now.bonus = now.bonus === bonus ? null : bonus; });
    else if (flag) change((now) => { now[flag][name] = !now[flag][name]; });
    else if (phase && phase !== state.phase) { state.phase = phase; store(); draw(); }
    else if (button.matches('[data-big]')) { state.big = !state.big; store(); draw(); }
    else if (button.matches('[data-carry]')) { const bonusNow = G.vexAuto(state.auto, state.big).bonus; state.phase = 'end'; state.end = {...G.openField(G.packField(state.auto)), bonus: bonusNow}; store(); draw(); }
    else if (button.matches('[data-undo]')) { const [was, text] = state.past.pop() || []; if (was) { state.phase = was; state[was] = G.openField(text); store(); draw(); } }
    else if (button.matches('[data-clear]')) change(() => { state[state.phase] = G.emptyField(); });
    else if (button.matches('[data-link]')) shareLink(button, location.origin + '/#tools/score/' + G.packField(field()) + '/' + state.phase, 'Match calculator');
  };
  // R, B and Y stack a half on the chosen goal; Backspace takes the top one off.
  body.onkeydown = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const letter = event.key.toLowerCase();
    if (['r', 'b', 'y'].includes(letter)) { event.preventDefault(); half(letter, 1); }
    else if (event.key === 'Backspace') { event.preventDefault(); const top = field().goals[state.goal].at(-1); if (top) half(top, -1); }
  };
  draw();
}
// Where the pressed button will be after a redraw.
function pathOf(node) {
  const data = [...node.attributes].filter((item) => item.name.startsWith('data-') || item.name === 'aria-label' && !node.dataset.wall && !node.dataset.goal);
  return data.length ? node.localName + data.map((item) => '[' + item.name + '="' + CSS.escape(item.value) + '"]').join('') : null;
}

function vexSkills(body) {
  let field = G.openField(kept('solar-skills-calculator')) || G.emptyField(), chosen = 4, dropped;
  const draw = () => {
    const focus = body.contains(document.activeElement) && pathOf(document.activeElement);
    const {pins, yellow, parked, total} = G.vexSkills(field), goal = G.GOALS[chosen], home = goal.wall && G.WALLS[goal.wall].side;
    body.innerHTML = '<div class="tool-bar"><span></span><span class="tool-actions"><button type="button" class="quiet-button" data-clear>Clear</button></span></div><div class="tool-play">' + fieldPicture(field, chosen, dropped) +
      '<div class="tool-column"><p class="tool-score"><b>' + total + '</b></p><p class="tool-note" data-place></p><h2>' + goal.name + '</h2><p class="tool-note">' + (home ? 'Only ' + home + ' counts here, and yellow once the ' + G.WALLS[goal.wall].name.toLowerCase() + ' toggle is ' + home : 'Both colors count here, and yellow if you end in the midfield') + '</p>' +
      ['r', 'b', 'y'].map((letter) => halfRow(letter, field, chosen)).join('') +
      '<button type="button" class="switch" role="switch" data-park aria-checked="' + Boolean(parked) + '"><i aria-hidden="true"></i><span>Ends in the midfield</span></button></div>' +
      '<div class="tool-more"><section><h2>Points</h2><ol class="team-list moves"><li><span>Colored halves</span><small>' + pins + ' × 5</small><b>' + pins * G.PIN + '</b></li><li><span>Yellow halves</span><small>' + yellow + ' × 10</small><b>' + yellow * G.YELLOW + '</b></li><li><span>Midfield</span><small></small><b>' + parked * G.PARK + '</b></li></ol></section></div></div>';
    dropped = undefined;
    if (focus) body.querySelector(focus)?.focus({preventScroll: true});
    place(total);
  };
  // Where this run would stand among this season's driver runs.
  let runs;
  const place = (total) => {
    const holder = body.querySelector('[data-place]');
    if (!runs?.length || !total) { holder.textContent = ' '; return; }
    const ahead = runs.filter((score) => score > total).length;
    holder.textContent = 'Would be driver run #' + (ahead + 1).toLocaleString('en-US') + ' of ' + runs.length.toLocaleString('en-US');
  };
  recentApi('skills', {seasonId: ui.season.value, gradeLevel: 'High School'}, 30).then((data) => { runs = (Array.isArray(data) ? data : data?.rows || []).map((row) => row.driverScore).filter((score) => score > 0); if (body.isConnected && body.dataset.tool === 'skills') place(G.vexSkills(field).total); }, () => {});
  const change = (edit) => { edit(); keep('solar-skills-calculator', G.packField(field)); draw(); };
  const half = (letter, by) => change(() => {
    const goal = field.goals[chosen];
    if (by > 0) { if (goal.length < 14) { dropped = {goal: chosen, level: goal.length}; field.goals[chosen] += letter; } }
    else { const at = goal.lastIndexOf(letter); if (at >= 0) field.goals[chosen] = goal.slice(0, at) + goal.slice(at + 1); }
  });
  body.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const {goal, wall, half: letter, by} = button.dataset;
    if (goal !== undefined) { chosen = Number(goal); draw(); }
    else if (wall) change(() => { field.toggles[wall] = {null: 'red', red: 'blue', blue: null}[field.toggles[wall]]; });
    else if (letter) half(letter, Number(by));
    else if (button.matches('[data-park]')) change(() => { field.parked.red = field.parked.red ? 0 : 1; if (field.parked.red) dropped = {robot: 'red'}; });
    else if (button.matches('[data-clear]')) change(() => { field = G.emptyField(); });
  };
  body.onkeydown = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const letter = event.key.toLowerCase();
    if (['r', 'b', 'y'].includes(letter)) { event.preventDefault(); half(letter, 1); }
    else if (event.key === 'Backspace') { event.preventDefault(); const top = field.goals[chosen].at(-1); if (top) half(top, -1); }
  };
  draw();
}

// ---- The BIOBUZZ field ----
// Drawn from the measurements in the manual, from the same angle. The hives rest one way or the other, and turn
// with every tip.
const TALL_FRAME = {left: -74, up: 65, width: 148, height: 115}, BALLS = {y: ['pollen', 1.4], r: ['nectar_red', 1.8], b: ['nectar_blue', 1.8]};
const PLOTS = {red: {x: -61, z: -36, garden: [-60.5, 70]}, blue: {x: 61, z: 36, garden: [60.5, -70]}};
function hivePicture(state, chosen, auto, dropped) {
  const put = (x, up, width, height) => box(x, up, width, height, TALL_FRAME), parts = [];
  const drop = (letter, x, y, z, fresh) => '<img class="field-part' + (fresh ? ' drop' : '') + '" src="/field/biobuzz/' + BALLS[letter][0] + '.webp" alt="" style="' + put(x - 2, lift(y, z) + 2, 4, 4) + '">';
  G.FLOWERS.forEach((flower, at) => { let y = 3.6; parts.push([flower.z, [...state.flowers[at]].map((letter, level) => { const [, radius] = BALLS[letter], html = drop(letter, flower.x, y + radius, flower.z, dropped === 'flower.' + at && level === state.flowers[at].length - 1); y += 2 * radius; return html; }).join('')]); });
  SIDES.forEach((side) => {
    const own = state[side], sign = side === 'red' ? -1 : 1, tips = own.autoTips + (auto ? 0 : own.tips), near = (side === 'red') === (tips % 2 === 0), parked = auto ? own.autoPark : own.park, [, gardenZ] = PLOTS[side].garden;
    // Two of them fit side by side in the loading zone.
    for (let robot = 0; robot < parked; robot++) { const z = PLOTS[side].z + (robot ? 12 : -11), x = PLOTS[side].x - sign * (robot ? 6 : 1); parts.push([z, '<img class="field-part' + (dropped === 'park.' + side && robot === parked - 1 ? ' drop' : '') + '" src="/field/robot_' + side + '.webp" alt="" style="' + put(x - 10, lift(0, z) + 17, 20, 24) + '">']); }
    if (!auto) {
      parts.push([gardenZ, Array.from({length: Math.min(8, own.garden)}, (_, at) => drop('y', sign * (70.4 - at * 2.9), 1.4, sign * -70.4)).join('')]);
      const out = near ? 1 : -1;
      parts.push([-1, Array.from({length: Math.min(15, own.cells)}, (_, at) => { const row = Math.floor(at / 5); return drop('y', sign * (12.75 + 7.6 - (at % 5) * 3.6), 49 + 1.9 * row, out * (9.6 + 3.3 * row)); }).join('')]);
    }
    parts.push([0, '<img class="field-part hive' + (dropped === 'tip.' + side ? ' tipped' : '') + '" src="/field/biobuzz/hive_' + side + '_' + (near ? 'near' : 'far') + '.webp" alt="" style="' + put(sign * 12.75 - 12, 58, 24, 54) + '">']);
  });
  const spot = (name, x, up, width, height, label) => '<button type="button" class="field-spot" data-place-on="' + name + '" style="' + put(x, up, width, height) + '" aria-pressed="' + (name === chosen) + '" aria-label="' + label + '"></button>';
  return '<div class="play-field biobuzz-field"><img src="/field/biobuzz/field.webp" alt="BIOBUZZ field" draggable="false">' + parts.sort((a, b) => a[0] - b[0]).map(([, html]) => html).join('') +
    SIDES.map((side) => { const sign = side === 'red' ? -1 : 1, plot = PLOTS[side], count = auto ? state[side].autoPark : state[side].park; return '<button type="button" class="field-spot" data-park-on="' + side + '" style="' + put(plot.x - 12, lift(5, plot.z) + 15, 24, 30) + '" aria-label="' + TITLE[side] + ' loading zone, ' + count + ' parked"></button>' + spot('hive.' + side, sign * 12.75 - 12, 58, 24, 47, TITLE[side] + ' hive') + (auto ? '' : spot('garden.' + side, plot.garden[0] - 12, lift(1, plot.garden[1]) + 4, 24, 8, TITLE[side] + ' garden')); }).join('') +
    (auto ? '' : G.FLOWERS.map((flower, at) => spot('flower.' + at, flower.x - 5, lift(22, flower.z) + 2, 10, 20, flower.name + ', ' + state.flowers[at].length + ' balls')).join('')) + '</div>';
}
function ftcScore(body, args = []) {
  const key = 'solar-calculator-ftc', saved = kept(key), known = saved?.end ? saved : {}, linked = G.openHive(args[0]);
  const view = {phase: linked ? args[1] === 'auto' ? 'auto' : 'end' : known.phase === 'auto' ? 'auto' : 'end', state: linked || G.openHive(known.end) || G.emptyHive(), chosen: 'hive.red', past: []};
  let dropped;
  const store = () => { keep(key, {phase: view.phase, end: G.packHive(view.state)}); if (args[0]) { args = []; place('score'); } };
  const change = (edit) => { view.past.push(G.packHive(view.state)); if (view.past.length > 60) view.past.shift(); edit(view.state); store(); draw(); };
  const both = (label, name, most, worth) => '<div class="tool-row"><span>' + label + '<small>' + worth + ' points each</small></span><span class="two-steps">' + SIDES.map((side) => '<span class="' + side + '">' + step(side + '.' + name, view.state[side][name], most, TITLE[side] + ' ' + label.toLowerCase()) + '</span>').join('') + '</span></div>';
  const row = (label, path, value, most, worth) => '<div class="tool-row"><span>' + label + '<small>' + worth + '</small></span>' + step(path, value, most, label) + '</div>';
  function side() {
    const auto = view.phase === 'auto', [kind, which] = (auto && !view.chosen.startsWith('hive') ? view.chosen = 'hive.red' : view.chosen).split('.'), {state} = view;
    if (kind === 'hive') return '<h2>' + TITLE[which] + ' hive</h2>' + (auto ? row('Tips', which + '.autoTips', state[which].autoTips, 12, '20 points each') : row('Tips', which + '.tips', state[which].tips, 30, '20 points each' + (state[which].autoTips ? ', after ' + state[which].autoTips + ' in autonomous' : '')) + row('Left in the top cell', which + '.cells', state[which].cells, 40, '2 points each'));
    if (kind === 'garden') return '<h2>' + TITLE[which] + ' garden</h2>' + row('Balls', which + '.garden', state[which].garden, 40, '1 point each');
    const balls = state.flowers[which], {owner, bottom, points} = G.flowerOf(balls);
    return '<h2>' + G.FLOWERS[which].name + '</h2><p class="tool-note">' + (owner ? points + ' points for ' + owner + ', and 5 for ' + bottom + '’s lowest nectar' : 'The nectar on top owns every ball') + '</p>' +
      [['r', 'Red nectar'], ['b', 'Blue nectar'], ['y', 'Pollen']].map(([letter, label]) => '<div class="half-row ball-row"><img src="/field/biobuzz/' + BALLS[letter][0] + '.webp" alt=""><span>' + label + '</span><span class="stepper"><button type="button" data-ball="' + letter + '" data-by="-1" aria-label="Take off: ' + label + '"' + (G.how(balls, letter) ? '' : ' disabled') + '>−</button><output>' + G.how(balls, letter) + '</output><button type="button" data-ball="' + letter + '" data-by="1" aria-label="Add: ' + label + '"' + (balls.length < G.FLOWER_MOST ? '' : ' disabled') + '>+</button></span></div>').join('');
  }
  function draw() {
    const focus = body.contains(document.activeElement) && pathOf(document.activeElement), auto = view.phase === 'auto', {state} = view, {red, blue} = G.biobuzz(state);
    const score = auto ? [red.auto, blue.auto] : [red.total, blue.total], losing = red.total === blue.total ? null : red.total < blue.total ? 'red' : 'blue';
    const goals = (own, name) => '<div><h3 class="' + name + '">' + TITLE[name] + ': ' + own.points + '</h3><ul class="ticks">' + tick(own.total >= (name === 'red' ? blue : red).total, red.total === blue.total ? 'Tie: 1' : own.total > (name === 'red' ? blue : red).total ? 'Win: 3' : 'No win') + tick(own.swarm, 'Swarm: ' + own.moved + ' of ' + G.SWARM + ' points') + tick(own.first, 'Pollinator 1: ' + own.tips + ' of ' + G.TIPS[0] + ' tips') + tick(own.second, 'Pollinator 2: ' + own.tips + ' of ' + G.TIPS[1] + ' tips') + '</ul></div>';
    body.innerHTML = '<div class="tool-bar">' + choices('Part of the match', [['auto', 'Autonomous'], ['end', 'End of match']], view.phase).replace(/data-pick/g, 'data-phase') + '<span class="tool-actions"><button type="button" class="quiet-button" data-undo' + (view.past.length ? '' : ' disabled') + '>Undo</button><button type="button" class="quiet-button" data-clear>Clear</button><button type="button" class="quiet-button" data-link>Share</button></span></div>' +
      '<div class="tool-play">' + hivePicture(state, view.chosen, auto, dropped) + '<div class="tool-column">' + scoreLine(...score) + '<p class="tool-note">' + verdict(...score) + '</p>' + side() +
      (auto ? both('Left the wall', 'leave', 2, 3) + both('Parked', 'autoPark', 2, 5) + '<button type="button" class="solid-button" data-phase="end">Continue to the match</button></div>' :
        both('Parked', 'park', 2, 5) + both('Minor fouls made', 'minors', 20, 5) + both('Major fouls made', 'majors', 20, 20) + '</div><div class="tool-more"><section><h2>Points</h2>' +
        sumRows([['Autonomous', '', red.auto, blue.auto], ['Hive tips', '20 each', state.red.tips * 20, state.blue.tips * 20], ['Left in the hive', '2 each', state.red.cells * 2, state.blue.cells * 2], ['Flowers', '2 a ball', red.flower + red.bottom, blue.flower + blue.bottom], ['Garden', '1 each', state.red.garden, state.blue.garden], ['Parked', '5 each', state.red.park * 5, state.blue.park * 5], ['From fouls', '', red.penalty, blue.penalty]]) + '</section>' +
        '<section><h2>Ranking points</h2><div class="win-points">' + goals(red, 'red') + goals(blue, 'blue') + '</div></section>' + (losing ? [losing] : SIDES).map((name) => { const {behind, moves} = G.biobuzzMoves(state, name); return '<section><h2>' + (behind ? 'How ' + name + ' comes back' : 'Next for ' + name) + '</h2><ol class="team-list moves">' + moves.slice(0, 5).map((move) => '<li><span>' + move.text + '</span><small>' + (move.wins ? 'wins it' : move.ties ? 'ties it' : move.point ? 'ranking point' : '') + '</small><b>+' + move.gain + '</b></li>').join('') + '</ol></section>'; }).join('') + '</div>') + '</div>';
    dropped = undefined;
    if (focus) body.querySelector(focus)?.focus({preventScroll: true});
  }
  const add = (letter, by) => { const [kind, at] = view.chosen.split('.'); if (kind !== 'flower') return; change((state) => {
    const balls = state.flowers[at], top = balls.lastIndexOf(letter);
    if (by > 0) { if (balls.length < G.FLOWER_MOST) { state.flowers[at] += letter; dropped = view.chosen; } } else if (top >= 0) state.flowers[at] = balls.slice(0, top) + balls.slice(top + 1);
  }); };
  body.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const {step: path, by, ball, placeOn, parkOn, phase} = button.dataset;
    if (placeOn) { view.chosen = placeOn; draw(); }
    else if (parkOn) change((state) => { const name = view.phase === 'auto' ? 'autoPark' : 'park'; state[parkOn][name] = (state[parkOn][name] + 1) % 3; if (state[parkOn][name]) dropped = 'park.' + parkOn; });
    else if (path) change((state) => { const [name, what] = path.split('.'); state[name][what] = Math.max(0, Math.min(G.HIVE_MOST[G.HIVE_KEYS.indexOf(what)], state[name][what] + Number(by))); if (/tips$/i.test(what)) dropped = 'tip.' + name; });
    else if (ball) add(ball, Number(by));
    else if (phase) { if (phase !== view.phase) { view.phase = phase; store(); draw(); } }
    else if (button.matches('[data-undo]')) { const text = view.past.pop(); if (text) { view.state = G.openHive(text); store(); draw(); } }
    else if (button.matches('[data-clear]')) change(() => { view.state = G.emptyHive(); });
    else if (button.matches('[data-link]')) shareLink(button, location.origin + '/#tools/score/' + G.packHive(view.state) + '/' + view.phase, 'Match calculator');
  };
  // R and B drop nectar into the chosen flower, Y pollen; Backspace takes the top ball out.
  body.onkeydown = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || !view.chosen.startsWith('flower')) return;
    const letter = event.key.toLowerCase(), balls = view.state.flowers[view.chosen.split('.')[1]];
    if (['r', 'b', 'y'].includes(letter)) { event.preventDefault(); add(letter, 1); }
    else if (event.key === 'Backspace') { event.preventDefault(); if (balls) add(balls.at(-1), -1); }
  };
  draw();
}

// ---- The Pinnacle field ----
// The same pictures as on the Override field: the two games share their goals, rollers, pins and cups.
function peakPicture(state, chosen, dropped, solo) {
  const parts = [];
  G.PEAKS.forEach((goal, at) => {
    const {cups, top, foe} = state.goals[at], rival = goal.kind === 'red' ? 'b' : goal.kind === 'blue' ? 'r' : 'y';
    // The goals start with a pin in them.
    const levels = Array.from({length: cups + 1}, (_, level) => !cups ? rival : level === cups ? top : foe && level === Math.max(0, cups - 1) ? rival : 'y');
    parts.push([goal.z, levels.map((half, level) => '<img class="field-part' + (dropped?.goal === at && dropped.level === level ? ' drop' : '') + '" src="/field/' + (level ? 'stack' : 'seat') + '_' + COLOR[half] + '.webp" alt="" style="' + box(goal.x - 2.5, lift(TALL[goal.kind] + .08 + level * PITCH, goal.z) + 4.5, 5, level ? 11 : 9) + '">').join('')]);
  });
  if (!solo) G.LOADERS.forEach((loader, at) => { if (state.parked[at]) parts.push([loader.z, '<img class="field-part' + (dropped?.robot === at ? ' drop' : '') + '" src="/field/robot_' + loader.side + '.webp" alt="" style="' + box((loader.side === 'red' ? -57 : 57) - 10, lift(0, loader.z) + 17, 20, 24) + '">']); });
  return '<div class="play-field pinnacle-field"><img src="/field/pinnacle/field.webp" alt="Pinnacle field" draggable="false">' +
    G.ROLLERS.map((roller, at) => { const z = SPOTS[roller.wall][1], color = state.rollers[at]; return roller.wall === 'near' ? '<i class="near-toggle ' + (color || 'yellow') + '" style="' + box(roller.x - 13.4, lift(13.2, z) + 1.3, 26.8, 2.5) + '"></i>' : color ? '<img class="field-part" src="/field/toggle_far_' + color + '.webp" alt="" style="' + box(roller.x - 15, lift(13.2, z) + 3.5, 30, 7) + '">' : ''; }).join('') +
    '<i class="goal-ring" style="' + box(G.PEAKS[chosen].x - 7.5, lift(0, G.PEAKS[chosen].z) + 5, 15, 10) + '"></i>' + parts.sort((a, b) => a[0] - b[0]).map(([, html]) => html).join('') +
    G.ROLLERS.map((roller, at) => '<button type="button" class="field-spot" data-roller="' + at + '" style="' + box(roller.x - 15, lift(13.2, SPOTS[roller.wall][1]) + 4.5, 30, 9) + '" aria-label="' + roller.name + ': ' + (state.rollers[at] || 'yellow') + '"></button>').join('') +
    (solo ? '' : G.LOADERS.map((loader, at) => '<button type="button" class="field-spot" data-loader="' + at + '" style="' + box((loader.side === 'red' ? -57 : 57) - 13, lift(5, loader.z) + 9, 26, 18) + '" aria-pressed="' + state.parked[at] + '" aria-label="' + loader.name + ': ' + (state.parked[at] ? 'robot parked' : 'empty') + '"></button>').join('')) +
    G.PEAKS.map((goal, at) => '<button type="button" class="field-spot" data-goal="' + at + '" style="' + box(goal.x - 6.5, lift(4, goal.z) + 6.5, 13, 13) + '" aria-pressed="' + (at === chosen) + '" aria-label="' + goal.name + ', ' + state.goals[at].cups + ' cups"></button>').join('') + '</div>';
}
function recfScore(body, solo, args = []) {
  const key = solo ? 'solar-calculator-solo' : 'solar-calculator-recf', saved = kept(key), known = typeof saved === 'object' && saved || {}, linked = solo ? null : G.openPinnacle(args[0]);
  const view = {phase: solo ? 'end' : linked ? args[1] === 'auto' ? 'auto' : 'end' : known.phase === 'auto' ? 'auto' : 'end', auto: G.openPinnacle(known.auto) || G.emptyPinnacle(), end: G.openPinnacle(known.end) || G.emptyPinnacle(), goal: 6, past: []};
  if (linked) view[view.phase] = linked;
  let dropped;
  const now = () => view[view.phase], store = () => { keep(key, {phase: view.phase, auto: G.packPinnacle(view.auto), end: G.packPinnacle(view.end)}); if (args[0]) { args = []; place('score'); } };
  const change = (edit) => { view.past.push([view.phase, G.packPinnacle(now())]); if (view.past.length > 60) view.past.shift(); edit(now()); store(); draw(); };
  function side() {
    const goal = G.PEAKS[view.goal], stack = now().goals[view.goal], worth = G.peak(now(), view.goal, solo), own = goal.kind === 'red' || goal.kind === 'blue', rival = G.other(goal.kind);
    const each = own ? 3 : goal.kind === 'neutral' ? 7 : 10;
    const says = !stack.cups ? each + ' points a cup' : !worth.side ? 'Yellow on top counts for nobody' : worth.points + ' points' + (solo || own ? '' : ' for ' + worth.side) + (worth.twice ? ', a super stack' : own && !stack.foe && stack.top !== rival[0] ? ', doubled from the third cup' : '');
    return '<h2>' + goal.name + '</h2><p class="tool-note">' + says + '</p><div class="tool-row"><span>Cups</span>' + step('cups', stack.cups, G.CUPS_MOST, 'cups on the ' + goal.name.toLowerCase()) + '</div>' +
      '<div class="tool-row"><span>Color on top</span>' + choices('Color on top', [['r', 'Red', 'red'], ['y', 'Yellow', 'yellow'], ['b', 'Blue', 'blue']], stack.top).replace(/data-pick/g, 'data-top') + '</div>' +
      (own ? '<button type="button" class="switch" role="switch" data-foe aria-checked="' + Boolean(stack.foe || stack.top === rival[0]) + '"' + (stack.top === rival[0] ? ' disabled' : '') + '><i aria-hidden="true"></i><span>' + TITLE[rival] + ' shows in the stack</span></button>' : '');
  }
  const floors = () => '<div class="tool-row"><span>Cups in floor stacks</span><span class="two-steps">' + (solo ? ['red'] : SIDES).map((name) => '<span class="' + (solo ? '' : name) + '">' + step('floor.' + name, now().floor[name], 30, (solo ? '' : TITLE[name] + ' ') + 'cups in floor stacks') + '</span>').join('') + '</span></div>';
  const moveList = (moves, behind) => '<ol class="team-list moves">' + moves.slice(0, 5).map((move) => '<li><span>' + move.text + '</span><small>' + (behind ? move.wins ? 'wins it' : move.ties ? 'ties it' : '' : '') + '</small><b>+' + move.gain + '</b></li>').join('') + '</ol>';
  function auto() {
    const {red, blue} = G.pinnacle(now());
    return '<div class="tool-column">' + scoreLine(red.total, blue.total) + '<p class="tool-note">' + verdict(red.total, blue.total) + '</p>' + side() + '<div class="win-points">' + [['red', red], ['blue', blue]].map(([name, own]) => '<div><h3 class="' + name + '">' + TITLE[name] + ' autonomous point</h3><ul class="ticks">' + tick(own.ownCups >= 3, own.ownCups + ' of 3 cups on its goals') + tick(own.turned, own.turned ? 'A roller turned' : 'No roller yet') + '</ul></div>').join('') + '</div>' +
      '<button type="button" class="solid-button" data-carry>Continue to the match</button></div>';
  }
  function end() {
    const {red, blue} = G.pinnacle(now()), losing = red.total === blue.total ? null : red.total < blue.total ? 'red' : 'blue';
    return '<div class="tool-column">' + scoreLine(red.total, blue.total) + '<p class="tool-note">' + verdict(red.total, blue.total) + '</p>' + side() + floors() + '</div><div class="tool-more"><section><h2>Points</h2>' +
      sumRows([['Own goals', '', red.own, blue.own], ['Neutral goals', '7 a cup', red.neutral, blue.neutral], ['Center goal', '10 a cup', red.center, blue.center], ['Floor', '', red.floor, blue.floor], ['Rollers', '6 each', red.rollers, blue.rollers], ['Parked', '21 each', red.parked, blue.parked]]) + '</section>' +
      '<section><h2>Ranking points</h2><div class="win-points">' + [['red', red], ['blue', blue]].map(([name, own]) => '<div><h3 class="' + name + '">' + TITLE[name] + ': ' + own.points + '</h3><ul class="ticks">' + tick(own.total >= (name === 'red' ? blue : red).total, red.total === blue.total ? 'Tie: 1' : own.total > (name === 'red' ? blue : red).total ? 'Win: 2' : 'No win') +
        '<li class="' + (now().auto[name] ? 'met' : 'unmet') + '"><button type="button" data-auto-point="' + name + '" aria-pressed="' + now().auto[name] + '"><i aria-hidden="true">' + (now().auto[name] ? '✓' : '') + '</i>Autonomous point</button></li>' + tick(own.tallest >= 5, own.tallest + ' of 5 cups in one stack') + tick(own.turned, own.turned ? 'A roller turned' : 'No roller yet') + tick(own.robots, own.robots ? 'A robot parked' : 'No robot parked') + '</ul></div>').join('') + '</div></section>' +
      (losing ? [losing] : SIDES).map((name) => { const {behind, moves} = G.pinnacleMoves(now(), name); return '<section><h2>' + (behind ? 'How ' + name + ' comes back' : 'Next for ' + name) + '</h2>' + moveList(moves, behind) + '</section>'; }).join('') + '</div>';
  }
  function alone() {
    const {red} = G.pinnacle(now(), true);
    return '<div class="tool-column"><p class="tool-score"><b>' + red.total + '</b></p><p class="tool-note" data-place></p>' + side() + floors() + '</div><div class="tool-more"><section><h2>Points</h2><ol class="team-list moves">' + [['Colored goals', red.own], ['Neutral goals', red.neutral], ['Center goal', red.center], ['Floor', red.floor], ['Rollers', red.rollers]].map(([label, points]) => '<li><span>' + label + '</span><small></small><b>' + points + '</b></li>').join('') + '</ol></section><section><h2>What adds the most</h2>' + moveList(G.pinnacleMoves(now(), 'red', true).moves, 0) + '</section></div>';
  }
  function draw() {
    const focus = body.contains(document.activeElement) && pathOf(document.activeElement);
    body.innerHTML = '<div class="tool-bar">' + (solo ? '<span></span>' : choices('Part of the match', [['auto', 'Autonomous'], ['end', 'End of match']], view.phase).replace(/data-pick/g, 'data-phase')) + '<span class="tool-actions"><button type="button" class="quiet-button" data-undo' + (view.past.length ? '' : ' disabled') + '>Undo</button><button type="button" class="quiet-button" data-clear>Clear</button>' + (solo ? '' : '<button type="button" class="quiet-button" data-link>Share</button>') + '</span></div><div class="tool-play">' + peakPicture(now(), view.goal, dropped, solo) + (solo ? alone() : view.phase === 'auto' ? auto() : end()) + '</div>';
    dropped = undefined;
    if (focus) body.querySelector(focus)?.focus({preventScroll: true});
    if (solo) rank();
  }
  // Where this run would stand among this season's solo driving runs.
  let runs;
  const rank = () => {
    const holder = body.querySelector('[data-place]'), {total} = G.pinnacle(now(), true).red, ahead = runs?.filter((score) => score > total).length;
    holder.textContent = runs?.length && total ? 'Would be driving run #' + (ahead + 1).toLocaleString('en-US') + ' of ' + runs.length.toLocaleString('en-US') : '\u00a0';
  };
  if (solo) recentApi('skills', {seasonId: ui.season.value, gradeLevel: 'High School'}, 30).then((data) => { runs = (Array.isArray(data) ? data : data?.rows || []).map((row) => row.driverScore).filter((score) => score > 0); if (body.isConnected && body.dataset.tool === 'skills') rank(); }, () => {});
  const cups = (by) => change((field) => { const goal = field.goals[view.goal], next = Math.max(0, Math.min(G.CUPS_MOST, goal.cups + by)); if (next > goal.cups) dropped = {goal: view.goal, level: next}; goal.cups = next; if (!next) Object.assign(goal, {top: 'y', foe: false}); });
  const turn = {null: 'red', red: solo ? null : 'blue', blue: null};
  body.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const {goal, roller, loader, step: path, by, top, phase, autoPoint} = button.dataset;
    if (goal !== undefined) { view.goal = Number(goal); draw(); }
    else if (roller !== undefined) change((field) => { field.rollers[roller] = turn[field.rollers[roller]]; });
    else if (loader !== undefined) change((field) => { field.parked[loader] = !field.parked[loader]; if (field.parked[loader]) dropped = {robot: Number(loader)}; });
    else if (path === 'cups') cups(Number(by));
    else if (path) change((field) => { const name = path.slice(6); field.floor[name] = Math.max(0, Math.min(30, field.floor[name] + Number(by))); });
    else if (top) change((field) => { field.goals[view.goal].top = top; });
    else if (button.matches('[data-foe]')) change((field) => { field.goals[view.goal].foe = !field.goals[view.goal].foe; });
    else if (autoPoint) change((field) => { field.auto[autoPoint] = !field.auto[autoPoint]; });
    else if (phase && phase !== view.phase) { view.phase = phase; store(); draw(); }
    else if (button.matches('[data-carry]')) { const {red, blue} = G.pinnacle(view.auto); view.phase = 'end'; view.end = {...G.openPinnacle(G.packPinnacle(view.auto)), auto: {red: red.autoPoint, blue: blue.autoPoint}, parked: G.LOADERS.map(() => false)}; store(); draw(); }
    else if (button.matches('[data-undo]')) { const [was, text] = view.past.pop() || []; if (was) { view.phase = was; view[was] = G.openPinnacle(text); store(); draw(); } }
    else if (button.matches('[data-clear]')) change(() => { view[view.phase] = G.emptyPinnacle(); });
    else if (button.matches('[data-link]')) shareLink(button, location.origin + '/#tools/score/' + G.packPinnacle(now()) + '/' + view.phase, 'Match calculator');
  };
  // C adds a cup, Backspace takes one off, and R, Y and B set the color on top.
  body.onkeydown = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const letter = event.key.toLowerCase();
    if (['r', 'b', 'y'].includes(letter)) { event.preventDefault(); change((field) => { field.goals[view.goal].top = letter; }); }
    else if (letter === 'c') { event.preventDefault(); cups(1); }
    else if (event.key === 'Backspace') { event.preventDefault(); cups(-1); }
  };
  draw();
}

// ---- Timer ----
const PERIODS = {
  vex: [['match', 'Full match', [['Autonomous', 15], ['Driver control', 105, [30]]]], ['auto', 'Autonomous', [['Autonomous', 15]]], ['driver', 'Driver control', [['Driver control', 105, [30]]]], ['driver-skills', 'Driver Skills', [['Driver Skills', 60, [10]]], 'driver'], ['auto-skills', 'Autonomous Skills', [['Autonomous Skills', 60]], 'auto']],
  recf: [['match', 'Full match', [['Autonomous', 20], ['Driver control', 120, [30]]]], ['auto', 'Autonomous', [['Autonomous', 20]]], ['driver', 'Driver control', [['Driver control', 120, [30]]]], ['driver-skills', 'Solo driving', [['Solo driving', 75, [10]]], 'driver'], ['auto-skills', 'Solo coding', [['Solo coding', 75]], 'auto']],
  ftc: [['match', 'Full match', [['Autonomous', 30], ['Pick up controllers', 8, [], true], ['Driver-controlled', 120, [60, 20], true]]], ['auto', 'Autonomous', [['Autonomous', 30]]], ['driver', 'Driver-controlled', [['Driver-controlled', 120, [60, 20]]]]],
};
const clockText = (left) => { const seconds = Math.ceil(left / 1000 - 1e-6); return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0'); };
let running;
function timer(body, league) {
  const modes = PERIODS[league], sounds = {};
  for (const name of ['tick', 'start', 'warning', 'stop', 'end']) { sounds[name] = new Audio('/sounds/' + name + '.wav'); sounds[name].preload = 'auto'; }
  const saved = kept('solar-timer') || {}, mode = {chosen: modes.find(([key]) => key === saved.mode) || modes[0], muted: Boolean(saved.muted)};
  // ready, countdown, running, paused, between (waiting for the drivers) or done
  let state = 'ready', part = 0, left = 0, ends = 0, ticking, awake;
  const play = (name) => { if (!mode.muted) { sounds[name].currentTime = 0; sounds[name].play().catch(() => {}); } };
  const period = () => mode.chosen[2][part], length = () => period()[1] * 1000;
  const runsKey = 'solar-runs:' + ui.season.value;
  const hold = async (on) => { try { if (on) awake ||= await navigator.wakeLock?.request('screen'); else { await awake?.release(); awake = undefined; } } catch {} };
  const halt = (next) => { clearInterval(ticking); ticking = undefined; state = next; hold(false); };
  const run = (next, from) => { clearInterval(ticking); state = next; left = from; ends = performance.now() + from; ticking = setInterval(beat, 50); hold(true); };
  const reset = () => { halt('ready'); part = 0; left = length(); };
  function beat() {
    if (!body.isConnected || body.dataset.tool !== 'timer') { halt('ready'); return; }
    const before = left;
    left = Math.max(0, ends - performance.now());
    const crossed = (seconds) => before > seconds * 1000 && left <= seconds * 1000;
    if (state === 'countdown') {
      if (crossed(2) || crossed(1)) play('tick');
      if (!left) { play('start'); run('running', length()); draw(); } else clock();
      return;
    }
    if ((period()[2] || []).some(crossed)) play('warning');
    if (left) { clock(); return; }
    if (part + 1 < mode.chosen[2].length) {
      play('stop');
      part++;
      if (period()[3]) { if (part > 1) play('start'); run('running', length()); } else { halt('between'); left = length(); }
    } else { play('end'); halt('done'); }
    draw();
  }
  function clock() {
    const holder = body.querySelector('.timer-clock');
    if (!holder) return;
    const text = state === 'countdown' ? String(Math.ceil(left / 1000)) : clockText(left), all = state === 'countdown' ? 3000 : length();
    if (holder.firstChild.textContent !== text) holder.firstChild.textContent = text;
    body.querySelector('.timer-line i').style.transform = 'scaleX(' + (left / all).toFixed(4) + ')';
  }
  function runsBlock(kind) {
    const runs = (kept(runsKey) || []).filter((entry) => entry.kind === kind), scores = runs.map((entry) => entry.score), recent = scores.slice(-5);
    return '<section class="practice"><h2>Practice runs</h2><form class="calculator" data-run><label>Score<input name="score" type="number" min="0" max="999" inputmode="numeric" required></label><button type="submit" class="solid-button">Save</button></form>' +
      (runs.length ? '<div class="stats">' + [['Best', Math.max(...scores)], ['Last five', Math.round(S.mean(recent) * 10) / 10], ['All runs', Math.round(S.mean(scores) * 10) / 10], ['Runs', runs.length]].map(([label, value]) => '<span><small>' + label + '</small><b>' + value + '</b></span>').join('') + '</div>' + runChart(scores, body.clientWidth || 700) +
        '<ol class="team-list moves">' + runs.slice(-8).reverse().map((entry) => '<li><span>' + new Date(entry.at).toLocaleString('en-US', {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}) + '</span><small><button type="button" class="link-button" data-forget="' + entry.at + '">Delete</button></small><b>' + entry.score + '</b></li>').join('') + '</ol>' : '') + '</section>';
  }
  function draw() {
    const kind = mode.chosen[3], action = {ready: 'Start', countdown: 'Cancel', running: 'Pause', paused: 'Resume', between: 'Start ' + (period()?.[0] || '').toLowerCase(), done: 'Go again'}[state];
    body.innerHTML = '<div class="tool-bar">' + choices('What to time', modes.map(([key, label]) => [key, label]), mode.chosen[0]).replace(/data-pick/g, 'data-mode') + '</div>' +
      '<div class="timer ' + state + '"><p class="timer-part">' + (state === 'countdown' ? 'Get ready' : state === 'done' ? 'Time' : period()[0]) + '</p><p class="timer-clock" role="timer">0:00</p><p class="timer-line"><i></i></p>' +
      '<div class="timer-actions"><button type="button" class="quiet-button" data-sound aria-pressed="' + !mode.muted + '">' + (mode.muted ? 'Sound off' : 'Sound on') + '</button><button type="button" class="solid-button" data-go>' + action + '</button><button type="button" class="quiet-button" data-reset>Reset</button><button type="button" class="quiet-button" data-full>Full screen</button></div></div>' + (kind ? runsBlock(kind) : '');
    clock();
  }
  const press = () => {
    if (state === 'ready') { play('tick'); run('countdown', 3000); }
    else if (state === 'countdown') reset();
    else if (state === 'running') { left = Math.max(0, ends - performance.now()); halt('paused'); }
    else if (state === 'paused') run('running', left);
    else if (state === 'between') { play('start'); run('running', length()); }
    else reset();
    draw();
  };
  body.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button || button.type === 'submit') return;
    if (button.dataset.mode) { mode.chosen = modes.find(([key]) => key === button.dataset.mode); keep('solar-timer', {mode: mode.chosen[0], muted: mode.muted}); reset(); draw(); }
    else if (button.matches('[data-go]')) { press(); body.querySelector('[data-go]').focus({preventScroll: true}); }
    else if (button.matches('[data-reset]')) { reset(); draw(); }
    else if (button.matches('[data-sound]')) { mode.muted = !mode.muted; keep('solar-timer', {mode: mode.chosen[0], muted: mode.muted}); draw(); }
    else if (button.matches('[data-full]')) { if (document.fullscreenElement) document.exitFullscreen(); else body.requestFullscreen?.().catch(() => {}); }
    else if (button.dataset.forget) { keep(runsKey, (kept(runsKey) || []).filter((entry) => String(entry.at) !== button.dataset.forget)); draw(); }
  };
  body.onsubmit = (event) => {
    event.preventDefault();
    const score = Number(event.target.elements.score.value);
    if (!(score >= 0)) return;
    keep(runsKey, [...(kept(runsKey) || []), {at: Date.now(), kind: mode.chosen[3], score}].slice(-400));
    if (state === 'done') reset();
    draw();
  };
  // The space bar starts and stops, unless something is being typed.
  body.onkeydown = null;
  running = (event) => { if (event.key === ' ' && !event.target.closest?.('input, textarea, button, a, select')) { event.preventDefault(); press(); } };
  reset();
  draw();
}
document.addEventListener('keydown', (event) => { if (running && document.querySelector('.tool-body[data-tool=timer]')?.offsetParent) running(event); });
// Every saved run as a dot, with a line through the average of the last five.
function runChart(scores, wide) {
  if (scores.length < 3) return '';
  const shown = scores.slice(-60), width = Math.min(980, wide), height = 180, least = Math.min(...shown), most = Math.max(...shown), step = [5, 10, 20, 50, 100].find((size) => (most - least) / size <= 4) || 200;
  const floor = Math.floor(least / step) * step, top = Math.max(floor + step, Math.ceil(most / step) * step), x = (at) => 38 + at * (width - 48) / (shown.length - 1), y = (value) => height - 10 - (value - floor) * (height - 22) / (top - floor);
  const trail = shown.map((_, at) => S.mean(shown.slice(Math.max(0, at - 4), at + 1)));
  return '<svg class="run-chart" viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="Scores of the last ' + shown.length + ' runs">' + Array.from({length: (top - floor) / step + 1}, (_, at) => floor + at * step).map((value) => '<line x1="34" x2="' + (width - 10) + '" y1="' + y(value) + '" y2="' + y(value) + '"/><text x="30" y="' + (y(value) + 4) + '">' + value + '</text>').join('') +
    '<path d="M' + trail.map((value, at) => x(at).toFixed(1) + ' ' + y(value).toFixed(1)).join('L') + '"/>' + shown.map((value, at) => '<circle cx="' + x(at).toFixed(1) + '" cy="' + y(value).toFixed(1) + '" r="4"><title>' + value + '</title></circle>').join('') + '</svg>';
}

// ---- Field notes ----
// A field from above to draw on, with four robots to move. One sheet for each part of the match.
const SHEETS = [['auto', 'Autonomous'], ['driver', 'Driver control'], ['end', 'Endgame']];
const PENS = [['red', '#e5484d', 'Red'], ['blue', '#3b82f6', 'Blue'], ['yellow', '#f5c400', 'Yellow'], ['white', '#ffffff', 'White']];
const ROBOTS = [['red', 1, .14, .38], ['red', 2, .14, .62], ['blue', 1, .86, .38], ['blue', 2, .86, .62]];
const PLANS = {vex: ['/field/top.jpg', 'Override'], recf: ['/field/pinnacle/top.jpg', 'Pinnacle'], ftc: ['/field/biobuzz/top.jpg', 'BIOBUZZ']};
// Pinnacle robots start at their loaders.
const STARTS = {ftc: [[.075, .28], [.075, .84], [.925, .16], [.925, .72]], recf: [[.1, .256], [.1, .744], [.9, .256], [.9, .744]]};
const emptySheet = (league) => ({lines: [], robots: ROBOTS.map(([, , x, y], at) => [...STARTS[league]?.[at] || [x, y], 0]), notes: ''});
function board(body, league) {
  const key = 'solar-board-' + league, saved = kept(key) || {};
  const state = {sheet: saved.sheet || 'auto', pen: saved.pen || 'red', sheets: Object.fromEntries(SHEETS.map(([name]) => [name, {...emptySheet(league), ...saved.sheets?.[name]}]))};
  const sheet = () => state.sheets[state.sheet];
  let storing;
  const store = () => { clearTimeout(storing); storing = setTimeout(() => keep(key, state), 250); };
  body.onkeydown = body.onsubmit = null;
  body.innerHTML = '<div class="tool-bar">' + choices('Part of the match', SHEETS, state.sheet).replace(/data-pick/g, 'data-sheet') + '<span class="tool-actions"><button type="button" class="quiet-button" data-undo>Undo</button><button type="button" class="quiet-button" data-clear>Clear</button><button type="button" class="quiet-button" data-picture>Save picture</button></span></div>' +
    '<div class="tool-play drawing"><div class="draw-field ' + league + '"><img src="' + PLANS[league][0] + '" alt="' + PLANS[league][1] + ' field from above" draggable="false"><canvas aria-label="Draw on the field"></canvas>' +
    ROBOTS.map(([side, number], at) => '<button type="button" class="draw-robot ' + side + '" data-robot="' + at + '" aria-label="' + TITLE[side] + ' robot ' + number + '. Drag to move, tap to turn"><i></i>' + number + '</button>').join('') + '</div>' +
    '<div class="tool-column"><h2>Pen</h2><div class="pens">' + PENS.map(([name, color, label]) => '<button type="button" data-pen="' + name + '" aria-label="' + label + ' pen" aria-pressed="' + (name === state.pen) + '"><i style="background:' + color + '"></i></button>').join('') + '</div><label class="draw-notes"><span>Notes</span><textarea rows="8" placeholder="Auton plan, who plays defense, what to watch for"></textarea></label></div></div>';
  const field = body.querySelector('.draw-field'), canvas = field.querySelector('canvas'), notes = body.querySelector('textarea'), tokens = [...field.querySelectorAll('.draw-robot')];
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
  const draw = () => {
    const size = field.clientWidth, ratio = devicePixelRatio || 1;
    if (!size) return;
    if (canvas.width !== Math.round(size * ratio)) canvas.width = canvas.height = Math.round(size * ratio);
    const paint = canvas.getContext('2d');
    paint.setTransform(ratio, 0, 0, ratio, 0, 0);
    paint.clearRect(0, 0, size, size);
    trace(paint, size, sheet().lines);
    tokens.forEach((token, at) => { const [x, y, turn] = sheet().robots[at]; token.style.left = 100 * x + '%'; token.style.top = 100 * y + '%'; token.style.setProperty('--turn', turn + 'deg'); });
    body.querySelector('[data-undo]').disabled = !sheet().lines.length;
  };
  const open = () => { body.querySelectorAll('[data-sheet]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.sheet === state.sheet))); notes.value = sheet().notes; draw(); };
  const at = (event) => { const place = field.getBoundingClientRect(); return [(event.clientX - place.left) / place.width, (event.clientY - place.top) / place.height].map((value) => Math.round(1000 * Math.max(0, Math.min(1, value))) / 1000); };
  let line;
  canvas.onpointerdown = (event) => { if (event.button) return; canvas.setPointerCapture(event.pointerId); line = [state.pen, ...at(event)]; sheet().lines.push(line); draw(); };
  canvas.onpointermove = (event) => { if (!line) return; const [x, y] = at(event); if (Math.hypot(x - line.at(-2), y - line.at(-1)) < .004) return; line.push(x, y); draw(); };
  canvas.onpointerup = canvas.onpointercancel = () => { if (line) { line = undefined; store(); } };
  tokens.forEach((token, robot) => {
    let from;
    token.onpointerdown = (event) => { if (event.button) return; token.setPointerCapture(event.pointerId); from = [event.clientX, event.clientY, false]; };
    token.onpointermove = (event) => { if (!from) return; if (!from[2] && Math.hypot(event.clientX - from[0], event.clientY - from[1]) < 5) return; from[2] = true; const [x, y] = at(event); sheet().robots[robot][0] = Math.max(.06, Math.min(.94, x)); sheet().robots[robot][1] = Math.max(.06, Math.min(.94, y)); draw(); };
    token.onpointerup = () => { if (from && !from[2]) sheet().robots[robot][2] = (sheet().robots[robot][2] + 45) % 360; from = undefined; draw(); store(); };
    token.onpointercancel = () => { from = undefined; };
    token.onkeydown = (event) => {
      const move = {ArrowLeft: [-.02, 0], ArrowRight: [.02, 0], ArrowUp: [0, -.02], ArrowDown: [0, .02]}[event.key], own = sheet().robots[robot];
      if (move) { event.preventDefault(); own[0] = Math.max(.06, Math.min(.94, own[0] + move[0])); own[1] = Math.max(.06, Math.min(.94, own[1] + move[1])); }
      else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); own[2] = (own[2] + 45) % 360; } else return;
      draw(); store();
    };
  });
  notes.oninput = () => { sheet().notes = notes.value; store(); };
  body.onclick = async (event) => {
    const button = event.target.closest('button');
    if (!button || button.dataset.robot) return;
    if (button.dataset.sheet) { state.sheet = button.dataset.sheet; store(); open(); }
    else if (button.dataset.pen) { state.pen = button.dataset.pen; body.querySelectorAll('[data-pen]').forEach((item) => item.setAttribute('aria-pressed', String(item === button))); store(); }
    else if (button.matches('[data-undo]')) { sheet().lines.pop(); store(); draw(); }
    else if (button.matches('[data-clear]')) { const {notes: words} = sheet(); state.sheets[state.sheet] = {...emptySheet(league), notes: words}; store(); draw(); }
    else if (button.matches('[data-picture]')) savePicture();
  };
  function savePicture() {
    const size = 1200, sheetNow = sheet(), picture = document.createElement('canvas'), paint = picture.getContext('2d'), photo = field.querySelector('img');
    picture.width = picture.height = size;
    paint.drawImage(photo, 0, 0, size, size);
    trace(paint, size, sheetNow.lines);
    sheetNow.robots.forEach(([x, y, turn], robot) => {
      const [side, number] = ROBOTS[robot], half = size * .055;
      paint.save();
      paint.translate(x * size, y * size);
      paint.rotate(turn * Math.PI / 180);
      paint.fillStyle = side === 'red' ? '#c8364a' : '#2f5fd8';
      paint.fillRect(-half, -half, 2 * half, 2 * half);
      paint.fillStyle = '#fff';
      paint.fillRect(-half * .5, -half, half, half * .16);
      paint.rotate(-turn * Math.PI / 180);
      paint.font = '600 ' + half + 'px Manrope, sans-serif';
      paint.textAlign = 'center';
      paint.textBaseline = 'middle';
      paint.fillText(number, 0, 2);
      paint.restore();
    });
    picture.toBlob((blob) => { const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = 'field-' + state.sheet + '.png'; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 4000); });
  }
  watcher?.disconnect();
  watcher = new ResizeObserver(draw);
  watcher.observe(field);
  open();
}
let watcher;

// ---- The page ----
const place = (tab) => { history.replaceState(history.state, '', '/#tools/' + tab); routed = location.href; };
let page;
const lastOf = {};
function open(root, {season, tab, args = []}) {
  const league = leagueOf(season), tabs = tabsOf(league), known = tabs.some(([key]) => key === tab) ? tab : 'score';
  if (!page || page.root !== root || page.league !== league || !root.querySelector('.tool-body')) {
    root.innerHTML = '<div class="detail-toolbar insight-tabs"><div class="detail-tabs" role="group" aria-label="Kinds of tools"><span class="nav-indicator" aria-hidden="true"></span>' + groupsOf(league).map(([name], at) => '<button type="button" data-tool-group="' + at + '">' + name + '</button>').join('') + '</div></div><div class="tool-tabs" role="group" aria-label="Tools"></div><div class="tool-body"></div>';
    page = {root, league, indicator: wireSlidingIndicator(root.querySelector('.detail-tabs'), 'button', '[aria-pressed="true"]', false)};
  }
  const groups = groupsOf(league), at = groups.findIndex(([, tools]) => tools.some(([key]) => key === known)), row = root.querySelector('.tool-tabs');
  lastOf[at] = known;
  root.querySelectorAll('[data-tool-group]').forEach((button) => button.setAttribute('aria-pressed', String(Number(button.dataset.toolGroup) === at)));
  if (row.dataset.group !== String(at)) { row.dataset.group = at; row.innerHTML = groups[at][1].map(([key, label]) => '<button type="button" data-tool-tab="' + key + '">' + label + '</button>').join(''); }
  row.querySelectorAll('button').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.toolTab === known)));
  page.indicator.sync();
  for (const strip of [root.querySelector('.detail-tabs'), row]) showOpenTab(strip, Boolean(root.querySelector('.tool-body').dataset.tool));
  const old = root.querySelector('.tool-body'), body = document.createElement('div');
  body.className = 'tool-body' + (calm() ? '' : ' event-section-enter');
  body.dataset.tool = known;
  running = undefined;
  old.replaceWith(body);
  if (known === 'timer') timer(body, league);
  else if (known === 'board') board(body, league);
  else if (known === 'checklist') globalThis.solarPit.open(body, league);
  else if (known === 'points') globalThis.solarPoints.open(body, league);
  else if (known === 'count') globalThis.solarQuickScore.open(body, league);
  else if (known === 'calls') globalThis.solarWhoWins.open(body, league, season);
  else if (known === 'batteries') globalThis.solarBatteries.open(body, league);
  else if (known === 'path') globalThis.solarPaths.open(body, league, args);
  else if (known === 'practice') globalThis.solarPractice.open(body, season);
  else if (known === 'cycles') globalThis.solarCycles.open(body, league);
  else if (known === 'gears') globalThis.solarGears.open(body, league);
  else if (known === 'interview') globalThis.solarInterview.open(body, season);
  else if (known === 'scrimmage') globalThis.solarScrimmage.open(body);
  else if (globalThis.solarResearch?.tabs.some(([key]) => key === known)) globalThis.solarResearch.open(body, known, season, args);
  else if (known === 'advance') globalThis.solarAdvance.calculator(body, season);
  else if (known === 'skills') league === 'recf' ? recfScore(body, true) : vexSkills(body);
  else if (league === 'ftc') ftcScore(body, args);
  else if (league === 'recf') recfScore(body, false, args);
  else vexScore(body, args);
}
document.addEventListener('click', (event) => {
  const button = event.target.closest?.('[data-tool-tab],[data-tool-group]');
  if (!button || !page || button.getAttribute('aria-pressed') === 'true') return;
  // A group opens on the tool last used in it.
  const tools = groupsOf(page.league)[button.dataset.toolGroup]?.[1], tab = tools ? (tools.find(([key]) => key === lastOf[button.dataset.toolGroup]) || tools[0])[0] : button.dataset.toolTab;
  history.pushState({scroll: 0}, '', '/#tools/' + tab);
  routed = location.href;
  open(page.root, {season: ui.season.value, tab});
});
return {open, tabsOf, clockText, PERIODS, pictures: {vex: fieldPicture, recf: peakPicture, ftc: hivePicture}};
})();
