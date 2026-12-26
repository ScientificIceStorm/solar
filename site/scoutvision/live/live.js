// The live page: takes a shared tab or the camera, reads it twice a second, and shows the
// running points and each change as it happens.
import {floorPoint} from "../import/camera.js?v=reader1";
import {detect, onLoadingStatus, overlap} from "../import/detector.js?v=reader1";
import {loadReader, MatchReader} from "../import/reader.js?v=reader1";
import {card, mapControls, pointBars} from "../replay/team-panel.js?v=official1";
import {LiveMatch} from "./live-match.js?v=1";
import {LiveTeams} from "./live-teams.js?v=1";

const $ = id => document.getElementById(id), video = $("live-video"), EVERY = 500;
const status = text => { if ($("live-status").textContent !== text) $("live-status").textContent = text; };
const named = id => id.split("-").map((word, i) => i ? word : word[0].toUpperCase() + word.slice(1)).join(" ");
const clock = seconds => `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.floor(Math.max(0, seconds) % 60)).padStart(2, "0")}`;
const signed = value => (value > 0 ? "+" : "") + value;

let teams = new LiveTeams(), teamsAt = 0, photos = null;
let stream, run = 0, reader, match = new LiveMatch(), began = 0, latest = 0, count = 0;

function show(fresh = []) {
  const [red, blue] = match.total();
  $("red-points").textContent = red; $("blue-points").textContent = blue;
  if (match.autonomous) {
    const [a, b] = match.autonomous.bonus;
    $("bonus").textContent = `Includes the autonomous bonus: ${a === b ? "tied, 6 each" : a ? "12 to Red" : "12 to Blue"}. Robots in the Midfield are not included.`;
  } else if (match.late) $("bonus").textContent = "Joined after the start, so the autonomous bonus and robots in the Midfield are not included.";
  for (const change of fresh) {
    const row = document.createElement("li"), at = document.createElement("time"), what = document.createElement("span"), points = document.createElement("b");
    at.textContent = clock(change.time - match.started);
    what.textContent = `${change.kind === "toggle" ? `${named(change.wall)} toggle` : `${named(change.goal)} goal`}: ${change.detail}`;
    points.textContent = change.points.some(Boolean) ? change.points.flatMap((n, i) => n ? [`${i ? "Blue" : "Red"} ${signed(n)}`] : []).join(", ") : "";
    row.append(at, what, points);
    $("changes").prepend(row);
  }
  $("no-changes").hidden = match.events.length > 0;
}

/** Photos of the four robots where they wait, with a box for each team number. */
function askNames() {
  photos = teams.starts;
  const inputs = teams.teams().map((entry, i) => {
    const label = document.createElement("label"), image = document.createElement("img"), input = document.createElement("input"), crop = document.createElement("canvas");
    const box = teams.frames.at(-1).boxes.reduce((best, item) => Math.hypot(item.xy[0] - photos[i][0], item.xy[1] - photos[i][1]) < Math.hypot(best.xy[0] - photos[i][0], best.xy[1] - photos[i][1]) ? item : best);
    const {width, height} = reader.full, side = Math.max(box.box.w * width, box.box.h * height) * 1.1;
    crop.width = crop.height = 120;
    crop.getContext("2d").drawImage(reader.full, (box.box.x + box.box.w / 2) * width - side / 2, (box.box.y + box.box.h / 2) * height - side / 2, side, side, 0, 0, 120, 120);
    image.src = crop.toDataURL("image/jpeg", .85); image.alt = `${entry.alliance === "red" ? "Red" : "Blue"} robot ${i % 2 + 1} before the match`;
    input.placeholder = "Team number"; input.maxLength = 8; input.autocapitalize = "characters"; input.autocomplete = "off"; input.className = "field-input";
    input.oninput = () => { teams.names[i] = input.value.trim().toUpperCase(); };
    input.onchange = () => showTeams(true);
    label.append(image, `${entry.alliance === "red" ? "Red" : "Blue"} ${i % 2 + 1}`, input);
    return label;
  });
  $("team-names").replaceChildren(...inputs);
  for (const part of ["team-points", "team-maps", "team-cards"]) $(part).replaceChildren();
  $("teams").hidden = false;
}

function showTeams(now = false) {
  if (!now && latest - teamsAt < 4) return;
  teamsAt = latest;
  const report = teams.update(match.started, match.events);
  match.turned = teams.turned;
  if (report) {
    $("team-points").replaceChildren(pointBars(report));
    if (!$("team-maps").firstChild) $("team-maps").append(mapControls());
    $("team-cards").replaceChildren(...report.teams.map(entry => card(report, entry)));
  }
}

