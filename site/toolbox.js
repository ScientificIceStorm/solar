// Tools: a match calculator for each game, a match timer with field sounds, and a field to draw plans on.
// Everything is kept in this browser. The rules live in scoring.js.
globalThis.solarToolbox = (() => {
const G = globalThis.solarScoring, S = globalThis.solarStats;
const SIDES = ['red', 'blue'], TITLE = {red: 'Red', blue: 'Blue', tie: 'Tied'};
const keep = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
const kept = (key) => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } };
const leagueOf = (season) => isFtc(season) ? 'ftc' : isRecf(season) ? 'recf' : 'vex';
const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
const tabsOf = (league) => [['score', 'Match calculator'], ...(league === 'ftc' ? [['advance', 'Advancement points']] : [['skills', league === 'recf' ? 'Solo calculator' : 'Skills calculator']]), ['timer', 'Timer'], ['board', 'Field notes']];
const step = (key, value, most, label) => '<span class="stepper"><button type="button" data-step="' + key + '" data-by="-1" aria-label="Less: ' + escape(label) + '"' + (value > 0 ? '' : ' disabled') + '>−</button><output>' + value + '</output>' +
  '<button type="button" data-step="' + key + '" data-by="1" aria-label="More: ' + escape(label) + '"' + (value < most ? '' : ' disabled') + '>+</button></span>';
const choices = (name, options, chosen) => '<span class="picks" role="group" aria-label="' + escape(name) + '">' + options.map(([value, label, className = '']) => '<button type="button" class="' + className + '" data-pick="' + escape(value) + '" aria-pressed="' + (value === String(chosen)) + '">' + escape(label) + '</button>').join('') + '</span>';
const scoreLine = (red, blue) => '<p class="tool-score" aria-live="polite"><b class="red">' + red + '</b><i>–</i><b class="blue">' + blue + '</b></p>';
const verdict = (red, blue) => red === blue ? 'Tied' : (red > blue ? 'Red' : 'Blue') + ' by ' + Math.abs(red - blue);

