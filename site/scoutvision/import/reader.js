// The match reader: finds the field in every frame, straightens each goal and toggle, and reads
// them with three small networks trained on livestreamed Override matches (see the manifest).
import {bonusLabel} from "./bonus.js?v=1";
import {downloadModel, gpuLibrary, loadScript, report} from "./detector.js?v=reader1";
import {explains, fieldPoints, fitCamera, goalPoints, makeCamera, solveCamera} from "./camera.js?v=reader1";

const WIDE = 1280, TALL = 720, FIELD_W = 640, FIELD_H = 384, STRIDE = 8;
export const READER = "override-reader-v3";
const lips = [5.77,3.25,5.77,3.25,8.77,3.25,5.77,3.25,5.77];
const goalKinds = [0,2,0,1,3,2,0,1,0];
const wallMiddles = [[72,0],[0,72],[144,72],[72,144]];
const TOWER = {w:96, h:320, above:44, below:6, half:8}, TOGGLE = {w:128, h:64, along:20, low:2, high:24};
// Two looks at each frame: whole, and closer in.
const looks = [[0,0,1,1],[.08,.18,.92,1]];

let loading;
/** Loads the three networks once: {field, towers, toggles, backend}. */
export function loadReader() {
  loading ||= (async () => {
    const response = await fetch(`/scoutvision/assets/${READER}.json`);
    if (!response.ok) throw new Error("Could not load the match reader. Check your connection and try again.");
    const manifest = await response.json(), files = {};
    for (const name of Object.keys(manifest.parts)) files[name] = await downloadModel(`${READER}-${name}`, manifest.parts[name], "match reader");
    const start = async (ort, providers) => {
      const sessions = {};
      for (const name of Object.keys(files)) sessions[name] = await ort.InferenceSession.create(files[name], {executionProviders:providers});
      return {ort, ...sessions, manifest};
    };
    report("Starting the match reader…");
    const gpu = await gpuLibrary();
    if (gpu) {
      try {
        const models = {...await start(gpu, ["webgpu","wasm"]), backend:"webgpu"};
        await run(models, "field", new Float32Array(3 * FIELD_W * FIELD_H), [1,3,FIELD_H,FIELD_W]);
        return models;
      } catch (error) { console.info("ScoutVision reader is not using WebGPU", error.message); }
    }
    const ort = await loadScript("ort.wasm.min.js");
    ort.env.wasm.wasmPaths = "/scoutvision/assets/";
    ort.env.wasm.numThreads = globalThis.crossOriginIsolated ? Math.min(navigator.hardwareConcurrency || 2, 4) : 1;
    return {...await start(ort, ["wasm"]), backend:"wasm"};
  })().catch(error => { loading = null; throw error; });
  return loading;
}

async function run(models, name, data, dims, kinds, kindCount) {
  const {ort} = models, session = models[name], image = new ort.Tensor("float32", data, dims);
  const feeds = {[session.inputNames[0]]:image};
  if (kinds) {
    const count = kinds.length, hot = new Float32Array(dims[0] * kindCount);
    for (let i = 0; i < dims[0]; i++) hot[i * kindCount + kinds[i % count]] = 1;
    feeds[session.inputNames[1]] = new ort.Tensor("float32", hot, [dims[0], kindCount]);
  }
  const result = await session.run(feeds), output = result[session.outputNames[0]];
  const values = Float32Array.from(output.data);
  Object.values(feeds).forEach(tensor => tensor.dispose());
  output.dispose();
  return values;
}

/** Reads each picture and its mirror image, and averages the two answers. */
async function readBoth(models, name, data, [count, , h, w], kinds, kindCount) {
  const both = new Float32Array(data.length * 2);
  both.set(data);
  for (let i = 0; i < data.length; i += w) for (let x = 0; x < w; x++) both[data.length + i + x] = data[i + w - 1 - x];
  const values = await run(models, name, both, [count * 2, 3, h, w], kinds, kindCount), half = values.length / 2;
  return values.slice(0, half).map((value, i) => (value + values[half + i]) / 2);
}

/** Highest point of each heat map with its local centre, in stride-8 cells. */
export function peaks(maps, count, height, width) {
  const area = height * width;
  return Array.from({length:count}, (_, id) => {
    let at = 0;
    for (let i = 1; i < area; i++) if (maps[id*area+i] > maps[id*area+at]) at = i;
    const px = at % width, py = (at - px) / width;
    let sum = 0, sx = 0, sy = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const x = px + dx, y = py + dy;
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const value = maps[id*area + y*width + x];
      sum += value; sx += value * dx; sy += value * dy;
    }
    return {id, score:maps[id*area+at], x:(px + sx / Math.max(sum, 1e-6) + .5) * STRIDE, y:(py + sy / Math.max(sum, 1e-6) + .5) * STRIDE};
  });
}