/** Finds the robots in the frame just read. Needs a graphics chip to keep up with the match. */
async function watchRobots(camera) {
  if (!reader.models.robots || reader.models.backend !== "webgpu") return;
  const place = box => floorPoint(camera, [(box.x + box.w / 2) * 1280, (box.y + box.h * .94) * 720]);
  const boxes = (await detect(reader.full, .18)).boxes.filter(box => place(box).every(value => value >= -12 && value <= 156)).slice(0, 8);
  const looks = boxes.length ? await reader.robots(boxes) : [];
  teams.add(latest, boxes.map((box, i) => ({...looks[i], box, xy:place(box), score:box.score, crowded:boxes.some(other => other !== box && overlap(box, other) > .12)})), match.started);
  if (match.started === null && teams.starts && !photos) askNames();
  if (match.started !== null) showTeams();
}

function newMatch() {
  if (match.events.length) {
    const [red, blue] = match.total(), item = document.createElement("li");
    item.textContent = `Match ${++count}: Red ${red}, Blue ${blue} (${match.events.length} changes, without robots in the Midfield)`;
    const done = teams.update(match.started, match.events);
    if (done) item.append(document.createElement("br"), done.teams.map(entry => { const {match:all, defence} = done.teamReport[entry.team]; return `${entry.team}: ${all.scored} points scored, ${all.toggles} toggles, ${Math.round(defence.seconds)}s defending`; }).join("; "));
    $("past-matches").prepend(item);
    $("past").hidden = false;
  }
  match = new LiveMatch(); teams = new LiveTeams(); photos = null; teamsAt = 0;
  $("teams").hidden = true;
  if (reader) reader.frames = [];
  $("changes").replaceChildren();
  $("bonus").textContent = "Pins and toggles. The autonomous bonus is added after autonomous; robots in the Midfield are not included.";
  show();
}

async function follow(mine) {
  let missed = 0;
  while (mine === run) {
    const from = performance.now();
    if (video.videoWidth) {
      latest = (from - began) / 1000;
      const camera = await reader.read(video, latest);
      if (mine !== run) return;
      const reading = reader.frames.pop();
      reader.frames = [];
      missed = camera ? 0 : missed + 1;
      show(match.add(latest, reading));
      if (camera) await watchRobots(camera);
      if (mine !== run) return;
      status(missed > 5 ? "The whole field is not in view. Points are held until it is."
        : match.started === null ? "Watching the field. Following starts with the first change."
        : `Following the match · ${clock(latest - match.started)}`);
      if (match.isReset(latest)) newMatch();
    }
    const spent = performance.now() - from;
    // A slow device reads less often instead of falling behind.
    await new Promise(resolve => setTimeout(resolve, Math.max(30, EVERY - spent)));
  }
}

/** Phones can not share a tab, only use the camera. */
function offer() {
  $("share").hidden = !navigator.mediaDevices?.getDisplayMedia;
  $("camera").hidden = !navigator.mediaDevices?.getUserMedia;
}

function stop(text = "Stopped.") {
  run++;
  stream?.getTracks().forEach(track => track.stop());
  stream = null; video.srcObject = null; video.hidden = true;
  $("share").disabled = $("camera").disabled = false;
  offer();
  document.querySelector(".live-grid").classList.remove("running");
  $("stop").hidden = $("match-buttons").hidden = true;
  status(text);
}

async function begin(open, refused) {
  $("share").disabled = $("camera").disabled = true;
  try { stream = await open(); }
  catch (error) { return stop(error.name === "NotAllowedError" ? refused : `Could not open the video: ${error.message}`); }
  const mine = ++run;
  $("stop").hidden = false;
  $("share").hidden = $("camera").hidden = true;
  document.querySelector(".live-grid").classList.add("running");
  stream.getVideoTracks()[0].addEventListener("ended", () => { if (mine === run) stop("Sharing ended."); });
  video.srcObject = stream; video.hidden = false;
  try {
    await video.play();
    onLoadingStatus(status);
    const models = await loadReader();
    if (mine !== run) return;
    reader = new MatchReader(models);
  } catch (error) { if (mine === run) stop(error.message); return; }
  finally { onLoadingStatus(null); }
  began = performance.now();
  newMatch();
  $("match-buttons").hidden = false;
  follow(mine).catch(error => { if (mine === run) stop(`Reading stopped: ${error.message}`); });
}

offer();
$("share").onclick = () => begin(() => navigator.mediaDevices.getDisplayMedia({video:{frameRate:15}, audio:false}), "Nothing was shared. Choose the tab that shows the stream.");
$("camera").onclick = () => begin(() => navigator.mediaDevices.getUserMedia({video:{facingMode:"environment", width:{ideal:1280}, height:{ideal:720}}, audio:false}), "The camera is blocked. Allow it in the browser to use it here.");
$("stop").onclick = () => stop();
$("started").onclick = () => { match.started = latest; match.autonomous = null; match.late = false; show(); };
$("new-match").onclick = newMatch;