// ---- The Override field ----
// Pictures made from VEX's own CAD, all from one angle without perspective, so a pin can stand anywhere by moving
// its picture (the app's solar_field_art.dart uses the same numbers).
const TILT = 42 * Math.PI / 180, FRAME = {left: -74, up: 60, width: 148, height: 110}, PITCH = 6.476, TALL = {neutral: 5.769, red: 3.249, blue: 3.249, midfield: 8.769};
const lift = (y, z) => y * Math.cos(TILT) - z * Math.sin(TILT);
const percent = (value, of) => (100 * value / of).toFixed(3) + '%';
const box = (x, up, width, height) => 'left:' + percent(x - FRAME.left, FRAME.width) + ';top:' + percent(FRAME.up - up, FRAME.height) + ';width:' + percent(width, FRAME.width) + ';height:' + percent(height, FRAME.height);
const SPOTS = {far: [0, -71.5, 30, 7], right: [71.5, 0, 7, 24], near: [0, 71.5, 30, 7], left: [-71.5, 0, 7, 24]};
const COLOR = {r: 'red', b: 'blue', y: 'yellow'};
function fieldPicture(field, chosen, dropped) {
  // Far goals first, so nearer stacks stand in front.
  const order = G.GOALS.map((_, at) => at).sort((a, b) => G.GOALS[a].z - G.GOALS[b].z);
  return '<div class="play-field"><img src="/field/field.webp" alt="Override field" draggable="false">' +
    Object.entries(SPOTS).map(([wall, [x, z, width, height]]) => { const side = field.toggles[wall]; return side ? '<img class="field-part" src="/field/toggle_' + wall + '_' + side + '.webp" alt="" style="' + box(x - width / 2, lift(13.2, z) + height / 2, width, height) + '">' : ''; }).join('') +
    // The near toggle is seen from behind: paint the side that counts over it.
    '<i class="near-toggle ' + (field.toggles.near || 'yellow') + '" style="' + box(-13.4, lift(13.2, 71.5) + 1.3, 26.8, 2.5) + '"></i>' +
    '<i class="goal-ring" style="' + box(G.GOALS[chosen].x - 7.5, lift(0, G.GOALS[chosen].z) + 5, 15, 10) + '"></i>' +
    order.map((at) => { const goal = G.GOALS[at]; return [...field.goals[at]].map((half, level) => '<img class="field-part' + (dropped?.goal === at && dropped.level === level ? ' drop' : '') + '" src="/field/' + (level ? 'stack' : 'seat') + '_' + COLOR[half] + '.webp" alt="" style="' +
      box(goal.x - 2.5, lift(TALL[goal.kind] + .08 + level * PITCH, goal.z) + 4.5, 5, level ? 11 : 9) + '">').join(''); }).join('') +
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
    else if (key) change((now) => { now.parked[key.slice(7)] = Math.max(0, Math.min(2, now.parked[key.slice(7)] + Number(by))); });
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
    else if (button.matches('[data-park]')) change(() => { field.parked.red = field.parked.red ? 0 : 1; });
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

// ---- FTC and RECF: counting ----
const HIVE = [['Autonomous'], ['leave', 'Left the wall', 3, 2], ['autoPark', 'Parked', 5, 2], ['autoTips', 'Hive tips', 20, 12],
  ['Driver-controlled'], ['tips', 'Hive tips', 20, 30], ['cells', 'Left in the hive', 2, 40], ['flower', 'In flowers it owns', 2, 60], ['bottom', 'Bottom nectar', 5, 4], ['garden', 'In the garden', 1, 60], ['park', 'Parked', 5, 2],
  ['Fouls it made'], ['minors', 'Minor', 5, 20], ['majors', 'Major', 20, 20]];
function countTable(state, rows, name = (key) => key) {
  return '<table class="count-table"><tbody>' + rows.map(([key, label, worth, most]) => label === undefined ? '<tr class="count-head"><th colspan="3" scope="colgroup">' + key + '</th></tr>' :
    '<tr><td class="red">' + step('red.' + name(key), state.red[key], most, 'Red ' + label) + '</td><th scope="row">' + label + '<small>' + worth + (worth === 1 ? ' point' : ' points') + '</small></th><td class="blue">' + step('blue.' + name(key), state.blue[key], most, 'Blue ' + label) + '</td></tr>').join('') + '</tbody></table>';
}
function ftcScore(body) {
  let state = kept('solar-calculator-ftc') || G.emptyHive();
  const draw = () => {
    const focus = body.contains(document.activeElement) && pathOf(document.activeElement), {red, blue} = G.biobuzz(state);
    const goal = (own, name) => '<div><h3 class="' + name + '">' + TITLE[name] + ': ' + own.points + (own.points === 1 ? ' ranking point' : ' ranking points') + '</h3><ul class="ticks">' + tick(own.swarm, 'Swarm: ' + own.moved + ' of ' + G.SWARM + ' moving points') + tick(own.first, 'Pollinator 1: ' + own.tips + ' of ' + G.TIPS[0] + ' tips') + tick(own.second, 'Pollinator 2: ' + own.tips + ' of ' + G.TIPS[1] + ' tips') + '</ul></div>';
    body.innerHTML = '<div class="tool-bar"><span></span><span class="tool-actions"><button type="button" class="quiet-button" data-clear>Clear</button></span></div><div class="tool-play counting"><div>' + countTable(state, HIVE) + '</div><div class="tool-column sticky">' + scoreLine(red.total, blue.total) + '<p class="tool-note">' + verdict(red.total, blue.total) + '</p>' +
      sumRows([['Autonomous', '', red.auto, blue.auto], ['Driver-controlled', '', red.driver, blue.driver], ['From fouls', '', red.penalty, blue.penalty]]) + '<div class="win-points">' + goal(red, 'red') + goal(blue, 'blue') + '</div></div></div>';
    if (focus) body.querySelector(focus)?.focus({preventScroll: true});
  };
  body.onkeydown = null;
  body.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.step) { const [side, key] = button.dataset.step.split('.'); state[side][key] = Math.max(0, state[side][key] + Number(button.dataset.by)); }
    else if (button.matches('[data-clear]')) state = G.emptyHive();
    else return;
    keep('solar-calculator-ftc', state);
    draw();
  };
  draw();
}
function recfScore(body, solo) {
  const key = solo ? 'solar-calculator-solo' : 'solar-calculator-recf';
  let state = kept(key) || G.emptyPinnacle();
  const topChoice = (path, chosen) => choices('Color on top', [['red', 'Red', 'red'], ['blue', 'Blue', 'blue']], chosen).replace(/data-pick/g, 'data-path="' + path + '" data-top');
  const sides = solo ? ['red'] : SIDES;
  const stacks = (side) => '<div class="own-stacks"><h3 class="' + (solo ? '' : side) + '">' + (solo ? 'Alliance goals' : TITLE[side] + ' goals') + '<small>3 points a cup</small></h3>' + state[side].stacks.map((stack, at) => '<div class="own-stack">' + step(side + '.stacks.' + at + '.cups', stack.cups, 20, 'cups on goal ' + (at + 1)) +
    '<button type="button" class="chip-toggle" data-extra="cap" data-side="' + side + '" data-at="' + at + '" aria-pressed="' + Boolean(stack.cap || stack.super) + '" title="A cap of the goal’s color: 4 points">Cap</button><button type="button" class="chip-toggle" data-extra="super" data-side="' + side + '" data-at="' + at + '" aria-pressed="' + Boolean(stack.super) + '" title="Super stack: counts double">Super</button>' +
    '<button type="button" class="clear-field" data-drop="' + at + '" data-side="' + side + '" aria-label="Remove goal ' + (at + 1) + '">×</button></div>').join('') + (state[side].stacks.length < 6 ? '<button type="button" class="quiet-button" data-more="' + side + '">+ Goal</button>' : '') + '</div>';
  const rest = [['floor', 'Cups in a floor stack', 1, 30], ['rollers', 'Rollers', 6, 12], ...(solo ? [] : [['parked', 'Robots at a loader', 21, 2]])];
  const draw = () => {
    const focus = body.contains(document.activeElement) && pathOf(document.activeElement), {red, blue} = G.pinnacle(state, solo);
    body.innerHTML = '<div class="tool-bar"><span></span><span class="tool-actions"><button type="button" class="quiet-button" data-clear>Clear</button></span></div><div class="tool-play counting"><div class="pinnacle' + (solo ? ' solo' : '') + '"><div class="stack-sides">' + sides.map(stacks).join('') + '</div>' +
      '<div class="shared-goals">' + state.neutral.map((goal, at) => '<div class="tool-row"><span>Neutral goal ' + (at + 1) + '<small>7 points a cup</small></span>' + step('neutral.' + at + '.cups', goal.cups, 20, 'cups on neutral goal ' + (at + 1)) + topChoice('neutral.' + at, goal.top) + '</div>').join('') +
      '<div class="tool-row"><span>Center goal<small>10 points a cup</small></span>' + step('center.cups', state.center.cups, 20, 'cups on the center goal') + topChoice('center', state.center.top) + '</div></div>' +
      (solo ? rest.map(([name, label, worth, most]) => '<div class="tool-row"><span>' + label + '<small>' + worth + (worth === 1 ? ' point' : ' points') + '</small></span>' + step('red.' + name, state.red[name], most, label) + '</div>').join('') : countTable(state, rest)) + '</div>' +
      '<div class="tool-column sticky">' + (solo ? '<p class="tool-score"><b>' + red.total + '</b></p>' + '<ol class="team-list moves">' + [['Alliance goals', red.own], ['Neutral goals', red.neutral], ['Center goal', red.center], ['Floor', red.floor], ['Rollers', red.rollers]].map(([label, points]) => '<li><span>' + label + '</span><small></small><b>' + points + '</b></li>').join('') + '</ol>' :
        scoreLine(red.total, blue.total) + '<p class="tool-note">' + verdict(red.total, blue.total) + '</p>' + sumRows([['Own goals', '', red.own, blue.own], ['Neutral goals', '', red.neutral, blue.neutral], ['Center goal', '', red.center, blue.center], ['Floor', '', red.floor, blue.floor], ['Rollers', '', red.rollers, blue.rollers], ['Parked', '', red.parked, blue.parked]]) +
        '<div class="win-points">' + SIDES.map((name) => '<div><ul class="ticks">' + tick((name === 'red' ? red : blue).endgame, TITLE[name] + ' endgame point') + '</ul></div>').join('') + '</div>') + '</div></div>';
    if (focus) body.querySelector(focus)?.focus({preventScroll: true});
  };
  body.onkeydown = null;
  body.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const {step: path, by, extra, side, at, drop, more, top} = button.dataset;
    const reach = (steps) => steps.reduce((node, part) => node[part], state);
    if (path) { const parts = path.split('.'), last = parts.pop(), node = reach(parts); node[last] = Math.max(0, node[last] + Number(by)); }
    else if (extra) { const stack = state[side].stacks[at]; if (extra === 'super') { stack.super = !stack.super; if (stack.super) stack.cap = true; } else { stack.cap = !(stack.cap || stack.super); if (!stack.cap) stack.super = false; } }
    else if (drop !== undefined) state[side].stacks.splice(Number(drop), 1);
    else if (more) state[more].stacks.push({cups: 1, cap: false, super: false});
    else if (top) { const goal = reach(button.dataset.path.split('.')); goal.top = goal.top === top ? null : top; }
    else if (button.matches('[data-clear]')) state = G.emptyPinnacle();
    else return;
    keep(key, state);
    draw();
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
const emptySheet = () => ({lines: [], robots: ROBOTS.map(([, , x, y]) => [x, y, 0]), notes: ''});
function board(body, league) {
  const key = 'solar-board-' + league, saved = kept(key) || {};
  const state = {sheet: saved.sheet || 'auto', pen: saved.pen || 'red', sheets: Object.fromEntries(SHEETS.map(([name]) => [name, {...emptySheet(), ...saved.sheets?.[name]}]))};
  const sheet = () => state.sheets[state.sheet];
  let storing;
  const store = () => { clearTimeout(storing); storing = setTimeout(() => keep(key, state), 250); };
  body.onkeydown = body.onsubmit = null;
  body.innerHTML = '<div class="tool-bar">' + choices('Part of the match', SHEETS, state.sheet).replace(/data-pick/g, 'data-sheet') + '<span class="tool-actions"><button type="button" class="quiet-button" data-undo>Undo</button><button type="button" class="quiet-button" data-clear>Clear</button><button type="button" class="quiet-button" data-picture>Save picture</button></span></div>' +
    '<div class="tool-play drawing"><div class="draw-field ' + league + '">' + (league === 'vex' ? '<img src="/field/top.jpg" alt="Override field from above" draggable="false">' : '') + '<canvas aria-label="Draw on the field"></canvas>' +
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
    else if (button.matches('[data-clear]')) { const {notes: words} = sheet(); state.sheets[state.sheet] = {...emptySheet(), notes: words}; store(); draw(); }
    else if (button.matches('[data-picture]')) savePicture();
  };
  function savePicture() {
    const size = 1200, sheetNow = sheet(), picture = document.createElement('canvas'), paint = picture.getContext('2d'), photo = field.querySelector('img');
    picture.width = picture.height = size;
    if (photo) paint.drawImage(photo, 0, 0, size, size);
    else { paint.fillStyle = '#6b7079'; paint.fillRect(0, 0, size, size); paint.strokeStyle = '#8a909b'; paint.lineWidth = 2; for (let tile = 1; tile < 6; tile++) { paint.strokeRect(tile * size / 6, -2, 0, size + 4); paint.strokeRect(-2, tile * size / 6, size + 4, 0); } }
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
function open(root, {season, tab, args = []}) {
  const league = leagueOf(season), tabs = tabsOf(league), known = tabs.some(([key]) => key === tab) ? tab : 'score';
  if (!page || page.root !== root || page.league !== league || !root.querySelector('.tool-body')) {
    root.innerHTML = '<div class="detail-toolbar insight-tabs"><div class="detail-tabs" role="group" aria-label="Tools"><span class="nav-indicator" aria-hidden="true"></span>' + tabs.map(([key, label]) => '<button type="button" data-tool-tab="' + key + '">' + label + '</button>').join('') + '</div></div><div class="tool-body"></div>';
    page = {root, league, indicator: wireSlidingIndicator(root.querySelector('.detail-tabs'), 'button', '[aria-pressed="true"]', false)};
  }
  root.querySelectorAll('[data-tool-tab]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.toolTab === known)));
  page.indicator.sync();
  const old = root.querySelector('.tool-body'), body = document.createElement('div');
  body.className = 'tool-body' + (calm() ? '' : ' event-section-enter');
  body.dataset.tool = known;
  running = undefined;
  old.replaceWith(body);
  if (known === 'timer') timer(body, league);
  else if (known === 'board') board(body, league);
  else if (known === 'advance') globalThis.solarAdvance.calculator(body, season);
  else if (known === 'skills') league === 'recf' ? recfScore(body, true) : vexSkills(body);
  else if (league === 'ftc') ftcScore(body);
  else if (league === 'recf') recfScore(body, false);
  else vexScore(body, args);
}
document.addEventListener('click', (event) => {
  const button = event.target.closest?.('[data-tool-tab]');
  if (!button || !page || button.getAttribute('aria-pressed') === 'true') return;
  history.pushState({scroll: 0}, '', '/#tools/' + button.dataset.toolTab);
  routed = location.href;
  open(page.root, {season: ui.season.value, tab: button.dataset.toolTab});
});
return {open, tabsOf, clockText, PERIODS};
})();
