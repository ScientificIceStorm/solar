// Where a robot spent its time. Positions are floor inches (0-144), one row [x, y, seen] per frame.

export const PARTS = {all:"Whole match", autonomous:"Autonomous", driver:"Driver control"};

/** The stretches of play to count. The pause between autonomous and driver control is left out. */
export function spans({fps, autonomousEnd, driverStart, finalFrame}, part = "all") {
  const auto = [0, autonomousEnd], driver = [driverStart, Math.min(finalFrame, Math.round(driverStart + 105 * fps))];
  return part === "autonomous" ? [auto] : part === "driver" ? [driver] : [auto, driver];
}

/** Seen positions about five times a second: [{x, y, seconds}]. */
export function samples(rows, fps, stretches) {
  const step = Math.max(1, Math.round(fps / 5)), found = [];
  for (const [from, to] of stretches) for (let f = from; f <= to; f += step) {
    const p = rows?.[f];
    if (p?.[2] && p[0] >= -6 && p[0] <= 150 && p[1] >= -6 && p[1] <= 150) found.push({x:p[0], y:p[1], seconds:step / fps});
  }
  return found;
}

/** Time spent around each cell, smoothed over about half a robot. */
export function heatGrid(points, cells = 48, spread = 6) {
  const grid = new Float32Array(cells * cells), size = 144 / cells, reach = Math.ceil(2.5 * spread / size);
  for (const {x, y, seconds} of points) {
    const cx = Math.floor(x / size), cy = Math.floor(y / size);
    for (let j = Math.max(0, cy - reach); j <= Math.min(cells - 1, cy + reach); j++)
      for (let i = Math.max(0, cx - reach); i <= Math.min(cells - 1, cx + reach); i++) {
        const far = ((i + .5) * size - x) ** 2 + ((j + .5) * size - y) ** 2;
        grid[j * cells + i] += seconds * Math.exp(-far / (2 * spread * spread));
      }
  }
  return grid;
}

export const secondsNear = (points, x, y, reach = 12) =>
  points.reduce((sum, p) => sum + (Math.hypot(p.x - x, p.y - y) <= reach ? p.seconds : 0), 0);

/** Share of the seen time on each part of the floor, in whole percent. */
export function areas(points) {
  const time = {red:0, midfield:0, blue:0};
  for (const {x, y, seconds} of points) time[Math.abs(x - 72) + Math.abs(y - 72) < 24 ? "midfield" : y > x ? "red" : "blue"] += seconds;
  const all = time.red + time.midfield + time.blue;
  return all ? {red:Math.round(100 * time.red / all), midfield:Math.round(100 * time.midfield / all), blue:Math.round(100 * time.blue / all)} : null;
}
