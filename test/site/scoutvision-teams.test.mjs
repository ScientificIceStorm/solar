import assert from "node:assert/strict";
import test from "node:test";
import {creditPlays, suits} from "../../site/scoutvision/import/credit.js";
import {driverStart, identify, tracksFrom, waitingPlaces} from "../../site/scoutvision/import/identify.js";
import {estimateScore, fillHidden, onlyWithRobots, skipPassing} from "../../site/scoutvision/import/match-scoring.js";
import {joinTurns, LiveTeams} from "../../site/scoutvision/live/live-teams.js";
import {defenceSpells, teamReport} from "../../site/scoutvision/import/team-report.js";

const fps = 20, teams = [{team:"R1",alliance:"red"},{team:"R2",alliance:"red"},{team:"B1",alliance:"blue"},{team:"B2",alliance:"blue"}];
const still = (x, y, frames = 401) => Array.from({length:frames}, () => [x, y, 1]);
const face = i => Array.from({length:4}, (_, k) => +(k === i));

test("two robots that cross out of sight keep their names", () => {
  // Autonomous first: everyone near their own start, which is when their looks are learned.
  const frames = Array.from({length:135}, (_, all) => {
    const n = Math.max(0, all - 75), t = all * .2, hidden = n > 25 && n < 33;
    const box = (i, x, y) => ({xy:[x, y], score:.9, look:face(i), blue:i < 2 ? -4 : 4, crowded:false});
    // Robots 0 and 1 drive through each other's lane; the finder sees neither in the middle.
    const moving = hidden ? [] : [box(0, 20 + n * 1.6, 70), box(1, 115 - n * 1.6, 74)];
    return {t, frame:all * 4, boxes:all % 2 ? [...moving, box(2, 30, 20), box(3, 120, 130)] : [box(3, 120, 130), box(2, 30, 20), ...moving.reverse()]};
  });
  const picks = identify(frames, [[20,70],[115,74],[30,20],[120,130]], ["red","red","blue","blue"]);
  frames.forEach((frame, f) => picks[f].forEach((k, i) => { if (k >= 0) assert.equal(frame.boxes[k].look[i], 1); }));
  assert.ok(picks.at(-1).every(k => k >= 0));
  const tracks = tracksFrom(frames, picks, 4, 536);
  assert.equal(tracks.length, 4);
  assert.ok(tracks[2].every(row => row[2] > 0));
});

test("one robot seen as two boxes is not two robots", () => {
  const frames = Array.from({length:40}, (_, n) => ({t:n * .2, frame:n * 4, boxes:[
    {xy:[30,30], score:.9, look:face(0), blue:-3}, {xy:[33,32], score:.8, look:face(0), blue:-3}]}));
  identify(frames, [[30,30],[60,60]], ["red","red"]).forEach(pick => assert.ok(pick.filter(k => k >= 0).length <= 1));
});

test("a change goes to the robot that was there, and stays open when two could have made it", () => {
  const play = () => ({kind:"stack", goals:["left-red"], frame:200, pinDelta:[1,0,0], points:[5,0], detail:"+1 red", seenBefore:180});
  const at = [...{x:[24,96]}.x], away = still(130, 20), here = still(at[0] + 8, at[1]);
  let plays = [play()];
  creditPlays(plays, teams, {R1:here, R2:away, B1:away, B2:away}, fps);
  assert.equal(plays[0].actor, "R1");
  plays = [play()];
  creditPlays(plays, teams, {R1:here, R2:here, B1:away, B2:away}, fps);
  assert.equal(plays[0].actor, null);
  // Beside an opponent, the robot whose alliance gains from it is the one that did it.
  plays = [play()];
  creditPlays(plays, teams, {R1:here, R2:away, B1:here, B2:away}, fps);
  assert.equal(plays[0].actor, "R1");
  assert.equal(suits(play(), 1), -1);
});

test("a colour a toggle only passes through is not a change", () => {
  const times = Array.from({length:20}, (_, i) => i * .5), path = [...Array(8).fill(0), 1, ...Array(11).fill(2)];
  assert.deepEqual(skipPassing([...path], times), [...Array(8).fill(0), ...Array(12).fill(2)]);
  const held = [...Array(8).fill(0), ...Array(5).fill(1), ...Array(7).fill(2)];
  assert.deepEqual(skipPassing([...held], times), held);
});

