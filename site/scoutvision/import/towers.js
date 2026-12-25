// Which towers can really be built, and what each goal held through the match.
// A tower is written bottom to top, one letter per 3.25 in: R B Y a visible pin half, D a cup's
// dark half (it hides the pin inside), C a cup's clear half with no pin in it.
export const letters = "_RBYDCX", CELLS = 14, KINDS = 7;
const add = (a, b) => a > b ? a + Math.log1p(Math.exp(b - a)) : b + Math.log1p(Math.exp(a - b));
const code = Object.fromEntries([...letters].map((letter, i) => [letter, i]));

/** Best towers for average log chances [kind][cell]. */
export function likelyTowers(logs, keep = 6, wide = 60) {
  const cost = Array.from({length:KINDS}, () => new Float64Array(CELLS));
  for (let n = 0; n < CELLS; n++) {
    let top = -Infinity;
    for (let k = 0; k < KINDS; k++) top = Math.max(top, logs[k][n]);
    // Guessing at pieces nobody can see costs a little, so towers are not extended behind a banner.
    const unseen = .35 * Math.exp(Math.min(logs[6][n], 0));
    for (let k = 0; k < KINDS; k++) cost[k][n] = add(logs[k][n] - top, logs[6][n] - top - 1.6) - (k > 0 && k < 6 ? unseen : 0);
  }
  const rest = new Float64Array(CELLS + 3);
  for (let n = CELLS - 1; n >= 0; n--) rest[n] = rest[n + 1] + cost[0][n];
  const best = new Map(), keepBest = (value, tower) => { if (value > (best.get(tower) ?? -1e9)) best.set(tower, value); };
  let live = [[0, ""]];
  for (let n = 0; n < CELLS; n += 2) {
    const next = [];
    for (const [value, tower] of live) {
      const end = tower.length;
      if (!(end && tower[end-2] === "D" && "RBY".includes(tower[end-1]))) keepBest(value + rest[n], tower);
      for (const c of "RBY") keepBest(value + cost[code[c]][n] + rest[n + 1], tower + c);
      const dark = value + cost[4][n], dark2 = cost[4][n + 1];
      keepBest(dark + cost[5][n + 1] + rest[n + 2], tower + "DC");
      if (n === 0) keepBest(value + cost[5][0] + dark2 + rest[2], "CD");
      for (const c of "RBY") {
        next.push([dark + cost[code[c]][n + 1], tower + "D" + c]);
        const covered = value + cost[code[c]][n] + dark2;
        next.push([covered, tower + c + "D"]);
        keepBest(covered + rest[n + 2], tower + c + "D");
      }
    }
    live = next.sort((a, b) => b[0] - a[0]).slice(0, wide);
  }
  return [...best].sort((a, b) => b[1] - a[1]).slice(0, keep).map(([tower]) => tower);
}

/** Per-frame evidence: hidden cells say nothing, and one bad frame can not decide much. */
function evidence(chances) {
  return chances.map(chance => {
    const out = new Float64Array(KINDS * CELLS);
    for (let n = 0; n < CELLS; n++) {
      let top = -Infinity;
      for (let k = 0; k < KINDS; k++) top = Math.max(top, Math.log(chance[k * CELLS + n] + 1e-4));
      const hidden = Math.log(chance[6 * CELLS + n] + 1e-4) - top - 1.2;
      let most = -Infinity;
      for (let k = 0; k < KINDS; k++) { const v = add(Math.log(chance[k * CELLS + n] + 1e-4) - top, hidden); out[k * CELLS + n] = v; if (k < 6) most = Math.max(most, v); }
      for (let k = 0; k < KINDS; k++) out[k * CELLS + n] = Math.max(-5, out[k * CELLS + n] - most - (k > 0 ? .03 * chance[6 * CELLS + n] : 0));
    }
    return out;
  });
}
const fits = (row, tower) => { let sum = 0; for (let n = 0; n < CELLS; n++) sum += row[(n < tower.length ? code[tower[n]] : 0) * CELLS + n]; return sum; };

