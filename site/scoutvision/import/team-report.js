// What each team did in a match, in plain numbers: points, toggles, autonomous, defending, driving.
import {suits} from "./credit.js?v=reader1";

const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const defending = {touch:25, atLeast:1, closing:4};

/**
 * Stretches where a robot kept up against an opponent: [{from, to, by, on}] in frames. The one that
 * drove at the other is the defender; when neither clearly did, the stretch counts for nobody.
 */
export function defenceSpells(teams, tracks, fps, from, last) {
  const spells = [], step = Math.max(1, Math.round(fps / 5));
  for (const a of teams) for (const b of teams) {
    if (a.alliance !== "red" || b.alliance !== "blue") continue;
    let start = null, away = 0;
    const close = to => {
      if (start !== null && (to - start) / fps >= defending.atLeast) {
        // How far each one moved towards where the other was, in the lead-up and while together.
        const push = (me, other) => {
          let sum = 0;
          for (let f = Math.max(from, start - 2 * fps); f + step <= Math.min(to, start + 2 * fps); f += step) {
            const p = tracks[me.team][f], q = tracks[me.team][f + step], o = tracks[other.team][f];
            if (p?.[2] && q?.[2] && o?.[2]) sum += gap(p, o) - gap(q, o);
          }
          return sum;
        };
        const red = push(a, b), blue = push(b, a);
        if (Math.abs(red - blue) >= defending.closing) spells.push({from:start, to, by:(red > blue ? a : b).team, on:(red > blue ? b : a).team});
      }
      start = null; away = 0;
    };
    for (let f = from; f <= last; f += step) {
      const p = tracks[a.team]?.[f], q = tracks[b.team]?.[f];
      // Parking beside each other in the Midfield for the finish is not defending.
      const parking = f > last - 15 * fps && [p, q].every(at => at && Math.abs(at[0] - 72) + Math.abs(at[1] - 72) < 40);
      const together = p?.[2] && q?.[2] && !parking && gap(p, q) < defending.touch;
      if (together) { start ??= f; away = 0; }
      else if (start !== null && ++away * step >= fps * .6) close(f - away * step);
    }
    if (start !== null) close(last);
  }
  return spells.sort((x, y) => x.from - y.from);
}

function drive(rows, fps, from, to) {
  const step = Math.max(1, Math.round(fps / 4)), limit = 105 * step / fps;
  let inches = 0, seen = 0, total = 0;
  for (let f = from; f + step <= to; f += step) {
    total++;
    const p = rows[f], q = rows[f + step];
    if (!p?.[2] || !q?.[2]) continue;
    seen++;
    const moved = gap(p, q);
    if (moved > .85 && moved <= limit) inches += moved;
  }
  return {feet:Math.round(inches / 12), seen:total ? Math.round(100 * seen / total) : 0};
}

export function teamReport({teams, tracks, plays, fps, autonomousEnd, driverStart, last}) {
  // Driver control lasts 1:45; recordings often run on after it.
  const spells = defenceSpells(teams, tracks, fps, driverStart, Math.min(last, driverStart + 105 * fps));
  return Object.fromEntries(teams.map(entry => {
    const side = +(entry.alliance === "blue"), mine = plays.filter(play => play.actor === entry.team);
    const part = list => ({
      // Points gained for the alliance plus points taken off the opponents.
      points:list.reduce((sum, play) => sum + play.points[side] - play.points[1 - side], 0),
      // The two halves of that: put up for this side, and taken off the other. Won points stay counted if they are lost later.
      scored:list.reduce((sum, play) => sum + Math.max(0, play.points[side]), 0),
      taken:list.reduce((sum, play) => sum + Math.max(0, -play.points[1 - side]), 0),
      toggleScored:list.reduce((sum, play) => sum + (play.kind === "toggle" ? Math.max(0, play.points[side]) : 0), 0),
      pieces:list.reduce((sum, play) => sum + (play.pinDelta || []).reduce((n, value) => n + Math.max(0, value), 0), 0),
      removed:list.reduce((sum, play) => sum + (play.pinDelta && suits(play, side) >= 0 ? Math.max(0, -(play.pinDelta[1 - side] || 0)) : 0), 0),
      toggles:list.filter(play => play.kind === "toggle" && suits(play, side) > 0).length,
      toggleStops:list.filter(play => play.kind === "toggle" && play.detail.startsWith(side ? "Red to" : "Blue to")).length,
    });
    const by = spells.filter(spell => spell.by === entry.team), on = spells.filter(spell => spell.on === entry.team);
    const seconds = list => +list.reduce((sum, spell) => sum + (spell.to - spell.from) / fps, 0).toFixed(1);
    const early = mine.filter(play => play.frame <= autonomousEnd + fps), late = mine.filter(play => play.frame > autonomousEnd + fps);
    return [entry.team, {
      match:{...part(mine), ...drive(tracks[entry.team], fps, 0, last)},
      autonomous:{...part(early), ...drive(tracks[entry.team], fps, 0, autonomousEnd),
        steps:early.map(play => ({at:+((play.actionFrame ?? play.frame) / fps).toFixed(1), what:play.kind === "toggle" ? `${play.wall} toggle` : play.goals[0], detail:play.detail}))},
      driver:part(late), defence:{seconds:seconds(by), times:by.length, spells:by.map(({from, to, on:whom}) => ({from, to, on:whom}))}, defended:{seconds:seconds(on), times:on.length},
    }];
  }));
}
