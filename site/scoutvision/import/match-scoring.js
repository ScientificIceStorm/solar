// Turns the match reader's frames into the replay's timeline: every tower and toggle change with
// its time, the running score, and who was there.
import {agreedBonus} from "./bonus.js?v=1";
import {creditPlays} from "./credit.js?v=reader1";
import {teamReport} from "./team-report.js?v=reader1";
import {finishReplay, goals, score, settleWindows, wallPoints} from "./scoring.js?v=reader1";
import {followGoal, followToggle, pinsOf} from "./towers.js?v=reader1";

const walls = Object.keys(wallPoints), colors = ["Red","Blue","Yellow"], owners = ["Neutral","Red","Blue"];
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const titled = value => value[0].toUpperCase() + value.slice(1);
const opening = goal => goal.id === "midfield" || goal.id.endsWith("neutral") ? "Y" : "";
const countOf = pins => colors.map((_, c) => pins.filter(color => color === c).length);

// A person's "Check the scoring" answer is a count per colour; it outweighs the camera for that moment.
const matches = (tower, counts) => countOf(pinsOf(tower)).every((n, c) => n === counts[c]);

/**
 * Out of the camera's sight for long, a toggle most likely shows the alliance that was last up
 * against it. rows: [yellow, red, blue, hidden] at each time; turns: [{time, owner}] in order.
 */
export function fillHidden(rows, times, turns) {
  if (!turns?.length) return rows;
  return rows.map((row, i) => {
    if (row[3] < .5) return row;
    let from = i, to = i;
    while (from > 0 && rows[from - 1][3] >= .5) from--;
    while (to < rows.length - 1 && rows[to + 1][3] >= .5) to++;
    const turn = turns.findLast(item => item.time <= times[i]), least = to === rows.length - 1 ? 3 : 10;     // still covered at the end: nothing will show it later
    if (times[to] - times[from] < least || !turn || turn.time < times[from]) return row;
    return [0, 1, 2].map(owner => owner === turn.owner ? .7 : .15).concat(0);
  });
}

/** frames: [{frame, time, goals:[chances x9]|null, walls:[chances x4]|null}] in time order. */
export function readTimeline(frames, anchors = [], turned = null) {
  const usable = frames.filter(item => item.goals);
  if (!usable.length) return null;
  const chances = w => fillHidden(usable.map(item => item.walls[w]), usable.map(item => item.time), turned?.[w].map(turn => ({owner:turn.owner, time:usable.findLast(item => item.frame <= turn.at)?.time ?? 0})));
  const times = usable.map(item => item.time);
  const nearest = frame => usable.reduce((best, item, i) => Math.abs(item.frame - frame) < Math.abs(usable[best].frame - frame) ? i : best, 0);
  const towers = goals.map((goal, g) => {
    const result = followGoal(usable.map(item => item.goals[g]), times, opening(goal));
    for (const anchor of anchors) {
      const counts = anchor.goals?.[goal.id];
      if (!Array.isArray(counts)) continue;
      // Hold the checked answer until the reading next changes.
      let i = nearest(anchor.frame); const read = result.towers[i];
      if (matches(read, counts)) continue;
      const pins = counts.flatMap((n, c) => new Array(n).fill("RBY"[c])), fixed = pins.join("D");
      for (; i < usable.length && result.towers[i] === read; i++) result.towers[i] = fixed;
    }
    return result;
  });
  const toggles = walls.map((wall, w) => {
    const path = followToggle(chances(w));
    for (const anchor of anchors) {
      const owner = anchor.toggles?.[wall];
      if (!Number.isInteger(owner)) continue;
      let i = nearest(anchor.frame); const read = path[i];
      for (; i < usable.length && path[i] === read; i++) path[i] = owner;
    }
    return {owner:path, seen:usable.map(item => item.walls[w][3] < .5)};
  });
  return {usable, towers, toggles};
}

/** A toggle turning from yellow to blue shows red on the way; what it only shows in passing is not a change. */
export function skipPassing(path, times, least = 1.5) {
  for (let i = 1; i < path.length; i++) {
    if (path[i] === path[i - 1]) continue;
    let end = i;
    while (end < path.length && path[end] === path[i]) end++;
    if (end < path.length && times[end] - times[i] < least) { path.fill(path[end], i, end); i--; }
  }
  return path;
}

/**
 * Nothing changes on a goal no robot is near. If the reading of a tower did, one of the two
 * readings is wrong: the one read for less time gives way. Needs every robot in view to say so.
 */