function bestPath(scores, first, jump) {
  const count = first.length, back = [];
  let value = first.map((v, j) => Math.max(v, -30) + scores[0][j]);
  for (let t = 1; t < scores.length; t++) {
    const from = new Int32Array(count), next = new Array(count);
    for (let j = 0; j < count; j++) {
      let top = -Infinity;
      for (let i = 0; i < count; i++) { const v = value[i] - jump[i][j]; if (v > top) { top = v; from[j] = i; } }
      next[j] = top + scores[t][j];
    }
    back.push(from); value = next;
  }
  const path = new Array(scores.length);
  path[scores.length - 1] = value.indexOf(Math.max(...value));
  for (let t = scores.length - 1; t > 0; t--) path[t - 1] = back[t - 1][path[t]];
  return path;
}

/** chances: per frame Float32Array(kinds x cells); times in seconds. Returns the tower at each frame. */
export function followGoal(chances, times, start, {penalty = 9, windowSize = 5} = {}) {
  const frames = chances.length, options = new Set([start]);
  let last = null;
  const logs = chances.map(chance => Float64Array.from(chance, value => Math.log(value + 1e-4)));
  for (let a = 0; a < frames; a += Math.max(1, windowSize >> 1)) {
    const b = Math.min(frames, a + windowSize), mean = Array.from({length:KINDS}, () => new Float64Array(CELLS));
    for (let t = a; t < b; t++) for (let k = 0; k < KINDS; k++) for (let n = 0; n < CELLS; n++) mean[k][n] += logs[t][k * CELLS + n] / (b - a);
    let key = "", sure = 1;
    for (let n = 0; n < CELLS; n++) {
      let top = 0;
      for (let k = 1; k < KINDS; k++) if (mean[k][n] > mean[top][n]) top = k;
      key += letters[top]; sure = Math.min(sure, Math.exp(mean[top][n]));
    }
    const easy = sure > .75;
    if (easy && key === last) continue;
    last = easy ? key : null;
    likelyTowers(mean, easy ? 2 : 6).forEach(tower => options.add(tower));
  }
  const towers = [...options], rows = evidence(chances);
  const scores = rows.map((row, t) => {
    const values = towers.map(tower => fits(row, tower)), top = Math.max(...values);
    const share = Math.max(.3, Math.min(1, (t ? times[t] - times[t - 1] : 0) / .5));
    return values.map(value => Math.max(value - top, -25) * share);
  });
  const jump = towers.map(a => towers.map(b => {
    if (a === b) return 0;
    let same = 0;
    while (same < Math.min(a.length, b.length) && a[same] === b[same]) same++;
    return penalty + Math.min(8, .8 * Math.max(0, Math.max(a.length, b.length) - same - 2)) + (b.length < a.length ? 1.5 : 0);
  }));
  const path = bestPath(scores, towers.map(tower => tower === start ? 0 : -30), jump);
  // How well each frame itself supports the answer: 0 = clearly seen, large = hidden or unclear.
  return {towers:path.map(i => towers[i]), seen:path.map((i, t) => scores[t][i] > -2 && chances[t].slice(6 * CELLS, 6 * CELLS + Math.max(1, towers[i].length)).every(value => value < .5))};
}

/** chances per frame: [yellow, red, blue, hidden]. Returns 0 nobody, 1 red, 2 blue at each frame. */
export function followToggle(chances, penalty = 6, start = 0) {
  const scores = chances.map(chance => {
    const log = Array.from(chance, value => Math.log(value + 1e-3)), row = [0,1,2].map(k => Math.max(-4, add(log[k], log[3] - 1))), top = Math.max(...row);
    return row.map(value => value - top);
  });
  return bestPath(scores, [0,1,2].map(owner => owner === start ? 0 : -20), [0,1,2].map(i => [0,1,2].map(j => i === j ? 0 : penalty)));
}

/** Visible pin halves of a tower as colour numbers (0 red, 1 blue, 2 yellow), bottom to top. */
export const pinsOf = tower => [...tower].map(letter => "RBY".indexOf(letter)).filter(color => color >= 0);
