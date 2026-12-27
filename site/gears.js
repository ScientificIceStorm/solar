// Tools: what a gear ratio does. How fast a drivetrain goes and how hard it pushes, or how fast an arm swings
// and what it can lift. Motor numbers are the makers' own.
globalThis.solarGears = (() => {
const C = globalThis.solarScouting, S = globalThis.solarStats, KEY = 'solar-gears:', KGCM = .0980665, NEWTON = 4.4482216, INCH = .0254;
// [name, speed without load in turns a minute, turning force when held still in newton metres]
const V5 = [['V5 red, 100 rpm', 100, 2.1], ['V5 green, 200 rpm', 200, 1.05], ['V5 blue, 600 rpm', 600, .35], ['V5 5.5 W, 200 rpm', 200, .5]];
const YELLOW = [[1620, 5.4], [1150, 7.9], [435, 18.7], [312, 24.3], [223, 38], [117, 68.4], [84, 93.6], [60, 133.2]].map(([rpm, force]) => ['goBILDA ' + rpm.toLocaleString('en-US') + ' rpm', rpm, force * KGCM]);
const motorsOf = (league) => league === 'ftc' ? YELLOW : V5;
const START = {vex: {drive: {motor: 2, count: 6, from: 36, to: 48, wheel: 3.25}, arm: {motor: 0, count: 1, from: 12, to: 60, length: 14, load: 1}}, ftc: {drive: {motor: 3, count: 4, from: 20, to: 20, wheel: 4.09}, arm: {motor: 5, count: 1, from: 24, to: 72, length: 14, load: 1}}};
const LIMITS = {count: [1, 12], from: [1, 200], to: [1, 200], wheel: [1, 12], length: [1, 60], load: [0, 40]};
function drive(motors, {motor, count, from, to, wheel}) {
  const [, rpm, force] = motors[motor], turns = rpm * from / to, speed = turns * Math.PI * wheel / 60;
  return {turns, speed, push: force * count * to / from / (wheel / 2 * INCH) / NEWTON};
}
// Under a load a motor slows down in step with it, and stops at its limit.
function arm(motors, {motor, count, from, to, length, load}) {
  const [, rpm, force] = motors[motor], turns = rpm * from / to, most = force * count * to / from / (length * INCH) / NEWTON, left = 1 - load / most;
  return {turns, most, quarter: left > .02 ? 90 / (turns * 6 * left) : null};
}
// Other ways to gear the same wheels, by speed.
function others(motors, state, league) {
  const pairs = league === 'ftc' ? [[state.from, state.to]] : [[36, 36], [36, 48], [36, 60], [36, 72], [36, 84], [48, 36], [48, 60], [48, 72], [48, 84], [60, 36], [60, 48], [60, 72], [60, 84], [72, 36], [72, 48], [72, 60], [84, 36], [84, 48], [84, 60]];
  const rows = motors.flatMap((_, motor) => league !== 'ftc' && motor === 3 ? [] : pairs.map(([from, to]) => ({motor, from, to, ...drive(motors, {...state, motor, from, to})})));
  // The usual range, and always the chosen one.
  return rows.filter((row) => row.speed >= 30 && row.speed <= 105 || row.motor === state.motor && row.from === state.from && row.to === state.to).sort((a, b) => a.speed - b.speed);
}
function load(league) {
  const base = START[league === 'ftc' ? 'ftc' : 'vex'];
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY + (league === 'ftc' ? 'ftc' : 'vex')) || 'null'); } catch {}
  const fix = (kind) => Object.fromEntries(Object.entries(base[kind]).map(([key, usual]) => { const value = Number(saved?.[kind]?.[key]), [low, high] = LIMITS[key] || [0, motorsOf(league).length - 1]; return [key, saved?.[kind]?.[key] !== undefined && Number.isFinite(value) && value >= low && value <= high ? value : usual]; }));
  return {kind: saved?.kind === 'arm' ? 'arm' : 'drive', drive: fix('drive'), arm: fix('arm')};
}
// A gear with [teeth], its pitch circle [radius] wide; [shift] turns it by half a tooth so that two fit together.
function gear(teeth, radius, shift) {
  const deep = Math.min(radius * .16, Math.PI * radius / teeth * .62), at = (angle, far) => (Math.cos(angle) * far).toFixed(2) + ' ' + (Math.sin(angle) * far).toFixed(2), points = [];
  for (let tooth = 0; tooth < teeth; tooth++) { const middle = 2 * Math.PI * (tooth + (shift ? .5 : 0)) / teeth, half = Math.PI / teeth; points.push(at(middle - half * .62, radius - deep), at(middle - half * .3, radius + deep * .85), at(middle + half * .3, radius + deep * .85), at(middle + half * .62, radius - deep)); }
  return 'M' + points.join('L') + 'Z';
}
function picture({from, to}, rpm, wheel) {
  const all = from + to, a = 150 * from / all, b = 150 * to / all, high = 2 * Math.max(a, b) + 34, turn = Math.max(1.2, 60 / rpm * 18), hole = (radius) => '<circle class="gear-hole" r="' + Math.max(3.4, radius * .13).toFixed(1) + '"/>', marks = (radius) => radius < 26 ? '' : [0, 1, 2, 3, 4, 5].map((at) => '<circle class="gear-hole" r="' + (radius * .1).toFixed(1) + '" cx="' + (Math.cos(at * Math.PI / 3) * radius * .55).toFixed(1) + '" cy="' + (Math.sin(at * Math.PI / 3) * radius * .55).toFixed(1) + '"/>').join('');
  const teeth = (count) => count < 8 ? count * 24 : count, one = (x, radius, count, shift, name, time) => '<g transform="translate(' + x.toFixed(1) + ' 0)"><g class="gear ' + name + '" style="--turn:' + time.toFixed(2) + 's"><path d="' + gear(teeth(count), radius, shift) + '"/>' + marks(radius) + hole(radius) + '</g></g>';
  return '<svg class="gear-picture" viewBox="' + [-a - 17, -high / 2, 334, high].map((value) => value.toFixed(1)).join(' ') + '" role="img" aria-label="' + from + ' teeth turning ' + to + ' teeth">' + one(0, a, from, false, 'gear-from', turn) + one(a + b, b, to, teeth(to) % 2 === 0, 'gear-to' + (wheel ? ' gear-wheel' : ''), turn * to / from) + '</svg>';
}
const one = (value) => value >= 99.5 ? Math.round(value).toLocaleString('en-US') : value.toFixed(1);
function open(body, league) {
  const motors = motorsOf(league), state = load(league), keep = () => { try { localStorage.setItem(KEY + (league === 'ftc' ? 'ftc' : 'vex'), JSON.stringify(state)); } catch {} };
  body.innerHTML = '<div class="gears"><div class="tool-bar"><span class="picks" role="group" aria-label="What to work out"><button type="button" data-kind="drive">Drivetrain</button><button type="button" data-kind="arm">Arm or lift</button></span></div><div class="gears-top"><form class="gears-form" autocomplete="off"></form><div class="gears-picture"></div></div><div class="gears-out"></div></div>';
  const [form, art, out] = ['.gears-form', '.gears-picture', '.gears-out'].map((name) => body.querySelector(name));
  const field = (key, label, unit = '', step = 1) => '<label><span>' + label + '</span><span><input type="number" name="' + key + '" value="' + state[state.kind][key] + '" min="' + LIMITS[key][0] + '" max="' + LIMITS[key][1] + '" step="' + step + '" inputmode="decimal">' + (unit ? '<small>' + unit + '</small>' : '') + '</span></label>';
  function controls() {
    body.querySelectorAll('[data-kind]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.kind === state.kind)));
    form.innerHTML = '<label><span>Motor</span><select name="motor">' + motors.map(([name], at) => '<option value="' + at + '"' + (at === state[state.kind].motor ? ' selected' : '') + '>' + name + '</option>').join('') + '</select></label>' + field('count', 'Motors') + field('from', 'Gear on the motor', 'teeth') + field('to', state.kind === 'arm' ? 'Gear on the arm' : 'Gear on the wheel', 'teeth') +
      (state.kind === 'arm' ? field('length', 'Arm length', 'in', 'any') + field('load', 'Weight at its end', 'lb', 'any') : field('wheel', 'Wheel', 'in', 'any'));
  }
  function show() {
    const now = state[state.kind], [, rpm] = motors[now.motor];
    art.innerHTML = picture(now, rpm, state.kind === 'drive');
    if (state.kind === 'arm') {
      const {turns, most, quarter} = arm(motors, now);
      out.innerHTML = '<div class="stats stat-tiles">' + C.tile('Quarter turn', quarter === null ? 'Stalls' : quarter.toFixed(quarter < 10 ? 2 : 0) + ' s', 'Time for 90 degrees with this weight') + C.tile('Most it can hold', one(most) + ' lb', 'At the end of a level arm, with the motor held still') + C.tile('Used by this weight', Math.round(100 * now.load / most) + '%', 'Above half, V5 motors heat up and slow down') + C.tile('Arm turns', one(turns) + ' rpm') + '</div>';
      return;
    }
    const {turns, speed, push} = drive(motors, now), rows = others(motors, now, league);
    out.innerHTML = '<div class="stats stat-tiles">' + C.tile('Top speed', one(speed) + ' in/s', '', (speed / 12).toFixed(1) + ' ft/s') + C.tile('Across the field', (144 / speed).toFixed(1) + ' s', '12 feet at top speed') + C.tile('Most push', one(push) + ' lb', 'With the motors held still. The wheels often slip first') + C.tile('Wheel turns', one(turns) + ' rpm') + '</div>' +
      C.block('Other choices with this wheel', '', S.table(rows, [{key: 'motor', label: 'Motor', text: true, sort: (row) => row.motor, format: (row) => (row.motor === now.motor && row.from === now.from && row.to === now.to ? '<b class="gear-chosen">' : '<b>') + escape(motors[row.motor][0]) + '</b>'},
        ...(league === 'ftc' ? [] : [{key: 'gears', label: 'Gears', text: true, sort: (row) => row.from / row.to, format: (row) => row.from + ' to ' + row.to}]), {key: 'turns', label: 'Wheel rpm', format: (row) => one(row.turns)}, {key: 'speed', label: 'Top speed', title: 'Inches a second', format: (row) => one(row.speed)}, {key: 'push', label: 'Most push', title: 'Pounds, with the motors held still', format: (row) => one(row.push)}],
        {id: 'gears-' + league, sort: 'speed', limit: 40, rowAttributes: (row) => 'data-gears="' + [row.motor, row.from, row.to].join() + '"' + (row.motor === now.motor && row.from === now.from && row.to === now.to ? ' class="gears-now"' : '')}));
  }
  form.onsubmit = (event) => event.preventDefault();
  form.oninput = (event) => {
    const {name, value} = event.target, number = Number(value), limits = LIMITS[name];
    if (value === '' || !Number.isFinite(number) || limits && (number < limits[0] || number > limits[1])) return;
    state[state.kind][name] = ['count', 'from', 'to', 'motor'].includes(name) ? Math.round(number) : number;
    keep(); show();
  };
  body.onclick = (event) => {
    const kind = event.target.closest('[data-kind]'), row = event.target.closest('[data-gears]');
    if (kind) { state.kind = kind.dataset.kind; keep(); controls(); show(); }
    else if (row) { const [motor, from, to] = row.dataset.gears.split(',').map(Number); Object.assign(state.drive, {motor, from, to}); keep(); controls(); show(); }
  };
  controls(); show();
}
return {open, drive, arm, others, load, motorsOf, gear, START};
})();
