import {teamReport} from "../import/team-report.js?v=reader1";
import {PARTS, areas, heatGrid, samples, secondsNear, spans} from "./heat.js?v=1";

// "What each team did": one card per robot with its points, toggles, autonomous, defending and driving.
const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
};
const names = {"far-neutral":"far neutral goal", "far-blue":"far blue goal", "left-neutral":"left neutral goal", "left-red":"left red goal", midfield:"Midfield goal",
  "right-blue":"right blue goal", "right-neutral":"right neutral goal", "near-red":"near red goal", "near-neutral":"near neutral goal"};
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

// One choice for every map on the page, so the robots stay comparable.
const view = {kind:"heat", part:"all"};
const SIZE = 300, EDGE = 8, SCALE = (SIZE - 2 * EDGE) / 144, at = value => EDGE + value * SCALE;
const tints = {red:[[122,36,40],[255,119,117],[255,236,232]], blue:[[22,70,112],[105,192,249],[232,247,255]]};

function heat(pen, points, alliance) {
  const cells = 48, grid = heatGrid(points, cells), top = Math.max(...grid);
  if (!top) return;
  const small = el("canvas"); small.width = small.height = cells;
  const ink = small.getContext("2d"), image = ink.createImageData(cells, cells), [low, mid, high] = tints[alliance];
  grid.forEach((value, i) => {
    // The square root keeps short visits visible beside a long stop.
    const t = Math.sqrt(value / top), [a, b, u] = t < .6 ? [low, mid, t / .6] : [mid, high, (t - .6) / .4];
    for (let c = 0; c < 3; c++) image.data[4 * i + c] = a[c] + (b[c] - a[c]) * u;
    image.data[4 * i + 3] = 255 * Math.min(1, t * 1.7) * (t > .06);
  });
  ink.putImageData(image, 0, 0);
  pen.imageSmoothingEnabled = true; pen.imageSmoothingQuality = "high";
  pen.drawImage(small, EDGE, EDGE, SIZE - 2 * EDGE, SIZE - 2 * EDGE);
}

function paths(pen, data, rows, color) {
  const step = Math.max(1, Math.round(data.fps / 5));
  const path = ([from, to], style, width) => {
    pen.strokeStyle = style; pen.lineWidth = width; pen.lineJoin = pen.lineCap = "round"; pen.beginPath();
    let before = null;
    for (let f = from; f <= to; f += step) {
      const p = rows[f];
      if (!p?.[2]) { before = null; continue; }
      if (before && Math.hypot(p[0] - before[0], p[1] - before[1]) < 30) pen.lineTo(at(p[0]), at(p[1])); else pen.moveTo(at(p[0]), at(p[1]));
      before = p;
    }
    pen.stroke();
  };
  if (view.part !== "autonomous") path(spans(data, "driver")[0], `rgba(${color},.42)`, 2);
  if (view.part !== "driver") path(spans(data, "autonomous")[0], `rgb(${color})`, 4);
}

