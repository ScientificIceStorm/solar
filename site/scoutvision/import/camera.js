// Finds the camera from the playing field itself: 17 fixed field points seen in a frame give the
// camera's position, zoom and lens bend. Field inches: x right, y towards the near wall, z up.
const mm = 25.4, spot = ([x, y]) => [72 + x / mm, 72 - y / mm];
export const goalPoints = [[-600,1200],[600,1200],[-1200,600],[-1200,-600],[0,0],[1200,600],[1200,-600],[-600,-1200],[600,-1200]].map(spot);
export const fieldPoints = [...goalPoints, [0,0],[144,0],[144,144],[0,144],[72,47.9],[96.1,72],[72,96.1],[47.9,72]];

const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const norm = a => Math.hypot(...a);

function rotation([x, y, z]) {
  const angle = Math.hypot(x, y, z);
  if (angle < 1e-9) return [1,0,0, 0,1,0, 0,0,1];
  const [a, b, c] = [x / angle, y / angle, z / angle], s = Math.sin(angle), k = Math.cos(angle), v = 1 - k;
  return [k+a*a*v, a*b*v-c*s, a*c*v+b*s, a*b*v+c*s, k+b*b*v, b*c*v-a*s, a*c*v-b*s, b*c*v+a*s, k+c*c*v];
}
function rotationVector(r) {
  const angle = Math.acos(Math.max(-1, Math.min(1, (r[0] + r[4] + r[8] - 1) / 2)));
  const axis = [r[7]-r[5], r[2]-r[6], r[3]-r[1]], size = norm(axis);
  if (size > 1e-6) return axis.map(value => value / size * angle);
  if (angle < 1) return [0,0,0];
  const d = [Math.sqrt(Math.max(0, (r[0]+1)/2)), Math.sqrt(Math.max(0, (r[4]+1)/2)), Math.sqrt(Math.max(0, (r[8]+1)/2))];
  if (d[0] >= d[1] && d[0] >= d[2]) { d[1] = r[1] / 2 / d[0]; d[2] = r[2] / 2 / d[0]; }
  else if (d[1] >= d[2]) { d[0] = r[1] / 2 / d[1]; d[2] = r[5] / 2 / d[1]; }
  else { d[0] = r[2] / 2 / d[2]; d[1] = r[5] / 2 / d[2]; }
  return d.map(value => value * angle);
}

/** Camera from its 8 numbers: log zoom, lens bend, rotation, position. Returns [x,y,z?] -> pixel. */
export function makeCamera(p, width, height) {
  const r = rotation(p.slice(2, 5)), zoom = Math.exp(p[0]) * width, bend = p[1], wide = bend < -1e-6 ? Math.sqrt(-3 * bend) : 0;
  const project = ([x, y, up = 0]) => {
    const a = x - 72, b = y - 72, c = -up;
    const z = Math.max(r[6]*a + r[7]*b + r[8]*c + p[7], 1e-3);
    const u = (r[0]*a + r[1]*b + r[2]*c + p[5]) / z, v = (r[3]*a + r[4]*b + r[5]*c + p[6]) / z, d2 = u*u + v*v;
    let g;
    if (wide) { const d = Math.sqrt(d2) + 1e-9; g = Math.atan(wide * d) / (wide * d); }
    else g = 1 + bend * Math.min(d2, 4);
    return [u * g * zoom + width / 2, v * g * zoom + height / 2];
  };
  project.parameters = p;
  project.depth = ([x, y]) => r[6]*(x-72) + r[7]*(y-72) + p[7];
  project.position = () => [0,1,2].map(i => (i < 2 ? 72 : 0) + (i === 2 ? 1 : -1) * (r[i]*p[5] + r[3+i]*p[6] + r[6+i]*p[7]));
  return project;
}

/** Floor position of a pixel (z = 0), by a few Newton steps from the middle of the field. */
export function floorPoint(camera, [u, v], start = [72, 72]) {
  let [x, y] = start;
  for (let i = 0; i < 25; i++) {
    const p = camera([x, y]), a = camera([x + .5, y]), b = camera([x, y + .5]);
    const j = [(a[0]-p[0])*2, (b[0]-p[0])*2, (a[1]-p[1])*2, (b[1]-p[1])*2], det = j[0]*j[3] - j[1]*j[2];
    if (Math.abs(det) < 1e-9) break;
    const e = u - p[0], f = v - p[1];
    const dx = Math.max(-30, Math.min(30, (j[3]*e - j[1]*f) / det)), dy = Math.max(-30, Math.min(30, (j[0]*f - j[2]*e) / det));
    x = Math.max(-60, Math.min(204, x + dx)); y = Math.max(-60, Math.min(204, y + dy));
    if (Math.hypot(dx, dy) < .01) break;
  }
  return [x, y];
}

