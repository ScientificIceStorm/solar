// Watching one match after another, and notes pinned to a moment of the video. Notes stay on this device,
// one list per event, and those about a team also show in the Notebook.
globalThis.solarFilm = (() => {
const KEY = 'solar-film:', TEAM = /^[A-Z0-9]{1,12}$/, LONG = 150;
const clock = (seconds) => Math.floor(Math.max(0, seconds) / 60) + ':' + String(Math.floor(Math.max(0, seconds)) % 60).padStart(2, '0');
// Whatever was saved or brought in is checked note by note.
function clean(list) {
  return (Array.isArray(list) ? list : []).filter((note) => note && /^[\w-]{1,40}$/.test(note.id) && Number.isFinite(note.at) && note.at >= -60 && note.at <= 3600 && typeof note.n === 'string' && note.n.trim() && Number.isFinite(note.w))
    .slice(0, 2000).map((note) => ({id: String(note.id), m: String(note.m || '').slice(0, 40), at: Math.round(note.at), t: TEAM.test(note.t || '') ? note.t : '', n: note.n.trim().slice(0, 300), w: note.w}));
}
function load(sku) {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(KEY + sku) || 'null'); } catch {}
  return {season: Number(saved?.season) || null, name: String(saved?.name || '').slice(0, 200), notes: clean(saved?.notes)};
}
function store(sku, book) {
  try { if (book.notes.length) localStorage.setItem(KEY + sku, JSON.stringify(book)); else localStorage.removeItem(KEY + sku); } catch {}
}
// Adds the notes of [other] that are not in [book] yet and says how many.
function join(book, other) {
  const known = new Set(book.notes.map((note) => note.w + note.n)), more = clean(other?.notes).filter((note) => !known.has(note.w + note.n));
  book.notes.push(...more);
  return more.length;
}
// The videos of a page in the order they were played; as listed when a time is missing.
function ordered(list) {
  const own = [...new Map(list.map((entry) => [entry.id, entry])).values()];
  return own.every((entry) => entry.time > 0) ? own.sort((a, b) => a.time - b.time) : own;
}
let queue = [], now = null, on = false, held = null, second = 0;
const find = (name) => document.getElementById(name);
function place(list) { queue = ordered(list); }
function steps() {
  const at = queue.findIndex((entry) => entry.id === now?.id), many = at >= 0 && queue.length > 1;
  find('filmSteps').hidden = !many;
  if (!many) return;
  find('filmBack').disabled = at === 0;
  find('filmNext').disabled = at === queue.length - 1;
  find('filmOn').setAttribute('aria-pressed', String(on));
}
function go(by) {
  const next = queue[queue.findIndex((entry) => entry.id === now?.id) + by];
  if (now && next) now.play(next);
}
function draw() {
  const list = find('filmList');
  if (!now) return;
  const notes = load(now.sku).notes.filter((note) => note.id === now.id).sort((a, b) => a.at - b.at || a.w - b.w);
  list.innerHTML = notes.map((note) => '<li><button type="button" data-at="' + note.at + '">' + clock(note.at) + '</button>' + (note.t ? '<b class="' + (now.sides.get(note.t) || '') + '">' + escape(note.t) + '</b>' : '') + '<span>' + escape(note.n) + '</span><button type="button" class="film-away" data-away="' + note.w + '" aria-label="Delete this note">×</button></li>').join('');
}
// Another match is on: {id, sku, name of the match, event, season, sides: team → color, play, seek}, or null.
function open(match) {
  now = match;
  held = null;
  second = 0;
  find('filmNotes').hidden = !match?.sku;
  steps();
  if (!match?.sku) return;
  find('filmTeam').innerHTML = '<option value="">Match</option>' + [...match.sides.keys()].map((team) => '<option>' + escape(team) + '</option>').join('');
  find('filmText').value = '';
  find('filmAt').textContent = clock(0);
  draw();
}
// The video is [seconds] into the match.
function tick(seconds) {
  if (on && second < LONG && seconds >= LONG && seconds < LONG + 5) { second = seconds; go(1); return; }
  second = seconds;
  if (now && held === null) find('filmAt').textContent = clock(seconds);
}
function wire() {
  find('filmBack').onclick = () => go(-1);
  find('filmNext').onclick = () => go(1);
  find('filmOn').onclick = () => { on = !on; steps(); };
  const text = find('filmText');
  // A note belongs to the moment its first letter was typed.
  text.oninput = () => { if (!text.value) held = null; else if (held === null) { held = second; find('filmAt').textContent = clock(held); } };
  find('filmForm').onsubmit = (event) => {
    event.preventDefault();
    if (!now?.sku || !text.value.trim()) return;
    const book = load(now.sku);
    book.notes.push(...clean([{id: now.id, m: now.name, at: Math.max(0, held ?? second), t: find('filmTeam').value, n: text.value, w: Date.now()}]));
    store(now.sku, {...book, season: now.season, name: now.event});
    text.value = '';
    held = null;
    draw();
  };
  find('filmList').onclick = (event) => {
    const button = event.target.closest('button');
    if (!button || !now) return;
    if (button.dataset.at) { now.seek(Number(button.dataset.at)); return; }
    const book = load(now.sku);
    book.notes = book.notes.filter((note) => note.w !== Number(button.dataset.away));
    store(now.sku, book);
    draw();
  };
}
return {KEY, clock, clean, load, store, join, ordered, place, open, tick, wire, go};
})();
