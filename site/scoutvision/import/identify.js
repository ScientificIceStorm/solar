// Which robot is which, decided over the whole match instead of frame by frame. Several stories
// are kept alive while robots are tangled; what each robot looks like afterwards settles it.

const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const dot = (a, b) => { let sum = 0; for (let i = 0; i < a.length; i++) sum += a[i] * b[i]; return sum; };
const unit = v => { const size = Math.sqrt(dot(v, v)) || 1; return v.map(x => x / size); };
export const settings = {look:.42, sharp:.11, side:.16, seen:2.4, stories:48, choices:7, far:14, limit:8, apart:8, stale:.08, drop:2, anchor:.35};

/** Up to `keep` cheapest ways to give each robot one box or none. cost[robot][box]. */
function pairings(cost, keep, clash) {
  const robots = cost.length, best = [], least = cost.map(row => Math.min(0, ...row)), rest = new Array(robots + 1).fill(0);
  for (let i = robots - 1; i >= 0; i--) rest[i] = rest[i + 1] + least[i];
  const pick = new Array(robots).fill(-1);
  (function next(i, used, total) {
    if (best.length === keep && total + rest[i] >= best[keep - 1].cost) return;
    if (i === robots) {
      best.push({cost:total, pick:[...pick]});
      best.sort((a, b) => a.cost - b.cost);
      if (best.length > keep) best.pop();
      return;
    }
    const order = cost[i].map((value, k) => [value, k]).filter(([value, k]) => value < settings.limit && !(used & (1 << k)) && !(used & clash[k])).sort((a, b) => a[0] - b[0]);
    for (const [value, k] of order) { pick[i] = k; next(i + 1, used | (1 << k), total + value); }
    pick[i] = -1; next(i + 1, used, total);
  })(0, 0, 0);
  return best;
}

/** How much a box tells us that the frame before did not: a parked robot looks the same for a minute. */
function freshness(frames) {
  let before = [];
  for (const {boxes} of frames) {
    for (const box of boxes) {
      const same = before.filter(old => old.look && box.look && gap(old.xy, box.xy) < 10);
      box.fresh = !same.length ? 1 : Math.max(settings.stale, Math.min(1, 1.6 * (1 - Math.max(...same.map(old => dot(old.look, box.look))))));
    }
    if (boxes.length) before = boxes;
  }
}

/** One pass with fixed ideas of what each robot looks like. looks[robot] may be null (unknown yet). */
function solve(frames, starts, sides, looks) {
  let stories = [{cost:0, last:starts.map(xy => ({xy, t:frames[0].t - .2, seen:-1, id:"start"})), back:null, pick:null}];
  for (let f = 0; f < frames.length; f++) {
    const {t, boxes} = frames[f];
    const seen = boxes.map(box => {
      const alike = looks.map(look => look && box.look ? dot(box.look, look) / settings.sharp : 0), known = looks.every(Boolean) && box.look;
      const top = Math.max(...alike), sum = known ? top + Math.log(alike.reduce((s, v) => s + Math.exp(v - top), 0)) : 0;
      // Cost of this box being robot i: how it looks, and which alliance's plate it wears.
      return starts.map((_, i) => box.fresh * ((known ? settings.look * Math.min(6, sum - alike[i]) : 0) +
        (box.blue == null ? 0 : settings.side * Math.min(8, Math.log1p(Math.exp(sides[i] === "blue" ? -box.blue : box.blue))))) - settings.seen * box.score);
    });
    // Two boxes on nearly the same spot are one robot seen twice, never two robots.
    const clash = boxes.map(a => boxes.reduce((bits, b, k) => a !== b && gap(a.xy, b.xy) < settings.apart ? bits | (1 << k) : bits, 0));
    const merged = new Map();
    for (const story of stories) {
      const cost = story.last.map((last, i) => boxes.map((box, k) => {
        const dt = Math.max(.05, t - last.t), off = gap(last.xy, box.xy) / (4 + 24 * Math.min(dt, 3));
        // Picking a robot up again after losing it costs a little, so names do not flicker.
        return Math.min(settings.far, off * off) + seen[k][i] + (last.seen === f - 1 ? 0 : settings.drop);
      }));
      for (const {cost:extra, pick} of pairings(cost, settings.choices, clash)) {
        const last = story.last.map((old, i) => pick[i] < 0 ? old : {xy:boxes[pick[i]].xy, t, seen:f, id:`${f}.${pick[i]}`});
        const key = last.map(item => item.id).join(), total = story.cost + extra, same = merged.get(key);
        if (!same || total < same.cost) merged.set(key, {cost:total, last, back:story, pick});
      }
    }
    stories = [...merged.values()].sort((a, b) => a.cost - b.cost).slice(0, settings.stories);
  }
  const picks = new Array(frames.length);
  for (let story = stories[0], f = frames.length - 1; f >= 0; f--, story = story.back) picks[f] = story.pick;
  return picks;
}

/** Average look of each robot over the boxes it was given. */
function learn(frames, picks, robots, until = Infinity) {
  return Array.from({length:robots}, (_, i) => {
    let sum = null, count = 0;
    frames.forEach((frame, f) => {
      const box = frame.t <= until && frame.boxes[picks[f]?.[i]];
      if (!box?.look || box.score < .4 || box.crowded) return;
      sum ||= new Array(box.look.length).fill(0);
      box.look.forEach((value, k) => { sum[k] += value * box.fresh; });
      count++;
    });
    return count >= 3 ? unit(sum) : null;
  });
}

/**
 * frames: [{t, boxes:[{xy, score, look, blue, crowded}]}] in time order; starts: floor position of
 * each robot at the first frame; sides: "red"/"blue". Returns the box index (or -1) per frame and robot.
 */
