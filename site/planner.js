// Tools: an autonomous route on the field. Points are tapped in, dragged and typed; the page works out the
// distances, turns and time, drives the route on screen and writes it down as code.
// Places are inches from the middle of the field, x to the right and y up; a heading of 0 looks up and grows
// clockwise, as in LemLib.
globalThis.solarPaths = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting;
// How many inches each picture is across (tools/field_art).
const FIELDS = {vex: ['/field/top.jpg', 144.5, 'Override', 15], recf: ['/field/pinnacle/top.jpg', 144.5, 'Pinnacle', 20], ftc: ['/field/biobuzz/top.jpg', 147, 'BIOBUZZ', 30]};
const HALF = 70, ROBOT = 15, MOST = 40, ROUTES = 4;
const near = (value) => Math.round(2 * value) / 2, held = (value) => Math.max(-HALF, Math.min(HALF, near(value)));
const around = (angle) => ((angle % 360) + 360) % 360, short = (angle) => around(angle + 180) - 180, facing = (from, to) => around(Math.atan2(to.x - from.x, to.y - from.y) * 180 / Math.PI);
const clean = (route) => {
  const spot = (point) => Number.isFinite(point?.x) && Number.isFinite(point?.y) ? {x: held(point.x), y: held(point.y), back: point.back === true, note: String(point.note || '').slice(0, 60)} : null;
  return {points: (Array.isArray(route?.points) ? route.points : []).map(spot).filter(Boolean).slice(0, MOST), start: Number.isFinite(route?.start) ? around(route.start) : null};
};
// Every leg of a route: how far, how much to turn first and how long it takes at [speed] inches and [spin]
// degrees a second.
function legs({points, start}, {speed, spin}) {
  let heading = start ?? (points.length > 1 ? around(facing(points[0], points[1]) + (points[1].back ? 180 : 0)) : 0);
  const first = heading;
  const list = points.slice(1).map((point, at) => {
    const from = points[at], away = Math.hypot(point.x - from.x, point.y - from.y), next = away ? around(facing(from, point) + (point.back ? 180 : 0)) : heading, turn = short(next - heading);
    const leg = {from, to: point, away, turn, was: heading, heading: next, seconds: away / speed + Math.abs(turn) / spin};
    heading = next;
    return leg;
  });
  return {first, list, away: S.sum(list.map((leg) => leg.away)), turned: S.sum(list.map((leg) => Math.abs(leg.turn))), seconds: S.sum(list.map((leg) => leg.seconds))};
}
// Where the robot is [seconds] into the route.
function poseAt({first, list}, points, seconds, {speed, spin}) {
  let left = seconds;
  for (const leg of list) {
    const turning = Math.abs(leg.turn) / spin;
    if (left < turning) return {x: leg.from.x, y: leg.from.y, heading: leg.was + leg.turn * left / turning};
    left -= turning;
    const driving = leg.away / speed;
    if (left < driving) { const share = left / driving; return {x: leg.from.x + (leg.to.x - leg.from.x) * share, y: leg.from.y + (leg.to.y - leg.from.y) * share, heading: leg.heading}; }
    left -= driving;
  }
  const last = points.at(-1);
  return {x: last.x, y: last.y, heading: list.at(-1)?.heading ?? first};
}
const turned = ({points, start}, move) => ({points: points.map((point) => ({...point, ...move(point)})), start});
const otherSide = (route) => ({...turned(route, ({x, y}) => ({x: -x || 0, y: -y || 0})), start: route.start === null ? null : around(route.start + 180)});
const mirrored = (route) => ({...turned(route, ({x, y}) => ({x, y: -y || 0})), start: route.start === null ? null : around(180 - route.start)});
function code(route, pace, league) {
  const {points} = route, way = legs(route, pace), number = (value) => String(Math.round(10 * value) / 10), note = (point) => point.note ? ' // ' + point.note.replace(/[\r\n\\]+/g, ' ') : '';
  if (points.length < 2) return '';
  if (league === 'ftc') {
    // Road Runner measures headings the other way round, from the right.
    const angle = (heading) => 'Math.toRadians(' + number(around(90 - heading)) + ')';
    return ['// Road Runner. x is right and y is up on the picture, from the middle of the field.', 'Pose2d start = new Pose2d(' + number(points[0].x) + ', ' + number(points[0].y) + ', ' + angle(way.first) + ');', 'MecanumDrive drive = new MecanumDrive(hardwareMap, start);', 'waitForStart();', 'Actions.runBlocking(drive.actionBuilder(start)',
      ...way.list.flatMap((leg) => [...(Math.abs(leg.turn) > 1 ? ['    .turnTo(' + angle(leg.heading) + ')'] : []), ...(leg.away ? ['    .strafeTo(new Vector2d(' + number(leg.to.x) + ', ' + number(leg.to.y) + '))' + note(leg.to)] : [])]), '    .build());'].join('\n');
  }
  // Time allowed before LemLib gives up on a move: half again what it should take.
  const allowed = (seconds) => Math.max(500, 100 * Math.ceil(15 * seconds + 3)), back = (leg) => leg.to.back ? ', {.forwards = false}' : '';
  return ['// LemLib. x is right and y is up on the picture, from the middle of the field.', 'void autonomous() {', '    chassis.setPose(' + number(points[0].x) + ', ' + number(points[0].y) + ', ' + number(way.first) + ');',
    ...way.list.filter((leg) => leg.away).flatMap((leg) => { const place = number(leg.to.x) + ', ' + number(leg.to.y) + ', '; return [...(Math.abs(leg.turn) > 20 ? ['    chassis.turnToPoint(' + place + allowed(Math.abs(leg.turn) / pace.spin) + back(leg) + ');'] : []), '    chassis.moveToPoint(' + place + allowed(leg.away / pace.speed) + back(leg) + ');' + note(leg.to)]; }), '}'].join('\n');
}

