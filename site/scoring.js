// What a match is worth. No pages here, only the rules of each game, so they can be tested:
// VEX Override (manual 2.2), RECF Pinnacle (manual 4.0) and FTC BIOBUZZ (table 10-2).
globalThis.solarScoring = (() => {
const SIDES = ['red', 'blue'];
const other = (side) => side === 'red' ? 'blue' : 'red';
const add = (values) => values.reduce((total, value) => total + value, 0);

// ---- VEX Override ----
// Goals in inches from the middle of the field, seen from the near side. The red quadrants are the
// left and near ones, the blue quadrants the far and right ones. A goal holds a string of the halves you
// can see, bottom to top: r, b or y.
const GOALS = [
  {name: 'Far left goal', kind: 'neutral', x: -23.5, z: -47.1, wall: 'far'},
  {name: 'Far blue goal', kind: 'blue', x: 23.5, z: -47.1, wall: 'far'},
  {name: 'Left goal', kind: 'neutral', x: -47.1, z: -23.5, wall: 'left'},
  {name: 'Right blue goal', kind: 'blue', x: 47.1, z: -23.5, wall: 'right'},
  {name: 'Midfield goal', kind: 'midfield', x: 0, z: 0, wall: null},
  {name: 'Left red goal', kind: 'red', x: -47.1, z: 23.5, wall: 'left'},
  {name: 'Right goal', kind: 'neutral', x: 47.1, z: 23.5, wall: 'right'},
  {name: 'Near red goal', kind: 'red', x: -23.5, z: 47.1, wall: 'near'},
  {name: 'Near right goal', kind: 'neutral', x: 23.5, z: 47.1, wall: 'near'},
];
const WALLS = {far: {name: 'Far', side: 'blue'}, right: {name: 'Right', side: 'blue'}, near: {name: 'Near', side: 'red'}, left: {name: 'Left', side: 'red'}};
const PIN = 5, YELLOW = 10, PARK = 8, BONUS = 12;
const how = (halves, letter) => [...halves].filter((half) => half === letter).length;
const emptyField = () => ({goals: GOALS.map(() => ''), toggles: {far: null, right: null, near: null, left: null}, parked: {red: 0, blue: 0}, bonus: null, touching: {red: false, blue: false}, foul: {red: false, blue: false}});

// Who gets the yellow halves of a goal. The midfield goes to whoever has more robots in it; during
// autonomous nobody has it.
const ownerOf = (field, at, {auto = false} = {}) => GOALS[at].wall ? field.toggles[GOALS[at].wall] : auto || field.parked.red === field.parked.blue ? null : field.parked.red > field.parked.blue ? 'red' : 'blue';
function halves(field, side, options) {
  const letter = side[0], each = field.goals.map((goal, at) => ({pins: how(goal, letter), yellow: ownerOf(field, at, options) === side ? how(goal, 'y') : 0}));
  return {each, pins: add(each.map((goal) => goal.pins)), yellow: add(each.map((goal) => goal.yellow))};
}
const bonusOf = (field, side) => field.bonus === side ? BONUS : field.bonus === 'tie' ? BONUS / 2 : 0;
function vexMatch(field) {
  const result = {};
  for (const side of SIDES) {
    const {pins, yellow} = halves(field, side), parked = field.parked[side], bonus = bonusOf(field, side);
    result[side] = {pins, yellow, parked, bonus, total: pins * PIN + yellow * YELLOW + parked * PARK + bonus};
  }
  return result;
}
// The end of autonomous: who gets the bonus, and what each alliance still needs for the Autonomous Win
// Point. Signature events and region championships ask for more.
function vexAuto(field, big = false) {
  const need = big ? {halves: 7, goals: 3} : {halves: 6, goals: 2}, result = {need};
  for (const side of SIDES) {
    const {each, pins, yellow} = halves(field, side, {auto: true});
    // Goals on the other side of the autonomous line do not count.
    const own = each.map((goal, at) => GOALS[at].wall && WALLS[GOALS[at].wall].side !== side ? 0 : goal.pins + goal.yellow);
    const scored = add(own), goals = own.filter((count) => count >= 2).length;
    result[side] = {total: pins * PIN + yellow * YELLOW, halves: scored, goals, clear: !field.touching[side], clean: !field.foul[side],
      winPoint: scored >= need.halves && goals >= need.goals && !field.touching[side] && !field.foul[side]};
  }
  const {red, blue} = result;
  result.bonus = field.foul.red || field.foul.blue ? field.foul.red && field.foul.blue ? null : field.foul.red ? 'blue' : 'red'
    : red.total > blue.total ? 'red' : blue.total > red.total ? 'blue' : 'tie';
  return result;
}
// One robot, 60 seconds: a colour counts only in its own quadrants and the midfield, and yellow only when the
// quadrant's toggle shows the quadrant's own colour, or the robot ends in the midfield.
function vexSkills(field) {
  let pins = 0, yellow = 0;
  const parked = Math.min(1, field.parked.red);
  field.goals.forEach((goal, at) => {
    const {wall} = GOALS[at], home = wall && WALLS[wall].side;
    pins += home ? how(goal, home[0]) : how(goal, 'r') + how(goal, 'b');
    if (home ? field.toggles[wall] === home : parked) yellow += how(goal, 'y');
  });
  return {pins, yellow, parked, total: pins * PIN + yellow * YELLOW + parked * PARK};
}
// Single moves that help [side], best first: {text, gain, wins}. [gain] is how much the difference moves.
function vexMoves(field, side) {
  const lead = (state) => { const result = vexMatch(state); return result[side].total - result[other(side)].total; };
  const now = lead(field), moves = [];
  const attempt = (text, change) => {
    const next = {...field, goals: [...field.goals], toggles: {...field.toggles}, parked: {...field.parked}};
    change(next);
    const gain = lead(next) - now;
    if (gain > 0) moves.push({text, gain, wins: now + gain > 0, ties: now + gain === 0});
  };
  for (const [wall, {name}] of Object.entries(WALLS)) if (field.toggles[wall] !== side) attempt('Turn the ' + name.toLowerCase() + ' toggle to ' + side, (next) => { next.toggles[wall] = side; });
  if (field.parked[side] < 2) attempt('Get ' + (field.parked[side] ? 'the second robot' : 'a robot') + ' into the midfield', (next) => { next.parked[side]++; });
  if (!field.parked[side]) attempt('Get both robots into the midfield', (next) => { next.parked[side] = 2; });
  if (field.parked[other(side)]) attempt('Push a ' + other(side) + ' robot out of the midfield', (next) => { next.parked[other(side)]--; });
  attempt('Score one more ' + side + ' half', (next) => { next.goals[side === 'red' ? 5 : 1] += side[0]; });
  const owned = GOALS.findIndex((_, at) => ownerOf(field, at) === side);
  if (owned >= 0) attempt('Score one more yellow half in ' + (GOALS[owned].wall ? 'a quadrant ' + side + ' holds' : 'the midfield goal'), (next) => { next.goals[owned] += 'y'; });
  return {behind: Math.max(0, -now), moves: moves.sort((a, b) => b.gain - a.gain)};
}

// The whole field as short text for links, and back.
const packField = (field) => [field.goals.map((goal) => goal || '-').join('.'), Object.keys(WALLS).map((wall) => field.toggles[wall]?.[0] || '-').join(''), field.parked.red + '' + field.parked.blue, field.bonus ? field.bonus[0] : '-',
  SIDES.map((side) => (field.touching[side] ? 1 : 0) + (field.foul[side] ? 2 : 0)).join('')].join('_');
function openField(text) {
  const [goals, toggles, parked, bonus, flags] = String(text || '').split('_'), field = emptyField(), letters = {r: 'red', b: 'blue', t: 'tie'};
  if (!/^[rby.-]+$/.test(goals || '') || goals.split('.').length !== GOALS.length) return null;
  field.goals = goals.split('.').map((goal) => goal.replace(/-/g, '').slice(0, 14));
  Object.keys(WALLS).forEach((wall, at) => { const side = letters[toggles?.[at]]; field.toggles[wall] = side && side !== 'tie' ? side : null; });
  SIDES.forEach((side, at) => { field.parked[side] = Math.min(2, Number(parked?.[at]) || 0); const flag = Number(flags?.[at]) || 0; field.touching[side] = Boolean(flag & 1); field.foul[side] = Boolean(flag & 2); });
  field.bonus = letters[bonus] || null;
  return field;
}

// ---- RECF Pinnacle ----
// Inches from the middle, red on the left, seen from the audience. A goal holds cups with a pin on top: the
// color you see there, and whether the other alliance's color shows anywhere in the stack.
const PEAKS = [
  {name: 'Far red goal', kind: 'red', x: -46.9, z: -23.45}, {name: 'Near red goal', kind: 'red', x: -46.9, z: 23.45},
  {name: 'Far blue goal', kind: 'blue', x: 46.9, z: -23.45}, {name: 'Near blue goal', kind: 'blue', x: 46.9, z: 23.45},
  {name: 'Far neutral goal', kind: 'neutral', x: 0, z: -46.9}, {name: 'Near neutral goal', kind: 'neutral', x: 0, z: 46.9},
  {name: 'Center goal', kind: 'midfield', x: 0, z: 0},
];
const ROLLERS = [{name: 'Far left roller', wall: 'far', x: -46.9}, {name: 'Far middle roller', wall: 'far', x: 0}, {name: 'Near middle roller', wall: 'near', x: 0}, {name: 'Near right roller', wall: 'near', x: 46.9}];
const LOADERS = [{name: 'Far red loader', side: 'red', z: -35.2}, {name: 'Near red loader', side: 'red', z: 35.2}, {name: 'Far blue loader', side: 'blue', z: -35.2}, {name: 'Near blue loader', side: 'blue', z: 35.2}];
const CUP = {floor: 1, red: 3, blue: 3, neutral: 7, midfield: 10}, ROLLER = 6, LOADER = 21, CAP = 4, CUPS_MOST = 12;
const emptyPinnacle = () => ({goals: PEAKS.map(() => ({cups: 0, top: 'y', foe: false})), rollers: ROLLERS.map(() => null), parked: LOADERS.map(() => false), floor: {red: 0, blue: 0}, auto: {red: false, blue: false}});
// What one goal is worth, and to whom.
function peak(state, at, solo = false) {
  const {cups, top, foe} = state.goals[at], {kind} = PEAKS[at], own = kind === 'red' || kind === 'blue', color = {r: 'red', b: 'blue', y: null}[top];
  if (!cups) return {side: own ? solo ? 'red' : kind : null, cups, points: 0, cap: false, twice: false};
  if (own) {
    const cap = color === kind, twice = cups >= 3 && !foe && color !== other(kind);
    return {side: solo ? 'red' : kind, cups, points: (cups * CUP[kind] + (cap ? CAP : 0)) * (twice ? 2 : 1), cap, twice};
  }
  // Alone, every color counts; red on top of a neutral goal is a cap.
  const cap = solo && kind === 'neutral' && color === 'red', side = solo ? 'red' : color;
  return {side, cups, points: side ? cups * CUP[kind] + (cap ? CAP : 0) : 0, cap, twice: false};
}
function pinnacle(state, solo = false) {
  const result = {}, goals = PEAKS.map((_, at) => peak(state, at, solo));
  for (const side of solo ? ['red'] : SIDES) {
    const mine = goals.map((goal, at) => ({...goal, kind: PEAKS[at].kind})).filter((goal) => goal.side === side), of = (...kinds) => add(mine.filter((goal) => kinds.includes(goal.kind)).map((goal) => goal.points));
    const turned = state.rollers.filter((color) => color === side).length, parked = LOADERS.filter((loader, at) => loader.side === side && state.parked[at]).length, ownCups = add(mine.filter((goal) => CUP[goal.kind] === 3).map((goal) => goal.cups));
    const parts = {own: of('red', 'blue'), neutral: of('neutral'), center: of('midfield'), floor: state.floor[side] >= 2 ? state.floor[side] * CUP.floor : 0, rollers: turned * ROLLER, parked: solo ? 0 : parked * LOADER};
    const tallest = Math.max(0, state.floor[side] >= 5 ? 5 : 0, ...mine.map((goal) => goal.cups));
    result[side] = {...parts, total: add(Object.values(parts)), turned, robots: parked, ownCups, tallest, endgame: tallest >= 5 && turned >= 1 && parked >= 1, autoPoint: ownCups >= 3 && turned >= 1};
  }
  if (!solo) for (const side of SIDES) {
    const mine = result[side], foe = result[other(side)];
    mine.points = (mine.total > foe.total ? 2 : mine.total === foe.total ? 1 : 0) + mine.endgame + Boolean(state.auto[side]);
  }
  return result;
}
// Single moves that help [side], best first, like vexMoves.
function pinnacleMoves(state, side, solo = false) {
  const lead = (now) => { const result = pinnacle(now, solo); return solo ? result.red.total : result[side].total - result[other(side)].total; };
  const now = lead(state), letter = side[0], best = new Map();
  const attempt = (text, change) => {
    const next = openPinnacle(packPinnacle(state));
    change(next);
    const gain = lead(next) - now;
    if (gain > 0 && !(best.get(text)?.gain >= gain)) best.set(text, {text, gain, wins: now + gain > 0, ties: now + gain === 0});
  };
  PEAKS.forEach((goal, at) => {
    const own = goal.kind === side || solo && goal.kind === 'blue', shared = goal.kind === 'neutral' || goal.kind === 'midfield', name = 'the ' + goal.name.toLowerCase(), {cups, foe, top} = state.goals[at];
    if (!own && !shared) return;
    const color = own ? goal.kind[0] : letter;
    if (cups < CUPS_MOST) attempt(own && cups === 2 && !foe ? 'Third cup on ' + name + ' for a super stack' : 'One more cup on ' + name + (shared && top !== letter && cups ? ', ' + side + ' on top' : ''), (next) => { next.goals[at].cups++; if (shared) next.goals[at].top = letter; });
    if (cups && top !== color) attempt((own ? 'Cap ' : 'Put ' + side + ' on top of ') + name + (own ? ' in ' + goal.kind : ''), (next) => { next.goals[at].top = color; });
    if (own && foe && cups >= 3) attempt('Hide ' + other(goal.kind) + ' in ' + name, (next) => { next.goals[at].foe = false; });
  });
  ROLLERS.forEach((roller, at) => { if (state.rollers[at] !== side) attempt(state.rollers[at] ? 'Turn the ' + roller.name.toLowerCase() + ' back to ' + side : 'Turn a roller to ' + side, (next) => { next.rollers[at] = side; }); });
  if (!solo) LOADERS.forEach((loader, at) => { if (loader.side === side && !state.parked[at]) attempt('Get a robot to its loader', (next) => { next.parked[at] = true; }); });
  return {behind: solo ? 0 : Math.max(0, -now), moves: [...best.values()].sort((a, b) => b.gain - a.gain)};
}
const packPinnacle = (state) => [state.goals.map((goal) => goal.cups + goal.top + (goal.foe ? 'x' : '')).join('.'), state.rollers.map((side) => side?.[0] || '-').join(''), state.parked.map(Number).join(''), state.floor.red + '.' + state.floor.blue, SIDES.map((side) => Number(state.auto[side])).join('')].join('_');
function openPinnacle(text) {
  const [goals, rollers, parked, floor, auto] = String(text || '').split('_'), each = String(goals || '').split('.').map((goal) => goal.match(/^(\d{1,2})([rby])(x?)$/)), state = emptyPinnacle(), letters = {r: 'red', b: 'blue'};
  if (each.length !== PEAKS.length || each.some((goal) => !goal)) return null;
  state.goals = each.map(([, cups, top, foe]) => ({cups: Math.min(CUPS_MOST, Number(cups)), top, foe: Boolean(foe)}));
  state.rollers = ROLLERS.map((_, at) => letters[rollers?.[at]] || null);
  state.parked = LOADERS.map((_, at) => parked?.[at] === '1');
  SIDES.forEach((side, at) => { state.floor[side] = Math.min(30, Number(String(floor || '').split('.')[at]) || 0); state.auto[side] = auto?.[at] === '1'; });
  return state;
}

// ---- FTC BIOBUZZ ----
// Inches from the middle, red on the left, seen from the audience. A flower holds the balls that count, bottom to
// top: y for pollen, r and b for nectar.
const FLOWERS = [{name: 'Far flower', x: -24, z: -69.2}, {name: 'Right flower', x: 69.2, z: -24}, {name: 'Near flower', x: 24, z: 69.2}, {name: 'Left flower', x: -69.2, z: 24}], FLOWER_MOST = 7;
const emptyHive = () => ({...Object.fromEntries(SIDES.map((side) => [side, {leave: 0, autoPark: 0, autoTips: 0, tips: 0, cells: 0, garden: 0, park: 0, minors: 0, majors: 0}])), flowers: FLOWERS.map(() => '')});
const SWARM = 16, TIPS = [4, 7];
// The nectar on top owns the flower; the lowest one earns its color five points.
function flowerOf(balls) {
  const nectar = [...balls].filter((ball) => ball !== 'y'), side = (letter) => letter ? letter === 'r' ? 'red' : 'blue' : null;
  return {owner: side(nectar.at(-1)), bottom: side(nectar[0]), points: nectar.length ? balls.length * 2 : 0};
}
function biobuzz(state) {
  const result = {}, flowers = state.flowers.map(flowerOf);
  for (const side of SIDES) {
    const own = state[side], foe = state[other(side)], flower = add(flowers.filter((each) => each.owner === side).map((each) => each.points)), bottom = 5 * flowers.filter((each) => each.bottom === side).length;
    const auto = own.leave * 3 + own.autoPark * 5 + own.autoTips * 20, driver = own.tips * 20 + own.cells * 2 + flower + bottom + own.garden + own.park * 5;
    const penalty = foe.minors * 5 + foe.majors * 20, tips = own.autoTips + own.tips, moved = own.leave * 3 + (own.autoPark + own.park) * 5;
    result[side] = {auto, driver, penalty, flower, bottom, tips, moved, total: auto + driver + penalty, swarm: moved >= SWARM, first: tips >= TIPS[0], second: tips >= TIPS[1]};
  }
  for (const side of SIDES) {
    const mine = result[side], foe = result[other(side)];
    mine.points = (mine.total > foe.total ? 3 : mine.total === foe.total ? 1 : 0) + mine.swarm + mine.first + mine.second;
  }
  return result;
}
const HIVE_KEYS = ['leave', 'autoPark', 'autoTips', 'tips', 'cells', 'garden', 'park', 'minors', 'majors'], HIVE_MOST = [2, 2, 12, 30, 40, 40, 2, 20, 20];
const packHive = (state) => [...SIDES.map((side) => HIVE_KEYS.map((key) => state[side][key]).join('.')), state.flowers.map((balls) => balls || '-').join('.')].join('_');
function openHive(text) {
  const [red, blue, flowers] = String(text || '').split('_'), state = emptyHive(), balls = String(flowers || '').split('.');
  if (balls.length !== FLOWERS.length || balls.some((each) => !/^(-|[rby]+)$/.test(each)) || ![red, blue].every((each) => /^\d+(\.\d+){8}$/.test(each || ''))) return null;
  [red, blue].forEach((each, side) => each.split('.').forEach((value, at) => { state[SIDES[side]][HIVE_KEYS[at]] = Math.min(HIVE_MOST[at], Number(value)); }));
  state.flowers = balls.map((each) => each.replace('-', '').slice(0, FLOWER_MOST));
  return state;
}
// Single moves that help [side], best first. [point] says that it also earns a ranking point.
function biobuzzMoves(state, side) {
  const read = (now) => { const result = biobuzz(now), mine = result[side]; return {lead: mine.total - result[other(side)].total, extra: mine.swarm + mine.first + mine.second}; };
  const now = read(state), moves = [];
  const attempt = (text, change) => {
    const next = openHive(packHive(state));
    change(next);
    const {lead, extra} = read(next), gain = lead - now.lead;
    if (gain > 0) moves.push({text, gain, wins: now.lead < 0 && lead > 0, ties: now.lead < 0 && !lead, point: extra > now.extra});
  };
  attempt('Tip the hive once more', (next) => { next[side].tips++; });
  if (state[side].park < 2) attempt(state[side].park ? 'Park the second robot' : 'Park a robot', (next) => { next[side].park++; });
  if (!state[side].park) attempt('Park both robots', (next) => { next[side].park = 2; });
  FLOWERS.forEach((flower, at) => { if (state.flowers[at].length < FLOWER_MOST && flowerOf(state.flowers[at]).owner !== side) attempt('Put ' + side + ' nectar on top of the ' + flower.name.toLowerCase(), (next) => { next.flowers[at] += side[0]; }); });
  const owned = state.flowers.findIndex((balls) => balls.length < FLOWER_MOST && flowerOf(balls).owner === side);
  if (owned >= 0) attempt('One more ball in the ' + FLOWERS[owned].name.toLowerCase(), (next) => { next.flowers[owned] += side[0]; });
  attempt('Leave one more ball in the hive', (next) => { next[side].cells++; });
  attempt('One more ball in the garden', (next) => { next[side].garden++; });
  return {behind: Math.max(0, -now.lead), moves: moves.sort((a, b) => b.gain - a.gain || b.point - a.point)};
}
return {GOALS, WALLS, PIN, YELLOW, PARK, BONUS, SWARM, TIPS, emptyField, ownerOf, vexMatch, vexAuto, vexSkills, vexMoves, packField, openField, PEAKS, ROLLERS, LOADERS, CUPS_MOST, emptyPinnacle, peak, pinnacle, pinnacleMoves, packPinnacle, openPinnacle, FLOWERS, FLOWER_MOST, HIVE_KEYS, HIVE_MOST, emptyHive, flowerOf, biobuzz, biobuzzMoves, packHive, openHive, other, how};
})();
