// Tools, Practice, Run planner: how long each task takes and what it is worth; the most points that fit in the
// time, and which task is worth getting faster at. Kept on this device, one list for each league.
globalThis.solarRunPlan = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting, KEY = 'solar-run-plan:', MOST = 12, STEP = 10;
const LIMITS = {points: [0, 200], seconds: [.5, 120], most: [1, 99], works: [1, 100]};
const clean = (text) => String(text || '').replace(/\s+/g, ' ').trim().slice(0, 30), within = (value, [low, high], other) => value !== '' && value !== null && Number.isFinite(Number(value)) ? Math.min(high, Math.max(low, Number(value))) : other;
const worth = (task) => task.points * task.works / 100;
// The most points in [seconds]: how often to do each task. Of plans that score the same, the shortest.
function best(tasks, seconds) {
  const room = Math.round(seconds * STEP), parts = [];
  tasks.forEach((task, index) => {
    const long = Math.max(1, Math.round(task.seconds * STEP));
    if (!(worth(task) > 0)) return;
    // 1, 2, 4 … times at once, which together make every number of times.
    for (let left = Math.min(task.most || Infinity, Math.floor(room / long)), times = 1; left > 0; left -= times, times *= 2) { times = Math.min(times, left); parts.push({index, times, long: long * times, value: worth(task) * times}); }
  });
  const most = new Float64Array(room + 1), took = parts.map(() => new Uint8Array(room + 1));
  parts.forEach((part, at) => { for (let time = room; time >= part.long; time--) { const value = most[time - part.long] + part.value; if (value > most[time] + 1e-9) { most[time] = value; took[at][time] = 1; } } });
  let time = most.findIndex((value) => value >= most[room] - 1e-9);
  const times = tasks.map(() => 0), points = most[room], used = time;
  for (let at = parts.length - 1; at >= 0; at--) if (took[at][time]) { times[parts[at].index] += parts[at].times; time -= parts[at].long; }
  return {times, points, used: used / STEP, left: seconds - used / STEP};
}
// What each task would add if it took a second less, or half its time when it is that short.
const faster = (tasks, seconds, now = best(tasks, seconds)) => tasks.map((task, index) => best(tasks.map((other, at) => at === index ? {...other, seconds: Math.max(.5, other.seconds - 1, other.seconds / 2)} : other), seconds).points - now.points);
const task = (row) => ({name: clean(row?.name), points: within(row?.points, LIMITS.points, 0), seconds: within(row?.seconds, LIMITS.seconds, 5), most: within(row?.most, LIMITS.most, null), works: within(row?.works, LIMITS.works, 100)});
function starters(league) {
  const G = globalThis.solarScoring;
  return (league === 'vex' ? [['Red or blue half', G.PIN, 5], ['Yellow half', G.YELLOW, 7], ['Park', G.PARK, 4, 1]] : league === 'recf' ? [['Cup on your own goal', 3, 5], ['Cup on a neutral goal', 7, 7], ['Cup on the center goal', 10, 9], ['Roller', 6, 4, 4]] : [['Hive tip', 20, 12], ['Ball in the garden', 1, 2], ['Park', 5, 4, 1]])
    .map(([name, points, seconds, most]) => task({name, points, seconds, most}));
}
function load(league) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY + league) || 'null'); } catch {}
  return {period: String(saved?.period || ''), tasks: Array.isArray(saved?.tasks) ? saved.tasks.slice(0, MOST).map(task) : starters(league)};
}
const save = (league, plan) => { try { localStorage.setItem(KEY + league, JSON.stringify(plan)); } catch {} };
const points = (value) => Math.abs(value - Math.round(value)) < .05 ? String(Math.round(value)) : value.toFixed(1), secs = (value) => (Math.abs(value - Math.round(value)) < .05 ? Math.round(value) : value.toFixed(1)) + ' s';
function open(body, league) {
  const plan = load(league), periods = globalThis.solarToolbox.PERIODS[league].filter(([key]) => key !== 'match').map(([key, name, parts]) => ({key, name, seconds: parts[0][1]})), timed = new Map();
  if (!periods.some(({key}) => key === plan.period)) plan.period = (periods.find(({key}) => key === 'driver-skills') || periods.at(-1)).key;
  // Trips timed with the cycle timer, the newest of each name.
  for (const row of globalThis.solarCycles.load(league)) if (row.what) timed.set(row.what, Math.round(10 * S.mean(row.laps)) / 10);
  body.innerHTML = '<div class="run-plan"><div class="run-set"><div class="picks" role="group" aria-label="Which run">' + periods.map(({key, name, seconds}) => '<button type="button" data-period="' + key + '">' + escape(name) + ' <span>' + seconds + ' s</span></button>').join('') + '</div><div class="run-tasks"></div></div><div class="run-found" aria-live="polite"></div></div>';
  const list = body.querySelector('.run-tasks'), out = body.querySelector('.run-found');
  const input = (row, at, key, label) => '<label><small>' + label + '</small><input type="number" inputmode="decimal" data-key="' + key + '" data-at="' + at + '" min="' + LIMITS[key][0] + '" max="' + LIMITS[key][1] + '" step="' + (key === 'seconds' ? .1 : 1) + '" value="' + (row[key] ?? '') + '"' + (key === 'most' ? ' placeholder="Any"' : '') + '></label>';
  function controls() {
    body.querySelectorAll('[data-period]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.period === plan.period)));
    const free = [...timed].filter(([name]) => !plan.tasks.some((row) => row.name === name));
    list.innerHTML = plan.tasks.map((row, at) => '<div class="run-task"><input type="text" data-key="name" data-at="' + at + '" maxlength="30" value="' + escape(row.name) + '" placeholder="Task" aria-label="Task ' + (at + 1) + '" autocomplete="off">' + input(row, at, 'points', 'Points') + input(row, at, 'seconds', 'Seconds') + input(row, at, 'most', 'At most') + input(row, at, 'works', 'Works, %') +
      '<button type="button" class="round-button small" data-drop="' + at + '" aria-label="Remove ' + escape(row.name || 'this task') + '">−</button></div>').join('') + '<div class="tool-actions">' + (plan.tasks.length < MOST ? '<button type="button" class="quiet-button" data-more>Add a task</button>' + free.slice(-5).map(([name, seconds]) => '<button type="button" class="quiet-button" data-timed="' + escape(name) + '" title="From the cycle timer">' + escape(name) + ', ' + secs(seconds) + '</button>').join('') : '') + '<button type="button" class="quiet-button" data-reset>Start over</button></div>';
  }
  function show() {
    const {seconds} = periods.find(({key}) => key === plan.period), tasks = plan.tasks, found = best(tasks, seconds), gains = faster(tasks, seconds, found), top = Math.max(0, ...gains);
    const rows = tasks.map((row, index) => ({row, index, times: found.times[index], gain: gains[index], total: found.times[index] * worth(row), rate: worth(row) / row.seconds}));
    out.innerHTML = '<div class="run-total"><b>' + points(found.points) + '</b><span>points in ' + secs(found.used) + '</span></div>' +
      '<div class="run-strip" role="img" aria-label="' + escape(rows.filter((row) => row.times).map((row) => row.times + ' × ' + (row.row.name || 'Task')).join(', ')) + '">' + rows.filter((row) => row.times).map((row) => Array.from({length: Math.min(row.times, 60)}, () => '<i style="--share:' + (row.row.seconds * Math.max(1, row.times / 60)) + ';--tone:' + (row.index % 4) + '" title="' + escape(row.row.name || 'Task') + '"></i>').join('')).join('') + (found.left > .05 ? '<u style="--share:' + found.left + '" title="' + secs(found.left) + ' left"></u>' : '') + '</div>' +
      S.table(rows, [
        {key: 'name', label: 'Task', text: true, sort: (entry) => entry.row.name, format: (entry) => '<b class="run-tone" style="--tone:' + (entry.index % 4) + '">' + escape(entry.row.name || 'Task ' + (entry.index + 1)) + '</b>'},
        {key: 'times', label: 'Times', format: (entry) => '<b>' + entry.times + '</b>'},
        {key: 'total', label: 'Points', format: (entry) => points(entry.total)},
        {key: 'rate', label: 'Points a second', format: (entry) => entry.rate.toFixed(2)},
        {key: 'gain', label: 'One second faster', title: 'Points the whole run gains when this task takes a second less', format: (entry) => entry.gain > .05 ? (entry.gain >= top - .05 ? '<b>' : '') + '+' + points(entry.gain) + (entry.gain >= top - .05 ? '</b>' : '') : '0'},
      ], {id: 'run-plan', sort: 'total', down: true, limit: MOST});
  }
  const changed = () => { save(league, plan); show(); };
  body.oninput = (event) => {
    const {key, at} = event.target.dataset;
    if (!key) return;
    plan.tasks[at] = task({...plan.tasks[at], [key]: event.target.value});
    changed();
  };
  // A number out of its limits is written the way it is counted.
  body.onchange = (event) => { const {key, at} = event.target.dataset; if (key && key !== 'name') event.target.value = plan.tasks[at][key] ?? ''; };
  body.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.period) plan.period = button.dataset.period;
    else if (button.dataset.drop) plan.tasks.splice(Number(button.dataset.drop), 1);
    else if ('more' in button.dataset) plan.tasks.push(task({points: 5}));
    else if (button.dataset.timed) plan.tasks.push(task({name: button.dataset.timed, points: 5, seconds: timed.get(button.dataset.timed)}));
    else if ('reset' in button.dataset) plan.tasks = starters(league);
    else return;
    controls();
    changed();
    if ('more' in button.dataset) list.querySelectorAll('.run-task')[plan.tasks.length - 1]?.querySelector('input').focus();
  };
  S.forget('run-plan');
  controls();
  show();
}
return {open, best, faster, load};
})();
