// Tools: the team's batteries on an event day. What each one is doing, since when, and which goes in next.
// Kept on this device, one set for each league.
globalThis.solarBatteries = (() => {
const KEY = 'solar-batteries:', STATES = {robot: 'In robot', ready: 'Charged', charging: 'Charging', empty: 'Used'}, MOST = 24;
const clean = (text) => String(text || '').replace(/\s+/g, ' ').trim().slice(0, 16);
function load(league) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY + league) || 'null'); } catch {}
  const list = Array.isArray(saved) ? saved.filter((item) => clean(item?.name) && Object.hasOwn(STATES, item.state)).slice(0, MOST).map((item) => ({name: clean(item.name), state: item.state, since: Number.isFinite(item.since) ? item.since : 0, uses: Number.isInteger(item.uses) && item.uses > 0 ? item.uses : 0})) : null;
  return list || ['1', '2', '3', '4'].map((name) => ({name, state: 'ready', since: 0, uses: 0}));
}
const save = (league, list) => { try { localStorage.setItem(KEY + league, JSON.stringify(list)); } catch {} };
// One battery is in the robot at a time: the one it replaces is used.
function move(list, at, state, now = Date.now()) {
  if (list[at].state === state) return list;
  return list.map((item, index) => index === at ? {...item, state, since: now, uses: item.uses + (state === 'robot' ? 1 : 0)} : state === 'robot' && item.state === 'robot' ? {...item, state: 'empty', since: now} : item);
}
// The next one to use: charged, used least, then waiting longest. With none charged, the one longest on the charger.
function next(list) {
  const from = (state) => list.map((item, at) => ({...item, at})).filter((item) => item.state === state);
  return from('ready').sort((a, b) => a.uses - b.uses || a.since - b.since || a.at - b.at)[0] || from('charging').sort((a, b) => a.since - b.since || a.at - b.at)[0] || null;
}
function long(ms) {
  const minutes = Math.max(0, Math.floor(ms / 6e4));
  return minutes < 1 ? 'just now' : minutes < 60 ? minutes + ' min' : minutes < 1440 ? Math.floor(minutes / 60) + ' h' + (minutes % 60 ? ' ' + minutes % 60 + ' min' : '') : Math.floor(minutes / 1440) + (minutes < 2880 ? ' day' : ' days');
}
let ticking;
function open(body, league) {
  let list = load(league), before = null;
  function draw() {
    const now = Date.now(), best = next(list), count = (state) => list.filter((item) => item.state === state).length;
    body.innerHTML = '<div class="batteries"><div class="battery-head"><p role="status">' + (best ? (best.state === 'ready' ? 'Use next: <b>' : 'None charged. Longest on the charger: <b>') + escape(best.name) + '</b>' : list.length ? 'None charged' : 'No batteries yet') + '</p><p class="battery-tally"><b>' + count('ready') + '</b> charged <b>' + count('charging') + '</b> charging <b>' + count('empty') + '</b> used</p></div>' +
      '<ul>' + list.map((item, at) => '<li class="' + item.state + (best?.at === at && best.state === 'ready' ? ' next' : '') + '"><i class="battery-cell" aria-hidden="true"><s></s></i><span class="battery-name"><b>' + escape(item.name) + '</b><small>' + [item.since ? long(now - item.since) : '', item.uses ? item.uses + (item.uses === 1 ? ' use' : ' uses') : ''].filter(Boolean).join(' · ') + '</small></span>' +
        '<span class="picks" role="group" aria-label="Battery ' + escape(item.name) + '">' + Object.entries(STATES).map(([state, label]) => '<button type="button" data-battery="' + at + '" data-state="' + state + '" aria-pressed="' + (item.state === state) + '">' + label + '</button>').join('') + '</span>' +
        '<button type="button" class="round-button" data-remove="' + at + '" aria-label="Remove battery ' + escape(item.name) + '">−</button></li>').join('') + '</ul>' +
      '<form class="check-add"><input type="text" maxlength="16" placeholder="Name or number" aria-label="Name of a battery" autocomplete="off"' + (list.length >= MOST ? ' disabled' : '') + '><button class="solid-button">Add</button></form>' +
      '<div class="tool-actions"><button type="button" class="quiet-button" data-undo' + (before ? '' : ' disabled') + '>Undo</button><button type="button" class="quiet-button" data-day' + (list.some((item) => item.uses || item.state !== 'ready') ? '' : ' disabled') + '>New day</button></div></div>';
  }
  const change = (to) => { before = list; list = to; save(league, list); draw(); };
  body.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const {battery, state, remove} = button.dataset;
    if (battery !== undefined) {
      const to = move(list, Number(battery), state);
      if (to !== list) change(to);
      body.querySelector('[data-battery="' + battery + '"][data-state="' + state + '"]')?.focus({preventScroll: true});
    }
    else if (remove !== undefined) change(list.filter((_, at) => at !== Number(remove)));
    else if (button.matches('[data-undo]') && before) { list = before; before = null; save(league, list); draw(); }
    else if (button.matches('[data-day]')) change(list.map(({name}) => ({name, state: 'ready', since: 0, uses: 0})));
  };
  body.onsubmit = (event) => {
    event.preventDefault();
    const name = clean(event.target.querySelector('input').value);
    if (!name || list.length >= MOST) return;
    if (!list.some((item) => item.name.toLowerCase() === name.toLowerCase())) change([...list, {name, state: 'ready', since: 0, uses: 0}]);
    body.querySelector('.check-add input').focus({preventScroll: true});
  };
  draw();
  clearInterval(ticking);
  // The times move on by themselves, unless something is being typed or pressed.
  ticking = setInterval(() => { if (!body.isConnected) clearInterval(ticking); else if (!body.contains(document.activeElement)) draw(); }, 30000);
}
return {open, load, move, next, long, STATES};
})();
