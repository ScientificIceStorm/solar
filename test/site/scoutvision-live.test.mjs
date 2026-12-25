import assert from "node:assert/strict";
import test from "node:test";
import {goals} from "../../site/scoutvision/import/scoring.js";
import {CELLS, KINDS, letters} from "../../site/scoutvision/import/towers.js";
import {LiveMatch} from "../../site/scoutvision/live/live-match.js";

const chances = tower => {
  const out = new Float32Array(KINDS * CELLS).fill(.01);
  for (let n = 0; n < CELLS; n++) out[letters.indexOf(tower[n] || "_") * CELLS + n] = .94;
  return out;
};
const toggle = owner => [.02,.02,.02,.02].map((v, i) => i === owner ? .94 : v);
const start = Object.fromEntries(goals.map(({id}) => [id, id === "midfield" || id.endsWith("neutral") ? "Y" : ""]));
const reading = (towers = {}, walls = [0,0,0,0]) => ({goals:goals.map(({id}) => chances({...start, ...towers}[id])), walls:walls.map(toggle)});
const play = (live, from, to, value) => { const out = []; for (let t = from; t < to; t += .5) out.push(...live.add(t, value)); return out; };

test("each change is called once, soon after it happens, with its points", () => {
  const live = new LiveMatch();
  assert.deepEqual(play(live, 0, 10, reading()), []);
  const placed = play(live, 10, 14, reading({"near-red":"R"}));
  assert.equal(placed.length, 1);
  assert.deepEqual([placed[0].goal, placed[0].time, placed[0].points], ["near-red", 10, [5,0]]);
  const flipped = play(live, 14, 40, reading({"near-red":"R"}, [0,0,0,2]));
  assert.deepEqual(flipped.map(change => [change.kind, change.points]), [["toggle", [0,10]]]);
  assert.deepEqual(live.points(), [5,10]);
  assert.deepEqual(live.total(), [5,10 + 12]);
});

test("a one-frame misread is not a change", () => {
  const live = new LiveMatch();
  play(live, 0, 10, reading());
  live.add(10, reading({"near-red":"RDR"}, [1,1,1,1]));
  assert.deepEqual(play(live, 10.5, 20, reading()), []);
});

test("points are held while the field is out of view, and no bonus is claimed after joining late", () => {
  const live = new LiveMatch(), towers = {"near-red":"YDR", "left-red":"YDR", "far-blue":"YDB", "right-blue":"YDB"};
  play(live, 0, 30, reading(towers));
  assert.deepEqual(live.points(), [10,10]);
  assert.equal(live.late, true);
  assert.equal(live.autonomous, null);
  for (let t = 30; t < 50; t += .5) assert.deepEqual(live.add(t, null), []);
  assert.deepEqual(live.points(), [10,10]);
});

test("a reset field starts the next match", () => {
  const live = new LiveMatch();
  play(live, 0, 5, reading());
  play(live, 5, 90, reading({"near-red":"R"}));
  assert.equal(live.isReset(90), false);
  play(live, 90, 100, reading());
  assert.equal(live.isReset(100), false);
  assert.equal(live.isReset(105), true);
});
