// skyloft.tech/streams: where every played event's video stands. Ready, being read, found but not timed, or not found.
globalThis.solarIndexing = (() => {
const STATES = [['ready', 'Ready to watch'], ['reading', 'Reading now'], ['found', 'Video found, matches not timed yet'], ['none', 'No video found yet']];
const DAY = 864e5, SHOWN = 40;
const text = (value) => String(value ?? '').replace(/[&<>"']/g, (sign) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[sign]);
const count = (value) => value.toLocaleString('en-US'), some = (value, one) => count(value) + ' ' + one + (value === 1 ? '' : one === 'match' ? 'es' : 's');
const leagueOf = (sku) => /^FTC/.test(sku) ? 'ftc' : /^ACH/.test(sku) ? 'recf' : 'vex';
// One row for every event that has been played, newest first. [videos]: event → its videos; [played]: event →
// how many matches it had; [marks]: what the reader placed from the video itself; [working]: what it is on now.
function rows({calendar, videos = {}, played = new Map(), marks = {}, working = []}, now = Date.now()) {
  const reading = new Map(working.filter((item) => item.sku && ['indexing', 'live', 'checking'].includes(item.state)).map((item) => [item.sku, item]));
  return calendar.filter((event) => Date.parse(event.start) < now && !/cancell?ed/i.test(event.name)).map((event) => {
    const list = (videos[event.sku] || []).filter((video) => !video.gone), total = played.get(event.sku) || 0;
    const placed = Math.max(marks[event.sku]?.matches || 0, list.reduce((sum, video) => sum + Math.max(video.placed || 0, video.matches || 0), 0)), job = reading.get(event.sku);
    return {event, total, placed: total ? Math.min(placed, total) : placed, videos: Math.max(list.length, marks[event.sku]?.videos || 0), job, state: job ? 'reading' : placed ? 'ready' : list.length ? 'found' : 'none'};
  // An event without results or video has nothing to index.
  }).filter((row) => row.total || row.videos || row.job).sort((a, b) => Date.parse(b.event.start) - Date.parse(a.event.start) || b.total - a.total);
}
// What the reader is doing, in one line.
function health(status, now = Date.now()) {
  if (!status) return {on: false, say: 'The video reader has not checked in.'};
  const clock = (at) => new Date(at).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}), back = status.at + (status.paused || 0) * 1000;
  if (now - status.at > 5 * 6e4) return {on: false, say: 'The video reader is off. It last ran ' + new Date(status.at).toLocaleDateString([], {month: 'short', day: 'numeric'}) + ' at ' + clock(status.at) + '.'};
  const busy = (status.working || []).filter((item) => ['indexing', 'live', 'checking'].includes(item.state)).length, waiting = (status.working || []).length - busy;
  if (status.paused && back > now) return {on: false, say: 'YouTube asked the video reader to slow down. It starts again ' + (back - now > DAY / 2 ? new Date(back).toLocaleDateString([], {weekday: 'long'}) + ' ' : '') + 'at ' + clock(back) + '.'};
  if (busy) return {on: true, say: 'Reading ' + some(busy, 'video') + ' now' + (waiting ? ', ' + count(waiting) + ' waiting' : '') + '.'};
  return {on: true, say: waiting ? some(waiting, 'video') + ' waiting to be read.' : status.pastLeft ? 'Looking for videos of ' + some(status.pastLeft, 'older event') + '.' : 'Caught up. Watching for new videos.'};
}

function open(root) {
  let league = 'vex', state = '', words = '', shown = SHOWN, turn = 0;
  try { league = localStorage.getItem('solar-league') || 'vex'; } catch {}
  if (!['vex', 'recf', 'ftc'].includes(league)) league = 'vex';
  const get = async (path) => { const answer = await fetch('/api/' + path); if (!answer.ok) throw new Error(path + ': ' + answer.status); return answer.json(); };
  const seasons = {}, saved = new Map(), $ = (name) => root.querySelector('[data-ix=' + name + ']');
  let live = {events: {}, status: null}, all = [];
  const season = async () => {
    if (!seasons.vex) {
      const {seasons: list} = await get('seasons'), year = (item) => Number(/20\d{2}/.exec(item.name)?.[0]) || 0, own = (pattern) => list.filter((item) => pattern.test(item.id) && year(item) <= new Date().getFullYear()).sort((a, b) => year(b) - year(a) || b.id - a.id)[0]?.id;
      Object.assign(seasons, {vex: own(/^\d{1,5}$/), recf: own(/^90\d{4}$/) || 902026, ftc: own(/^70\d{4}$/) || 702026});
    }
    return seasons[league];
  };
  const load = async () => {
    const id = await season();
    if (!saved.has(id) || Date.now() - saved.get(id).at > 3e5) {
      const [calendar, streams, trends] = await Promise.all([get('events?seasonId=' + id), get('streams?seasonId=' + id).catch(() => ({})), get('trends?seasonId=' + id).catch(() => null)]);
      const at = trends?.eventColumns?.indexOf('matches') ?? -1;
      saved.set(id, {at: Date.now(), calendar, videos: streams.events || {}, generated: streams.generated, played: new Map(at < 0 ? [] : Object.entries(trends.events || {}).map(([sku, stats]) => [sku, stats[at]]))});
    }
    return saved.get(id);
  };
  const line = ({event, total, placed, videos, job, state: now}) => {
    const name = '<a href="/event/' + encodeURIComponent(event.sku) + (videos ? '#watch' : '') + '">' + text(event.name) + '</a>', place = [new Date(event.start).toLocaleDateString('en-US', {month: 'short', day: 'numeric', timeZone: 'UTC'}), [event.location?.city, event.location?.region || event.location?.country].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
    const say = now === 'reading' ? (job.state === 'live' ? 'Live' : 'Reading') + (job.detail ? ' · ' + job.detail : '') : now === 'ready' ? (total ? count(placed) + ' of ' + some(total, 'match') : some(placed, 'match')) : now === 'found' ? some(videos, 'video') + ', not timed yet' : 'No video';
    return '<li data-state="' + now + '"><span>' + name + '<small>' + text(place) + '</small></span><span class="ix-say">' + text(say) + (total && now !== 'none' ? '<i style="--done:' + (100 * placed / total).toFixed(0) + '%"></i>' : '') + '</span></li>';
  };
  const draw = () => {
    const find = words.toLowerCase().split(/\s+/).filter(Boolean), found = all.filter((row) => (!state || row.state === state) && find.every((word) => (row.event.name + ' ' + row.event.sku + ' ' + Object.values(row.event.location || {}).join(' ')).toLowerCase().includes(word)));
    const by = (key) => all.filter((row) => row.state === key).length, told = health(live.status);
    $('health').innerHTML = '<i class="' + (told.on ? 'on' : '') + '"></i>' + text(told.say);
    $('tiles').innerHTML = STATES.map(([key, name]) => '<button type="button" class="ix-tile" data-state="' + key + '" aria-pressed="' + (state === key) + '"><b>' + count(by(key)) + '</b><span>' + name + '</span></button>').join('');
    $('bar').innerHTML = STATES.map(([key]) => '<i data-state="' + key + '" style="flex:' + by(key) + '"></i>').join('');
    $('list').innerHTML = found.length ? found.slice(0, shown).map(line).join('') : '<li class="ix-none">' + (state === 'reading' && !words ? 'Nothing is being read right now.' : 'No events match.') + '</li>';
    $('more').hidden = found.length <= shown;
    $('count').textContent = some(found.length, 'event') + ' · ' + some(found.reduce((sum, row) => sum + row.placed, 0), 'match') + ' ready';
    root.querySelectorAll('[data-league]').forEach((button) => button.setAttribute('aria-pressed', button.dataset.league === league));
  };
  const refresh = async () => {
    const own = ++turn;
    try {
      const [file, marks] = await Promise.all([load(), fetch('/api/stream-marks', {cache: 'no-store'}).then((answer) => answer.ok ? answer.json() : null).catch(() => null)]);
      if (own !== turn) return;
      if (marks) live = marks;
      all = rows({...file, marks: live.events || {}, working: (live.status?.working || []).filter((item) => item.sku && leagueOf(item.sku) === league)});
      root.removeAttribute('aria-busy'); draw();
    } catch (error) { console.warn(error); if (own === turn && !all.length) $('health').textContent = 'The list could not load. Trying again.'; }
  };
  root.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.league) { if (button.dataset.league === league) return; league = button.dataset.league; try { localStorage.setItem('solar-league', league); } catch {} all = []; shown = SHOWN; root.setAttribute('aria-busy', 'true'); root.querySelectorAll('[data-league]').forEach((one) => one.setAttribute('aria-pressed', one === button)); refresh(); }
    else if (button.dataset.state) { state = state === button.dataset.state ? '' : button.dataset.state; shown = SHOWN; draw(); root.querySelector('.ix-tile[data-state=' + button.dataset.state + ']').focus(); }
    else if (button.dataset.ix === 'more') { shown += 80; draw(); }
  });
  root.addEventListener('input', (event) => { if (event.target.type === 'search') { words = event.target.value; shown = SHOWN; draw(); } });
  refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, 20000);
}
return {rows, health, open};
})();
if (globalThis.document) { const root = document.getElementById('indexing'); if (root) solarIndexing.open(root); }