test("a tower does not change with every robot far away", () => {
  const frames = Array.from({length:20}, (_, i) => i * 10), seen = frames.map(() => true), path = [...Array(12).fill("Y"), ...Array(8).fill("YDR")];
  const away = Object.fromEntries(teams.map(entry => [entry.team, still(130, 130)]));
  assert.ok(onlyWithRobots([...path], seen, frames, [24,24], away, fps).every(tower => tower === "Y"));
  assert.deepEqual(onlyWithRobots([...path], seen, frames, [24,24], {...away, R1:still(30, 30)}, fps), path);
  // A robot that can not be seen might have been there.
  assert.deepEqual(onlyWithRobots([...path], seen, frames, [24,24], {...away, R1:still(30, 30).map(() => [0,0,0])}, fps), path);
});

test("the robot that drives at an opponent is the defender", () => {
  const last = 400, chase = Array.from({length:last + 1}, (_, f) => [Math.min(100, 20 + f * .5), 72, 1]);
  const tracks = {R1:chase, R2:still(10, 130), B1:still(120, 72), B2:still(130, 10)};
  const spells = defenceSpells(teams, tracks, fps, 0, last);
  assert.equal(spells.length, 1);
  assert.equal(spells[0].by, "R1");
  assert.equal(spells[0].on, "B1");
  const plays = [{kind:"toggle", wall:"left", frame:100, actor:"R2", points:[20,0], pinDelta:null, detail:"Neutral to Red"}];
  const report = teamReport({teams, tracks, plays, fps, autonomousEnd:300, driverStart:0, last});
  assert.equal(report.R2.autonomous.toggles, 1);
  assert.equal(report.R2.match.points, 20);
  assert.ok(report.R1.defence.seconds > 5);
  assert.ok(Math.abs(report.R1.match.feet - 80 / 12) <= 1);
});

test("the final score adds the bonus, parked robots and the Midfield goal's yellow pins", () => {
  const stacks = yellow => Array.from({length:9}, (_, g) => [0, 0, g === 4 ? yellow : 0]), last = 2700;
  const states = [[0,[0,0],stacks(1)], [250,[20,10],stacks(1)], [last,[60,70],stacks(2)]];
  const tracks = {R1:still(72, 80, last + 1), R2:still(10, 80, last + 1), B1:still(130, 20, last + 1), B2:still(120, 72, last + 1)};
  const estimate = estimateScore({states, teams, tracks, fps, autonomousEnd:300, driverStart:400, last});
  assert.deepEqual(estimate.bonus, [12, 0]);
  assert.deepEqual(estimate.parked, [1, 0]);
  // One red robot parked: 8, and both yellow pins on the Midfield goal: 20.
  assert.deepEqual(estimate.total, [60 + 12 + 28, 70]);
});

test("live: the four robots are found waiting and each gets its own work", () => {
  const spots = [[10,80],[70,133],[72,17],[133,72]], live = new LiveTeams(["", "96Z"]);
  const boxes = spots.map((xy, i) => ({xy, score:.9, look:face(i), blue:i < 2 ? -4 : 4, crowded:false}));
  assert.equal(waitingPlaces([{boxes:boxes.slice(0, 3)}]), null);
  for (let t = 0; t < 5; t += .5) live.add(t, [...boxes].reverse(), null);
  assert.deepEqual(live.starts.map(place => place.map(Math.round)), spots);
  assert.equal(live.update(null, []), null);
  // The second red robot drives to the near red goal and scores there.
  for (let t = 5; t < 40; t += .5) live.add(t, boxes.map((box, i) => i === 1 ? {...box, xy:[Math.max(52, 70 - (t - 5) * 2), Math.max(125, 133 - (t - 5))]} : box), 5);
  const report = live.update(5, [{time:30, kind:"stack", goal:"near-red", delta:[1,0,0], points:[5,0], detail:"+1 red"}]);
  assert.equal(report.plays[0].actor, "96Z");
  assert.equal(report.teamReport["96Z"].match.points, 5);
  assert.equal(report.teams[0].team, "Red 1");
});

test("live: a toggle passing red on its way to blue counts once", () => {
  const turn = (time, detail, points) => ({kind:"toggle", wall:"right", time, detail, points});
  assert.deepEqual(joinTurns([turn(3, "Nobody to Red", [10,0]), turn(4, "Red to Blue", [-10,20])]), [turn(4, "Nobody to Blue", [0,20])]);
  assert.equal(joinTurns([turn(3, "Nobody to Red", [10,0]), turn(9, "Red to Blue", [-10,20])]).length, 2);
  assert.equal(joinTurns([turn(3, "Red to Nobody", [-10,0]), turn(4, "Nobody to Red", [10,0])]).length, 0);
});

