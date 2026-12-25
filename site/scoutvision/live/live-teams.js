// Which robot is which while the match is still going, and what each has done so far. The whole
// match up to now is worked out again every few seconds, so an early mix-up can still be put right.
import {creditPlays} from "../import/credit.js?v=reader1";
import {driverStart, identify, tracksFrom, waitingPlaces} from "../import/identify.js?v=reader1";
import {goals} from "../import/scoring.js?v=reader1";
import {toggleVisits} from "../import/match-scoring.js?v=reader1";
import {teamReport} from "../import/team-report.js?v=reader1";

const FPS = 20, AUTO = 15;

/** A toggle turning past one colour to the next is one change, not two. */
export function joinTurns(events) {
  const kept = [];
  for (const event of events) {
    const at = event.kind === "toggle" ? kept.findLastIndex(item => item.wall === event.wall) : -1, before = kept[at];
    if (!before || event.time - before.time > 1.6) { kept.push(event); continue; }
    const from = before.detail.split(" to ")[0], to = event.detail.split(" to ")[1];
    kept.splice(at, 1);
    if (from !== to) kept.push({...event, points:event.points.map((value, i) => value + before.points[i]), detail:`${from} to ${to}`});
  }
  return kept;
}

export class LiveTeams {
  constructor(names = []) { this.names = names; this.frames = []; this.starts = null; this.report = null; }
  /** boxes: [{xy, score, look, blue, crowded}] seen at this time. */
  add(time, boxes, started) {
    this.frames.push({t:time, boxes});
    if (started === null) {
      const recent = this.frames.filter(frame => frame.t > time - 3);
      const places = recent.length >= 4 ? waitingPlaces(recent) : null;
      if (places) this.starts = places;
      // Before the match only the last seconds matter.
      while (this.frames[0].t < time - 6) this.frames.shift();
    }
  }
  teams() {
    return ["red","red","blue","blue"].map((alliance, i) => ({team:this.names[i] || `${alliance === "red" ? "Red" : "Blue"} ${i % 2 + 1}`, alliance}));
  }
  /** What each team did so far, in the form the replay's team cards use; null while unknown. */
  update(started, events) {
    if (started === null) return null;
    // A robot that is hidden or missing at the start must not cost the other three their report.
    this.starts ??= waitingPlaces(this.frames.filter(frame => frame.t > started - 3 && frame.t < started + .5), true);
    if (!this.starts) return null;
    const from = started - 1;
    // Driver control ends 1:45 after it starts; what the robots do after that is not play.
    this.resumed ??= driverStart(this.frames.filter(frame => frame.t >= started).map(frame => ({t:frame.t - started, boxes:frame.boxes})));
    const over = started + (this.resumed ?? 95) + 107, frames = this.frames.filter(frame => frame.t >= from && frame.t <= over);
    if (frames.length < 8) return null;
    const teams = this.teams();
    frames.forEach(frame => { frame.frame = Math.max(0, Math.round((frame.t - from) * FPS)); });
    const last = frames.at(-1).frame, picks = identify(frames, this.starts, teams.map(entry => entry.alliance), 2);
    const rows = tracksFrom(frames, picks, 4, last), tracks = Object.fromEntries(teams.map((entry, i) => [entry.team, rows[i]]));
    const plays = joinTurns(events).map(event => {
      const frame = Math.min(last, Math.max(0, Math.round((event.time - from) * FPS)));
      return {frame, actionFrame:frame, seenBefore:Math.max(0, frame - 1.5 * FPS), kind:event.kind, goals:event.goal ? [event.goal] : [], wall:event.wall || null,
        pinDelta:event.delta || null, points:event.points, detail:event.detail.replaceAll("Nobody", "Neutral")};
    });
    // Which alliance was last at each wall, for toggles the camera can not see.
    this.turned = toggleVisits(teams, tracks, FPS).map(visits => visits.map(({at, owner}) => ({owner, time:from + at / FPS})));
    creditPlays(plays, teams, tracks, FPS);
    const end = Math.round((AUTO + 1) * FPS), shared = {teams, tracks, plays, fps:FPS, autonomousEnd:Math.min(last, end), driverStart:Math.min(last, this.resumed ? Math.round((this.resumed + 1) * FPS) : end)};
    return this.report = {...shared, goals, finalFrame:last, teamReport:teamReport({...shared, last})};
  }
}
