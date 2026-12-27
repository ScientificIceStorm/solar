// Tools: checklists for the pit, the day before and inspection. Kept on this device, one set for each league.
globalThis.solarPit = (() => {
const LISTS = {match: 'Every match', pack: 'Packing', inspect: 'Inspection'};
const USUAL = {
  vex: {
    match: ['Fresh battery in', 'Controller charged', 'Air tanks full', 'Right autonomous chosen', 'Robot set to its start', 'Motors have cooled', 'Screws and wheels tight', 'Number plates in the right color', 'Partner knows the plan'],
    pack: ['Robot', 'Batteries and charger', 'Controllers and cables', 'Air pump', 'Laptop with the code', 'Tools', 'Spare motors and cables', 'Spare screws, nuts and spacers', 'Zip ties and rubber bands', 'Number plates', 'Notebook', 'Safety glasses for everyone', 'Extension cord'],
    inspect: ['Fits the starting size', 'Number plates on', 'No sharp edges', 'Cables tucked in', 'Brain and radio up to date', 'Power button easy to reach', 'Motors counted'],
  },
  ftc: {
    match: ['Fresh battery in', 'Driver Station charged', 'Gamepads plugged in', 'Right autonomous chosen', 'Robot set to its start', 'Motors have cooled', 'Belts and wheels tight', 'Alliance color showing', 'Partner knows the plan'],
    pack: ['Robot', 'Batteries and charger', 'Driver Station and gamepads', 'Laptop with the code', 'Tools', 'Spare servos and motors', 'Spare screws and belts', 'Zip ties and tape', 'Portfolio', 'Safety glasses for everyone', 'Extension cord'],
    inspect: ['Fits the starting size', 'Team number showing', 'No sharp edges', 'Wires tucked in', 'Apps up to date', 'Main switch easy to reach', 'Battery held in place'],
  },
};
USUAL.recf = USUAL.vex;
const KEY = 'solar-checklist:', clean = (text) => String(text || '').replace(/\s+/g, ' ').trim().slice(0, 80);
// What is kept: the items and what is ticked. Anything odd in it is left out.
function load(league) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY + league) || 'null'); } catch {}
  return Object.fromEntries(Object.keys(LISTS).map((list) => {
    const kept = Array.isArray(saved?.[list]) ? saved[list].filter((item) => clean(item?.text)).slice(0, 60).map((item) => ({text: clean(item.text), done: item.done === true})) : null;
    return [list, kept || USUAL[league][list].map((text) => ({text, done: false}))];
  }));
}
const save = (league, lists) => { try { localStorage.setItem(KEY + league, JSON.stringify(lists)); } catch {} };
let chosen = 'match';
function open(body, league) {
  const lists = load(league);
  let editing = false;
  const usual = () => { const own = USUAL[league][chosen]; return lists[chosen].length === own.length && lists[chosen].every((item, at) => item.text === own[at]); };
  function draw() {
    const items = lists[chosen], done = items.filter((item) => item.done).length, all = items.length > 0 && done === items.length;
    body.innerHTML = '<div class="tool-bar"><span class="picks" role="group" aria-label="Which list">' + Object.entries(LISTS).map(([key, name]) => '<button type="button" data-list="' + key + '" aria-pressed="' + (key === chosen) + '">' + name + '</button>').join('') + '</span></div>' +
      '<div class="checklist' + (editing ? ' editing' : '') + '"><div class="check-head"><p class="check-count' + (all ? ' all' : '') + '" role="status"><b>' + done + '</b> of ' + items.length + '</p><span>' + (editing && !usual() ? '<button type="button" class="quiet-button" data-usual>Original list</button>' : '') + (editing ? '' : '<button type="button" class="quiet-button" data-again' + (done ? '' : ' disabled') + '>Start over</button>') + '<button type="button" class="' + (editing ? 'solid-button' : 'quiet-button') + '" data-edit>' + (editing ? 'Done' : 'Edit') + '</button></span></div><ul>' +
      items.map((item, at) => '<li>' + (editing ? '<span>' + escape(item.text) + '</span><button type="button" class="round-button" data-drop="' + at + '" aria-label="Remove ' + escape(item.text) + '">−</button>' :
        '<button type="button" role="checkbox" aria-checked="' + item.done + '" data-check="' + at + '"><i aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 12.6l4 4 8-9"/></svg></i><span>' + escape(item.text) + '</span></button>') + '</li>').join('') + '</ul>' +
      (editing ? '<form class="check-add"><input type="text" maxlength="80" placeholder="Add something" aria-label="Add something" autocomplete="off"><button class="solid-button">Add</button></form>' : '') + '</div>';
  }
  const change = () => { save(league, lists); draw(); };
  body.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const {list, check, drop} = button.dataset;
    if (list) { chosen = list; draw(); body.querySelector('[data-list="' + list + '"]').focus({preventScroll: true}); }
    else if (check !== undefined) {
      // Only this row changes, so its tick can draw itself.
      const item = lists[chosen][check], items = lists[chosen];
      item.done = !item.done;
      save(league, lists);
      button.setAttribute('aria-checked', String(item.done));
      const done = items.filter((other) => other.done).length, tally = body.querySelector('.check-count');
      tally.innerHTML = '<b>' + done + '</b> of ' + items.length;
      tally.classList.toggle('all', done === items.length);
      body.querySelector('[data-again]').disabled = !done;
    }
    else if (drop !== undefined) { lists[chosen].splice(Number(drop), 1); change(); }
    else if (button.matches('[data-again]')) { lists[chosen].forEach((item) => { item.done = false; }); change(); }
    else if (button.matches('[data-edit]')) { editing = !editing; draw(); body.querySelector('[data-edit]').focus({preventScroll: true}); }
    else if (button.matches('[data-usual]')) { lists[chosen] = USUAL[league][chosen].map((text) => ({text, done: false})); change(); }
  };
  body.onsubmit = (event) => {
    event.preventDefault();
    const text = clean(event.target.querySelector('input').value);
    if (!text || lists[chosen].length >= 60) return;
    lists[chosen].push({text, done: false});
    change();
    body.querySelector('.check-add input').focus({preventScroll: true});
  };
  draw();
}
return {open, load, save, LISTS, USUAL};
})();
