// Tools, Event day, Port map: what is plugged in where, how many motors that makes, and the lines of code that
// set it all up. Motors with the same name are one group. Kept on this device, one robot for each league.
globalThis.solarPorts = (() => {
const KEY = 'solar-ports:', GEARS = {red: ['100 rpm', 'red', '36'], green: ['200 rpm', 'green', '18'], blue: ['600 rpm', 'blue', '6']};
const span = (from, to) => Array.from({length: to - from + 1}, (_, at) => String(from + at));
const SMART = [['motor', 'Motor, 11 W'], ['half', 'Motor, 5.5 W'], ['rotation', 'Rotation'], ['inertial', 'Inertial'], ['distance', 'Distance'], ['optical', 'Optical'], ['gps', 'GPS'], ['vision', 'AI Vision'], ['radio', 'Radio'], ['expander', 'Three-wire expander']];
const WIRE = [['piston', 'Piston'], ['button', 'Button'], ['pot', 'Potentiometer'], ['line', 'Line tracker'], ['light', 'Light']];
const hub = (key, name) => [[key + 'm', name + ' motors', span(0, 3), [['dc', 'Motor']]], [key + 's', name + ' servos', span(0, 5), [['servo', 'Servo'], ['spin', 'Continuous servo']]],
  [key + 'i', name + ' I2C', span(0, 3), [['pinpoint', 'Pinpoint odometry'], ['otos', 'SparkFun OTOS'], ['color', 'Color sensor'], ['range', 'Distance sensor']]], [key + 'd', name + ' digital', span(0, 7), [['touch', 'Switch or beam']]], [key + 'a', name + ' analog', span(0, 3), [['volts', 'Analog sensor']]]];
const BOARDS = {vex: [['p', 'Smart ports', span(1, 21), SMART], ['w', 'Three-wire ports', [...'ABCDEFGH'], WIRE]], ftc: [...hub('c', 'Control Hub'), ...hub('e', 'Expansion Hub')]};
const START = {vex: Object.fromEntries([[1, 'Left drive', true], [2, 'Left drive', true], [3, 'Left drive', false], [8, 'Right drive', false], [9, 'Right drive', false], [10, 'Right drive', true]].map(([port, name, back]) => ['p' + port, {kind: 'motor', name, gear: 'blue', back}])),
  ftc: Object.fromEntries([['Left front', true], ['Left back', true], ['Right front', false], ['Right back', false]].map(([name, back], at) => ['cm' + at, {kind: 'dc', name, back}]))};
const boardOf = (league) => BOARDS[league === 'ftc' ? 'ftc' : 'vex'];
const every = (league) => boardOf(league).flatMap(([key, group, ports, kinds]) => ports.map((port) => ({id: key + port, port, group, kinds})));
const isMotor = (kind) => ['motor', 'half', 'dc'].includes(kind), turns = (kind) => isMotor(kind) || ['rotation', 'servo', 'spin'].includes(kind);
// Only ports that exist, with something that fits them.
function clean(saved, league) {
  const map = {};
  for (const {id, kinds} of every(league)) {
    const own = saved?.[id];
    if (!own || !kinds.some(([kind]) => kind === own.kind)) continue;
    map[id] = {kind: own.kind, name: String(own.name || '').slice(0, 30), ...(own.kind === 'motor' ? {gear: GEARS[own.gear] ? own.gear : 'green'} : {}), ...(turns(own.kind) && own.back ? {back: true} : {})};
  }
  return map;
}
function totals(map, league) {
  const all = Object.values(map), of = (...kinds) => all.filter((item) => kinds.includes(item.kind)).length;
  return {motors: of('motor', 'half', 'dc'), watts: of('motor') * 11 + of('half') * 5.5, servos: of('servo', 'spin'), pistons: of('piston'), free: every(league).length - all.length, smart: every(league).filter(({id}) => id[0] === 'p' && !map[id]).length};
}
const KEYWORDS = new Set('auto break case char class const continue default delete do double else enum extern false float for if int long new private public return short signed sizeof static struct switch this throw true try void while final import package super boolean byte left right competition controller brain motor servo distance optical inertial rotation gps vision led line pot'.split(' '));
// "Left drive" → left_drive, leftDrive or LeftDrive; every name can be used once.
function named(items, style) {
  const taken = new Set();
  return items.map((item) => {
    const words = item.name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z0-9]+/g) || [item.usual.toLowerCase().replace(/[^a-z0-9]+/g, '_')], big = (word) => word[0].toUpperCase() + word.slice(1);
    let base = style === 'snake' ? words.join('_') : style === 'big' ? words.map(big).join('') : words.map((word, at) => at ? big(word) : word).join('');
    if (/^\d/.test(base)) base = (style === 'big' ? 'Port' : 'port') + base;
    if (style !== 'big' && KEYWORDS.has(base)) base += style === 'snake' ? '_1' : '1';
    let name = base;
    for (let at = 2; taken.has(name); at++) name = base + (style === 'snake' ? '_' : '') + at;
    taken.add(name);
    return name;
  });
}
// Motors that share a name, and have the same gears, stand together where the first of them is.
function groups(map, league) {
  const list = [];
  for (const {id, port, kinds} of every(league)) {
    const item = map[id];
    if (!item || ['radio', 'expander'].includes(item.kind)) continue;
    const with_ = league !== 'ftc' && isMotor(item.kind) && item.name.trim() && list.find((one) => isMotor(one.kind) && one.name.trim().toLowerCase() === item.name.trim().toLowerCase());
    if (with_) with_.ports.push({port, back: item.back, gear: item.gear}); else list.push({...item, usual: kinds.find(([kind]) => kind === item.kind)[1], hub: id[0], ports: [{port, back: item.back, gear: item.gear}]});
  }
  return list;
}
const gearOf = (gear) => gear || 'green';
function pros(map) {
  const items = groups(map, 'vex'), names = named(items, 'snake'), side = ({port, back}) => (back ? '-' : '') + port;
  return items.map((item, at) => {
    const name = names[at], [one] = item.ports, port = side(one);
    if (isMotor(item.kind)) return item.ports.length > 1 ? 'pros::MotorGroup ' + name + '({' + item.ports.map(side).join(', ') + '}, pros::MotorGearset::' + gearOf(item.gear) + ');' : 'pros::Motor ' + name + '(' + port + ', pros::MotorGearset::' + gearOf(item.gear) + ');';
    const type = {rotation: 'pros::Rotation', inertial: 'pros::Imu', distance: 'pros::Distance', optical: 'pros::Optical', gps: 'pros::Gps', vision: 'pros::AIVision'}[item.kind];
    if (type) return type + ' ' + name + '(' + port + ');';
    return {piston: "pros::adi::Pneumatics " + name + "('" + port + "', false);", button: "pros::adi::DigitalIn " + name + "('" + port + "');", pot: "pros::adi::Potentiometer " + name + "('" + port + "');", line: "pros::adi::LineSensor " + name + "('" + port + "');", light: "pros::adi::DigitalOut " + name + "('" + port + "');"}[item.kind];
  }).join('\n');
}
function vexcode(map) {
  const items = groups(map, 'vex'), names = named(items, 'big');
  return items.flatMap((item, at) => {
    const name = names[at], [one] = item.ports, motor = (own, {port, back, gear}) => 'motor ' + own + ' = motor(PORT' + port + ', ratio' + GEARS[gearOf(gear)][2] + '_1, ' + Boolean(back) + ');';
    if (isMotor(item.kind)) return item.ports.length > 1 ? [...item.ports.map((own) => motor(name + 'Port' + own.port, own)), 'motor_group ' + name + ' = motor_group(' + item.ports.map(({port}) => name + 'Port' + port).join(', ') + ');'] : [motor(name, one)];
    const smart = {rotation: 'rotation', inertial: 'inertial', distance: 'distance', optical: 'optical', gps: 'gps', vision: 'aivision'}[item.kind];
    if (smart) return [smart + ' ' + name + ' = ' + smart + '(PORT' + one.port + (item.kind === 'rotation' ? ', ' + Boolean(one.back) : item.kind === 'vision' ? ', aivision::ALL_AIOBJS' : '') + ');'];
    const type = {piston: 'digital_out', button: 'digital_in', pot: 'pot', line: 'line', light: 'led'}[item.kind];
    return [type + ' ' + name + ' = ' + type + '(Brain.ThreeWirePort.' + one.port + ');'];
  }).join('\n');
}
function java(map) {
  const items = groups(map, 'ftc'), names = named(items, 'small'), type = {dc: 'DcMotorEx', servo: 'Servo', spin: 'CRServo', pinpoint: 'GoBildaPinpointDriver', otos: 'SparkFunOTOS', color: 'NormalizedColorSensor', range: 'DistanceSensor', touch: 'DigitalChannel', volts: 'AnalogInput'};
  return items.flatMap((item, at) => [type[item.kind] + ' ' + names[at] + ' = hardwareMap.get(' + type[item.kind] + '.class, "' + names[at] + '");',
    ...(item.ports[0].back ? [names[at] + '.setDirection(' + (item.kind === 'servo' ? 'Servo.Direction' : 'DcMotorSimple.Direction') + '.REVERSE);'] : [])]).join('\n');
}
const LANGUAGES = {vex: [['pros', 'PROS', pros], ['vexcode', 'VEXcode C++', vexcode]], ftc: [['java', 'Java', java]]};