/** Where each pixel of the straightened goal picture comes from. */
export function towerMap(camera, goal) {
  const [x, y] = goalPoints[goal], {w, h, above, below, half} = TOWER, lip = lips[goal], map = new Float32Array(w * h * 2);
  const axis = Array.from({length:h}, (_, i) => camera([x, y, lip + above - (above + below) * i / (h - 1)]));
  const at = z => (dx, dy) => camera([x + dx, y + dy, z]), side = at(lip + 8);
  const inch = Math.max(Math.hypot(...side(1,0).map((v, i) => v - side(-1,0)[i])), Math.hypot(...side(0,1).map((v, i) => v - side(0,-1)[i]))) / 2;
  for (let i = 0; i < h; i++) {
    const a = axis[Math.max(0, i - 1)], b = axis[Math.min(h - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], size = Math.hypot(dx, dy) + 1e-9;
    for (let j = 0; j < w; j++) {
      const s = (-half + 2 * half * j / (w - 1)) * inch;
      map[(i*w+j)*2] = axis[i][0] + dy / size * s;
      map[(i*w+j)*2+1] = axis[i][1] - dx / size * s;
    }
  }
  return map;
}
/** Straightened picture of the top of one wall, always left to right as the camera sees it. */
export function toggleMap(camera, wall) {
  const [x, y] = wallMiddles[wall], {w, h, along, low, high} = TOGGLE, flat = wall === 0 || wall === 3, map = new Float32Array(w * h * 2);
  const at = (i, j) => { const s = -along + 2 * along * j / (w - 1), z = high - (high - low) * i / (h - 1); return camera([x + (flat ? s : 0), y + (flat ? 0 : s), z]); };
  const mirrored = at(h >> 1, 0)[0] > at(h >> 1, w - 1)[0];
  for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) { const p = at(i, mirrored ? w - 1 - j : j); map[(i*w+j)*2] = p[0]; map[(i*w+j)*2+1] = p[1]; }
  return map;
}
/** Which walls the camera looks at from outside. */
export function behindWall(camera) {
  const [x, y] = camera.position();
  return [+(y < 0), +(x < 0), +(x > 144), +(y > 144)];
}
/** Walls a low camera sees from outside: only the toggle's outer face shows there, not the one that scores. */
export function outerFaces(camera) {
  const [x, y, z] = camera.position(), behind = behindWall(camera);
  return wallMiddles.map(([u, v], i) => !!behind[i] && Math.atan2(z - 12, Math.hypot(x - u, y - v)) < 42 * Math.PI / 180);
}

function sample(pixels, map, w, h, out, offset) {
  const area = w * h;
  for (let i = 0; i < area; i++) {
    const x = map[i*2], y = map[i*2+1], x0 = Math.floor(x), y0 = Math.floor(y), a = x - x0, b = y - y0;
    for (let c = 0; c < 3; c++) {
      let value = 0;
      for (let k = 0; k < 4; k++) {
        const u = x0 + (k & 1), v = y0 + (k >> 1);
        if (u >= 0 && v >= 0 && u < WIDE && v < TALL) value += pixels[(v*WIDE+u)*4+c] * ((k & 1) ? a : 1 - a) * ((k >> 1) ? b : 1 - b);
      }
      out[offset + c*area + i] = value / 255;
    }
  }
}
// Share of a picture region that is pure black: the stream's own banner, or outside the video.
function black(data, offset, w, h, x0, x1, y0, y1, limit) {
  const area = w * h; let dark = 0, total = 0;
  for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) for (let x = x0; x < x1; x++) {
    const i = offset + y*w + x;
    total++;
    if (data[i] < limit && data[i+area] < limit && data[i+2*area] < limit) dark++;
  }
  return total ? dark / total : 1;
}

