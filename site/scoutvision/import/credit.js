// Who made each change, and what every team did with the match. A change is credited to the
// robot that worked at that goal or toggle around the moment it changed; two robots there at
// once leave it open unless only one of them had a reason to make it.
import {goals, wallPoints} from "./scoring.js?v=reader1";

const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const reach = {goal:15, toggle:19, before:2.5, after:.6, against:2.2, sure:1.8, least:.12, doubt:42};

/** Which alliance (0 red, 1 blue) would make a change: 1 likely this one, 0 either, -1 likely the other. */
export function suits(play, side) {
  if (play.kind === "toggle") {
    const to = play.detail.split(" to ").at(-1);
    return to === "Neutral" ? 0 : to === (side ? "Blue" : "Red") ? 1 : -1;
  }
  // Robots may not touch the other alliance's goals (rule SG9), so what happens there is their own.
  const goal = play.goals?.[0] || "";
  if (goal.endsWith("-red")) return side ? -1 : 1;
  if (goal.endsWith("-blue")) return side ? 1 : -1;
  // Yellow alone says nothing: its points follow a toggle that may be about to turn.
  return Math.sign((play.pinDelta?.[side] || 0) - (play.pinDelta?.[1 - side] || 0));
}

/** Fills actor, actorEvidence and actionFrame of each play. tracks[team][frame] = [x, y, seen]. */
export function creditPlays(plays, teams, tracks, fps) {
  const step = Math.max(1, Math.round(fps / 10));
  for (const play of plays) {
    const point = play.kind === "toggle" ? wallPoints[play.wall] : goals.find(goal => goal.id === play.goals[0])?.point;
    if (!point) continue;
    const size = play.kind === "toggle" ? reach.toggle : reach.goal;
    const hidden = play.seenBefore ?? play.frame;
    const from = Math.max(0, Math.min(play.frame - reach.before * fps, Math.max(hidden, play.frame - 10 * fps))), to = play.frame + reach.after * fps;
    const ranked = teams.map(entry => {
      let time = 0, best = Infinity, at = null;
      for (let f = Math.round(from); f <= to; f += step) {
        const p = tracks[entry.team]?.[f];
        if (!p?.[2]) continue;
        const d = gap(point, p);
        // Being there while the goal was out of view counts fully; earlier visits fade.
        const early = Math.max(0, Math.min(hidden, play.frame - fps / 2) - f) / fps;
        time += Math.exp(-((d / size) ** 4) - early / .8) * step / fps * (p[2] === 1 ? 1 : .7);
        if (d < best) { best = d; at = f; }
      }
      const fit = suits(play, +(entry.alliance === "blue"));
      return {team:entry.team, side:entry.alliance, time, best, at, fit, unseen:best === Infinity, value:Math.log(time + .05) + (fit > 0 ? reach.against : fit < 0 ? -reach.against : 0)};
    });
    const [first, second] = ranked.filter(robot => robot.time >= reach.least).sort((a, b) => b.value - a.value);
    // Helping the other alliance is rare: with an opponent close by or out of sight, it was more likely them.
    const doubtful = first?.fit < 0 && ranked.some(robot => robot.side !== first.side && (robot.unseen || robot.best < reach.doubt));
    const clear = first && !doubtful && (!second || first.value - second.value >= Math.log(reach.sure));
    play.actor = clear ? first.team : null;
    play.actorEvidence = clear ? "track" : null;
    if (clear) play.actionFrame = first.at;
    play.window = [Math.round(from), play.frame];
  }
}