test("driver control starts when the robots move again after the pause", () => {
  const frames = seconds => Array.from({length:seconds * 4}, (_, i) => {
    const t = i / 4, drove = Math.min(t, 15) + Math.max(0, t - 43);
    return {t, boxes:[[10,40],[70,133],[72,17],[133,72]].map(([x, y], k) => ({score:.9, xy:k < 2 ? [x + drove % 9 * 7, y] : [x, y]}))};
  });
  const found = driverStart(frames(80));
  assert.ok(Math.abs(found - 43) <= 1, `found ${found}`);
  assert.equal(driverStart(frames(42)), null);
});

test("a toggle covered at the end follows the last robot at its wall", () => {
  const seen = [.02, .95, .02, .01], covered = [.01, .01, .01, .97], times = Array.from({length:20}, (_, i) => i / 2);
  const rows = times.map(t => t < 4 ? seen : covered), best = row => row.indexOf(Math.max(...row));
  assert.equal(best(fillHidden(rows, times, [{time:5, owner:2}]).at(-1)), 2);
  // Nobody came while it was covered, or it was covered only for a moment: left as it was.
  assert.deepEqual(fillHidden(rows, times, [{time:1, owner:2}]), rows);
  const brief = times.map(t => t > 4 && t < 7 ? covered : seen);
  assert.deepEqual(fillHidden(brief, times, [{time:5, owner:2}]), brief);
});

test("points scored count a robot's own gains, and what it took off the others separately", async () => {
  const {teamReport} = await import("../../site/scoutvision/import/team-report.js");
  const teams = [{team:"1A", alliance:"red"}, {team:"2B", alliance:"blue"}], still = [[40, 100, 1], [40, 100, 1]];
  const plays = [
    {frame:0, actor:"1A", kind:"stack", goals:["left-red"], points:[10, 0], pinDelta:[2, 0, 0], detail:"added"},
    {frame:1, actor:"1A", kind:"toggle", wall:"left", goals:[], points:[20, -10], pinDelta:null, detail:"Blue to Red"},
    {frame:1, actor:"2B", kind:"stack", goals:["left-red"], points:[-5, 0], pinDelta:[-1, 0, 0], detail:"removed"},
  ];
  const report = teamReport({teams, tracks:{"1A":still, "2B":still}, plays, fps:20, autonomousEnd:0, driverStart:0, last:1});
  assert.deepEqual([report["1A"].match.scored, report["1A"].match.toggleScored, report["1A"].match.taken], [30, 20, 10]);
  assert.deepEqual([report["2B"].match.scored, report["2B"].match.taken], [0, 5]);
});

test("the heat map is hottest where a robot waited, and leaves out the pause", async () => {
  const {areas, heatGrid, samples, secondsNear, spans} = await import("../../site/scoutvision/replay/heat.js");
  const fps = 20, match = {fps, autonomousEnd:15 * fps, driverStart:40 * fps, finalFrame:200 * fps};
  const spot = f => f <= 15 * fps ? [30, 110, 1] : f < 40 * fps ? [130, 10, 1] : f < 60 * fps ? [72, 72, 1] : [100, 40, f % 2 ? 1 : 0];
  const rows = Array.from({length:200 * fps + 1}, (_, f) => spot(f));
  const points = samples(rows, fps, spans(match)), grid = heatGrid(points, 48), hottest = grid.indexOf(Math.max(...grid));
  assert.ok(Math.abs((hottest % 48 + .5) * 3 - 72) < 4 && Math.abs((Math.floor(hottest / 48) + .5) * 3 - 72) < 4);
  assert.equal(secondsNear(points, 130, 10), 0);
  assert.ok(Math.abs(secondsNear(points, 30, 110) - 15) < .5);
  const share = areas(points);
  assert.ok(share.red > 35 && share.midfield > 50 && share.blue === 0);
  assert.ok(Math.abs(secondsNear(samples(rows, fps, spans(match, "autonomous")), 72, 72)) < 1e-9);
});

test("a robot that is hidden or missing at the start does not cost the others their report", () => {
  const box = (i, x, y) => ({xy:[x, y], score:.9, look:face(i), blue:i < 2 ? -4 : 4, crowded:false}), boxes = [box(0, 9, 70), box(2, 80, 10), box(3, 134, 66)];
  assert.equal(waitingPlaces([{boxes}]), null);
  assert.deepEqual(waitingPlaces([{boxes}], true), [[9, 70], [68, 129], [80, 10], [134, 66]]);
  assert.equal(waitingPlaces([{boxes:[]}], true), null);
  const live = new LiveTeams();
  for (let t = 0; t < 40; t += .5) live.add(t, boxes, t < 5 ? null : 5);
  const report = live.update(5, []);
  assert.equal(report.teams.length, 4);
  assert.ok(report.tracks["Red 1"].every(row => Math.hypot(row[0] - 9, row[1] - 70) < 1));
  assert.ok(report.tracks["Red 2"].every(row => !row[2]));
});