export class MatchReader {
  constructor(models) {
    this.models = models; this.cameras = []; this.frames = []; this.current = null; this.sinceLook = Infinity;
    this.full = document.createElement("canvas"); this.full.width = WIDE; this.full.height = TALL;
    this.small = document.createElement("canvas"); this.small.width = FIELD_W; this.small.height = FIELD_H;
    this.full.getContext("2d", {willReadFrequently:true}); this.small.getContext("2d", {willReadFrequently:true});
  }
  take(source) {
    const context = this.full.getContext("2d");
    context.imageSmoothingQuality = "high";
    context.drawImage(source, 0, 0, WIDE, TALL);
  }
  /** The 17 field points in the current picture, from each look. */
  async marks() {
    const context = this.small.getContext("2d"), marks = [];
    context.imageSmoothingQuality = "high";
    for (const [left, top, right, bottom] of looks) {
      const w = (right - left) * WIDE, h = (bottom - top) * TALL;
      context.drawImage(this.full, left * WIDE, top * TALL, w, h, 0, 0, FIELD_W, FIELD_H);
      const rgba = context.getImageData(0, 0, FIELD_W, FIELD_H).data, area = FIELD_W * FIELD_H, data = new Float32Array(3 * area);
      for (let i = 0; i < area; i++) for (let c = 0; c < 3; c++) data[c*area+i] = rgba[i*4+c] / 255;
      const maps = await run(this.models, "field", data, [1,3,FIELD_H,FIELD_W]);
      peaks(maps, fieldPoints.length, FIELD_H / STRIDE, FIELD_W / STRIDE)
        .forEach(mark => marks.push({...mark, x:mark.x * w / FIELD_W + left * WIDE, y:mark.y * h / FIELD_H + top * TALL}));
    }
    return marks;
  }
  /** Camera for these marks: the current one if it still explains them, a known one, or a new one. */
  place(marks) {
    if (marks.filter(mark => mark.score > .25).length < 8) return null;
    const known = [this.current, ...this.cameras.slice(-13).reverse()].filter((entry, i, all) => entry && all.indexOf(entry) === i);
    let entry = known.find(item => explains(item.camera, marks) > .72);
    if (!entry) {
      const camera = solveCamera(marks, WIDE, TALL);
      if (!camera) return null;
      entry = {camera, seen:[], maps:null, fits:0};
      this.cameras.push(entry);
    }
    if (entry.seen.length > 60) return this.current = entry;
    entry.seen.push(marks);
    // The more frames a camera has been still for, the better its position is known.
    if ([3,8,20,60].includes(entry.seen.length)) this.refine(entry);
    return this.current = entry;
  }
  refine(entry) {
    const middle = values => values.sort((a, b) => a - b)[values.length >> 1], points = [], pixels = [], weights = [];
    entry.seen[0].forEach((_, i) => {
      const good = entry.seen.map(marks => marks[i]).filter(mark => mark.score > .25);
      if (good.length < Math.max(2, .2 * entry.seen.length)) return;
      const x = middle(good.map(mark => mark.x)), y = middle(good.map(mark => mark.y)), point = fieldPoints[good[0].id], [u, v] = entry.camera(point);
      if (Math.hypot(u - x, v - y) > 12) return;
      points.push(point); pixels.push([x, y]); weights.push(good.reduce((sum, mark) => sum + mark.score, 0) / good.length);
    });
    if (points.length < 8) return;
    const camera = fitCamera(points, pixels, weights, WIDE, TALL, entry.camera.parameters);
    if (camera) { entry.camera = camera; entry.maps = null; }
  }
  /**
   * What each robot box looks like: {look, blue}. Looks are close together for the same robot;
   * blue is above zero for the blue alliance. Boxes are shares of the picture last read.
   */
  async robots(boxes) {
    if (!this.models.robots) return boxes.map(() => ({look:null, blue:null}));
    const size = 128, area = size * size, most = 8, data = new Float32Array(3 * area * most * 2);
    this.crop ||= Object.assign(document.createElement("canvas"), {width:size, height:size});
    const context = this.crop.getContext("2d", {willReadFrequently:true});
    boxes.slice(0, most).forEach((box, n) => {
      const w = box.w * WIDE, h = box.h * TALL, side = Math.max(w, h) * 1.06, x = box.x * WIDE + w / 2 - side / 2, y = box.y * TALL + h / 2 - side / 2;
      context.fillStyle = "#000"; context.fillRect(0, 0, size, size);
      context.imageSmoothingQuality = "high";
      context.drawImage(this.full, x, y, side, side, 0, 0, size, size);
      const rgba = context.getImageData(0, 0, size, size).data;
      for (let i = 0; i < area; i++) for (let c = 0; c < 3; c++) {
        const mirrored = i - i % size + size - 1 - i % size, value = rgba[i * 4 + c] / 255;
        data[(n * 3 + c) * area + i] = value;
        data[((n + most) * 3 + c) * area + mirrored] = value;
      }
    });
    const out = await run(this.models, "robots", data, [most * 2, 3, size, size]), width = out.length / (most * 2);
    return boxes.map((_, n) => {
      if (n >= most) return {look:null, blue:null};
      const both = Array.from({length:width}, (_, k) => (out[n * width + k] + out[(n + most) * width + k]) / 2), look = both.slice(0, -1), norm = Math.hypot(...look) || 1;
      return {look:look.map(value => value / norm), blue:both.at(-1)};
    });
  }
  /** Looks at a frame without reading it (to learn the camera before the match is read). */
  async look(source) { this.take(source); return this.place(await this.marks()); }

