// Follows one match while it is being played. Readings come in as they are made; every tower and
// toggle change goes out within a couple of seconds, with the running points.
import {agreedBonus} from "../import/bonus.js?v=1";
import {goals, score, wallPoints} from "../import/scoring.js?v=reader1";
import {fillHidden} from "../import/match-scoring.js?v=reader1";
import {followGoal, followToggle, pinsOf} from "../import/towers.js?v=reader1";

const walls = Object.keys(wallPoints), owners = ["Nobody","Red","Blue"], colors = ["red","blue","yellow"];
const opening = goal => goal.id === "midfield" || goal.id.endsWith("neutral") ? "Y" : "";
const WINDOW = 14, SETTLE = 1.5, AUTO = 15, FRESH = 4;
const countOf = tower => { const pins = pinsOf(tower); return colors.map((_, c) => pins.filter(color => color === c).length); };

export class LiveMatch {
  constructor() { this.reset(); }
  reset() {
    this.frames = []; this.events = []; this.started = null; this.autonomous = null; this.freshSince = null; this.first = null; this.late = false; this.labels = [];
    this.towers = goals.map(opening); this.owner = walls.map(() => 0);      // where the window begins
    this.now = {towers:[...this.towers], owner:[...this.owner]};
  }
  start(time) { this.started ??= time; }
  points(state = this.now) {
    return score(state.towers.map(pinsOf), Object.fromEntries(walls.map((wall, i) => [wall, state.owner[i]])));
  }
  /** Points with the autonomous bonus once it is settled. */
  total() {
    const [red, blue] = this.points(), bonus = this.autonomous?.bonus || [0,0];
    return [red + bonus[0], blue + bonus[1]];
  }
  /** reading: {goals:[chances x9], walls:[chances x4]} or null when the field is out of view. */
  add(time, reading) {
    if (!reading?.goals) return [];
    this.frames.push({time, ...reading});
    this.first ??= time;
    const times = this.frames.map(frame => frame.time);
    const paths = goals.map((_, g) => followGoal(this.frames.map(frame => frame.goals[g]), times, this.towers[g]).towers);
    const flips = walls.map((_, w) => followToggle(fillHidden(this.frames.map(frame => frame.walls[w]), times, this.turned?.[w]), 6, this.owner[w]));
    // Only call a change once it has held for a moment; a passing arm should not count.
    const settled = times.findLastIndex(at => at <= time - SETTLE), fresh = [];
    if (settled >= 0) {
      const next = {towers:paths.map(path => path[settled]), owner:flips.map(path => path[settled])};
      // When the settled value last took over.
      const since = (path, value) => { let i = settled; while (i > 0 && path[i - 1] === value) i--; return times[i]; };
      const notBefore = (id, at) => Math.max(at, this.events.findLast(change => (change.goal || change.wall) === id)?.time ?? at);
      const holds = (path, value) => path.slice(settled).every(item => item === value);
      goals.forEach((goal, g) => {
        const before = this.now.towers[g], after = next.towers[g];
        if (before === after || !holds(paths[g], after)) return;
        const was = this.points(), at = since(paths[g], after);
        this.now.towers[g] = after;
        const delta = countOf(after).map((n, c) => n - countOf(before)[c]);
        fresh.push({time:notBefore(goal.id, at), kind:"stack", goal:goal.id, delta, points:this.points().map((n, i) => n - was[i]),
          detail:delta.flatMap((n, c) => n ? [`${n > 0 ? "+" : ""}${n} ${colors[c]}`] : []).join(", ") || "pieces moved"});
      });
      walls.forEach((wall, w) => {
        const before = this.now.owner[w], after = next.owner[w];
        if (before === after || !holds(flips[w], after)) return;
        const was = this.points(), at = since(flips[w], after);
        this.now.owner[w] = after;
        fresh.push({time:notBefore(wall, at), kind:"toggle", wall, points:this.points().map((n, i) => n - was[i]), detail:`${owners[before]} to ${owners[after]}`});
      });
    }
    fresh.sort((a, b) => a.time - b.time);
    if (fresh.length) this.start(fresh[0].time);
    this.events.push(...fresh);
    // Pieces all over the field at once means play was already under way, so the bonus is unknown.
    if (time - this.first < 6 && new Set(this.events.filter(change => change.kind === "stack").map(change => change.goal)).size >= 4) this.late = true;
    if (this.started !== null && !this.late && !this.autonomous && time >= this.started + AUTO + 3) {
      const [red, blue] = this.points();
      this.autonomous = {score:[red, blue], bonus:red === blue ? [6,6] : red > blue ? [12,0] : [0,12]};
    }
    // The scoreboard's own label, once it shows, beats the pins, also after joining late.
    if (this.started !== null) this.labels.push(reading.bonus || null);
    const shown = agreedBonus(this.labels.slice(-40));
    if (shown) { this.autonomous = {score:this.autonomous?.score || null, bonus:shown, shown:true}; this.late = false; }
    // Forget old frames, keeping what each goal held where the window now begins.
    while (this.frames.length > 2 && this.frames[0].time < time - WINDOW) {
      this.frames.shift();
      paths.forEach((path, g) => { path.shift(); this.towers[g] = path[0]; });
      flips.forEach((path, w) => { path.shift(); this.owner[w] = path[0]; });
    }
    return fresh;
  }
  /** True once the field has been reset for the next match. */
  isReset(time) {
    const clean = goals.every((goal, g) => this.now.towers[g] === opening(goal)) && this.now.owner.every(owner => owner === 0);
    if (!clean || this.started === null || time - this.started < 60) { this.freshSince = null; return false; }
    this.freshSince ??= time;
    return time - this.freshSince >= FRESH;
  }
}