// A route in a link: start, points, which ones are driven backwards and what happens there.
const pack = ({points, start}) => btoa(Array.from(new TextEncoder().encode(JSON.stringify([start, ...points.map((point) => [point.x, point.y, point.back ? 1 : 0, ...(point.note ? [point.note] : [])])])), (byte) => String.fromCharCode(byte)).join('')).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
function unpack(text) {
  try {
    const [start, ...points] = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(String(text).replaceAll('-', '+').replaceAll('_', '/')), (letter) => letter.charCodeAt(0)))), route = clean({start, points: points.map(([x, y, back, note]) => ({x, y, back: back === 1, note}))});
    return route.points.length ? route : null;
  } catch { return null; }
}

function open(body, league, args = []) {
  const [picture, across, game, limit] = FIELDS[league], key = 'solar-routes:' + league;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch {}
  const state = {at: Math.max(0, Math.min(ROUTES - 1, Number(saved.at) || 0)), speed: saved.speed >= 5 && saved.speed <= 120 ? saved.speed : 40, spin: saved.spin >= 30 && saved.spin <= 900 ? saved.spin : 180, size: saved.size >= 6 && saved.size <= 24 ? saved.size : ROBOT, routes: Array.from({length: ROUTES}, (_, at) => clean(saved.routes?.[at]))};
  const past = [], store = () => { try { localStorage.setItem(key, JSON.stringify(state)); } catch {} }, route = () => state.routes[state.at];
  const remember = () => { past.push([state.at, JSON.stringify(route())]); if (past.length > 60) past.shift(); };
  let drag, playing, shown;
  // A route someone sent goes into the first free place, or over the one on screen, where Undo brings that back.
  const sent = args[0] && unpack(args[0]);
  if (sent) {
    const have = state.routes.findIndex((entry) => JSON.stringify(entry) === JSON.stringify(sent)), free = state.routes.findIndex((entry) => !entry.points.length);
    if (have >= 0) state.at = have; else { if (free >= 0) state.at = free; else remember(); state.routes[state.at] = sent; }
    store();
    history.replaceState(history.state, '', '/#tools/path');
    routed = location.href;
  }
  body.onkeydown = body.onsubmit = null;
  body.innerHTML = '<div class="tool-bar"><span class="picks" role="group" aria-label="Route">' + state.routes.map((_, at) => '<button type="button" data-route="' + at + '">Route ' + (at + 1) + '</button>').join('') + '</span><span class="tool-actions"><button type="button" class="quiet-button" data-undo>Undo</button><button type="button" class="quiet-button" data-other title="The same route for the other alliance">Other alliance</button><button type="button" class="quiet-button" data-mirror title="The same route from the other end of the wall">Mirror</button><button type="button" class="quiet-button" data-clear>Clear</button><button type="button" class="quiet-button" data-send>Share</button></span></div>' +
    '<div class="tool-play drawing"><div class="draw-field"><img src="' + picture + '" alt="' + game + ' field from above" draggable="false"><canvas aria-label="Tap to add a point, drag to move one"></canvas></div><div class="tool-column route-side"></div></div>';
  const field = body.querySelector('.draw-field'), canvas = field.querySelector('canvas'), side = body.querySelector('.route-side');
  const toPicture = (size) => ({x, y}) => [size / 2 + x * size / across, size / 2 - y * size / across];
  function draw() {
    const size = field.clientWidth, ratio = devicePixelRatio || 1;
    if (!size) return;
    if (canvas.width !== Math.round(size * ratio)) canvas.width = canvas.height = Math.round(size * ratio);
    const paint = canvas.getContext('2d'), put = toPicture(size), {points} = route(), way = legs(route(), state);
    paint.setTransform(ratio, 0, 0, ratio, 0, 0);
    paint.clearRect(0, 0, size, size);
    paint.lineCap = paint.lineJoin = 'round';
    for (const [width, color] of [[7, '#0f1217aa'], [3.5, '#fff']]) for (const leg of way.list) {
      paint.lineWidth = width; paint.strokeStyle = color; paint.setLineDash(leg.to.back && width < 5 ? [2, 9] : []);
      paint.beginPath(); paint.moveTo(...put(leg.from)); paint.lineTo(...put(leg.to)); paint.stroke();
    }
    paint.setLineDash([]);
    if (points.length) {
      const pose = playing ? poseAt(way, points, playing.seconds, state) : {...points[0], heading: way.first}, half = state.size / 2 * size / across;
      paint.save();
      paint.translate(...put(pose)); paint.rotate(pose.heading * Math.PI / 180);
      paint.fillStyle = '#0f1217c0'; paint.strokeStyle = '#ffd042'; paint.lineWidth = 2.5;
      paint.beginPath(); paint.roundRect(-half, -half, 2 * half, 2 * half, half * .2); paint.fill(); paint.stroke();
      paint.fillStyle = '#ffd042'; paint.beginPath(); paint.moveTo(0, -half * .72); paint.lineTo(half * .34, -half * .2); paint.lineTo(-half * .34, -half * .2); paint.fill();
      paint.restore();
    }
    paint.font = '600 13px Manrope, sans-serif'; paint.textAlign = 'center'; paint.textBaseline = 'middle';
    points.forEach((point, at) => {
      if (!at) return;
      const [x, y] = put(point);
      paint.beginPath(); paint.arc(x, y, at === drag?.at ? 15 : 12, 0, 7); paint.fillStyle = '#fff'; paint.fill();
      paint.fillStyle = '#111827'; paint.fillText(at, x, y + 1);
    });
  }
  const number = (name, value, label, at) => '<input type="number" step="0.5" inputmode="decimal" data-' + name + (at === undefined ? '' : '="' + at + '"') + ' value="' + value + '" aria-label="' + label + '">';
  function panel() {
    const {points, start} = route(), way = legs(route(), state), text = code(route(), state, league);
    body.querySelectorAll('[data-route]').forEach((button) => button.setAttribute('aria-pressed', String(Number(button.dataset.route) === state.at)));
    body.querySelector('[data-undo]').disabled = !past.some(([at]) => at === state.at);
    for (const name of ['other', 'mirror', 'clear', 'send']) body.querySelector('[data-' + name + ']').disabled = !points.length;
    side.innerHTML = (points.length > 1 ? '<div class="stats stat-tiles">' + C.tile('Distance', Math.round(way.away) + ' in') + C.tile('Turning', Math.round(way.turned) + '°') + C.tile('Driving time', way.seconds.toFixed(1) + ' s', '', 'of ' + limit + ' s') + '</div><button type="button" class="solid-button" data-play>' + (playing ? 'Stop' : 'Play') + '</button>' : '<p class="tool-note">' + (points.length ? 'Tap where the robot goes next.' : 'Tap where the robot starts.') + '</p>') +
      '<div class="route-pace"><label>Speed ' + number('speed', state.speed, 'Inches a second') + '<small>in/s</small></label><label>Turning ' + number('spin', state.spin, 'Degrees a second') + '<small>°/s</small></label><label>Robot ' + number('size', state.size, 'Robot size in inches') + '<small>in</small></label></div>' +
      (points.length ? '<ol class="route-points"><li class="route-names" aria-hidden="true"><small></small><small>x</small><small>y</small><small>Facing</small></li>' + points.map((point, at) => '<li><b>' + (at || 'Start') + '</b>' + number('x', point.x, 'x of point ' + at, at) + number('y', point.y, 'y of point ' + at, at) + (at ? '<button type="button" class="mark-button" data-back="' + at + '" aria-pressed="' + point.back + '" title="Drive this part backwards">Back</button>' : '<label class="route-start">' + number('start', Math.round(start ?? way.first), 'Starting heading') + '<small>°</small></label>') +
        '<button type="button" class="round-button small" data-drop="' + at + '" aria-label="Remove ' + (at ? 'point ' + at : 'the start') + '">−</button>' + (at ? '<input type="text" class="route-note" maxlength="60" data-note="' + at + '" value="' + escape(point.note) + '" placeholder="What happens here" aria-label="What happens at point ' + at + '"><small>' + Math.round(way.list[at - 1].away) + ' in' + (Math.abs(way.list[at - 1].turn) >= 1 ? ', turn ' + Math.round(Math.abs(way.list[at - 1].turn)) + '° ' + (way.list[at - 1].turn > 0 ? 'right' : 'left') : '') + '</small>' : '') + '</li>').join('') + '</ol>' : '') +
      (text ? '<div class="route-code"><h2>' + (league === 'ftc' ? 'Road Runner' : 'LemLib') + '<button type="button" class="quiet-button" data-copy>Copy</button></h2><pre tabindex="0">' + escape(text) + '</pre></div>' : '');
  }
  const refresh = () => { draw(); panel(); };
  const stop = () => { if (!playing) return; cancelAnimationFrame(playing.frame); playing = undefined; };
  function play() {
    const total = legs(route(), state).seconds, begun = performance.now();
    playing = {seconds: 0};
    const step = (now) => {
      if (!playing || !body.isConnected || !canvas.isConnected) return;
      playing.seconds = Math.min(total, (now - begun) / 1000);
      draw();
      if (now - begun > 1000 * total + 700) { stop(); refresh(); return; }
      playing.frame = requestAnimationFrame(step);
    };
    playing.frame = requestAnimationFrame(step);
    panel();
  }
  const where = (event) => { const place = field.getBoundingClientRect(); return {x: held(((event.clientX - place.left) / place.width - .5) * across), y: held((.5 - (event.clientY - place.top) / place.height) * across)}; };
  canvas.onpointerdown = (event) => {
    if (event.button) return;
    stop();
    const {points} = route(), spot = where(event), reach = 16 * across / field.clientWidth;
    let at = points.findLastIndex((point) => Math.hypot(point.x - spot.x, point.y - spot.y) < Math.max(reach, 3));
    if (at < 0 && points.length >= MOST) return;
    remember();
    if (at < 0) { points.push({...spot, back: false, note: ''}); at = points.length - 1; }
    drag = {at};
    canvas.setPointerCapture(event.pointerId);
    draw();
  };
  canvas.onpointermove = (event) => { if (!drag) return; const spot = where(event), point = route().points[drag.at]; if (point.x === spot.x && point.y === spot.y) return; Object.assign(point, spot); draw(); };
  canvas.onpointerup = canvas.onpointercancel = () => {
    if (!drag) return;
    drag = undefined;
    // A tap that moved nothing is not a change to undo.
    if (past.at(-1)?.[1] === JSON.stringify(route())) past.pop();
    store(); refresh();
  };
  body.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const {dataset} = button;
    if (dataset.play !== undefined) { if (playing) { stop(); refresh(); } else play(); return; }
    if (dataset.send !== undefined) { shareLink(button, location.origin + '/#tools/path/' + pack(route()), 'Autonomous route'); return; }
    if (dataset.copy !== undefined) { navigator.clipboard.writeText(code(route(), state, league)).then(() => { button.textContent = 'Copied'; }, () => { button.textContent = 'Could not copy'; }); return; }
    stop();
    if (dataset.route) state.at = Number(dataset.route);
    else if (dataset.undo !== undefined) { const last = past.findLastIndex(([at]) => at === state.at); if (last >= 0) state.routes[state.at] = clean(JSON.parse(past.splice(last, 1)[0][1])); }
    else {
      remember();
      if (dataset.other !== undefined) state.routes[state.at] = otherSide(route());
      else if (dataset.mirror !== undefined) state.routes[state.at] = mirrored(route());
      else if (dataset.clear !== undefined) state.routes[state.at] = clean({});
      else if (dataset.back) route().points[dataset.back].back = !route().points[dataset.back].back;
      else if (dataset.drop) route().points.splice(Number(dataset.drop), 1);
    }
    store(); refresh();
  };
  body.onchange = ({target}) => {
    const {dataset} = target, value = Number(target.value);
    if (dataset.note === undefined && (target.value.trim() === '' || !Number.isFinite(value))) { panel(); return; }
    stop();
    if (dataset.speed !== undefined) state.speed = Math.max(5, Math.min(120, value));
    else if (dataset.size !== undefined) state.size = Math.max(6, Math.min(24, value));
    else if (dataset.spin !== undefined) state.spin = Math.max(30, Math.min(900, value));
    else {
      remember();
      if (dataset.start !== undefined) route().start = around(value);
      else if (dataset.note !== undefined) route().points[dataset.note].note = target.value.trim().slice(0, 60);
      else for (const name of ['x', 'y']) if (dataset[name] !== undefined) route().points[dataset[name]][name] = held(value);
    }
    store();
    // Redrawn once the next field has the focus, so that typing from field to field goes on.
    setTimeout(() => {
      const own = side.contains(document.activeElement) ? Object.entries(document.activeElement.dataset)[0] : null;
      refresh();
      if (own) side.querySelector('[data-' + own[0] + (own[1] ? '="' + own[1] + '"' : '') + ']')?.focus({preventScroll: true});
    });
  };
  shown?.disconnect();
  shown = new ResizeObserver(() => canvas.isConnected ? draw() : shown.disconnect());
  shown.observe(field);
  refresh();
}
return {open, legs, poseAt, otherSide, mirrored, code, clean, pack, unpack};
})();