  /** Reads all goals and toggles in a frame. Returns the camera, or null when the field is not in view. */
  async read(source, time) {
    this.take(source);
    // On a slow device the field is only searched for every third read.
    const every = this.models.backend === "wasm" ? 3 : 1;
    let entry = this.current;
    if (!entry || ++this.sinceLook >= every) { entry = this.place(await this.marks()); this.sinceLook = 0; if (!entry) this.current = null; }
    if (!entry) { this.frames.push({time, camera:null}); return null; }
    entry.maps ||= {towers:goalPoints.map((_, i) => towerMap(entry.camera, i)), toggles:wallMiddles.map((_, i) => toggleMap(entry.camera, i)), behind:behindWall(entry.camera), outer:outerFaces(entry.camera)};
    const pixels = this.full.getContext("2d").getImageData(0, 0, WIDE, TALL).data;
    const {w, h} = TOWER, size = 3 * w * h, towers = new Float32Array(9 * size), {w:tw, h:th} = TOGGLE, part = 3 * tw * th, toggles = new Float32Array(4 * part);
    entry.maps.towers.forEach((map, i) => sample(pixels, map, w, h, towers, i * size));
    entry.maps.toggles.forEach((map, i) => sample(pixels, map, tw, th, toggles, i * part));
    const towerChances = await readBoth(this.models, "towers", towers, [9,3,h,w], goalKinds, 4);
    const toggleChances = await readBoth(this.models, "toggles", toggles, [4,3,th,tw], entry.maps.behind, 2);
    const cells = 14, kinds = 7, lipRow = h - 6 * 6.4, pitch = 3.25 * 6.4;
    const goals = goalPoints.map((_, i) => {
      const chance = towerChances.slice(i * kinds * cells, (i + 1) * kinds * cells), gone = black(towers, i * size, w, h, 0, w, h - 120, h, 12/255) > .5;
      for (let n = 0; n < cells; n++) {
        const top = Math.trunc(lipRow - pitch * (n + 1));
        if (!gone && black(towers, i * size, w, h, (w >> 1) - 14, (w >> 1) + 14, top, top + 20, 14/255) <= .55) continue;
        for (let k = 0; k < kinds; k++) chance[k * cells + n] = k === 6 ? 1 : 0;
      }
      return chance;
    });
    const walls = wallMiddles.map((_, i) => black(toggles, i * part, tw, th, 0, tw, 0, th, 12/255) > .6 ? [0,0,0,1] : toggleChances.slice(i * 4, i * 4 + 4));
    // Outside face red means yellow counts, blue means red, yellow means blue.
    entry.maps.outer.forEach((outer, i) => { if (outer) { const [y, r, b, hidden] = walls[i]; walls[i] = [r, b, y, hidden]; } });
    this.frames.push({time, camera:entry.camera, goals, walls, bonus:bonusLabel(pixels, WIDE)});
    return entry.camera;
  }
}

/**
 * The four inside floor corners in this frame, clockwise from the picture's top left, and which
 * side of the picture the red wall is on. Null when the field can not be found.
 */
export function cornersInView(camera) {
  const corners = [[0,0],[144,0],[144,144],[0,144]].map(point => camera(point)), middle = camera([72,72]);
  const angle = ([x, y]) => (Math.atan2(y - middle[1], x - middle[0]) + 2 * Math.PI) % (2 * Math.PI);
  // Clockwise on screen, beginning with the corner nearest the top-left direction.
  const order = [0,1,2,3].sort((a, b) => angle(corners[a]) - angle(corners[b]));
  const from = order.reduce((best, id) => corners[id][0] / WIDE + corners[id][1] / TALL < corners[best][0] / WIDE + corners[best][1] / TALL ? id : best, order[0]);
  const at = order.indexOf(from), turned = [0,1,2,3].map(i => order[(at + i) % 4]);
  // Red's wall joins corners 3 and 0; it is the picture's far, right, near or left side.
  const side = [0,1,2,3].find(i => { const pair = [turned[i], turned[(i + 1) % 4]]; return pair.includes(3) && pair.includes(0); });
  return {corners:turned.map(id => [corners[id][0] / WIDE, corners[id][1] / TALL]), wall:["far","right","near","left"][side]};
}
export async function findField(source) {
  const reader = new MatchReader(await loadReader());
  const entry = await reader.look(source);
  return entry && {...cornersInView(entry.camera), camera:entry.camera};
}