export function onlyWithRobots(path, seen, frames, point, tracks, fps, far = 27) {
  const robots = Object.values(tracks), step = Math.max(1, Math.round(fps / 4));
  const alone = (from, to) => {
    for (let f = Math.max(0, from); f <= to; f += step) for (const robot of robots) {
      const p = robot[Math.min(f, robot.length - 1)];
      if (!p?.[2] || gap(point, p) < far) return false;
    }
    return true;
  };
  let changed = true;
  for (let round = 0; changed && round < 20; round++) {
    changed = false;
    for (let i = 1; i < path.length && !changed; i++) {
      if (path[i] === path[i - 1]) continue;
      let last = i - 1;
      while (last > 0 && !seen[last]) last--;
      if (!alone(frames[last] - fps, frames[i] + fps / 2)) continue;
      let start = i - 1, end = i;
      while (start > 0 && path[start - 1] === path[i - 1]) start--;
      while (end < path.length && path[end] === path[i]) end++;
      const time = (a, b) => seen.slice(a, b).filter(Boolean).length;
      if (start === 0 || time(start, i) >= time(i, end)) path.fill(path[i - 1], i, end);
      else path.fill(path[i], start, i);
      changed = true;
    }
  }
  return path;
}

/**
 * The whole score as the referees count it: pins and toggles, the autonomous bonus, robots in the
 * Midfield at the end (8 each) and the Midfield goal's yellow pins, which go to the alliance with more robots there.
 */
export function estimateScore({states, teams, tracks, fps, autonomousEnd, driverStart, last, shown = null}) {
  const end = Math.min(last, driverStart + 105 * fps), settle = 3 * fps;
  const at = frame => (states.findLast(state => state[0] <= frame) || states[0])[1];
  const parked = [0, 0];
  for (const entry of teams) {
    const rows = tracks[entry.team] || [], near = [];
    for (let f = Math.max(0, end - fps); f <= Math.min(last, end + settle); f++) if (rows[f]?.[2]) near.push(rows[f]);
    // Out of sight at the buzzer: the last place it was seen in the closing seconds.
    if (!near.length) { const f = rows.findLastIndex(row => row[2]); if (f >= end - 10 * fps) near.push(rows[f]); }
    if (!near.length) continue;
    const middle = axis => near.map(row => row[axis]).sort((a, b) => a - b)[near.length >> 1];
    if (Math.abs(middle(0) - 72) + Math.abs(middle(1) - 72) < 38) parked[+(entry.alliance === "blue")]++;
  }
  const early = at(Math.min(last, autonomousEnd + settle)), bonus = shown || (early[0] > early[1] ? [12, 0] : early[0] < early[1] ? [0, 12] : [6, 6]);
  const pins = [...at(last)], yellow = states.at(-1)[2][goals.findIndex(goal => goal.id === "midfield")][2] * 10;
  const midfield = parked.map((count, i) => count * 8 + (count > parked[1 - i] ? yellow : 0));
  return {pins, bonus, bonusShown:Boolean(shown), parked, midfield, total:pins.map((value, i) => value + bonus[i] + midfield[i])};
}

/** When a robot left each wall's toggle, and for which alliance (1 red, 2 blue): [[{at, owner}] x4]. */
export function toggleVisits(teams, tracks, fps, {reach = 19, half = 15, least = .1} = {}) {
  return walls.map(wall => {
    const visits = [], [wx, wy] = wallPoints[wall], flat = wy <= 0 || wy >= 144;
    for (const entry of teams) {
      const rows = tracks[entry.team] || []; let from = null, left = 0;
      for (let f = 0; f <= rows.length; f++) {
        const p = rows[f], there = p?.[2] && Math.abs(flat ? p[1] - wy : p[0] - wx) < reach && Math.abs(flat ? p[0] - 72 : p[1] - 72) < half;
        if (there) { from ??= f; left = 0; }
        else if (from !== null && (++left > .4 * fps || f === rows.length)) {
          const at = f - left + 1;
          if (at - from >= least * fps) visits.push({at, owner:entry.alliance === "red" ? 1 : 2});
          from = null; left = 0;
        }
      }
    }
    return visits.sort((a, b) => a.at - b.at);
  });
}

