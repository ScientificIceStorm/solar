// Tools: times how long a driver takes for one trip. Tap at the start and each time a trip is done. Every session
// is kept on this device, one list for each league.
globalThis.solarCycles = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting, KEY = 'solar-cycles:', MOST = 300, LONG = 600;
const DRIVE = {vex: 105, recf: 120, ftc: 120}, WORD = {vex: 'driver control', recf: 'driver control', ftc: 'the driver-controlled period'};
const clean = (text) => String(text || '').replace(/\s+/g, ' ').trim().slice(0, 30), round = (value) => Math.round(value * 100) / 100;
function load(league) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY + league) || 'null'); } catch {}
  return (Array.isArray(saved) ? saved : []).filter((row) => Number.isFinite(row?.at) && Array.isArray(row.laps)).map((row) => ({at: row.at, what: clean(row.what), who: clean(row.who), laps: row.laps.filter((lap) => lap > 0 && lap <= LONG)})).filter((row) => row.laps.length).slice(-MOST);
}
const save = (league, rows) => { try { localStorage.setItem(KEY + league, JSON.stringify(rows)); } catch {} };
// [seconds] is how long the drivers have in a match: how many trips of this length fit.
function sums(laps, seconds) {
  if (!laps.length) return {count: 0, average: null, best: null, spread: null, fit: null, change: null};
  const average = S.mean(laps), half = Math.floor(laps.length / 2);
  return {count: laps.length, average, best: Math.min(...laps), spread: laps.length > 1 ? S.deviation(laps) : null, fit: Math.floor(seconds / average + 1e-9), change: laps.length >= 6 ? S.mean(laps.slice(-half)) - S.mean(laps.slice(0, half)) : null};
}
const secs = (value) => value === null ? '—' : value >= 60 ? Math.floor(value / 60) + ':' + (value % 60).toFixed(1).padStart(4, '0') : value.toFixed(1) + ' s';
let chosen = {what: '', who: ''};
function open(body, league) {
  const seconds = DRIVE[league];
  let rows = load(league), now = null, from = 0, frame = 0, gone = null;
  body.innerHTML = '<div class="cycles"><div class="cycles-top"><div class="cycles-play"><form class="practice-add"><input type="text" name="what" maxlength="30" placeholder="What is timed" aria-label="What is timed" autocomplete="off" list="cycleWhat"><input type="text" name="who" maxlength="30" placeholder="Who drives" aria-label="Who drives" autocomplete="off" list="cycleWho"><datalist id="cycleWhat"></datalist><datalist id="cycleWho"></datalist></form>' +
    '<button type="button" class="cycle-pad"><b>0.0</b><span>Start</span></button><div class="tool-actions"><button type="button" class="quiet-button" data-undo>Undo</button><button type="button" class="quiet-button" data-stop>Stop</button></div></div><div class="cycles-now" aria-live="polite"></div></div><div class="cycles-kept"></div></div>';
  const form = body.querySelector('form'), pad = body.querySelector('.cycle-pad'), clock = pad.querySelector('b'), word = pad.querySelector('span'), live = body.querySelector('.cycles-now'), kept = body.querySelector('.cycles-kept');
  Object.assign(form.what, {value: chosen.what});
  Object.assign(form.who, {value: chosen.who});
  const names = (key) => [...new Set(rows.map((row) => row[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const when = (at) => new Date(at).toLocaleDateString('en-US', {month: 'short', day: 'numeric'});
  function drawNow() {
    const laps = now?.laps || [], all = sums(laps, seconds), most = Math.max(...laps, 1);
    pad.classList.toggle('on', Boolean(from));
    word.textContent = !from ? 'Start' : laps.length ? 'Trip ' + (laps.length + 1) : 'Tap when the trip is done';
    body.querySelector('[data-undo]').disabled = !from || !laps.length;
    body.querySelector('[data-stop]').disabled = !from;
    live.innerHTML = !laps.length ? '' : '<div class="stats stat-tiles">' + C.tile('Average', secs(all.average)) + C.tile('Best', secs(all.best)) + C.tile('In a match', String(all.fit), 'Whole trips in ' + seconds + ' seconds of ' + WORD[league]) + (all.spread === null ? '' : C.tile('Spread', '±' + secs(all.spread), 'How far a trip usually is from the average')) + '</div>' +
      '<div class="lap-bars" style="--share:' + (all.average / most).toFixed(3) + '" role="group" aria-label="Every trip">' + laps.map((lap, at) => '<button type="button" data-lap="' + at + '" style="--tall:' + (100 * lap / most).toFixed(1) + '%"' + (lap === all.best ? ' class="best"' : '') + ' title="Trip ' + (at + 1) + ': ' + secs(lap) + '. Click to leave it out" aria-label="Leave out trip ' + (at + 1) + ', ' + secs(lap) + '"><i></i><small>' + (laps.length <= 24 ? lap.toFixed(1) : '') + '</small></button>').join('') + '</div>';
  }
  function drawKept() {
    form.querySelector('#cycleWhat').innerHTML = names('what').map((name) => '<option value="' + escape(name) + '">').join('');
    form.querySelector('#cycleWho').innerHTML = names('who').map((name) => '<option value="' + escape(name) + '">').join('');
    const shown = rows.filter((row) => row !== now || !from), what = shown.some((row) => row.what), who = shown.some((row) => row.who), list = shown.map((row) => ({row, ...sums(row.laps, seconds)}));
    kept.innerHTML = (gone ? '<p class="practice-undo" role="status">Session removed. <button type="button" class="quiet-button" data-back>Undo</button></p>' : '') + (!list.length ? '' : C.block('Sessions', '', S.table(list, [
      {key: 'at', label: 'Date', text: true, sort: (entry) => entry.row.at, file: (entry) => new Date(entry.row.at).toISOString().slice(0, 10), format: (entry) => when(entry.row.at)},
      ...(what ? [{key: 'what', label: 'Trip', text: true, sort: (entry) => entry.row.what || null, format: (entry) => escape(entry.row.what) || '—'}] : []), ...(who ? [{key: 'who', label: 'Driver', text: true, sort: (entry) => entry.row.who || null, format: (entry) => escape(entry.row.who) || '—'}] : []),
      {key: 'count', label: 'Trips', format: (entry) => String(entry.count)}, {key: 'average', label: 'Average', low: true, format: (entry) => '<b>' + secs(entry.average) + '</b>'}, {key: 'best', label: 'Best', low: true, format: (entry) => secs(entry.best)}, {key: 'spread', label: 'Spread', low: true, format: (entry) => entry.spread === null ? '—' : '±' + secs(entry.spread)},
      {key: 'fit', label: 'In a match', title: 'Whole trips in ' + seconds + ' seconds of ' + WORD[league], format: (entry) => String(entry.fit)}, {key: 'change', label: 'Start to end', low: true, title: 'The second half of the session against the first. Below zero is getting faster', format: (entry) => entry.change === null ? '—' : C.signed(entry.change) + ' s'},
      {key: 'drop', label: '', sort: (entry) => entry.row.at, format: (entry) => '<button type="button" class="round-button small" data-drop="' + entry.row.at + '" aria-label="Remove this session">−</button>'}], {id: 'cycle-list', sort: 'at', down: true, limit: 20})));
  }
  const tick = () => { if (!body.isConnected || !from) return; clock.textContent = secs((performance.now() - from) / 1000).replace(' s', ''); frame = requestAnimationFrame(tick); };
  const stop = () => { from = 0; cancelAnimationFrame(frame); clock.textContent = '0.0'; drawNow(); drawKept(); };
  function tap() {
    const time = performance.now(), lap = round((time - from) / 1000);
    if (from && lap < .3) return;
    if (!from) { now = null; gone = null; }
    else if (lap <= LONG) {
      if (!now) { now = {at: Date.now(), what: clean(form.what.value), who: clean(form.who.value), laps: []}; rows.push(now); }
      now.laps.push(lap);
      save(league, rows);
    }
    from = time;
    cancelAnimationFrame(frame);
    tick();
    pad.classList.remove('beat');
    void pad.offsetWidth;
    pad.classList.add('beat');
    drawNow();
    if (!now) drawKept();
  }
  const key = (event) => {
    if (!body.isConnected) { document.removeEventListener('keydown', key); return; }
    if (event.key !== ' ' || event.repeat || event.target.closest?.('input,select,textarea,a') || event.target.closest?.('button') && event.target !== pad) return;
    event.preventDefault();
    tap();
  };
  document.addEventListener('keydown', key);
  // The moment of the touch counts, not of letting go. A click without one comes from a screen reader or Enter.
  pad.onpointerdown = (event) => { if (event.button) return; tap(); };
  pad.onkeyup = (event) => { if (event.key === ' ') event.preventDefault(); };
  pad.onclick = (event) => { if (event.detail === 0) tap(); };
  form.onsubmit = (event) => event.preventDefault();
  form.oninput = () => { chosen = {what: form.what.value, who: form.who.value}; if (now) { Object.assign(now, {what: clean(chosen.what), who: clean(chosen.who)}); save(league, rows); if (!from) drawKept(); } };
  body.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button || button === pad) return;
    if (button.matches('[data-stop]')) stop();
    else if (button.matches('[data-undo]') || button.dataset.lap) {
      // Undo puts the time of the last trip back on the clock.
      if (button.dataset.lap) now.laps.splice(Number(button.dataset.lap), 1); else from -= now.laps.pop() * 1000;
      if (!now.laps.length) { rows = rows.filter((row) => row !== now); now = null; }
      save(league, rows);
      drawNow();
      if (!from) drawKept();
    }
    else if (button.dataset.drop) { const at = rows.findIndex((row) => row.at === Number(button.dataset.drop)); gone = {at, row: rows[at]}; rows.splice(at, 1); save(league, rows); if (now === gone.row) { now = null; drawNow(); } drawKept(); }
    else if (button.matches('[data-back]') && gone) { rows.splice(gone.at, 0, gone.row); gone = null; save(league, rows); drawKept(); }
  };
  S.forget('cycle-list');
  drawNow();
  drawKept();
}
return {open, sums, load, secs};
})();
