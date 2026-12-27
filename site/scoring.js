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
// Each alliance: stacks on its own goals {cups, cap, super}, cups on the floor, rollers, robots at a loader.
// The neutral goals and the centre go to the colour on top.
const emptyPinnacle = () => ({red: {stacks: [], floor: 0, rollers: 0, parked: 0}, blue: {stacks: [], floor: 0, rollers: 0, parked: 0}, neutral: [0, 1, 2].map(() => ({cups: 0, top: null})), center: {cups: 0, top: null}});
const CUP = {floor: 1, own: 3, neutral: 7, center: 10}, ROLLER = 6, LOADER = 21, CAP = 4;
function pinnacle(state, solo = false) {
  const result = {};
  for (const side of solo ? ['red'] : SIDES) {
    const own = state[side];
    let caps = 0, supers = 0;
    // The two bonuses count twice at most, so the stacks they are worth most on come first.
    const stacks = [...own.stacks].sort((a, b) => b.cups - a.cups).map((stack) => {
      const cap = stack.cups && (stack.cap || stack.super) && (solo || caps < 2) ? (caps++, CAP) : 0, twice = stack.cups && stack.super && (solo || supers < 2) ? (supers++, 2) : 1;
      return (stack.cups * CUP.own + cap) * twice;
    });
    const mine = (goal) => goal.top === side || solo && goal.top;
    const parts = {own: add(stacks), neutral: add(state.neutral.map((goal) => mine(goal) ? goal.cups * CUP.neutral + (solo && goal.top === 'red' && goal.cups ? CAP : 0) : 0)), center: mine(state.center) ? state.center.cups * CUP.center : 0,
      floor: own.floor >= 2 ? own.floor * CUP.floor : 0, rollers: own.rollers * ROLLER, parked: solo ? 0 : own.parked * LOADER};
    const tall = Math.max(0, ...own.stacks.map((stack) => stack.cups), ...[...state.neutral, state.center].map((goal) => mine(goal) ? goal.cups : 0));
    result[side] = {...parts, total: add(Object.values(parts)), endgame: tall >= 5 && own.rollers >= 1 && own.parked >= 1};
  }
  return result;
}

// ---- FTC BIOBUZZ ----
const emptyHive = () => Object.fromEntries(SIDES.map((side) => [side, {leave: 0, autoPark: 0, autoTips: 0, tips: 0, cells: 0, flower: 0, bottom: 0, garden: 0, park: 0, minors: 0, majors: 0}]));
const SWARM = 16, TIPS = [4, 7];
function biobuzz(state) {
  const result = {};
  for (const side of SIDES) {
    const own = state[side], foe = state[other(side)];
    const auto = own.leave * 3 + own.autoPark * 5 + own.autoTips * 20, driver = own.tips * 20 + own.cells * 2 + own.flower * 2 + own.bottom * 5 + own.garden + own.park * 5;
    const penalty = foe.minors * 5 + foe.majors * 20, tips = own.autoTips + own.tips, moved = own.leave * 3 + (own.autoPark + own.park) * 5;
    result[side] = {auto, driver, penalty, tips, moved, total: auto + driver + penalty, swarm: moved >= SWARM, first: tips >= TIPS[0], second: tips >= TIPS[1]};
  }
  for (const side of SIDES) {
    const mine = result[side], foe = result[other(side)];
    mine.points = (mine.total > foe.total ? 3 : mine.total === foe.total ? 1 : 0) + mine.swarm + mine.first + mine.second;
  }
  return result;
}
return {GOALS, WALLS, PIN, YELLOW, PARK, BONUS, SWARM, TIPS, emptyField, ownerOf, vexMatch, vexAuto, vexSkills, vexMoves, packField, openField, emptyPinnacle, pinnacle, emptyHive, biobuzz, other, how};
})();