let language = 'pros';
function open(body, league) {
  const kind = league === 'ftc' ? 'ftc' : 'vex', key = KEY + league, C = globalThis.solarScouting, ports = every(kind), at = new Map(ports.map((port) => [port.id, port]));
  let map = {}, chosen = '';
  try { map = clean(JSON.parse(localStorage.getItem(key) || '{}'), kind); } catch {}
  const save = () => { try { localStorage.setItem(key, JSON.stringify(map)); } catch {} };
  const nameOf = (item, kinds) => kinds.find(([one]) => one === item.kind)?.[1] || '';
  const says = (item, kinds) => [!item.gear && item.name && nameOf(item, kinds), item.gear && GEARS[item.gear][0], item.back && 'reversed'].filter(Boolean).join(', ');
  const tile = ({id, port, kinds}) => {
    const item = map[id];
    return '<button type="button" class="port' + (item ? ' used' : '') + '" data-port="' + id + '" aria-expanded="' + (id === chosen) + '"><i>' + port + '</i><span>' + (item ? '<b>' + escape(item.name || nameOf(item, kinds)) + '</b><small>' + escape(says(item, kinds)) + '</small>' : '<small>Empty</small>') + '</span></button>' + (id === chosen ? editor(at.get(id)) : '');
  };
  function editor({id, port, kinds}) {
    const item = map[id], names = [...new Set(Object.values(map).map((one) => one.name).filter(Boolean))];
    return '<div class="port-edit"><label class="named-field"><small>Port ' + port + '</small><select data-set="kind" aria-label="What is in port ' + port + '"><option value="">Empty</option>' + kinds.map(([one, name]) => '<option value="' + one + '"' + (item?.kind === one ? ' selected' : '') + '>' + name + '</option>').join('') + '</select></label>' +
      (item ? '<label class="named-field"><small>Name</small><input type="text" data-set="name" maxlength="30" value="' + escape(item.name) + '" list="port-names" placeholder="' + (isMotor(item.kind) ? 'Left drive' : 'Name') + '" autocomplete="off"></label><datalist id="port-names">' + names.map((name) => '<option value="' + escape(name) + '">').join('') + '</datalist>' : '') +
      (item?.gear ? '<label class="named-field"><small>Gears</small><select data-set="gear" aria-label="Gears">' + Object.entries(GEARS).map(([one, [speed, color]]) => '<option value="' + one + '"' + (item.gear === one ? ' selected' : '') + '>' + speed + ', ' + color + '</option>').join('') + '</select></label>' : '') +
      (item && turns(item.kind) ? '<button type="button" class="round-choice" data-back aria-pressed="' + Boolean(item.back) + '">Reversed</button>' : '') + '<button type="button" class="solid-button" data-done>Done</button></div>';
  }
  function draw() {
    const sum = totals(map, kind), used = Object.keys(map).length, many = (name, part, most) => C.tile(name, part + ' of ' + most, 'Rule R503', part > most ? 'Too many' : ''), text = LANGUAGES[kind].find(([one]) => one === language) || LANGUAGES[kind][0];
    body.innerHTML = '<div class="port-map">' + (used ? '<div class="stats stat-tiles">' + (kind === 'ftc' ? many('Motors', sum.motors, 8) + many('Servos', sum.servos, 8) : C.tile('Motors', String(sum.motors)) + C.tile('Motor power', sum.watts + ' W') + C.tile('Pistons', String(sum.pistons)) + C.tile('Free smart ports', String(sum.smart))) + '</div>' :
      '<p class="port-start"><button type="button" class="solid-button" data-start>Start with a ' + (kind === 'ftc' ? 'four' : 'six') + '-motor drive</button></p>') +
      boardOf(kind).map(([group, title, list]) => '<section><h2>' + title + '</h2><div class="ports">' + list.map((port) => tile(at.get(group + port))).join('') + '</div></section>').join('') +
      (used ? '<section class="route-code"><h2>' + (LANGUAGES[kind].length > 1 ? '<span class="picks" role="group" aria-label="Language">' + LANGUAGES[kind].map(([one, name]) => '<button type="button" data-language="' + one + '" aria-pressed="' + (one === text[0]) + '">' + name + '</button>').join('') + '</span>' : text[1]) + '<button type="button" class="quiet-button" data-copy>Copy</button></h2><pre tabindex="0">' + escape(text[2](map)) + '</pre></section>' +
        '<div class="port-ends"><button type="button" class="quiet-button" data-print>Print</button><button type="button" class="quiet-button" data-clear>Clear all</button></div>' : '') + '</div>';
  }
  const focus = (find) => body.querySelector(find)?.focus({preventScroll: true});
  body.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const {dataset} = button;
    if (dataset.port) { chosen = chosen === dataset.port ? '' : dataset.port; draw(); focus(chosen ? '[data-set=kind]' : '[data-port="' + dataset.port + '"]'); }
    else if (dataset.done !== undefined) { const last = chosen; chosen = ''; draw(); focus('[data-port="' + last + '"]'); }
    else if (dataset.back !== undefined) { const item = map[chosen]; if (item.back) delete item.back; else item.back = true; save(); draw(); focus('[data-back]'); }
    else if (dataset.start !== undefined) { map = clean(START[kind], kind); save(); draw(); focus('[data-port]'); }
    else if (dataset.language) { language = dataset.language; draw(); focus('[data-language="' + language + '"]'); }
    else if (dataset.copy !== undefined) navigator.clipboard.writeText(body.querySelector('pre').textContent).then(() => { button.textContent = 'Copied'; }, () => { button.textContent = 'Could not copy'; });
    else if (dataset.print !== undefined) { chosen = ''; draw(); print(); }
    else if (dataset.clear !== undefined) { if (button.dataset.sure === undefined) { button.dataset.sure = ''; button.textContent = 'Clear every port?'; return; } map = {}; chosen = ''; save(); draw(); }
  };
  body.onchange = (event) => {
    const {set} = event.target.dataset, {value} = event.target;
    if (!set || !chosen) return;
    if (set === 'kind') { if (value) map[chosen] = {...map[chosen], kind: value, name: map[chosen]?.name || '', ...(value === 'motor' ? {gear: map[chosen]?.gear || 'blue'} : {})}; else delete map[chosen]; map = clean(map, kind); }
    else if (map[chosen]) map[chosen][set] = value;
    save();
    // Leaving the name for a button must not swallow the press on it.
    const next = set === 'name' ? null : '[data-set=' + set + ']';
    if (next) { draw(); focus(next); } else { const open = body.querySelector('[data-port="' + chosen + '"] b'), text = body.querySelector('.route-code pre'); if (open) open.textContent = value || nameOf(map[chosen], at.get(chosen).kinds); if (text) text.textContent = (LANGUAGES[kind].find(([one]) => one === language) || LANGUAGES[kind][0])[2](map); }
  };
  body.onkeydown = (event) => { if (event.key === 'Enter' && event.target.dataset.set === 'name') { event.target.blur(); body.querySelector('[data-done]')?.click(); } };
  draw();
}
return {open, clean, totals, pros, vexcode, java, START};
})();