/** Floor plan with a heat map of where the robot was, or its path. Pointing at it tells the time spent there. */
function map(data, team, alliance) {
  const figure = el("figure", null, "team-map"), canvas = el("canvas"), note = el("figcaption"), rows = data.tracks[team] || [];
  canvas.width = canvas.height = SIZE; canvas.setAttribute("role", "img");
  let points = [];
  const caption = () => { note.textContent = view.kind === "heat" ? "Brighter means more time there" : view.part === "all" ? "Thick line is autonomous" : `${PARTS[view.part]} path`; };
  figure.redraw = () => {
    const pen = canvas.getContext("2d");
    points = samples(rows, data.fps, spans(data, view.part));
    canvas.setAttribute("aria-label", `${view.kind === "heat" ? "Heat map of where" : "Path"} ${team} ${view.kind === "heat" ? "was" : "drove"}, ${PARTS[view.part].toLowerCase()}.`);
    pen.fillStyle = "#121c29"; pen.fillRect(0, 0, SIZE, SIZE);
    if (view.kind === "heat") heat(pen, points, alliance);
    pen.strokeStyle = "rgba(224,239,247,.3)"; pen.lineWidth = 1.5;
    for (const line of [[[0,0],[60,60]], [[144,0],[84,60]], [[144,144],[84,84]], [[0,144],[60,84]], [[72,48],[96,72],[72,96],[48,72],[72,48]]]) {
      pen.beginPath(); line.forEach(([x, y], i) => i ? pen.lineTo(at(x), at(y)) : pen.moveTo(at(x), at(y))); pen.stroke();
    }
    if (view.kind === "path") paths(pen, data, rows, alliance === "red" ? "255,119,117" : "105,192,249");
    for (const goal of data.goals) {
      pen.beginPath(); pen.arc(at(goal.point[0]), at(goal.point[1]), 4.5, 0, 2 * Math.PI);
      pen.fillStyle = goal.id.endsWith("-red") ? "#ff7775" : goal.id.endsWith("-blue") ? "#69c0f9" : "#e8edf2"; pen.fill();
      pen.strokeStyle = "#121c29"; pen.lineWidth = 2; pen.stroke();
    }
    caption();
  };
  const point = event => {
    const box = canvas.getBoundingClientRect(), to = value => (value * SIZE - EDGE) / SCALE;
    const seconds = secondsNear(points, to((event.clientX - box.left) / box.width), to((event.clientY - box.top) / box.height));
    note.textContent = `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)}s within a foot of here`;
  };
  canvas.addEventListener("pointermove", point); canvas.addEventListener("pointerdown", point); canvas.addEventListener("pointerleave", caption);
  figure.append(canvas, note); figure.redraw();
  return figure;
}

/** Heat map or path, and which part of the match, for all the maps at once. */
export function mapControls() {
  const row = el("div", null, "map-controls");
  const group = (key, label, choices) => {
    const box = el("div"); box.setAttribute("role", "group"); box.setAttribute("aria-label", label);
    for (const [value, name] of Object.entries(choices)) {
      const button = el("button", name); button.type = "button"; button.setAttribute("aria-pressed", view[key] === value);
      button.onclick = () => {
        view[key] = value;
        for (const other of box.children) other.setAttribute("aria-pressed", other === button);
        document.querySelectorAll(".team-map").forEach(figure => figure.redraw?.());
      };
      box.append(button);
    }
    row.append(box);
  };
  group("kind", "Map type", {heat:"Heat map", path:"Path"}); group("part", "Part of the match", PARTS);
  return row;
}

/** Points each team scored, as bars on one scale. */
export function pointBars(data) {
  const list = el("ul", null, "point-bars"), rows = data.teams.map(entry => ({...entry, scored:data.teamReport[entry.team].match.scored}));
  const top = Math.max(1, ...rows.map(row => row.scored));
  list.setAttribute("aria-label", "Points each team scored");
  for (const row of rows) {
    const item = el("li", null, `side-${row.alliance}`), bar = el("span", null, "bar"), fill = el("i");
    fill.style.width = `${100 * row.scored / top}%`; bar.append(fill); bar.setAttribute("aria-hidden", "true");
    item.append(el("b", row.team), bar, el("span", plural(row.scored, "point")));
    list.append(item);
  }
  return list;
}