export function identify(frames, starts, sides, rounds = 3) {
  if (!frames.length) return [];
  freshness(frames);
  // What everyone looks like is learned from the start, while they are still apart.
  const opening = frames.filter(frame => frame.t <= frames[0].t + 12);
  let looks = learn(opening, solve(opening, starts, sides, starts.map(() => null)), starts.length), picks;
  const opened = looks;
  for (let round = 0; round < rounds; round++) {
    picks = solve(frames, starts, sides, looks);
    const next = learn(frames, picks, starts.length);
    looks = looks.map((look, i) => !next[i] ? look : opened[i] ? unit(next[i].map((value, k) => value + settings.anchor * opened[i][k])) : next[i]);
  }
  return picks;
}

/**
 * Positions for every video frame: tracks[i][frame] = [x, y, seen], seen 1 observed, 2 worked out
 * between two sightings (or parked out of sight in the same place), 0 unknown.
 */
export function tracksFrom(frames, picks, count, last) {
  return Array.from({length:count}, (_, i) => {
    const seen = frames.flatMap((frame, f) => picks[f][i] < 0 ? [] : [[frame.frame, ...frame.boxes[picks[f][i]].xy]]);
    // One jumpy box between two steady ones is not movement.
    const steady = seen.map((point, k) => {
      if (!k || k === seen.length - 1 || seen[k + 1][0] - seen[k - 1][0] > 24) return point;
      return [point[0], ...[1, 2].map(axis => [seen[k - 1][axis], point[axis], seen[k + 1][axis]].sort((a, b) => a - b)[1])];
    });
    const rows = Array.from({length:last + 1}, () => [0, 0, 0]);
    steady.forEach((point, k) => {
      rows[point[0]] = [point[1], point[2], 1];
      const before = steady[k - 1];
      if (!before) return;
      const span = point[0] - before[0], moved = gap(before.slice(1), point.slice(1));
      if (span > 30 && moved > 15) {
        for (let f = before[0] + 1; f < point[0]; f++) rows[f] = [before[1], before[2], 0];
        return;
      }
      for (let f = before[0] + 1; f < point[0]; f++) {
        const u = (f - before[0]) / span;
        rows[f] = [before[1] + u * (point[1] - before[1]), before[2] + u * (point[2] - before[2]), span <= 10 ? 1 : 2];
      }
    });
    const first = steady[0], end = steady.at(-1);
    if (first) for (let f = 0; f < first[0]; f++) rows[f] = [first[1], first[2], first[0] <= 30 ? 2 : 0];
    if (end) for (let f = end[0] + 1; f <= last; f++) rows[f] = [end[1], end[2], f - end[0] <= 30 ? 2 : 0];
    return rows;
  });
}

// Where red robots usually start (the middle of 264 starts); blue is the same turned half way round.
const usual = [[10, 76], [68, 129]];

/**
 * Where the four robots wait before the match: two on each side of the diagonal between the
 * alliances (rule SG1), steady for a moment. Null until all four are seen; with `fill`, a robot
 * that is hidden or did not show up is taken to be at a usual starting spot, if any other is seen.
 */
export function waitingPlaces(frames, fill = false) {
  const places = [];
  for (const {boxes} of frames) for (const {xy, score} of boxes) {
    if (score < .3 || (Math.abs(xy[0] - 72) < 27 && Math.abs(xy[1] - 72) < 27)) continue;
    const place = places.find(item => gap(item.sum.map(value => value / item.count), xy) < 16);
    if (place) { place.sum = place.sum.map((value, i) => value + xy[i]); place.count++; }
    else places.push({sum:[...xy], count:1});
  }
  const steady = places.filter(place => place.count >= Math.max(Math.min(2, frames.length), frames.length * .4)).sort((a, b) => b.count - a.count).map(place => place.sum.map(value => value / place.count));
  const red = steady.filter(([x, y]) => y > x).slice(0, 2), blue = steady.filter(([x, y]) => y <= x).slice(0, 2);
  if (fill && red.length + blue.length) for (const [side, spots] of [[red, usual], [blue, usual.map(([x, y]) => [144 - x, 144 - y])]]) {
    while (side.length < 2) {
      const room = spot => side.length ? gap(spot, side[0]) : 0;
      side.push(spots.reduce((best, spot) => room(spot) > room(best) ? spot : best));
    }
  }
  // Always in the same order: along each alliance's own two walls.
  const along = (a, b) => a[0] - b[0];
  return red.length === 2 && blue.length === 2 ? [...red.sort(along), ...blue.sort(along)] : null;
}

/**
 * When driver control starts, in seconds: robots stand still in the pause after autonomous, so it
 * is the moment at least two of them move again and keep moving. The pause has no fixed length.
 * frames: [{t, boxes:[{xy, score}]}] with t counted from the start of autonomous. Null while unknown.
 */
export function driverStart(frames, {inch = 4, hold = 3, share = .8, earliest = 20} = {}) {
  const places = frames.map(({boxes}) => boxes.filter(box => box.score > .3).map(box => box.xy));
  let back = 0;
  const moving = frames.map(({t}, i) => {
    while (frames[back].t < t - 1.001) back++;
    if (t - frames[back].t < .5) return false;
    return places[back].length > 0 && places[i].filter(xy => places[back].every(old => gap(old, xy) > inch)).length >= 2;
  });
  for (let i = 0; i < frames.length; i++) {
    const {t} = frames[i];
    if (t < earliest || !moving[i]) continue;
    if (frames.at(-1).t < t + hold) return null;
    let all = 0, on = 0;
    for (let j = i; j < frames.length && frames[j].t < t + hold; j++) { all++; on += moving[j]; }
    if (on / all >= share) return t;
  }
  return null;
}