function starts(points, pixels, width, height) {
  // Four well-spread points give a first floor mapping, all of them refine it.
  const h = floorFit(points.map(([x, y]) => [x - 72, y - 72]), pixels);
  if (!h) return [];
  return [.45,.6,.8,1.1,1.6,2.4].map(zoom => {
    const f = zoom * width, col = i => [(h[i] - width/2*h[6+i]) / f, (h[3+i] - height/2*h[6+i]) / f, h[6+i]];
    let a = col(0), b = col(1), t = col(2);
    const n = (norm(a) + norm(b)) / 2 * (t[2] < 0 ? -1 : 1);
    a = a.map(v => v / n); b = b.map(v => v / n); t = t.map(v => v / n);
    // Nearest true rotation: make a and b unit length and square to each other, evenly.
    const mid = a.map((v, i) => v / norm(a) + b[i] / norm(b)), dif = a.map((v, i) => v / norm(a) - b[i] / norm(b));
    const m = mid.map(v => v / norm(mid)), d = dif.map(v => v / norm(dif)), q = Math.SQRT1_2;
    a = m.map((v, i) => (v + d[i]) * q); b = m.map((v, i) => (v - d[i]) * q);
    const c = cross(a, b);
    return [Math.log(zoom), 0, ...rotationVector([a[0],b[0],c[0], a[1],b[1],c[1], a[2],b[2],c[2]]), ...t];
  });
}

export function solveLinear(matrix, n) {
  for (let i = 0; i < n; i++) {
    let pivot = i;
    for (let row = i + 1; row < n; row++) if (Math.abs(matrix[row][i]) > Math.abs(matrix[pivot][i])) pivot = row;
    if (Math.abs(matrix[pivot][i]) < 1e-14) return null;
    [matrix[i], matrix[pivot]] = [matrix[pivot], matrix[i]];
    for (let row = 0; row < n; row++) {
      if (row === i) continue;
      const factor = matrix[row][i] / matrix[i][i];
      if (factor) for (let col = i; col <= n; col++) matrix[row][col] -= factor * matrix[i][col];
    }
  }
  return matrix.slice(0, n).map((row, i) => row[n] / row[i]);
}

function floorFit(points, pixels) {
  const scale = 1 / 640, normal = Array.from({length:8}, () => new Array(9).fill(0));
  points.forEach(([x0, y0], i) => {
    const x = x0 / 72, y = y0 / 72, u = pixels[i][0] * scale, v = pixels[i][1] * scale;
    for (const row of [[x,y,1,0,0,0,-x*u,-y*u,u],[0,0,0,x,y,1,-x*v,-y*v,v]]) {
      for (let a = 0; a < 8; a++) for (let b = 0; b < 9; b++) normal[a][b] += row[a] * row[b];
    }
  });
  const h = solveLinear(normal, 8);
  return h && [h[0]/72/scale, h[1]/72/scale, h[2]/scale, h[3]/72/scale, h[4]/72/scale, h[5]/scale, h[6]/72, h[7]/72, 1];
}

/** Least squares on all 8 camera numbers; far-off points pull less (soft L1). */
export function fitCamera(points, pixels, weights, width, height, first = null) {
  const residuals = p => {
    const camera = makeCamera(p, width, height), out = [];
    points.forEach((point, i) => { const [u, v] = camera(point); out.push((u - pixels[i][0]) * weights[i] / 2, (v - pixels[i][1]) * weights[i] / 2); });
    out.push(p[1] * 3, (p[0] - Math.log(.7)) * .15);
    return out;
  };
  const cost = r => r.reduce((sum, value) => sum + 2 * (Math.sqrt(1 + value*value) - 1), 0) / 2;
  let best = null;
  for (const start of first ? [first] : starts(points, pixels, width, height)) {
    if (!start.every(Number.isFinite)) continue;
    let p = [...start], r = residuals(p), now = cost(r), damp = 1e-3;
    for (let step = 0; step < 60; step++) {
      const jacobian = p.map((value, i) => {
        const h = 1e-6 * Math.max(1, Math.abs(value)), q = [...p]; q[i] += h;
        return residuals(q).map((next, k) => (next - r[k]) / h);
      });
      const w = r.map(value => 1 / Math.sqrt(1 + value*value));
      const a = jacobian.map(ji => jacobian.map(jj => ji.reduce((sum, value, k) => sum + value * jj[k] * w[k], 0)));
      const g = jacobian.map(ji => -ji.reduce((sum, value, k) => sum + value * r[k] * w[k], 0));
      let improved = false;
      for (let attempt = 0; attempt < 8; attempt++) {
        const d = solveLinear(a.map((row, i) => [...row.map((value, k) => value + (i === k ? damp * (value + 1e-9) : 0)), g[i]]), 8);
        const q = d && p.map((value, i) => value + d[i]), next = q?.every(Number.isFinite) ? residuals(q) : null, after = next ? cost(next) : Infinity;
        if (after < now) { improved = now - after > 1e-7 * now; p = q; r = next; now = after; damp = Math.max(1e-9, damp / 6); break; }
        damp *= 5;
      }
      if (!improved) break;
    }
    if (!best || now < best.cost) best = {p, cost:now};
  }
  return best && makeCamera(best.p, width, height);
}