export function card(data, entry) {
  const report = data.teamReport[entry.team], {match, autonomous, defence, defended} = report;
  const node = el("article", null, `team-card side-${entry.alliance}`), head = el("h3", entry.team);
  head.append(el("span", entry.alliance === "red" ? "Red" : "Blue"));
  const numbers = el("dl", null, "team-numbers");
  for (const [label, value] of [["Points scored", match.scored], ["Taken off opponents", match.taken], ["Toggles won", match.toggles], ["Defending", `${Math.round(defence.seconds)}s`]]) {
    const item = el("div"); item.append(el("dt", label), el("dd", value)); numbers.append(item);
  }
  const lines = el("ul", null, "team-lines");
  if (match.scored) lines.append(el("li", `${match.scored - match.toggleScored} from pins, ${match.toggleScored} from toggles, ${plural(match.pieces, "pin half").replace("halfs", "halves")} added`));
  if (match.toggleStops) lines.append(el("li", `Took ${plural(match.toggleStops, "toggle")} away from the other alliance`));
  if (match.removed) lines.append(el("li", `Removed ${plural(match.removed, "opponent pin half").replace("halfs", "halves")}`));
  if (defence.times) lines.append(el("li", `Went after ${[...new Set(defence.spells.map(spell => spell.on))].join(" and ")} ${plural(defence.times, "time")}`));
  if (defended.times) lines.append(el("li", `Was defended for ${Math.round(defended.seconds)}s`));
  lines.append(el("li", `Drove ${match.feet} ft`));
  const where = areas(samples(data.tracks[entry.team], data.fps, spans(data)));
  if (where) lines.append(el("li", `Time: ${where.red}% red side, ${where.midfield}% Midfield, ${where.blue}% blue side`));
  if (match.seen < 85) lines.append(el("li", `Seen for ${match.seen}% of the match, so some work may be missing`));
  const auto = el("div", null, "team-auto");
  auto.append(el("h4", `Autonomous: ${plural(autonomous.scored, "point")} scored`));
  // Cups turned over without any pin coming or going is not worth a line.
  const steps = autonomous.steps.filter(step => !/reordered|pieces moved/i.test(step.detail));
  if (steps.length) {
    const list = el("ol");
    for (const step of steps) list.append(el("li", `${step.at.toFixed(0)}s: ${names[step.what] || step.what}, ${step.detail.replaceAll(" · ", ", ")}`));
    auto.append(list);
  } else auto.append(el("p", autonomous.feet > 1 ? `Drove ${autonomous.feet} ft, nothing scored that could be credited` : "Did not move much"));
  node.append(head, numbers, lines, auto, map(data, entry.team, entry.alliance));
  return node;
}

/** Replays saved before team reports existed still hold every change and position, so theirs can be worked out here. */
export function withReport(data) {
  // A replay whose robots do not carry the match's team numbers has nothing to say about those teams.
  if (!data.teams?.length || !data.goals?.length || !data.teams.every(entry => data.tracks?.[entry.team]?.length)) return null;
  if (data.teamReport && data.teams.every(entry => "scored" in (data.teamReport[entry.team]?.match || {}))) return data;
  if ( !data.plays?.every(play => Array.isArray(play.points) && typeof play.detail === "string")) return null;
  const {teams, tracks, fps} = data, plays = data.plays.map(play => ({...play, goals:play.goals || []})), last = data.finalFrame ?? Math.round(data.duration * fps);
  const autonomousEnd = data.autonomousEnd ?? Math.round(16 * fps), driverStart = data.driverStart ?? autonomousEnd;
  return {...data, autonomousEnd, driverStart, finalFrame:last, teamReport:teamReport({teams, tracks, plays, fps, autonomousEnd, driverStart, last})};
}

export function showTeams(given, before) {
  const data = before && withReport(given);
  if (!data) return;
  const open = data.plays.filter(play => !play.actor).length;
  const panel = el("section", null, "panel team-report"), grid = el("div", null, "team-cards");
  panel.setAttribute("aria-labelledby", "team-report-title");
  const title = el("h2", "What each team did"); title.id = "team-report-title";
  grid.append(...data.teams.map(entry => card(data, entry)));
  const {estimate} = data, official = data.finalScore?.some(Boolean) ? data.finalScore : null, shown = official || estimate?.total;
  const final = shown && el("p", `${official ? "Final score" : "Estimated final score"}: Red ${shown[0]}, Blue ${shown[1]}`, "team-final");
  if (final) {
    const line = (name, pair) => `${name} ${pair[0]} to ${pair[1]}`;
    const parts = estimate && [line("pins and toggles", estimate.pins), line("autonomous bonus", estimate.bonus), line("Midfield", estimate.midfield)].join(", ");
    final.append(el("span", official ? "Official score." + (estimate ? ` ScoutVision counted ${estimate.total[0]} to ${estimate.total[1]} from the video: ${parts}.` : "") : parts));
  }
  panel.append(title, ...(final ? [final] : []), pointBars(data), el("p", "Points a robot added for its alliance during the match, even if they were knocked off later. The autonomous bonus and Midfield parking are not included." +
    (open ? ` ${plural(open, "change")} of ${data.plays.length} could not be tied to one robot.` : ""), "muted"), mapControls(), grid);
  before.before(panel);
}