export function buildMatchScoring(teams, fps, anchors = []) {
  const frames = [];
  return {
    add(frame, reading) { frames.push({frame, time:frame / fps, goals:reading?.goals || null, walls:reading?.walls || null, bonus:reading?.bonus || null}); },
    finish(meta, tracks, fps, last, backend) {
      const timeline = readTimeline(frames, anchors, toggleVisits(teams, tracks, fps));
      if (!timeline) throw new Error("The playing field was not in view, so nothing could be scored.");
      const {usable, towers, toggles} = timeline;
      const frameOf = usable.map(item => item.frame), times = usable.map(item => item.time);
      towers.forEach((tower, g) => onlyWithRobots(tower.towers, tower.seen, frameOf, goals[g].point, tracks, fps));
      toggles.forEach((toggle, w) => { skipPassing(toggle.owner, times); onlyWithRobots(toggle.owner, toggle.seen, frameOf, wallPoints[walls[w]], tracks, fps, 32); });
      const plays = [], states = [], calls = goals.map(() => 0);
      const stacks = goals.map(goal => pinsOf(opening(goal))), ownership = Object.fromEntries(walls.map(wall => [wall, 0]));
      const seen = goals.map(() => null), wallSeen = walls.map(() => null);
      const note = (frame, before, point, details) => {
        const points = score(stacks, ownership).map((value, i) => value - before[i]);
        const near = teams.map(entry => ({team:entry.team, gap:tracks[entry.team]?.[frame]?.[2] === 1 ? gap(point, tracks[entry.team][frame]) : Infinity})).sort((a, b) => a.gap - b.gap);
        const actor = near[0].gap < 18 && near[1].gap - near[0].gap > 8 ? near[0].team : null;
        plays.push({frame, actionFrame:frame, window:[Math.max(0, frame - fps), frame], actor, actorEvidence:actor ? "track" : null, points, ...details});
      };
      let at = 0;
      for (const {frame} of frames) {
        if (usable[at]?.frame === frame) {
          goals.forEach((goal, g) => {
            const next = pinsOf(towers[g].towers[at]), previous = stacks[g], lastSeen = seen[g];
            if (towers[g].seen[at]) { seen[g] = frame; calls[g]++; }
            if (frame === 0 || next.join() === previous.join()) return;
            const before = score(stacks, ownership), was = countOf(previous), delta = countOf(next).map((n, c) => n - was[c]);
            stacks[g] = next;
            note(frame, before, goal.point, {title:`Goal ${g + 1} ${delta.every(value => value <= 0) ? "descore" : "stack change"}`, kind:"stack",
              goals:[goal.id], wall:null, pinDelta:delta, seenBefore:lastSeen, before:[...previous], after:[...next],
              detail:delta.flatMap((value, c) => value ? [`${value > 0 ? "+" : ""}${value} ${colors[c].toLowerCase()}`] : []).join(" · ") || "Pins reordered"});
          });
          walls.forEach((wall, w) => {
            const next = toggles[w].owner[at], previous = ownership[wall], lastSeen = wallSeen[w];
            if (toggles[w].seen[at]) wallSeen[w] = frame;
            if (frame === 0 || next === previous) return;
            const before = score(stacks, ownership);
            ownership[wall] = next;
            note(frame, before, wallPoints[wall], {title:`${titled(wall)} toggle changes`, kind:"toggle", wall,
              goals:goals.filter(goal => goal.id.startsWith(wall + "-")).map(goal => goal.id), pinDelta:null, seenBefore:lastSeen,
              detail:`${owners[previous]} to ${owners[next]}`});
          });
          at++;
        }
        const old = value => frame > 0 && (value === null || frame - value > fps * 2);
        states.push([frame, score(stacks, ownership), goals.map((_, g) => [...countOf(stacks[g]), +old(seen[g]), [...stacks[g]], +(seen[g] === null)]),
          walls.map((wall, w) => [ownership[wall], +old(wallSeen[w])]),
          [seen.filter(value => value !== null && frame - value <= fps * 2).length, seen.filter(value => value !== null && frame - value > fps * 2).length,
            wallSeen.filter(value => value !== null).length]]);
      }
      settleWindows(plays, states, teams, tracks, fps);
      creditPlays(plays, teams, tracks, fps);
      const replay = finishReplay({meta, tracks, fps, last, backend, teams, plays, states, checks:Math.round(frames.length / 2), usableChecks:Math.round(usable.length / 2),
        calls:calls.map(count => Math.round(count / 2)), reference:"Match reader", version:4});
      replay.towers = goals.map((_, g) => towers[g].towers.at(-1));
      replay.teamReport = teamReport({teams, tracks, plays, fps, autonomousEnd:replay.autonomousEnd, driverStart:replay.driverStart, last});
      // The scoreboard's own label beats working the bonus out from the pins.
      const shown = agreedBonus(frames.filter(item => item.frame > replay.driverStart).map(item => item.bonus));
      replay.estimate = estimateScore({states, teams, tracks, fps, autonomousEnd:replay.autonomousEnd, driverStart:replay.driverStart, last, shown});
      return replay;
    },
  };
}