export function sensible(camera) {
  const q = fieldPoints.slice(9, 13).map(point => camera(point));
  if (!q.flat().every(Number.isFinite) || fieldPoints.some(point => camera.depth(point) <= 5)) return false;
  let area = 0, turns = 0;
  q.forEach(([x, y], i) => {
    const [u, v] = q[(i+1)%4], [s, t] = q[(i+2)%4];
    area += (x*v - u*y) / 2; turns += Math.sign((u-x)*(t-v) - (v-y)*(s-u));
  });
  const zoom = Math.exp(camera.parameters[0]);
  return Math.abs(area) > 45000 && Math.abs(turns) === 4 && camera([72,72,20])[1] < camera([72,72,0])[1] && zoom > .2 && zoom < 5 && Math.abs(camera.parameters[1]) <= 3;
}

// Same picture, same answer: a small fixed random sequence.
function sequence(seed = 7) { return () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }; }

/** marks: [{id, x, y, score}] (id = index in fieldPoints). Camera that explains most of them, or null. */
export function solveCamera(marks, width, height) {
  const seen = marks.filter(mark => mark.score > .25);
  if (new Set(seen.map(mark => mark.id)).size < 9) return null;
  const random = sequence(), near = width * .012, total = seen.reduce((sum, mark) => sum + mark.score, 0);
  const pick = () => { let left = random() * total; for (const mark of seen) if ((left -= mark.score) <= 0) return mark; return seen.at(-1); };
  let best = null, bestScore = 0;
  for (let attempt = 0; attempt < 250; attempt++) {
    const four = [pick(), pick(), pick(), pick()];
    if (new Set(four.map(mark => mark.id)).size < 4) continue;
    const h = floorFit(four.map(mark => fieldPoints[mark.id].map(value => value - 72)), four.map(mark => [mark.x, mark.y]));
    if (!h) continue;
    let score = 0; const kept = [];
    for (const mark of seen) {
      const [a, b] = fieldPoints[mark.id].map(value => value - 72), w = h[6]*a + h[7]*b + 1;
      const off = Math.hypot((h[0]*a + h[1]*b + h[2]) / w - mark.x, (h[3]*a + h[4]*b + h[5]) / w - mark.y);
      if (off < 2 * near) { score += mark.score * (1 - off / (2 * near)); kept.push(mark); }
    }
    if (score > bestScore) { bestScore = score; best = kept; }
  }
  if (!best || best.length < 6) return null;
  const fit = (list, first) => fitCamera(list.map(mark => fieldPoints[mark.id]), list.map(mark => [mark.x, mark.y]), list.map(mark => mark.score), width, height, first);
  let camera = fit(best);
  for (let round = 0; round < 2 && camera; round++) {
    best = seen.filter(mark => { const [x, y] = camera(fieldPoints[mark.id]); return Math.hypot(x - mark.x, y - mark.y) < near; });
    if (best.length < 6) return null;
    camera = fit(best, camera.parameters);
  }
  if (!camera || !sensible(camera)) return null;
  const share = best.reduce((sum, mark) => sum + mark.score, 0) / total;
  return new Set(best.map(mark => mark.id)).size >= 9 && share > .6 ? camera : null;
}

/** Share of the points in this frame that a known camera explains. */
export function explains(camera, marks, near = 9) {
  let hit = 0, total = 0;
  for (const mark of marks) {
    if (mark.score <= .25) continue;
    const [x, y] = camera(fieldPoints[mark.id]);
    total += mark.score;
    if (Math.hypot(x - mark.x, y - mark.y) < near) hit += mark.score;
  }
  return total ? hit / total : 0;
}
