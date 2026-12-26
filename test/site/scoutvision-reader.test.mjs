import assert from "node:assert/strict";
import test from "node:test";
import {explains, fieldPoints, floorPoint, makeCamera, sensible, solveCamera} from "../../site/scoutvision/import/camera.js";
import {officialScore} from "../../site/scoutvision/import/official.js";
import {CELLS, followGoal, followToggle, KINDS, letters, likelyTowers, pinsOf} from "../../site/scoutvision/import/towers.js";

const WIDE = 1280, TALL = 720;
// A raised camera behind the near wall with a wide lens.
const real = makeCamera([Math.log(.8), -.35, -.75, .03, -.04, -3, -8, 180], WIDE, TALL);
const seen = (skip = []) => fieldPoints.map((point, id) => {
  const [x, y] = real(point);
  return {id, x:x + (id % 3 - 1) * .6, y:y + (id % 2 ? .5 : -.5), score:skip.includes(id) ? .1 : .9};
});

test("the camera is found from field points, with some hidden and some wrong", () => {
  const marks = seen([2, 11]);
  marks[5].x += 160; marks[14].y -= 90;
  const camera = solveCamera(marks, WIDE, TALL);
  assert.ok(camera && sensible(camera));
  for (const point of fieldPoints) {
    const [a, b] = real(point), [x, y] = camera(point);
    assert.ok(Math.hypot(a - x, b - y) < 8, `${point} is off by ${Math.hypot(a - x, b - y).toFixed(1)} px`);
  }
  assert.ok(explains(camera, seen()) > .95);
});

test("no camera is invented when the field is not in view", () => {
  assert.equal(solveCamera(fieldPoints.map((_, id) => ({id, x:(id * 331) % WIDE, y:(id * 197) % TALL, score:.6})), WIDE, TALL), null);
  assert.equal(solveCamera(seen().map(mark => ({...mark, score:.1})), WIDE, TALL), null);
});

test("a picture point maps back to its place on the floor", () => {
  for (const point of [[10, 10], [72, 72], [140, 30], [20, 130]]) {
    const [x, y] = floorPoint(real, real(point));
    assert.ok(Math.hypot(x - point[0], y - point[1]) < .05);
  }
});

const chances = (tower, sure = .94) => {
  const out = new Float32Array(KINDS * CELLS).fill((1 - sure) / (KINDS - 1));
  for (let n = 0; n < CELLS; n++) out[letters.indexOf(tower[n] || "_") * CELLS + n] = sure;
  return out;
};
const hidden = () => chances("X".repeat(CELLS), .97);

test("only towers that can be built are offered", () => {
  const logs = tower => { const row = chances(tower); return Array.from({length:KINDS}, (_, k) => Array.from(row.slice(k * CELLS, (k + 1) * CELLS), Math.log)); };
  for (const tower of ["", "Y", "YDRDR", "DYYDY", "DC", "YD", "YDDBYDY"]) assert.equal(likelyTowers(logs(tower))[0], tower);
  // A dark cup half on its own between two pins cannot stand like this.
  assert.ok(!likelyTowers(logs("YYYY")).includes("YYYY"));
});

test("a goal's changes are timed, and a robot in the way is not a change", () => {
  const frames = [], times = [];
  for (let i = 0; i < 60; i++) {
    times.push(i / 2);
    frames.push(i >= 20 && i < 30 ? hidden() : chances(i < 30 ? "Y" : i < 45 ? "YDR" : "YDRDR"));
  }
  const {towers, seen:clear} = followGoal(frames, times, "Y");
  assert.equal(towers[19], "Y");
  assert.equal(towers[31], "YDR");
  assert.equal(towers[44], "YDR");
  assert.equal(towers[46], "YDRDR");
  assert.equal(new Set(towers).size, 3);
  assert.ok(clear[5] && !clear[25]);
});

test("toggles ignore a single odd frame", () => {
  const yellow = [.96,.01,.01,.02], red = [.01,.96,.01,.02], blue = [.01,.01,.96,.02];
  const path = followToggle([yellow, yellow, yellow, blue, yellow, red, red, red, red]);
  assert.deepEqual(path, [0,0,0,0,0,1,1,1,1]);
});

test("visible pin halves are listed bottom to top", () => assert.deepEqual(pinsOf("YDRDB"), [2,0,1]));

test("the scoreboard's BONUS label is read, and nothing is read where there is none", async () => {
  const {agreedBonus, bonusLabel} = await import("../../site/scoutvision/import/bonus.js");
  const picture = (word, panels = true) => {
    const pixels = new Uint8ClampedArray(1280 * 720 * 4).fill(90);
    const box = (x0, y0, x1, y1, color) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) pixels.set([...color, 255], 4 * (y * 1280 + x)); };
    if (panels) { box(1100, 330, 1280, 414, [220, 34, 42]); box(1100, 537, 1280, 620, [0, 114, 188]); }
    for (const [side, y] of [["red", 363], ["blue", 570]]) if (word.includes(side)) for (let x = 1158; x < 1224; x += 6) box(x, y, x + 3, y + 19, [255, 255, 255]);
    return pixels;
  };
  assert.deepEqual([["red"], ["blue"], ["red", "blue"], []].map(word => bonusLabel(picture(word))), ["red", "blue", "tie", null]);
  assert.equal(bonusLabel(picture(["red"], false)), null);
  assert.deepEqual(agreedBonus(["red", null, "red", "red"]), [12, 0]);
  assert.equal(agreedBonus(["red", "blue", "red", "blue", "red"]), null);
  assert.equal(agreedBonus(["red", "red"]), null);
});

test("the official score is used only for a finished match with the same teams", () => {
  const side = (color, score, ...names) => ({color, score, teams:names.map(number => ({number}))});
  const teams = [["1A","red"],["2B","red"],["3C","blue"],["4D","blue"]].map(([team, alliance]) => ({team, alliance}));
  const event = row => ({matches:[{id:7, completed:true, alliances:[side("blue", 80, "4D", "3C"), side("red", 128, "1a", "2B")], ...row}]});
  assert.deepEqual(officialScore(event(), 7, teams), [128, 80]);
  assert.equal(officialScore(event(), 8, teams), null);
  assert.equal(officialScore(event({completed:false}), 7, teams), null);
  assert.equal(officialScore(event({alliances:[side("red", 128, "1A", "9Z"), side("blue", 80, "3C", "4D")]}), 7, teams), null);
  assert.equal(officialScore(event({alliances:[side("red", null, "1A", "2B"), side("blue", 80, "3C", "4D")]}), 7, teams), null);
  assert.equal(officialScore(null, 7, teams), null);
});
