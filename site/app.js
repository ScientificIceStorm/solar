const $ = (id) => document.getElementById(id);
const ui = Object.fromEntries(
  'title searchForm search season grade region lookup count status results pagination range previous next detail home browse footer homeForm homeQuery browsePanel'.split(' ').map((id) => [id, $(id)])
);
const views = {
  skills: ['World Skills', 'Search teams…'],
  teams: ['Teams', 'Team number, name, or school…'],
  events: ['Events', 'Event, city, or team that won…'],
};
const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
// The seasons of the RECF and of FTC have numbers of their own, far above VEX's (scripts/find-recf.mjs, find-ftc.mjs).
const isRecf = (season) => /^90\d{4}$/.test(season), isFtc = (season) => /^70\d{4}$/.test(season), isVex = (season) => !isRecf(season) && !isFtc(season);
// What the RECF calls the autonomous half of a Skills score.
const autoWord = (season) => isRecf(season) ? 'Coding' : 'Autonomous';
const locationText = (item = {}) => [item.city, item.region, item.country].map((part) => String(part || '').trim()).filter((part, at, all) => part && part !== all[at - 1]).join(', ');
// World Skills shows 100 teams a page, team rankings 50.
const pageSizeFor = () => view === 'skills' ? 100 : 50;
let skillsEvents = new Map();
let view = 'skills';
let rows = [];
let page = 0;
let loadId = 0;
let detailId = 0;
let listError = '';
let loading = false;
let seasonsReady = false;
// Season numbers behind the Teams table and the finished events, once they have loaded.
let teamExtras;
let eventStats;
let eventRefreshTimer;
let teamReplayObserver;
let disconnectEventIndicator;
let browseRefreshTimer;
let webcastIndex = {};
// Events of the season on screen that have a livestream or recording (watch.js).
let watchable;
let ratingIndexUpdating = false;
let ratingDataThrough = null;
const pendingApi = new Map();
// How teams played in matches ScoutVision has analyzed: {seasonId, teams: {number: {rating, matches}}}.
let scoutRatings;
const loadScoutRatings = () => scoutRatings ||= fetch('/scoutvision/ratings.json', {signal: AbortSignal.timeout(10000)})
  .then((response) => { if (!response.ok) throw new Error(); return response.json(); })
  .catch(() => { scoutRatings = undefined; return null; });
const scoutTitle = 'From matches ScoutVision has analyzed. 50 is an average team.';
const isRatingView = () => view === 'teams';

const fullDates = new Intl.DateTimeFormat(undefined, {month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'});
// Puts right what the sources get wrong. Some teams register their number as their name, which would then stand
// twice everywhere.
function tidy(data) {
  for (const team of [...(Array.isArray(data?.rows) ? data.rows : []), data?.team]) {
    const number = team?.teamNumber || team?.number;
    if (number && typeof team.teamName === 'string' && team.teamName.trim().toUpperCase() === number.toUpperCase()) team.teamName = '';
  }
  // Results an organizer enters again stay up twice for a while, the newer copy with the higher id.
  if ((data?.team || data?.event) && Array.isArray(data.matches)) {
    const kept = new Map(), keyOf = (match) => match.completed && match.alliances?.every((side) => side.teams?.length) ? JSON.stringify([match.event?.id, match.division?.id, match.round, match.instance, match.matchNumber, match.started || match.scheduled, match.alliances.map((side) => [side.color, side.score, side.teams.map((team) => team.number).sort()])]) : null;
    for (const match of data.matches) { const key = keyOf(match); if (key && !(kept.get(key) > match.id)) kept.set(key, match.id); }
    data.matches = data.matches.filter((match) => { const key = keyOf(match); return !key || kept.get(key) === match.id; });
  }
  // Playoffs are often posted without a time, and then not marked as played either.
  for (const match of data?.team || data?.event ? data.matches || [] : []) {
    if (match.completed || match.started || match.scheduled || match.alliances?.length !== 2 || !/^(round|quarter|semi|final)/.test(match.round || '') || !match.alliances.every((side) => side.score >= 0) || !match.alliances.some((side) => side.score > 0)) continue;
    match.completed = true;
    match.after ||= data.matches.reduce((last, other) => { const at = other.event?.id === match.event?.id && (other.started || other.scheduled) || ''; return at > last ? at : last; }, '') || match.event?.start || null;
  }
  return data;
}
function api(path, params, {quick = false} = {}) {
  const query = params ? '?' + new URLSearchParams(params) : '';
  const key = path + query;
  if (!pendingApi.has(key)) {
    const answer = (path === 'openskill' ? ratings(query, quick) : fetchApi(path, query, quick)).then(tidy);
    pendingApi.set(key, answer);
    // Several parts of a page use the ratings, one after another; they share one download.
    answer.then((data) => { setTimeout(() => pendingApi.delete(key), path === 'openskill' && !data.updating ? 6e5 : 0); }, () => pendingApi.delete(key));
  }
  return pendingApi.get(key);
}

// The team ratings are the largest thing the site loads. The scheduled job also writes them in a
// small form (field names once, then one list per team); seasons without it use the full file.
const noSmallRatings = new Set();
async function ratings(query, quick) {
  if (!noSmallRatings.has(query)) {
    const data = await fetch('/api/ratings' + query, {signal: AbortSignal.timeout(quick ? 10000 : 25000)}).then((response) => {
      if (response.status === 404) noSmallRatings.add(query);
      return response.ok ? response.json() : null;
    }).catch(() => null);
    if (data?.columns) return openRatings(data);
  }
  return fetchApi('openskill', query, quick);
}
function openRatings({columns, skill, componentRanks, rows, ...rest}) {
  const pick = (names, row, from) => { const out = {}; for (let at = 0; at < names.length; at++) out[names[at]] = row[from + at] ?? undefined; return out; };
  const skillAt = columns.length, ranksAt = skillAt + skill.length;
  return {...rest, rows: rows.map((row) => ({...pick(columns, row, 0),
    skill: row[skillAt] == null ? undefined : pick(skill, row, skillAt), componentRanks: pick(componentRanks, row, ranksAt)}))};
}

// Answers from the last few minutes, so a page seen a moment ago opens at once. Live pages still
// ask again on their own timers.
const recentAnswers = new Map();
function recentApi(path, params, minutes = 2) {
  const key = path + '?' + new URLSearchParams(params);
  const saved = recentAnswers.get(key);
  if (saved && Date.now() - saved.at < minutes * 60000) return saved.promise;
  const promise = api(path, params);
  recentAnswers.set(key, {promise, at: Date.now()});
  while (recentAnswers.size > 40) recentAnswers.delete(recentAnswers.keys().next().value);
  // Failures and unfinished answers are not worth keeping.
  promise.then((data) => { if (data?.partial || data?.updating || data?.matchesStale) recentAnswers.delete(key); },
    () => recentAnswers.delete(key));
  return promise;
}

// Most API calls retry quietly (the page keeps its loading skeleton) when the data service is
// slow, rate-limited or briefly down, and falls back to the last copy this browser saw. Only a
// request that keeps failing with nothing saved reaches the page as an error.
const API_RETRY_DELAYS = [1200, 2500, 4500, 7000];
const transientStatus = (status) => status === 0 || status === 408 || status === 425 || status === 429 || status >= 500;
function savedApi(key) {
  try { return JSON.parse(localStorage.getItem('solarApi:' + key) || 'null'); } catch { return null; }
}
function saveApi(key, data) {
  if (key.startsWith('openskill')) return; // Far over the limit below.
  try {
    const text = JSON.stringify(data);
    if (text.length < 400000) localStorage.setItem('solarApi:' + key, text);
  } catch {
    // Storage full: drop older saved responses and try once more.
    try {
      Object.keys(localStorage).filter((k) => k.startsWith('solarApi:')).slice(0, 20).forEach((k) => localStorage.removeItem(k));
      localStorage.setItem('solarApi:' + key, JSON.stringify(data));
    } catch {}
  }
}
// Storage can be blocked outright; the site works without it.
function stored(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
async function fetchApi(path, query, quick) {
  const key = path + query;
  // Asking again is no use while this device knows that it has no connection.
  const retryDelays = quick || navigator.onLine === false ? [] : API_RETRY_DELAYS;
  let lastError;
  for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
    let status = 0;
    try {
      const response = await fetch('/api/' + path + query, {signal: AbortSignal.timeout(quick ? 10000 : 25000)});
      status = response.status;
      const data = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null;
      if (response.ok && data) {
        if (response.headers.get('X-Solar-Saved-Results') === '1') data.matchesStale = true;
        if (!data.updating && !data.partial && !data.matchesStale) saveApi(key, data);
        return data;
      }
      lastError = new Error(data?.error || 'Could not load data.');
      lastError.status = status;
      // A success status with an unreadable body is a broken response, worth asking again.
      if (!response.ok && !transientStatus(status)) throw lastError;
    } catch (error) {
      if (error === lastError) {
        if (status >= 400 && !transientStatus(status)) throw error;
      } else lastError = error instanceof TypeError ? new Error(navigator.onLine === false ? 'You are offline.' : 'SolarScout could not be reached.') :
        error.name === 'TimeoutError' ? new Error('This is taking too long to load.') : error;
    }
    // After a second failure, a copy this browser already has beats a longer wait.
    if (attempt >= 1 && savedApi(key)) break;
    if (attempt < retryDelays.length) await new Promise((resolve) => setTimeout(resolve, retryDelays[attempt]));
  }
  const saved = savedApi(key);
  if (saved) return path === 'event' && Array.isArray(saved.matches)
    ? {...saved, matchesStale: true} : saved;
  throw lastError || new Error('Could not load data.');
}

// Shimmering placeholder rows while a list loads, shaped like the table that's coming.
const skeletonColumns = {
  skills: ['', 'Team', 'Region', 'Set at', 'Driver', 'Autonomous', 'Score'],
  teams: ['', 'Team', 'Region', 'Matches', 'OpenSkill', 'Solar score'],
  events: ['', 'Event', 'Dates'],
};
function skeletonTable(columns, rows = 9) {
  const widths = [24, 130, 90, 150, 40, 40, 48];
  const cell = (k, r) => '<td><span class="sk" style="width:' + Math.round(widths[k % widths.length] * (0.75 + ((r * 7 + k * 3) % 5) / 10)) + 'px"></span></td>';
  return '<div class="table-wrap skeleton" role="status" aria-label="Loading"><table><thead><tr>' +
    columns.map((label) => '<th scope="col">' + escape(label) + '</th>').join('') + '</tr></thead><tbody>' +
    Array.from({length: rows}, (_, r) => '<tr>' + columns.map((_, k) => cell(k, r)).join('') + '</tr>').join('') +
    '</tbody></table></div>';
}
// A new list, filter or page starts at the top of the data.
function scrollListToTop() {
  ui.results.scrollTo(0, 0);
}
// The ranking tables scroll inside the page; the wheel works over the title and filters too.
addEventListener('wheel', (event) => {
  if (event.ctrlKey || !document.body.classList.contains('list-view') ||
      event.target.closest?.('#results, .select-list, dialog, #profilePanel, .platforms-menu')) return;
  ui.results.scrollBy({top: event.deltaY * (event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? innerHeight : 1), behavior: 'instant'});
}, {passive: true});
function showListSkeleton() {
  ui.status.textContent = '';
  ui.pagination.hidden = true;
  ui.results.innerHTML = skeletonTable(skeletonColumns[view] || skeletonColumns.skills);
}

function status(message, retry, label = 'Retry') {
  ui.status.textContent = message;
  if (retry) {
    const button = document.createElement('button');
    button.textContent = label;
    button.type = 'button';
    button.addEventListener('click', retry);
    ui.status.append(' ', button);
  }
}

// FTC has no Skills: leaves out the choices about them.
const withoutSkills = (entries) => entries.filter(([key]) => !isFtc(ui.season.value) || !['skills', 'both'].includes(key));
function switchView() {
  clearTimeout(browseRefreshTimer);
  const [route, ...routeParts] = location.hash.slice(1).split('/').map((part) => { try { return decodeURIComponent(part); } catch { return part; } });
  const detail = location.pathname.match(/^\/(team|event)\/([a-z0-9-]+)$/i);
  if (!detail) document.title = 'solarscout.';
  const map = !detail && route === 'map', insights = !detail && route === 'insights';
  // Signed in, the front page is your dashboard (profile.js remembers the sign-in).
  const account = !detail && (route === 'account' || (!route && stored('solar-signed-in') === '1'));
  $('mapView').hidden = !map;
  $('accountView').hidden = !account;
  $('insightsView').hidden = !insights;
  const watching = !detail && route === 'watch';
  $('watchView').hidden = !watching;
  // Screens left behind would keep playing.
  if (!watching && $('watchRoot').querySelector('.wall')) $('watchRoot').textContent = '';
  const tools = !detail && route === 'tools';
  $('toolsView').hidden = !tools;
  ui.home.hidden = Boolean(detail) || map || account || insights || watching || tools || Object.hasOwn(views, route);
  ui.browse.hidden = Boolean(detail) || !Object.hasOwn(views, route);
  ui.detail.hidden = !detail;
  // The ranking tables hold the header still and scroll only their data (see styles.css); Events is
  // a normal page, so its sections can open as far down as they need.
  // A page with its own search bar does not need the second one in the masthead.
  document.body.classList.toggle('own-search', map || !ui.browse.hidden);
  document.body.classList.toggle('list-view', !ui.browse.hidden && route !== 'events');
  ui.browsePanel.dataset.view = route;
  if (!detail) {
    detailId++;
    clearTimeout(eventRefreshTimer);
    teamReplayObserver?.disconnect();
  }
  ui.footer.hidden = !ui.home.hidden;
  document.body.classList.toggle('home-view', !ui.home.hidden);
  document.querySelectorAll('nav a').forEach((link) => link.removeAttribute('aria-current'));
  if (detail) {
    if (leagueOnPage()) { if (seasonsReady) setLeague(leagueOnPage()); else showLeague(leagueOnPage()); }
    document.querySelector('nav a[href="/#' + detail[1] + 's"]')?.setAttribute('aria-current', 'page');
    syncNav();
    if (detail[1] === 'event' || seasonsReady || /^\d+$/.test(new URLSearchParams(location.search).get('season') || '')) {
      loadDetail(detail[1], detail[2]);
    }
    return;
  }
  if (account) {
    syncNav();
    window.solarAccount?.show();
    return;
  }
  if (map) {
    document.querySelector('.top-nav a[href="/#map"]').setAttribute('aria-current','page');
    loadCaliforniaMap(seasonsReady ? ui.season.value : '', (seasonId) => api('events', {seasonId}));
    syncNav();
    return;
  }
  if (insights) {
    document.title = 'Insights · solarscout.';
    document.querySelector('.top-nav a[href="/#insights"]').setAttribute('aria-current', 'page');
    syncNav();
    if (!seasonsReady) return;
    populateTeamSeasons($('insightSeason'), ui.season.value);
    solarInsights.open($('insightsRoot'), {season: ui.season.value, tab: routeParts[0], args: routeParts.slice(1)});
    return;
  }
  if (tools) {
    document.title = 'Tools · solarscout.';
    document.querySelector('.top-nav a[href="/#tools"]').setAttribute('aria-current', 'page');
    syncNav();
    if (seasonsReady) solarToolbox.open($('toolsRoot'), {season: ui.season.value, tab: routeParts[0], args: routeParts.slice(1)});
    return;
  }
  if (watching) {
    document.title = 'Watch · solarscout.';
    document.querySelector('.top-nav a[href="/#events"]').setAttribute('aria-current', 'page');
    syncNav();
    if (!seasonsReady) return;
    populateTeamSeasons($('watchSeason'), ui.season.value);
    const root = $('watchRoot'), season = ui.season.value;
    if (!root.firstElementChild) root.innerHTML = skeletonTable(['', '', '', ''], 6);
    recentApi('events', {seasonId: season}, 10).then((events) => routeParts[0] === 'wall' ? solarWall.open(root, season, events, routeParts.slice(1)) : solarWatch.all(root, season, events), () => { root.innerHTML = '<p class="status" role="status">The videos could not load. Reload to try again.</p>'; });
    return;
  }
  if (!ui.home.hidden) {
    syncNav();
    if (seasonsReady) solarLists.home($('homeBoard'), ui.season.value);
    return;
  }
  // FTC has no Skills.
  if (route === 'skills' && isFtc(ui.season.value)) { history.replaceState(history.state, '', '/#teams'); switchView(); return; }
  view = route;
  const [title, placeholder] = views[view];
  const recf = isRecf(ui.season.value);
  ui.title.textContent = recf && view === 'skills' ? 'Solo Matches' : title;
  ui.search.placeholder = placeholder;
  ui.search.setAttribute('aria-label', placeholder.replace('…', ''));
  ui.search.value = '';
  ui.lookup.hidden = view !== 'teams';
  ui.grade.querySelector('[value="All"]').hidden = view === 'skills';
  ui.grade.value = view === 'skills' ? 'High School' : 'All';
  // The RECF does not say which teams are in middle school; its events do. FTC has one list for all.
  ui.grade.hidden = isFtc(ui.season.value) || recf && view !== 'events';
  for (const id of ['teamQuick', 'teamView']) $(id).hidden = view !== 'teams';
  $('eventLevel').hidden = view !== 'events';
  if (view === 'teams') {
    if (isFtc(ui.season.value)) { if (solarLists.choice.view === 'skills') solarLists.choice.view = 'overview'; if (solarLists.choice.quick === 'both') solarLists.choice.quick = ''; }
    $('teamQuick').innerHTML = solarLists.options(withoutSkills(Object.entries(solarLists.QUICK)), solarLists.choice.quick);
    $('teamView').innerHTML = solarLists.options(withoutSkills(Object.entries(solarLists.VIEWS)), solarLists.choice.view);
  } else if (view === 'events') {
    $('eventLevel').innerHTML = solarLists.options([['', ['Every kind']], ...solarLists.levels(ui.season.value).map((level) => [level, [level]])], solarLists.eventFilter.level);
  }
  ui.browsePanel.classList.toggle('calendar-mode', view === 'events');
  document.querySelectorAll('nav a').forEach((link) => {
    if (link.hash === '#' + view) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  if (seasonsReady) loadRows();
  syncNav();
}

let seasonRequest;
let seasonAttempts = 0;
let seasonTimer;
function initialize() {
  if (seasonsReady) return Promise.resolve();
  clearTimeout(seasonTimer);
  return seasonRequest ||= loadSeasons().finally(() => { seasonRequest = undefined; });
}

// Each competition has its own seasons, and everything on the page follows the season.
const LEAGUES = {
  vex: {name: 'VEX V5 Robotics Competition', source: 'VEX Events', link: 'https://www.robotevents.com/'},
  recf: {name: 'RECF Achieve', source: 'RECF Events', link: 'https://recfevents.org/'},
  ftc: {name: 'FIRST Tech Challenge', source: 'FTCScout', link: 'https://ftcscout.org/'},
};
let leagues = {vex: [], recf: [], ftc: []};
function setLeague(name) {
  const league = leagues[name]?.length ? name : 'vex';
  if (ui.season.dataset.league === league) return;
  ui.season.dataset.league = league;
  ui.season.replaceChildren(...leagues[league].map((item) =>
    new Option(item.name.replace(/^VEX (V5 )?Robotics Competition\s*|^RECF Achieve\s*|^FIRST Tech Challenge\s*/i, ''), item.id)));
  showLeague(league);
}
function showLeague(league) {
  document.documentElement.dataset.league = league;
  for (const button of $('league').children) button.setAttribute('aria-pressed', String(button.dataset.league === league));
  // These two name VEX teams and events.
  for (const words of ['compare 1698Z and 98601Y', 'who will win Sunshine Showdown']) document.querySelector('[data-try="' + words + '"]').hidden = league !== 'vex';
  $('footerLeague').textContent = LEAGUES[league].name;
  $('footerSource').textContent = 'Data from ' + LEAGUES[league].source + ' ↗';
  $('footerSource').href = LEAGUES[league].link;
  // A link that is gone moves the ones beside it.
  document.querySelector('.top-nav .nav-indicator')?.classList.remove('shown');
  requestAnimationFrame(() => syncNav());
}
// The one a team's or event's address belongs to. Null when the address does not say.
function leagueOnPage() {
  const season = new URLSearchParams(location.search).get('season') || '';
  const code = /^\/event\/(ACH|FTC)/i.exec(location.pathname)?.[1].toUpperCase();
  if (code) return code === 'ACH' ? 'recf' : 'ftc';
  return !/^\/(?:event|team)\//.test(location.pathname) ? null : isRecf(season) ? 'recf' : isFtc(season) ? 'ftc' : /^\d+$/.test(season) || location.pathname.startsWith('/event/') ? 'vex' : null;
}
$('league').addEventListener('click', (event) => {
  const league = event.target.closest('button')?.dataset.league;
  if (!league || event.target.closest('button').getAttribute('aria-pressed') === 'true') return;
  try { localStorage.setItem('solar-league', league); } catch {}
  // An event page opened from a link has not asked for the seasons.
  if (seasonsReady) setLeague(league); else showLeague(league);
  const team = /^\/team\/([^/]+)/.exec(location.pathname)?.[1];
  // The same club often plays in both; an event is only ever in one.
  if (team && seasonsReady) navigate(teamPath(decodeURIComponent(team), ui.season.value), {title: decodeURIComponent(team)});
  else if (location.pathname.startsWith('/event/')) navigate('/#events');
  else if (seasonsReady) switchView();
});
{ const kept = leagueOnPage() || stored('solar-league'); showLeague(Object.hasOwn(LEAGUES, kept || '') ? kept : 'vex'); }

async function loadSeasons() {
  // Tries again in the background after a failure leave the message on screen.
  if (!seasonAttempts) {
    status('Loading seasons…');
    if (Object.hasOwn(views, location.hash.slice(1))) showListSkeleton();
    if (!$('insightsView').hidden) $('insightsRoot').innerHTML = skeletonTable(['', '', '', ''], 8);
  }
  try {
    const data = await api('seasons');
    const year = new Date().getFullYear();
    const seasonYear = (item) => Number(item.name.match(/20\d{2}/)?.[0]) || 0;
    const seasons = data.seasons.filter((item) => seasonYear(item) <= year)
      .sort((a, b) => seasonYear(b) - seasonYear(a) || b.id - a.id);
    if (!seasons.length) throw new Error('No seasons available.');
    leagues = {vex: seasons, recf: data.recf || [], ftc: data.ftc || []};
    for (const button of $('league').children) button.hidden = !leagues[button.dataset.league].length;
    setLeague(leagueOnPage() || stored('solar-league'));
    ui.season.disabled = false;
    seasonsReady = true;
    const explicitTeamSeason = location.pathname.startsWith('/team/') &&
      /^\d+$/.test(new URLSearchParams(location.search).get('season') || '');
    if (explicitTeamSeason) {
      const picker = $('teamSeason');
      if (picker) populateTeamSeasons(picker, picker.value);
    } else if (!location.pathname.startsWith('/event/')) switchView();
    if (searchDialog.open && anything.value.trim()) searchAll();
  } catch {
    const retry = () => { seasonAttempts = 0; initialize(); };
    status('Could not load the seasons.', retry);
    if (Object.hasOwn(views, location.hash.slice(1))) ui.results.replaceChildren();
    if (!$('insightsView').hidden) {
      $('insightsRoot').innerHTML = '<p class="status" role="status">The season’s numbers could not load. <button type="button">Retry</button></p>';
      $('insightsRoot').querySelector('button').onclick = retry;
    }
    seasonTimer = setTimeout(initialize, Math.min(60000, 5000 * 2 ** seasonAttempts++));
    if (!$('mapView').hidden) window.solarMapUnavailable?.(retry);
    if (!ui.detail.hidden && location.pathname.startsWith('/team/') &&
        !/^\d+$/.test(new URLSearchParams(location.search).get('season') || '')) {
      detailError('Could not load seasons.', retry);
    }
  }
}

async function loadRows() {
  const id = ++loadId;
  clearTimeout(browseRefreshTimer);
  page = 0;
  rows = [];
  webcastIndex = {};
  watchable = undefined;
  ratingIndexUpdating = false;
  ratingDataThrough = null;
  listError = '';
  loading = true;
  ui.region.replaceChildren(new Option('All regions', ''));
  render();
  scrollListToTop();
  try {
    const params = {seasonId: ui.season.value};
    if (view !== 'events') params.gradeLevel = ui.grade.value;
    const source = {events:'events', skills:'skills', teams:'openskill'}[view];
    teamExtras = eventStats = undefined;
    if (view === 'skills') {
      skillsEvents = new Map();
      // Event names for the "Set at" column; the table renders without them and fills in after.
      recentApi('events', {seasonId: params.seasonId}, 10).then((events) => {
        if (id !== loadId) return;
        skillsEvents = new Map(events.map((event) => [event.sku, event]));
        render();
      }).catch(() => {});
    }
    const [result, others] = await Promise.all([recentApi(source, params, 10), isRatingView() ? solarScouting.signedUp(params.seasonId) : null]);
    if (id !== loadId) return;
    rows = isRatingView() ? [...result.rows, ...[...others.values()].filter((row) => !params.gradeLevel || params.gradeLevel === 'All' || row.gradeLevel === params.gradeLevel)] : view === 'skills' ?
      result.sort((a, b) => a.rank - b.rank) : result;
    ratingIndexUpdating = isRatingView() && result.updating;
    if (isRatingView()) {
      loadScoutRatings().then((data) => {
        if (id !== loadId || data?.seasonId !== Number(params.seasonId)) return;
        for (const row of rows) row.scout = data.teams[row.teamNumber.toUpperCase()]?.rating;
        render();
      });
      solarScouting.seasonTeams(params.seasonId).then((data) => { if (id === loadId && data) { teamExtras = data; render(); } });
    }
    if (isRatingView() && result.snapshot && Number.isFinite(Date.parse(result.sourceLatestMatchAt))) {
      ratingDataThrough = new Date(result.sourceLatestMatchAt);
    }
    const regions = [...new Set(rows.map((row) => view === 'events' ? solarLists.regionOf(row) : row.eventRegion || row.region).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    ui.region.append(...regions.map((region) => new Option(region, region)));
    if (view === 'events') {
      solarScouting.seasonFile('trends', params.seasonId).then((trends) => { if (id === loadId && trends) { eventStats = solarScouting.seasonEvents(trends); render(); } });
    }
    if (view === 'events') {
      solarWatch.load(params.seasonId).then((videos) => { if (id === loadId && view === 'events' && videos.size) { watchable = videos; render(); } });
      const poll = async () => {
        try {
          const links = await api('webcasts', {seasonId: params.seasonId});
          if (id !== loadId || view !== 'events' || ui.browse.hidden) return;
          webcastIndex = links;
          ui.results.querySelectorAll('[data-webcast-sku]').forEach(updateWebcastBadge);
        } catch {}
        if (id === loadId && view === 'events' && !ui.browse.hidden) {
          browseRefreshTimer = setTimeout(poll, 30000);
        }
      };
      void poll();
    }
  } catch {
    if (id === loadId) listError = 'Could not load ' + (view === 'events' ? 'events' : view === 'teams' ? 'OpenSkill rankings' : 'Skills results') + '.';
  } finally {
    if (id === loadId) {
      loading = false;
      render();
      // A season whose ratings are still being indexed fills in by itself.
      if (ratingIndexUpdating && !rows.length) {
        clearTimeout(browseRefreshTimer);
        browseRefreshTimer = setTimeout(() => { if (id === loadId && isRatingView() && !ui.browse.hidden) loadRows(); }, 15000);
      }
    }
  }
}

function table(columns, body) {
  // Each cell carries its column name, so phones can lay rows out as labelled cards.
  const labels = columns.map(([label]) => escape(String(label).replace(/<[^>]*>/g, '')));
  const labelled = body.map((row) => {
    let column = 0;
    return row.replace(/<td/g, () => '<td data-label="' + (labels[column++] || '') + '"');
  });
  return '<div class="table-wrap"><table><thead><tr>' +
    columns.map(([label, className = '']) => '<th scope="col" class="' + className + '">' + label + '</th>').join('') +
    '</tr></thead><tbody>' + labelled.join('') + '</tbody></table></div>';
}

function eventRow(event) {
  // RobotEvents marks a canceled event only in its title; show that as a tag instead.
  const title = String(event.name || '').replace(/^\s*cancell?ed\s*[:-]\s*/i, '');
  const link = event.sku ? eventLink(event.sku, title, event.seasonId) : escape(title);
  const tag = title !== String(event.name || '') ? '<span class="event-canceled">Canceled</span> ' : '';
  const start = new Date(event.start);
  const known = event.start && !Number.isNaN(start.valueOf());
  const part = (options) => escape(start.toLocaleDateString(undefined, {...options, timeZone: 'UTC'}));
  return '<tr data-row-link><td class="event-day">' + (known ? '<small>' + part({month: 'short'}) + '</small><b>' +
    part({day: 'numeric'}) + '</b>' : '<small>TBD</small>') + '</td><td class="event-name">' + tag + link +
    '<small>' + escape([solarLists.gradeNote(event), locationText(event.location)].filter(Boolean).join(' · ')) + '</small></td><td class="event-facts hide-small">' + solarLists.eventFacts(event.sku, eventStats, event.seasonId) +
    '</td><td class="event-dates numeric"><span data-webcast-sku="' +
    escape(event.sku) + '"></span><span class="event-range">' + escape(dateRange(event)) + '</span></td></tr>';
}

function updateWebcastBadge(element) {
  const sku = element.dataset.webcastSku, url = webcastIndex[sku]?.[0], here = watchable?.has(sku) || /youtu\.?be/.test(url || '');
  if (element.dataset.shows === String(here)) return;
  if (here) element.innerHTML = '<a class="watch-link" href="/event/' + encodeURIComponent(sku) + '?season=' + encodeURIComponent(ui.season.value) + '#watch">Watch</a>';
  else if (url) element.innerHTML = externalLink(url, 'Webcast');
  else return;
  element.dataset.shows = here;
}

function weekStart(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.valueOf())) return null;
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return date.valueOf();
}

function jumpList(label, links) {
  return '<aside class="jump-list" aria-label="' + label + '"><h2>' + label + '</h2>' +
    '<div>' + links.map(({id, name, caption}) => '<a href="#' + id + '"><strong>' +
      escape(name) + '</strong><small>' + escape(caption) + '</small></a>').join('') + '</div></aside>';
}

function wireJumps(container, beforeJump) {
  container.querySelector('.jump-list')?.addEventListener('click', (event) => {
    const link = event.target.closest('a');
    if (!link) return;
    event.preventDefault();
    const target = $(link.hash.slice(1));
    beforeJump?.(target);
    target?.scrollIntoView({block: 'start'});
    target?.focus({preventScroll: true});
    container.querySelectorAll('.jump-list a').forEach((item) => {
      if (item === link) item.setAttribute('aria-current', 'location');
      else item.removeAttribute('aria-current');
    });
  });
}

// The highlight behind the side list: it rests on the open entry, and glides and stretches to the
// one under the pointer. A redrawn list carries on from where the last one was.
let listGlide = null;
function wireListGlide(container) {
  const list = container.querySelector('.jump-list > div');
  if (!list) return;
  const pill = Object.assign(document.createElement('span'), {className: 'list-glide'});
  pill.setAttribute('aria-hidden', 'true');
  list.prepend(pill);
  const current = () => list.querySelector('[aria-current]');
  const go = (item) => {
    pill.classList.toggle('shown', Boolean(item?.offsetWidth));
    if (!item?.offsetWidth) return;
    // Coming back from nothing it appears in place instead of flying in from the corner.
    if (!pill.style.width) { pill.style.transition = 'opacity .15s'; requestAnimationFrame(() => { pill.style.transition = ''; }); }
    listGlide = {label: container.querySelector('.jump-list').getAttribute('aria-label'), at: performance.now(), transform: 'translate(' + item.offsetLeft + 'px,' + item.offsetTop + 'px)', width: item.offsetWidth + 'px', height: item.offsetHeight + 'px'};
    const {transform, width, height} = listGlide;
    Object.assign(pill.style, {transform, width, height});
  };
  if (listGlide?.label === container.querySelector('.jump-list').getAttribute('aria-label') && performance.now() - listGlide.at < 1500 && current()) {
    const {transform, width, height} = listGlide;
    Object.assign(pill.style, {transform, width, height, transition: 'none'});
    pill.classList.add('shown');
    void pill.offsetWidth;
    pill.style.transition = '';
  }
  list.addEventListener('pointerover', (event) => { if (event.pointerType !== 'touch') { const item = event.target.closest('a, button'); if (item) go(item); } });
  list.addEventListener('pointerleave', () => go(current()));
  list.addEventListener('focusin', (event) => { if (event.target.matches(':focus-visible')) go(event.target.closest('a, button')); });
  list.addEventListener('focusout', (event) => { if (!list.contains(event.relatedTarget) && !list.matches(':hover')) go(current()); });
  list.addEventListener('click', (event) => { const item = event.target.closest('a, button'); if (item) go(item); });
  new ResizeObserver(() => { if (!list.matches(':hover')) go(current()); }).observe(list);
}

function eventCount(count) {
  return count + (count === 1 ? ' event' : ' events');
}

function eventTable(events) {
  return table([['Date'], ['Event'], ['Results', 'hide-small'], ['Dates', 'numeric']], events.map(eventRow));
}

function weekName(start) {
  return start === null ? 'Dates pending' : 'Week of ' + dateLabel(start);
}

// Weeks run Monday to Sunday in UTC. Undated events count as upcoming.
function groupEvents(events) {
  const now = weekStart(new Date());
  const groups = {current: [], ongoing: [], upcoming: [], archived: []}, off = (event) => /cancell?ed/i.test(event.name);
  // Canceled events go last in their week.
  for (const event of [...events].sort((a, b) => off(a) - off(b))) {
    const start = weekStart(event.start);
    const key = start === null || start > now ? 'upcoming' : start === now ? 'current' :
      weekStart(event.end) >= now ? 'ongoing' : 'archived';
    groups[key].push(event);
  }
  return {now, ...groups};
}

// Soonest week first, with undated events last.
function byWeek(events) {
  const weeks = new Map();
  for (const event of events) {
    const start = weekStart(event.start);
    if (!weeks.has(start)) weeks.set(start, []);
    weeks.get(start).push(event);
  }
  return [...weeks].sort(([a], [b]) => (a ?? Infinity) - (b ?? Infinity));
}

function disclosure(className, id, heading, count) {
  return '<details class="' + className + '"' + (id ? ' id="' + id + '" tabindex="-1"' : '') +
    '><summary class="section-heading">' + heading + '<span>' + eventCount(count) + '</span></summary></details>';
}

// Fill a <details> the first time it opens.
function buildOnOpen(details, build) {
  let built = false;
  const fill = () => {
    if (built || !details.open) return;
    built = true;
    build(details);
    details.querySelectorAll('[data-webcast-sku]').forEach(updateWebcastBadge);
  };
  details.addEventListener('toggle', fill);
  return fill;
}

// A search or a filter lists what it finds straight away: coming up first, then the most recent.
let foundShown = 60;
function renderFound(events) {
  const now = weekStart(new Date()), time = (event) => Date.parse(event.start) || Infinity;
  const ahead = events.filter((event) => !(weekStart(event.end || event.start) < now)).sort((a, b) => time(a) - time(b));
  const past = events.filter((event) => weekStart(event.end || event.start) < now && time(event) < Infinity).sort((a, b) => time(b) - time(a));
  const list = (name, rows) => rows.length ? '<section class="panel week-card"><div class="section-heading"><h2>' + name + '</h2><span>' + eventCount(rows.length) + '</span></div>' + eventTable(rows.slice(0, foundShown)) +
    (rows.length > foundShown ? '<button type="button" class="show-more" data-more-events>Show more <span>' + foundShown + ' of ' + rows.length.toLocaleString() + '</span></button>' : '') + '</section>' : '';
  ui.results.innerHTML = '<div class="split-content events-found">' + list('Coming up', ahead) + list('Finished', past) + '</div>';
  ui.results.querySelectorAll('[data-webcast-sku]').forEach(updateWebcastBadge);
}

// Events as a list or as a month calendar, remembered for this visit.
let monthly = false;
try { monthly = sessionStorage.getItem('solar-months') === '1'; } catch {}
$('monthToggle').addEventListener('click', () => {
  monthly = !monthly;
  try { sessionStorage.setItem('solar-months', monthly ? '1' : '0'); } catch {}
  render();
});
let biggestOpen = true;
function renderCalendar(events) {
  const {now, current, ongoing, upcoming, archived} = groupEvents(events);
  const addTable = (rows) => (details) => details.insertAdjacentHTML('beforeend', eventTable(rows));
  const addWeeks = (weeks) => (details) => {
    details.insertAdjacentHTML('beforeend', weeks.map(([start, rows]) =>
      disclosure('event-week', '', '<h3>' + escape(weekName(start)) + '</h3>', rows.length)).join(''));
    details.querySelectorAll('.event-week').forEach((week, index) => buildOnOpen(week, addTable(weeks[index][1])));
  };
  const sections = [
    {id: 'events-ongoing', name: 'Ongoing', title: 'Ongoing from earlier weeks', rows: ongoing,
      build: addTable(byWeek(ongoing).flatMap(([, rows]) => rows))},
    {id: 'events-upcoming', name: 'Upcoming', rows: upcoming, build: addWeeks(byWeek(upcoming))},
    {id: 'events-archived', name: 'Archived', rows: archived, build: addWeeks(byWeek(archived).reverse())},
  ].filter((section) => section.rows.length);
  const big = solarLists.biggest(events);
  const links = [...(big.length ? [{id: 'events-biggest', name: 'Biggest', rows: big}] : []), {id: 'events-this-week', name: 'This week', rows: current}, ...sections]
    .map(({id, name, rows}) => ({id, name, caption: eventCount(rows.length)}));
  ui.results.innerHTML = '<div class="split-layout events-layout"><div class="calendar-rail">' +
    jumpList('Events', links) + '</div><div class="split-content">' + (watchable ? solarWatch.row(events, watchable, ui.season.value) : '') +
    (big.length ? '<details class="panel week-card" tabindex="-1" id="events-biggest"' + (biggestOpen ? ' open' : '') + '><summary class="section-heading"><h2>Biggest events coming up</h2><span>' + eventCount(big.length) + '</span></summary>' + solarLists.bigEvents(big) + '</details>' : '') +
    '<section class="panel week-card" tabindex="-1" id="events-this-week"><div class="section-heading"><div>' +
    '<h2>This week</h2><p>' + escape(weekName(now)) + '</p></div><span>' + eventCount(current.length) + '</span></div>' +
    (current.length ? eventTable(byWeek(current)[0][1]) : '<p class="status">No events this week.</p>') + '</section>' +
    sections.map(({id, name, title, rows}) =>
      disclosure('panel week-card', id, '<h2>' + (title || name) + '</h2>', rows.length)).join('') + '</div></div>';
  const biggest = $('events-biggest');
  if (biggest) {
    const fill = () => { if (biggest.open && !biggest.dataset.filled) { biggest.dataset.filled = ''; solarLists.fillBigEvents(biggest, events[0]?.seasonId); } };
    biggest.addEventListener('toggle', () => { biggestOpen = biggest.open; fill(); });
    fill();
  }
  const fills = new Map(sections.map(({id, build}) => [$(id), buildOnOpen($(id), build)]));
  wireJumps(ui.results, (target) => {
    if (target === biggest) target.open = true;
    if (!fills.has(target)) return;
    target.open = true;
    fills.get(target)();
  });
  ui.results.querySelectorAll('[data-webcast-sku]').forEach(updateWebcastBadge);
}

function render() {
  const query = ui.search.value.trim().toLowerCase();
  const region = ui.region.value;
  const isEvents = view === 'events';
  const isTeams = isRatingView();
  let filtered = rows.filter((row) => {
    if (isEvents ? !solarLists.keepEvent(row, {grade: ui.grade.value, region}) : region && (row.eventRegion || row.region) !== region) return false;
    const fields = isEvents
      ? [row.name, row.sku, locationText(row.location), eventStats?.get(row.sku)?.champions]
      : [row.teamNumber, row.teamName, row.organization, locationText(row),
        ...(view === 'skills' ? [row.eventSku, skillsEvents.get(row.eventSku)?.name] : [])];
    return fields.join(' ').toLowerCase().includes(query);
  });
  if (isTeams) filtered = solarLists.chooseTeams(filtered, teamExtras);
  // The very number that was typed comes first.
  const typed = query && !isEvents ? filtered.findIndex((row) => row.teamNumber.toLowerCase() === query) : -1;
  if (typed > 0) filtered.unshift(...filtered.splice(typed, 1));
  $('downloadList').onclick = () => solarStats.download('solarscout ' + (isTeams ? 'teams' : 'skills') + ' ' + ui.season.selectedOptions[0]?.textContent, solarLists.listFile(view, filtered, teamExtras));
  const indexing = isTeams && ratingIndexUpdating && !rows.length;
  $('monthToggle').hidden = !isEvents;
  $('monthToggle').setAttribute('aria-pressed', String(monthly));
  ui.count.textContent = loading || listError || indexing ? '' : filtered.length.toLocaleString() + (isEvents ? ' event' : ' team') + (filtered.length === 1 ? '' : 's');
  const pageSize = pageSizeFor();
  const start = page * pageSize;
  const visible = filtered.slice(start, start + pageSize);
  ui.pagination.hidden = isEvents || !filtered.length;
  $('pages').hidden = filtered.length <= pageSize;
  ui.range.textContent = (start + 1) + '–' + Math.min(start + pageSize, filtered.length) + ' of ' + filtered.length.toLocaleString();
  ui.previous.disabled = !page;
  ui.next.disabled = start + pageSize >= filtered.length;
  if (!visible.length) {
    ui.results.replaceChildren();
    if (loading && !listError) { showListSkeleton(); return; }
    if (listError) status(listError, loadRows);
    else if (query && !loading && !indexing) status('Nothing in this list matches.', () => { const words = ui.search.value; openSearch(ui.search.closest('form') || ui.search); anything.value = words; anything.dispatchEvent(new Event('input')); }, 'Search everything');
    else status(loading ? 'Loading ' + (isEvents ? 'events' : isTeams ? 'OpenSkill rankings' : 'Skills results') + '…' :
      indexing ? 'Loading team rankings…' :
      rows.length ? 'Nothing matches these filters.' : isEvents ? 'No events for this season.' : 'No Skills results for these filters.');
    return;
  }
  status(isTeams && ratingDataThrough ? 'Includes results through ' + ratingDataThrough.toLocaleDateString(undefined, {
    month: 'short', day: 'numeric', year: 'numeric',
  }) + '.' : '');
  if (isEvents) {
    if (monthly) {
      ui.results.innerHTML = '<div class="months"></div>';
      const holder = ui.results.firstElementChild, badges = () => holder.querySelectorAll('[data-webcast-sku]').forEach(updateWebcastBadge);
      holder.addEventListener('drawn', badges);
      solarMonths.open(holder, filtered, {table: eventTable, season: ui.season.value, starred: (globalThis.solarProfile?.favorites.events || []).map((event) => event.sku || event)});
      badges();
      return;
    }
    if (query || region || ui.grade.value !== 'All' || solarLists.eventFilter.level) renderFound(filtered);
    else renderCalendar(filtered);
    return;
  }
  if (isTeams) {
    ui.results.innerHTML = solarLists.teamTable(visible, teamExtras, ui.season.value);
    return;
  }
  ui.results.innerHTML = table(
      [['', 'rank'], ['Team'], ['Region', 'hide-small'], ['Set at', 'hide-small'], ['Driver', 'numeric hide-small'],
        [autoWord(ui.season.value), 'numeric hide-small'], ['Score', 'numeric']],
      visible.map(skillsRow)
    );
}

// "2026-11-21 09:30:22" as VEX Events reports it, shown without converting time zones.
function skillsTime(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(value || '');
  if (!match) return '';
  const month = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(match[2]) - 1];
  return month + ' ' + Number(match[3]) + ', ' + match[4] + ':' + match[5];
}

// Stop time, best run and time of day are details of one run: they show on hover.
function skillsRun(score, best, stop, scoredAt) {
  const notes = [];
  if (stop !== undefined) notes.push('Stopped at ' + stop + 's');
  if (best > score) notes.push('best ' + best);
  const when = skillsTime(scoredAt);
  if (when) notes.push(when);
  return '<span title="' + escape(notes.join(' · ')) + '">' + escape(score) + '</span>';
}

// Number first, name under it, as in the app.
function teamCell(row) {
  const name = row.teamName || row.organization || '';
  return '<td class="team-cell">' + teamLink(row.teamNumber, ui.season.value) + '<small' +
    (row.organization && row.organization !== name ? ' title="' + escape(row.organization) + '"' : '') + '>' + escape(name) + '</small></td>';
}

function skillsRow(row) {
  const event = skillsEvents.get(row.eventSku);
  const date = row.eventStartDate || event?.start?.slice(0, 10) || '';
  return '<tr data-row-link><td class="rank">' + (row.rank > 0 ? escape(row.rank) : '—') + '</td>' + teamCell(row) +
    '<td class="muted hide-small"><span class="region-text">' + escape(row.eventRegion || row.region || row.country || '—') + '</span></td>' +
    '<td class="hide-small skills-event">' + (row.eventSku ? eventLink(row.eventSku, event?.name || row.eventSku, ui.season.value) : '—') +
      '<small>' + escape(date && dateLabelSafe(date)) + '</small></td>' +
    '<td class="numeric hide-small">' + skillsRun(row.driverScore, row.maxDriverScore, row.driverStopTime, row.driverScoredAt) + '</td>' +
    '<td class="numeric hide-small">' + skillsRun(row.programmingScore, row.maxProgrammingScore, row.programmingStopTime, row.programmingScoredAt) + '</td>' +
    '<td class="numeric"><span class="score"' + (row.combinedStopTime !== undefined ? ' title="Stopped at ' + escape(row.combinedStopTime) + 's"' : '') + '>' +
      escape(row.combinedScore) + '</span><small class="show-phone">' + escape(row.driverScore) + ' driver · ' + escape(row.programmingScore) + ' auto</small></td></tr>';
}

function dateLabelSafe(day) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  if (!match) return day;
  return ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(match[2]) - 1] + ' ' + Number(match[3]) + ', ' + match[1];
}

function lookupTeam() {
  const number = ui.search.value.trim().toUpperCase();
  if (seasonsReady && /^[A-Z0-9]{1,12}$/.test(number)) navigate(teamPath(number, ui.season.value), {title: number});
  else if (seasonsReady) status('Enter an exact team number, such as 98601B.');
}

// ---- Moving between pages ----
// Links to teams, events and the lists change the page in place: nothing reloads, the old page
// cross-fades into the new one, and a clicked team or event name travels into the next page's title.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const isRoute = (url) => url.origin === location.origin && (url.pathname === '/' || /^\/(team|event)\/[a-z0-9-]+$/i.test(url.pathname));
let routed = location.href;
let viewSwap = 0;
// What the page being opened is called, so its title shows before its data arrives.
let openingTitle = '';
function showRoute({from, scroll = 0} = {}) {
  routed = location.href;
  const token = ++viewSwap;
  const swap = () => {
    if (token !== viewSwap) return;
    document.querySelectorAll('dialog[open]').forEach((dialog) => dialog.close());
    if (!seasonsReady && !location.pathname.startsWith('/event/')) initialize();
    switchView();
    scrollTo({top: scroll, behavior: 'instant'});
    if (scroll) restoreScroll(scroll, token);
  };
  if (calm.matches || document.hidden || !document.startViewTransition) {
    const main = document.querySelector('main');
    swap();
    if (!calm.matches) main.animate?.([{opacity: 0, transform: 'translateY(8px)'}, {opacity: 1, transform: 'none'}], {duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)'});
    return;
  }
  const travels = from && openingTitle;
  if (travels) from.style.viewTransitionName = 'page-title';
  const change = document.startViewTransition(() => {
    if (travels) from.style.viewTransitionName = '';
    swap();
    const title = travels && ui.detail.querySelector('.detail-intro h1');
    if (title) title.style.viewTransitionName = 'page-title';
  });
  change.ready.catch(() => {});
  change.finished.finally(() => {
    const title = ui.detail.querySelector('.detail-intro h1');
    if (title) title.style.viewTransitionName = '';
  });
}
// Coming back to a page returns to where it was left, waiting for its content if need be.
function restoreScroll(top, token) {
  const until = Date.now() + 4000;
  let moved = false;
  const stop = () => { moved = true; };
  for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown']) addEventListener(type, stop, {once: true, passive: true});
  const step = () => {
    if (moved || token !== viewSwap || Date.now() > until || Math.abs(scrollY - top) < 2) return;
    if (document.documentElement.scrollHeight - innerHeight >= top) scrollTo({top, behavior: 'instant'});
    else setTimeout(step, 60);
  };
  step();
}
// A page left open for hours keeps its old scripts. Once the site has a newer version, the next page
// is loaded whole, so nobody has to know about reloading.
let siteVersion = null, outdated = false, versionAsked = 0;
async function checkVersion() {
  if (outdated || document.hidden || Date.now() - versionAsked < (siteVersion ? 5 * 60000 : 0)) return;
  versionAsked = Date.now();
  const tags = await Promise.all(['/app.js', '/styles.css', '/account.js', '/theme.js'].map((file) => fetch(file, {method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(8000)}).then((answer) => answer.ok ? answer.headers.get('etag') : null))).catch(() => []);
  if (!tags.length || !tags.every(Boolean)) return;
  if (siteVersion && siteVersion !== tags.join()) outdated = true;
  siteVersion ||= tags.join();
}
addEventListener('load', () => setTimeout(checkVersion, 4000));
document.addEventListener('visibilitychange', checkVersion);
setInterval(checkVersion, 6 * 60000);
function navigate(href, {from, title = ''} = {}) {
  const url = new URL(href, location.href);
  checkVersion();
  if (outdated && url.href !== location.href) {
    rememberScroll();
    history.pushState({scroll: 0}, '', url);
    location.reload();
    return;
  }
  if (!isRoute(url)) { location.href = url.href; return; }
  if (url.href === location.href) { scrollTo({top: 0, behavior: calm.matches ? 'instant' : 'smooth'}); return; }
  rememberScroll();
  openingTitle = /^\/(team|event)\//.test(url.pathname) ? title : '';
  history.pushState({scroll: 0}, '', url);
  showRoute({from});
}
const rememberScroll = () => { try { history.replaceState({...history.state, scroll: Math.round(scrollY)}, ''); } catch {} };
history.scrollRestoration = 'manual';
let scrollTimer;
addEventListener('scroll', () => { clearTimeout(scrollTimer); scrollTimer = setTimeout(rememberScroll, 150); }, {passive: true});
addEventListener('popstate', (event) => {
  clearTimeout(scrollTimer);
  openingTitle = '';
  showRoute({scroll: event.state?.scroll || 0});
});
// Clicks on links to pages this script draws. Runs last, so anything that handled the click wins.
addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const link = event.target.closest?.('a[href]');
  if (!link || link.target || link.hasAttribute('download')) return;
  const url = new URL(link.href);
  if (!isRoute(url)) return;
  event.preventDefault();
  const named = link.matches('.team-link, .event-link') ? link : null;
  navigate(url, {from: named, title: named ? named.textContent : link.dataset.title || ''});
});
// The next page's data is asked for as the button goes down, a moment before the click lands.
addEventListener('pointerdown', (event) => {
  const link = event.button ? null : event.target.closest?.('a[href]');
  const page = link && !link.target && /^\/(team|event)\/([a-z0-9-]+)$/i.exec(new URL(link.href).pathname);
  if (!page || new URL(link.href).origin !== location.origin) return;
  const season = new URL(link.href).searchParams.get('season') || ui.season.value;
  if (page[1] === 'event') recentApi('event', {sku: page[2], ...(/^\d+$/.test(season) ? {seasonId: season} : {})}).catch(() => {});
  else if (/^\d+$/.test(season)) recentApi('team', {seasonId: season, number: page[2]}).catch(() => {});
}, {passive: true});
// The page address can name a section: /event/…#matches, /team/…#events.
function sectionFromAddress(keys) {
  const wanted = location.hash.slice(1).split('/')[0];
  return keys.includes(wanted) ? wanted : null;
}
// Phones open their own share menu; elsewhere the link is copied.
async function shareLink(button, url = location.href, title = document.title) {
  const say = (text) => { button.dataset.name ??= button.textContent; button.textContent = text; clearTimeout(button.timer); button.timer = setTimeout(() => { button.textContent = button.dataset.name; }, 1800); };
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { return await navigator.share({title, url}); } catch (error) { if (error.name === 'AbortError') return; }
  }
  await navigator.clipboard.writeText(url).then(() => say('Link copied'), () => say('Could not copy'));
}
document.addEventListener('click', (event) => { const button = event.target.closest('[data-share]'); if (button) shareLink(button); });
document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-copy-text]');
  if (button) navigator.clipboard.writeText(button.dataset.copyText).then(() => { button.textContent = 'Copied'; }, () => { button.textContent = 'Could not copy'; }).then(() => setTimeout(() => { button.textContent = 'Copy'; }, 1800));
});
function rememberSection(key) {
  history.replaceState(history.state, '', location.pathname + location.search + '#' + key);
  routed = location.href;
}

// Back and forward are handled by popstate; what is left is the sign-in code asking for a redraw.
window.addEventListener('hashchange', (event) => { if (!event.isTrusted || location.href !== routed) showRoute(); });
ui.season.addEventListener('change', () => { if ($('insightsView').hidden && $('watchView').hidden) loadRows(); else switchView(); });
ui.grade.addEventListener('change', () => { if (view === 'events') render(); else loadRows(); });
$('eventLevel').addEventListener('change', (event) => { solarLists.eventFilter.level = event.target.value; foundShown = 60; render(); });
for (const [id, key] of [['teamQuick', 'quick'], ['teamView', 'view']]) {
  $(id).addEventListener('change', (event) => {
    solarLists.choice[key] = event.target.value;
    // The list can't stay sorted by a column that is no longer there.
    if (key === 'view' && !['rank', 'team', ...solarLists.VIEWS[event.target.value][1]].includes(solarLists.choice.sort)) Object.assign(solarLists.choice, {sort: 'rank', down: false});
    page = 0;
    render();
    scrollListToTop();
  });
}
ui.results.addEventListener('click', (event) => {
  const heading = event.target.closest('[data-team-sort]');
  if (heading) {
    const before = solarStats.rowPlaces(ui.results), wrap = ui.results.scrollLeft;
    solarLists.sortTeams(heading.dataset.teamSort);
    page = 0;
    render();
    ui.results.scrollTo(wrap, 0);
    solarStats.glideRows(ui.results, before);
    ui.results.querySelector('[data-team-sort="' + heading.dataset.teamSort + '"]')?.focus({preventScroll: true});
  } else if (event.target.closest('[data-more-events]')) { foundShown += 100; render(); }
});
$('watchSeason').addEventListener('change', (event) => { $('watchRoot').replaceChildren(); ui.season.value = event.target.value; ui.season.dispatchEvent(new Event('change')); });
$('insightSeason').addEventListener('change', (event) => { ui.season.value = event.target.value; ui.season.dispatchEvent(new Event('change')); });
ui.region.addEventListener('change', () => { page = 0; render(); scrollListToTop(); });
ui.search.addEventListener('input', () => { if (seasonsReady) { page = 0; foundShown = 60; render(); scrollListToTop(); } });
ui.lookup.addEventListener('click', lookupTeam);
// A new page starts at the top of the table rather than wherever the buttons were.
const turnPage = (step) => {
  page += step;
  render();
  scrollListToTop();
  const top = ui.browsePanel.getBoundingClientRect().top + scrollY - (document.querySelector('.masthead')?.offsetHeight || 0) - 8;
  if (scrollY > top) scrollTo({top, behavior: 'smooth'});
};
// The circle spreading over the button is seen before the list moves on.
for (const [button, step] of [[ui.previous, -1], [ui.next, 1]]) button.addEventListener('click', () => setTimeout(() => { if (!button.disabled) turnPage(step); }, calm.matches ? 0 : 170));


function teamPath(number, season) {
  return '/team/' + encodeURIComponent(number) + (season ? '?season=' + encodeURIComponent(season) : '');
}

function teamLink(number, season) {
  const text = escape(number || 'TBD');
  return /^[A-Z0-9]{1,12}$/i.test(number || '')
    ? '<a class="team-link' + (number && number === globalThis.solarProfile?.team ? ' mine' : '') + '" href="' + teamPath(number, season) + '">' + text + '</a>' : text;
}

// A calendar to follow once: events a team signs up for later appear in it by themselves.
function teamCalendars(number, season) {
  const feed = 'webcal://' + location.host + '/api/calendar/' + encodeURIComponent(number) + '.ics?seasonId=' + encodeURIComponent(season);
  return '<span class="calendar-links"><a class="quiet-button" href="' + escape(feed) + '" title="Also for Outlook. New events appear by themselves">Follow in Apple Calendar</a><a class="quiet-button" href="https://calendar.google.com/calendar/r?cid=' + encodeURIComponent(feed) + '" target="_blank" rel="noopener" title="New events appear by themselves">Google Calendar</a></span>';
}

// "Harbor Havoc: VEX V5 Robotics Competition Override (HS)" → "Harbor Havoc · HS". The part every event
// shares goes; a tail that names one grade level stays as a tag, since both grades often share a name.
function shortEvent(name) {
  const full = String(name || '').replace(/[™®]|ᵀᴹ/g, '').replace(/\s{2,}/g, ' ').trim().replace(/^(?:VEX V5(?: Robotics Competition)?|RECF)\s*-\s+/i, '').replace(/(\S)\s+VEX V5(?:RC)?(?=\s+Signature Event)/i, '$1');
  const cut = full.search(/\s*[:\-–|]\s*(?:VEX\s+)?(?:V5RC|V5|VEX|VRC|Robotics)\b|\s+VEX V5 Robotics Competition\s*:/i);
  // With nothing to cut at, the competition's name still comes out of the middle: "Sunshine Showdown
  // VEX V5 Robotics Competition Signature Event" → "Sunshine Showdown Signature Event".
  if (cut < 4) {
    const rest = full.replace(/\s*:\s*Override\s*[•·|].*$/i, '').replace(/\s*(?:VEX\s+)?(?:V5RC|(?:V5\s+)?Robotics Competition)(?=$|[^A-Za-z0-9])/i, ' ').replace(/\s*:?\s*\bOverride\b(?=\s+(?:Tournament|League|Scrimmage|Skills)|\s*$)/i, '')
      .replace(/\s*\([^()]{26,}\)\s*$/, '').replace(/^[\s:|–-]+|[\s:|–-]+$/g, '').replace(/\|\s*(?=[(:|])/g, '').replace(/:?\s*Season:.*$/i, '').replace(/\s{2,}/g, ' ').replace(/\s+(?=[:,)])/g, '');
    return rest.length >= 6 ? rest : full;
  }
  const tail = full.slice(cut), high = /\bHS\b|high|高中/i.test(tail), middle = /\bMS\b|middle|初中/i.test(tail);
  // "The North Dakota VEX V5 Robotics Competition Signature Event" → "The North Dakota Signature Event".
  const head = full.slice(0, cut).replace(/(\S)\s+VEX V5 Robotics Competition(?=\s+\D)/i, '$1');
  return head + (high !== middle && !/(?<![a-z])[HM]S(?![a-z])|\bhigh\b|\bmiddle\b/i.test(head) ? high ? ' · HS' : ' · MS' : '');
}

function eventLink(sku, name, season) {
  return /^(?:(RE|VE)-[A-Z0-9-]+|ACH\d+|FTC\d{4}[A-Z0-9-]+)$/i.test(sku || '')
    ? '<a class="event-link" href="/event/' + encodeURIComponent(sku) +
      (season ? '?season=' + encodeURIComponent(season) : '') + '" title="' + escape(name || sku) + '">' + escape(shortEvent(name) || sku) + '</a>'
    : escape(name || 'Event');
}

// Fills [list] with teams, events and pages that match what is typed in [input].
async function searchInto(input, list, most) {
  const query = input.value.trim(), stale = () => query !== input.value.trim();
  list.hidden = query.length < 2;
  if (query.length < 2) return [];
  if (!list.querySelector('a')) list.textContent = 'Searching…';
  try {
    if (!seasonsReady) await initialize();
    if (!seasonsReady) throw new Error();
    const [{items, failed}, answer] = await Promise.all([solarLists.find(query, ui.season.value, most), solarAsk.ask(query, ui.season.value).catch(() => null)]);
    if (stale()) return [];
    const before = new Map([...list.querySelectorAll(':scope > a')].map((row) => [row.getAttribute('href'), row.getBoundingClientRect().top]));
    // The same answer again (a space was typed) stays as it is.
    const old = list.querySelector('.answer'), same = old && answer && old.dataset.asked === answer.html;
    list.innerHTML = (answer && !same ? '<section class="answer">' + answer.html + '</section>' : '') + solarLists.resultList(items);
    if (same) list.prepend(old);
    else if (answer) showAnswer(list.firstChild, answer);
    settleResults(list, before);
    if (!items.length && !answer) list.textContent = failed ? 'Some results could not load. Search again to retry.' : 'No matching teams or events.';
    return answer?.link ? [{href: answer.link, label: '', name: ''}, ...items] : items;
  } catch {
    if (!stale()) list.textContent = 'Search is unavailable. Try again.';
    return [];
  }
}
// An answer arrives in one piece; what takes another request fills its place later.
function showAnswer(section, answer) {
  section.dataset.asked = answer.html;
  const arrive = (part) => calm.matches || part.animate([{opacity: 0, transform: 'translateY(16px)'}, {opacity: 1, transform: 'none'}], {duration: 420, easing: 'cubic-bezier(.2,.7,.2,1)'});
  arrive(section);
  answer.more?.((html) => {
    const place = section.querySelector('[data-later]');
    if (!place || !section.isConnected) return;
    place.innerHTML = html;
    arrive(place);
  })?.catch?.(() => { const place = section.querySelector('[data-later]'); if (place) place.textContent = 'This part could not load.'; });
}
// New results rise into place one after another; the ones that stay glide to their new spot.
function settleResults(list, before) {
  if (calm.matches) return;
  let fresh = 0;
  list.querySelectorAll(':scope > a').forEach((row) => {
    const from = before.get(row.getAttribute('href')), move = from === undefined ? 0 : from - row.getBoundingClientRect().top;
    if (from === undefined) row.animate([{opacity: 0, transform: 'translateY(14px)'}, {opacity: 1, transform: 'none'}], {duration: 340, delay: 32 * fresh++, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards'});
    else if (Math.abs(move) > 1) row.animate([{transform: 'translateY(' + move + 'px)'}, {transform: 'none'}], {duration: 320, easing: 'cubic-bezier(.2,.7,.2,1)'});
  });
}
// Down from the field enters the results; up and down move through them; Escape goes back.
function wireResults(input, list, leave) {
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      const first = list.querySelector('a');
      if (first && !list.hidden) { event.preventDefault(); first.focus(); }
    }
    if (event.key === 'Escape') leave?.();
  });
  list.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && leave) { input.focus(); leave(); return; }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const links = [...list.querySelectorAll('a')], next = links.indexOf(event.target) + (event.key === 'ArrowDown' ? 1 : -1);
    if (next < 0) input.focus();
    else links[Math.min(next, links.length - 1)]?.focus();
  });
}

// The front page's bar is the way into the full-screen search. A list's own bar narrows that list as you
// type, and Enter opens the team once only one is left.
ui.homeQuery.readOnly = true;
ui.homeForm.addEventListener('submit', (event) => { event.preventDefault(); openSearch(ui.homeForm); });
ui.homeForm.addEventListener('click', () => openSearch(ui.homeForm));
ui.homeQuery.addEventListener('keydown', (event) => { if ((event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) || event.key === 'ArrowDown') openSearch(ui.homeForm); });
ui.searchForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const links = ui.results.querySelectorAll('.team-link');
  if (view !== 'events' && ui.search.value.trim() && links.length === 1) links[0].click();
  else ui.search.blur();
});
$('clearSearch').addEventListener('click', () => {
  ui.search.value = '';
  ui.search.dispatchEvent(new Event('input'));
  ui.search.focus();
});
// Typing anywhere on the front page starts a search.
document.addEventListener('keydown', (event) => {
  if (ui.home.hidden || event.target !== document.body || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key.length === 1 && event.key !== ' ') openSearch(ui.homeForm);
});
// An on-screen keyboard covers part of the page; size the suggestions to what is still visible.
const fitSuggestions = () => document.documentElement.style.setProperty('--visible-h',
  Math.round(visualViewport.height * visualViewport.scale) + 'px');
if (window.visualViewport) {
  visualViewport.addEventListener('resize', fitSuggestions);
  fitSuggestions();
}

const stages = [
  ['round128', 'Round of 128'], ['round64', 'Round of 64'], ['round32', 'Round of 32'],
  ['round16', 'Round of 16'], ['quarterfinals', 'Quarterfinals'],
  ['semifinals', 'Semifinals'], ['finals', 'Finals'],
];
const percent = (value) => Math.round(100 * value) + '%';
const shown = (number) => number >= 0 ? escape(number) : '—';
// With a real minus sign, and never “−0.0”.
const oneDecimal = (value) => Number(value).toFixed(1).replace(/^-(?=0\.0$)/, '').replace('-', '−');

function alliance(match, color) {
  return match.alliances.find((side) => side.color.toLowerCase() === color);
}

function allianceTeams(side, season, focusTeam) {
  return side?.teams.length ? side.teams.map((team) =>
    '<span class="' + (team.id === focusTeam ? 'focus-team' : '') + '">' +
    teamLink(team.number, season) + (side.disqualifiedTeamIds?.includes(team.id) ?
      '<span class="dq-tag" title="Disqualified">DQ</span>' : '') + '</span>').join(' ') : 'TBD';
}

function odds(match) {
  const redCount = alliance(match, 'red')?.teams.length;
  const blueCount = alliance(match, 'blue')?.teams.length;
  if (!redCount || redCount !== blueCount) return '<span class="muted">—</span>';
  const chance = solarStats.redChance(match), estimate = {red: chance, blue: 1 - chance};
  if (chance === null) return '<span class="muted" title="No earlier match data">—</span>';
  const label = percent(estimate.red) + ' red, ' + percent(estimate.blue) + ' blue';
  return '<span class="odds" role="img" aria-label="Predicted ' + escape(label) + '" title="Predicted: ' + escape(label) + '"><b class="red">' + percent(estimate.red) +
    '</b><i><u style="width:' + (100 * estimate.red).toFixed(1) + '%"></u></i><b class="blue">' + percent(estimate.blue) + '</b></span>';
}

function score(match) {
  if (!match.completed) return '<span class="muted">—</span>';
  const red = alliance(match, 'red')?.score;
  const blue = alliance(match, 'blue')?.score;
  return '<span class="final-score"><span class="red' + (red < blue ? ' lost' : '') + '">' + shown(red) +
    '</span><span class="score-separator">–</span><span class="blue' + (blue < red ? ' lost' : '') + '">' + shown(blue) + '</span></span>';
}

// "Qualifier #12" → "Q12", "R16 #1-1" → "R16 1-1", "Final #1-2" → "F 1-2", as the app writes them.
function shortMatch(match) {
  const name = String(match.name || match.round || '');
  return name.replace(/^Qualif\w*\s*#?\s*/i, 'Q').replace(/^Playoff\s*#\s*/i, 'M').replace(/^Practice\s*#?\s*/i, 'P').replace(/^Finals?\b/i, 'F')
    .replace(/^Semi-?finals?\b/i, 'SF').replace(/^Quarter-?finals?\b/i, 'QF').replace(/^Round of /i, 'R').replace(/\s*#\s*/, ' ');
}

// Published ScoutVision analyses (3D replays) by RobotEvents match id, loaded per event or team.
const analysisLinks = new Map();
async function loadAnalyses(query) {
  try {
    const response = await fetch('/api/scoutvision/matches?' + new URLSearchParams(query), {signal: AbortSignal.timeout(15000)});
    if (!response.ok) return false;
    let added = false;
    for (const row of (await response.json()).matches || []) {
      if (Number.isInteger(row.mid) && !analysisLinks.has(row.mid)) { analysisLinks.set(row.mid, row.id); added = true; }
    }
    return added;
  } catch { return false; }
}
function markAnalyses(root) {
  for (const row of root.querySelectorAll('tr[data-match]')) {
    const id = analysisLinks.get(Number(row.dataset.match));
    const actions = row.querySelector('.match-actions');
    if (!id || !actions || actions.querySelector('.analysis-link')) continue;
    const link = document.createElement('a');
    link.className = 'analysis-link';
    link.href = '/scoutvision/replay/?match=' + encodeURIComponent(id);
    link.textContent = '3D';
    link.title = 'ScoutVision 3D analysis: who scored, toggles, cycle times';
    actions.prepend(link);
  }
}

// Match start times read off the stream overlay (tools/stream_marks) replace the replay links
// timed from RobotEvents start times, which can be minutes off.
async function withStreamMarks(replays, sku, matches, season) {
  const [links, marks, videos] = await Promise.all([replays,
    api('stream-marks', {sku}, {quick: true}).catch(() => null), season ? solarWatch.load(season) : null]);
  const result = solarWatch.places(links, matches, videos?.get(sku), marks?.matches);
  Object.defineProperty(result, 'read', {value: marks?.matches || {}});
  for (const [id, mark] of Object.entries(marks?.matches || {})) {
    if (!/^[A-Za-z0-9_-]{11}$/.test(mark.video) || !Number.isInteger(mark.t) || solarWatch.linedUp(mark.video) !== null) continue;
    result[id] = 'https://www.youtube-nocookie.com/embed/' + mark.video + '?start=' + mark.t + '&autoplay=1';
  }
  return result;
}

// Fills in where each of these matches of one event is on video.
async function loadReplays(sku, matches, season) {
  for (const match of matches) if (match.event?.id) eventCodes.set(match.event.id, sku);
  await Promise.all([...new Set(matches.map((match) => match.division.id))].map(async (division) => {
    const own = matches.filter((match) => match.division.id === division);
    const found = await withStreamMarks(api('event', {sku, division, streams: 1}).catch(() => ({})), sku, own, season).catch(() => ({}));
    for (const match of own) if (found[match.id]) match.replay = found[match.id];
  }));
}

function replayButton(match) {
  if (!match.replay) {
    return match.webcast ? '<span class="webcast-fallback" title="Full event webcast">' +
      externalLink(match.webcast, '▶').replace(' ↗</a>', '<i aria-hidden="true">↗</i></a>') + '</span>' :
      '';
  }
  const place = solarWatch.placeOf(match.replay), away = place && !place.vimeo && solarWatch.outside.has(place.id);
  return '<button type="button" class="play-match' + (away ? ' away' : '') + '" data-replay-match="' + escape(match.id) + '" data-replay="' + escape(match.replay) +
    '" data-match-title="' + escape(match.name) + '"' + (away ? ' title="Plays on YouTube, from where this match starts"' : '') + ' aria-label="Play ' +
    escape(match.name || 'match replay') + (away ? ' on YouTube' : '') + '">▶' + (away ? '<i aria-hidden="true">↗</i>' : '') + '</button>';
}

// Every match on screen by id, so clicking one can open its card.
const matchesShown = new Map();
function rememberMatch(match, season) {
  matchesShown.set(String(match.id), {match, season});
  return escape(match.id);
}
const matchLabel = (match) => '<button type="button" class="match-label" title="' + escape(match.name || match.round || '') + '">' + escape(shortMatch(match)) + '</button>';
// The event page's own standings; other pages ask for them when a card opens.
let eventOnPage;
// A match often knows its event's id and name only; the page or the videos' list knows its code.
const eventCodes = new Map();
function eventOf(match) {
  if (eventOnPage && (!match.event || match.event.id === eventOnPage.event.id)) return eventOnPage.event;
  return match.event && {...match.event, sku: match.event.sku || eventCodes.get(match.event.id) || ''};
}
document.addEventListener('click', (event) => {
  const row = event.target.closest('[data-open-match]');
  if (!row || event.target.closest('a, input, select, button:not(.match-label)') || window.getSelection()?.toString()) return;
  const {match, season} = matchesShown.get(row.dataset.openMatch) || {};
  if (!match) return;
  const own = eventOnPage && (!match.event || match.event.id === eventOnPage.event.id) && eventOnPage.standings.length ? eventOnPage : null;
  const about = {season, event: eventOf(match), standings: own?.standings};
  if (match.replay) { listFilms(row); openReplay(match.replay, {match, about, autoplay: false}); } else solarTools.matchCard(match, about);
});

// On a phone the tabs run off the side: the open one is brought to the middle.
function showOpenTab(strip, smooth = true) {
  const on = strip.querySelector('[aria-pressed="true"]');
  if (on && strip.scrollWidth > strip.clientWidth) strip.scrollTo({left: on.offsetLeft - (strip.clientWidth - on.offsetWidth) / 2, behavior: smooth && !calm.matches ? 'smooth' : 'instant'});
}
// The days a list of matches was played on: a night is any gap of nine hours or more, which needs
// no time zone. [] unless there are at least two days.
function matchDays(matches, longitude) {
  const timed = matches.map((match) => ({match, at: Date.parse(match.scheduled || match.started || '')})).filter(({at}) => at > 0).sort((a, b) => a.at - b.at);
  const days = [];
  timed.forEach(({match, at}, index) => {
    if (!index || at - timed[index - 1].at >= 9 * 36e5) days.push({first: at, ids: new Set()});
    days.at(-1).ids.add(match.id);
  });
  if (days.length < 2) return [];
  // Matches are played by day, so the sun's time at the venue is close enough to name the date.
  return days.map(({first, ids}, index) => ({ids, name: 'Day ' + (index + 1), date: Number.isFinite(longitude) ?
    new Date(first + longitude / 15 * 36e5).toLocaleDateString('en-US', {weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC'}) : ''}));
}
// Which rounds the visitor opened or closed, so new results never undo it.
const roundsOpen = new Map();
document.addEventListener('click', (event) => {
  const round = event.target.closest?.('.match-round > summary')?.parentElement;
  if (round) roundsOpen.set(round.dataset.round, !round.open);
});

// Which match comes first: Q1, or the one played last. One choice for every list of matches.
let matchOrder = stored('solar-match-order') === 'last' ? 'last' : 'first';
const matchLists = new Map();
const orderControl = () => '<div class="match-order" role="group" aria-label="Order of matches">' +
  [['first', 'Q1 first'], ['last', 'Most recent first']].map(([key, name]) => '<button type="button" data-match-order="' + key + '" aria-pressed="' + (key === matchOrder) + '">' + name + '</button>').join('') + '</div>';
document.addEventListener('click', (event) => {
  const button = event.target.closest?.('[data-match-order]');
  if (!button || button.dataset.matchOrder === matchOrder) return;
  matchOrder = button.dataset.matchOrder;
  try { localStorage.setItem('solar-match-order', matchOrder); } catch {}
  document.querySelectorAll('.match-order button').forEach((item) => item.setAttribute('aria-pressed', String(item.dataset.matchOrder === matchOrder)));
  // A team's events turn around with its matches.
  const season = ui.detail.querySelector('[data-team-section="matches"]');
  if (season) for (const [holder, items] of [['.jump-list>div', 'a'], ['.split-content', '.team-event-card']]) season.querySelector(holder)?.append(...[...season.querySelectorAll(items)].reverse());
  document.querySelectorAll('.match-tables[data-list]').forEach((list) => {
    const again = matchLists.get(list.dataset.list);
    if (!again) return;
    const at = (root) => new Map([...root.querySelectorAll('tr[data-match], .match-round > summary')].filter((row) => row.offsetParent).map((row) => [row.dataset.match || row.textContent, row.getBoundingClientRect().top]));
    const before = at(list), holder = document.createElement('div');
    holder.innerHTML = again();
    const fresh = holder.firstElementChild;
    list.replaceWith(fresh);
    markAnalyses(fresh);
    if (fresh.parentElement) solarMatchFind.apply(fresh.parentElement);
    if (calm.matches) return;
    // Every row on the screen glides to its new place.
    fresh.querySelectorAll('tr[data-match], .match-round > summary').forEach((row) => {
      if (!row.offsetParent) return;
      const top = row.getBoundingClientRect().top, from = before.get(row.dataset.match || row.textContent);
      if (top > innerHeight || top < -80) return;
      if (from === undefined) row.animate([{opacity: 0}, {opacity: 1}], {duration: 260});
      else if (Math.abs(from - top) > 1) row.animate([{transform: 'translateY(' + Math.max(-innerHeight, Math.min(innerHeight, from - top)) + 'px)'}, {transform: 'none'}], {duration: 420, easing: 'cubic-bezier(.2,.7,.2,1)'});
    });
  });
});

// [fold] names the list whose rounds open and close, as an event's do; without it they are plain tables.
function matchTable(matches, season, showOdds = true, focusTeam, {fold, longitude} = {}) {
  if (!matches.length) return '<p class="status">No matches yet.</p>';
  const list = fold || focusTeam + ':' + matches[0].event?.id, given = matches;
  matchLists.set(list, () => matchTable(given, season, showOdds, focusTeam, {fold, longitude}));
  // Match number order (Qualifier #1, #2, …; R16 #1-1, #1-2, #2-1, …), not the schedule order the
  // data arrives in, where matches on two fields interleave.
  const stageOf = (match) => stages.findIndex(([key]) => key === match.round);
  matches = [...matches].sort((a, b) => stageOf(a) - stageOf(b) ||
    (a.instance ?? 0) - (b.instance ?? 0) || (a.matchNumber ?? 0) - (b.matchNumber ?? 0));
  const phases = fold ? [...stages.map(([key, name]) => [key === 'semifinals' && isFtc(season) ? 'Playoffs' : name, matches.filter((match) => match.round === key)]).reverse(),
    ['Qualifications', matches.filter((match) => match.round === 'qualification')],
    ['Practice', matches.filter((match) => match.round === 'practice')],
    ['Other matches', matches.filter((match) => match.round === 'none')],
  ] : [
    ['Qualifications', matches.filter((match) => match.round === 'qualification')],
    ['Playoffs', matches.filter((match) => stages.slice(0, -1).some(([key]) => key === match.round))],
    ['Finals', matches.filter((match) => match.round === 'finals')],
    ['Other matches', matches.filter((match) => ['practice', 'none'].includes(match.round))],
  ];
  if (fold ? matchOrder === 'first' : matchOrder === 'last') phases.reverse();
  // Practice is over once a match counts, so it goes last.
  const practice = fold ? phases.findIndex(([label]) => label === 'Practice') : -1;
  if (practice >= 0) phases.push(...phases.splice(practice, 1));
  // Most recent first: what has been played, newest on top, then what is still to come.
  if (matchOrder === 'last') phases.forEach((phase) => { phase[1] = [...phase[1].filter((match) => match.completed).reverse(), ...phase[1].filter((match) => !match.completed)]; });
  const newest = (phases.find(([label, rows]) => rows.length && label !== 'Practice') || phases.find(([, rows]) => rows.length))?.[0];
  return '<div class="match-tables" data-list="' + escape(list) + '">' + phases.filter(([, rows]) => rows.length).map(([label, rows]) => {
    const columns = [[fold ? 'Match' : label], ['Red', 'side-red'], ['Score', 'match-score'], ['Blue', 'side-blue'], ['', 'match-result']];
    if (showOdds) columns.splice(1, 0, ['Predicted', 'match-odds']);
    const line = (match) => {
      const red = alliance(match, 'red');
      const blue = alliance(match, 'blue');
      const ownRed = focusTeam && red?.teams.some((team) => team.id === focusTeam);
      const ownBlue = focusTeam && blue?.teams.some((team) => team.id === focusTeam);
      const difference = ownRed ? red.score - blue?.score : blue?.score - red?.score;
      const dq = (ownRed && red.disqualifiedTeamIds?.includes(focusTeam)) ||
        (ownBlue && blue.disqualifiedTeamIds?.includes(focusTeam));
      const outcome = dq ? 'dq' : match.completed && (ownRed || ownBlue) ?
        (difference > 0 ? 'win' : difference < 0 ? 'loss' : 'tie') : '';
      const winner = solarStats.winnerOf(match), redWon = Boolean(winner) && winner === red, blueWon = Boolean(winner) && winner === blue;
      return '<tr data-match="' + escape(match.id) + '" data-open-match="' + rememberMatch(match, season) + '" class="match-row ' + outcome + '"><td class="match-cell">' + matchLabel(match) + '<span class="match-actions">' + replayButton(match) + '</span></td>' +
        (showOdds ? '<td class="match-odds">' + odds(match) + (match.field ? '<small>' + escape(match.field) + '</small>' : '') + '</td>' : '') +
        '<td class="red alliance-cell' + (blueWon ? ' lost' : '') + '">' + allianceTeams(red, season, focusTeam) +
        '</td><td class="match-score">' + (!match.completed && match.scheduled &&
          Number.isFinite(Date.parse(match.scheduled)) ? '<time datetime="' + escape(match.scheduled) +
          '">' + escape(new Date(match.scheduled).toLocaleTimeString([], {hour:'numeric', minute:'2-digit'})) +
          '</time>' : score(match)) +
        '</td><td class="blue alliance-cell' + (redWon ? ' lost' : '') + '">' + allianceTeams(blue, season, focusTeam) + '</td><td class="match-result">' +
        resultMark(outcome) + '</td></tr>';
    };
    const days = rows[0].round === 'qualification' ? matchDays(rows, longitude) : [];
    // A match without a time stays with the first day.
    const dayOf = (match) => Math.max(0, days.findIndex((day) => day.ids.has(match.id)));
    const byDay = days.map((day, index) => ({day, own: rows.filter((match) => dayOf(match) === index)}));
    if (matchOrder === 'last') byDay.sort((a, b) => b.own.some((match) => match.completed) - a.own.some((match) => match.completed) || (a.own.some((match) => match.completed) ? -1 : 1) * (days.indexOf(a.day) - days.indexOf(b.day)));
    const body = days.length ? byDay.flatMap(({day, own}) => {
      return ['<tr class="day-row"><td colspan="' + columns.length + '"><div><b>' + day.name + '</b><span>' + escape(day.date) + '</span><small>' + own.length + (own.length === 1 ? ' match' : ' matches') + '</small></div></td></tr>', ...own.map(line)];
    }) : rows.map(line);
    if (!fold) return table(columns, body);
    const key = fold + ':' + label, open = roundsOpen.get(key) ?? (label === newest || label !== 'Practice' && rows.some((match) => match.completed) && rows.some((match) => !match.completed));
    return '<details class="match-round" data-round="' + escape(key) + '"' + (open ? ' open' : '') + '><summary><h2>' + label + '</h2><span>' + rows.length + (rows.length === 1 ? ' match' : ' matches') + '</span></summary>' + table(columns, body) + '</details>';
  }).join('') + '</div>';
}

const resultMark = (outcome) => {
  const mark = {win: 'W', loss: 'L', tie: 'T', dq: 'DQ'}[outcome], spoken = {win: 'Won', loss: 'Lost', tie: 'Tied', dq: 'Disqualified'}[outcome];
  return mark ? '<span aria-hidden="true">' + mark + '</span><span class="visually-hidden">' + spoken + '</span>' : '';
};
// Puts the teams that were disqualified on their matches. [found] is match id → Set of team ids.
function markDqs(matches, found) {
  for (const match of matches) for (const side of match.alliances) {
    const out = side.teams.filter((team) => found.get(match.id)?.has(team.id)).map((team) => team.id);
    if (out.length) side.disqualifiedTeamIds = out;
  }
}
// The same for a table that is already on the page.
function fillDqs(root, matches, season, focusTeam) {
  const known = new Map(matches.filter((match) => match.alliances.some((side) => side.disqualifiedTeamIds?.length)).map((match) => [String(match.id), match]));
  root.querySelectorAll('tr[data-match]').forEach((row) => {
    const match = known.get(row.dataset.match);
    if (!match || row.querySelector('.dq-tag')) return;
    for (const color of ['red', 'blue']) row.querySelector('.alliance-cell.' + color).innerHTML = allianceTeams(alliance(match, color), season, focusTeam);
    if (!match.alliances.some((side) => side.disqualifiedTeamIds?.includes(focusTeam))) return;
    row.classList.remove('win', 'loss', 'tie');
    row.classList.add('dq');
    row.querySelector('.match-result').innerHTML = resultMark('dq');
  });
}

// Chances that arrive after the table was drawn go straight into their cells.
function fillOdds(root, matches) {
  const known = new Map(matches.map((match) => [String(match.id), match]));
  root.querySelectorAll('tr[data-match] .match-odds > :first-child').forEach((cell) => {
    const match = known.get(cell.closest('tr').dataset.match);
    if (match) cell.outerHTML = odds(match);
  });
}

// FTC's playoffs: an alliance is out after its second loss. A match goes one column after the last ones its
// two alliances played, those without a loss on top.
function doubleElimination(matches) {
  const key = (side) => side?.teams.map((team) => team.id).sort((a, b) => a - b).join(',') || '', reached = new Map(), lost = new Set(), columns = new Map();
  const place = (name, at, match, low) => { if (!columns.has(at)) columns.set(at, [name, [], []]); columns.get(at)[low ? 2 : 1].push(match); };
  for (const match of matches.filter((row) => row.round === 'semifinals').sort((a, b) => a.instance - b.instance || a.matchNumber - b.matchNumber)) {
    const sides = ['red', 'blue'].map((color) => alliance(match, color)), names = sides.map(key), again = columns.size && match.matchNumber > 1;
    const at = again ? Math.max(...names.map((name) => reached.get(name) || 1)) : 1 + Math.max(...names.map((name) => reached.get(name) || 0));
    place('Round ' + at, at, match, names.some((name) => lost.has(name)));
    for (const name of names) reached.set(name, at);
    const winner = solarStats.winnerOf(match);
    if (winner) lost.add(names[winner === sides[0] ? 1 : 0]);
  }
  const finals = matches.filter((row) => row.round === 'finals');
  if (finals.length) columns.set(99, ['Finals', finals, []]);
  return [...columns].sort((a, b) => a[0] - b[0]).map(([, [name, top, low]]) => [name, [...top, ...low]]);
}

function bracket(matches, season) {
  const teamKey = (side) => side?.teams.map((team) => team.id).sort((a, b) => a - b).join(',') || '';
  const laneHeight = 91;
  const columns = (isFtc(season) ? doubleElimination(matches) : stages.map(([key, name]) => [name, matches.filter((row) => row.round === key)])).map(([name, own]) => {
    const pairs = new Map();
    for (const match of own) {
      const sides = [teamKey(alliance(match, 'red')), teamKey(alliance(match, 'blue'))];
      const pair = sides.every(Boolean) ? sides.sort().join('|') : 'match-' + match.id;
      if (!pairs.has(pair)) pairs.set(pair, []);
      pairs.get(pair).push(match);
    }
    return {name, series: [...pairs.values()].map((games) => {
      const first = games[0];
      const red = alliance(first, 'red');
      const blue = alliance(first, 'blue');
      const keys = [teamKey(red), teamKey(blue)];
      const wins = [0, 0];
      for (const game of games.filter((row) => row.completed)) {
        const won = solarStats.winnerOf(game);
        if (won) {
          const index = keys.indexOf(teamKey(won));
          if (index >= 0) wins[index]++;
        }
      }
      // FTC plays a second final only when the first did not settle it, so the last one does.
      const last = isFtc(season) && games.filter((row) => row.completed).map(solarStats.winnerOf).filter(Boolean).at(-1);
      return {games, first, red, blue, keys, wins,
        winner: last ? teamKey(last) : wins[0] === wins[1] ? null : keys[wins[0] > wins[1] ? 0 : 1]};
    })};
  }).filter((round) => round.series.length);
  if (!columns.length) return '<p class="status">No playoff matches yet.</p>';
  // Up to eight rounds in FTC: narrower cards keep the final on the screen.
  const [roundWidth, cardWidth] = columns.length > 5 ? [224, 200] : [254, 215];

  const connectors = [];
  const lanes = Math.max(...columns.map((round) => round.series.length));
  const height = lanes * laneHeight;
  columns.forEach((round, column) => {
    round.series.forEach((series, index) => {
      const sources = column ? columns[column - 1].series.filter((candidate) =>
        candidate.winner && series.keys.includes(candidate.winner)) : [];
      const spread = height / round.series.length;
      const preferred = sources.length === 2 ? (sources[0].y + sources[1].y) / 2 :
        (index + .5) * spread;
      series.y = Math.max(43, Math.min(height - 43, preferred));
      if (index) series.y = Math.max(series.y, round.series[index - 1].y + 83);
      for (const source of sources) {
        const from = (column - 1) * roundWidth + cardWidth;
        const to = column * roundWidth;
        const middle = (from + to) / 2;
        connectors.push('<path d="M' + from + ' ' + source.y + 'H' + middle +
          'V' + series.y + 'H' + to + '"/>');
      }
    });
  });

  const canvasHeight = Math.max(height, ...columns.flatMap((round) => round.series.map((series) => series.y + 43)));
  const width = (columns.length - 1) * roundWidth + cardWidth;
  return '<div class="bracket-scroll" aria-label="Posted playoff bracket"><div class="bracket-heads" style="width:' +
    width + 'px">' + columns.map((round, index) => '<h3 style="left:' + index * roundWidth +
      'px">' + round.name + '</h3>').join('') + '</div><div class="bracket-tree" style="width:' + width +
    'px;height:' + canvasHeight + 'px"><svg aria-hidden="true" width="' + width + '" height="' + canvasHeight +
    '">' + connectors.join('') + '</svg>' + columns.map((round, index) => round.series.map((series) => {
      const row = (side, color, sideIndex) => {
        const won = series.winner && series.winner === series.keys[sideIndex];
        const scored = series.games.filter((match) => match.completed);
        const points = scored.map((game) => game.alliances.find((candidate) =>
          teamKey(candidate) === series.keys[sideIndex])?.score).filter((value) => value >= 0);
        return '<div class="bracket-side ' + color + (won ? ' won-alliance' : '') + '">' +
          '<span>' + allianceTeams(side, season) + '</span><b>' +
          (points.length ? points.map(shown).join(' · ') : '—') + '</b></div>';
      };
      return '<article class="bracket-node" style="width:' + cardWidth + 'px;left:' + index * roundWidth + 'px;top:' +
        (series.y - 39) + 'px" data-open-match="' + rememberMatch(series.games.findLast((game) => game.completed) || series.first, season) + '"><header>' + matchLabel(series.first) + series.games.map(replayButton).join('') + '</header>' +
        row(series.red, 'red', 0) + row(series.blue, 'blue', 1) + '</article>';
    }).join('')).join('') + '</div></div>';
}
function detailError(message, retry) {
  if (!retry && /^Loading /.test(message)) {
    // Page placeholder: a title bar, a row of stat tiles and a table, all shimmering.
    const list = location.pathname.startsWith('/event/') ? ['events', 'Events'] : ['teams', 'Teams'];
    ui.detail.innerHTML = '<div class="detail-intro skeleton-intro" role="status" aria-label="' + escape(message) + '">' +
      '<a class="back-link" href="/#' + list[0] + '">← ' + list[1] + '</a>' + (openingTitle ? '<h1>' + escape(openingTitle) + '</h1>' : '<span class="sk sk-light sk-title"></span>') +
      '<span class="sk sk-light" style="width:260px;margin-top:8px"></span></div>' +
      '<section class="panel skeleton-panel"><div class="stats">' + '<span><i class="sk"></i><i class="sk sk-big"></i></span>'.repeat(4) + '</div>' +
      skeletonTable(['', '', '', '', ''], 6) + '</section>';
    return;
  }
  if (/not found|^There is no/.test(message)) {
    // Trying again would not help: the way back, and to the search.
    const event = location.pathname.startsWith('/event/'), [title, ...rest] = message.split(' this season. ');
    ui.detail.innerHTML = '<div class="detail-intro"><a class="back-link" href="/#' + (event ? 'events' : 'teams') + '">← ' + (event ? 'Events' : 'Teams') + '</a><h1>' + escape(title.replace(/\.$/, '')) + '</h1><p role="status">' +
      escape(rest.join(' ') || 'Check the ' + (event ? 'event code' : 'number') + ' and try again.') + '</p></div>';
    const typed = decodeURIComponent(/^\/team\/([^/]+)/.exec(location.pathname)?.[1] || ''), about = ui.detail.querySelector('[role=status]'), season = new URLSearchParams(location.search).get('season') || ui.season.value;
    if (typed) solarScouting.signedUp(season).then(() => solarScouting.seasonBoard(season)).then((board) => {
      const near = about.isConnected ? solarAsk.nearTeams(typed, board) : [];
      if (near.length) about.innerHTML = 'Did you mean ' + near.map((number) => teamLink(number, season)).join(', ') + '?';
    }).catch(() => {});
    return;
  }
  ui.detail.innerHTML = '<section class="panel"><p class="status" role="status">' +
    escape(message) + (retry ? ' <button type="button">Retry</button>' : '') + '</p></section>';
  if (retry) ui.detail.querySelector('button').addEventListener('click', retry);
}

// How long until an open event or team page asks for new results; 0 once they're final.
function refreshDelay(data) {
  if (data.partial) return 5000;
  if (data.active || data.stale) return 12000;
  return data.settling ? 60000 : 0;
}

// After this many partial answers in a row, the page says the full results are delayed.
const STALLED_AFTER = 6;
// What a page shows: it is only redrawn when this changes.
const eventVersion = (data) => JSON.stringify([data.partial === true, data.stalled === true,
  data.matchesStale === true, data.event, data.standings, data.standingsSource, data.matches]);
const teamVersion = (data) => JSON.stringify([data.partial === true, data.team, data.events, data.matches, data.skill]);

// An event still to come has nothing but what the calendar knows, so its page need not wait for more. For any
// other event the calendar gives the title.
async function calendarEvent(sku, season, id) {
  const event = /^\d+$/.test(season) && ((await recentApi('events', {seasonId: season}, 10).catch(() => null)) || []).find((entry) => entry.sku === sku);
  if (!event || id !== detailId) return null;
  if (Date.parse(event.start) > Date.now() + 2 * 864e5) return {event, division: event.divisions?.[0], standings: [], matches: [], early: true};
  const title = ui.detail.querySelector('.skeleton-intro .sk-title');
  if (title) title.outerHTML = '<h1>' + escape(shortEvent(event.name)) + '</h1>';
  return null;
}
// What the open event page asked the data service for.
let eventQuery;
async function loadDetail(kind, code) {
  const id = ++detailId;
  clearTimeout(eventRefreshTimer);
  teamReplayObserver?.disconnect();
  const params = new URLSearchParams(location.search);
  const season = params.get('season') || ui.season.value;
  detailError(kind === 'event' ? 'Loading event and match results…' : 'Loading team and season results…');
  try {
    if (kind === 'event') {
      const query = {sku: code};
      if (/^\d+$/.test(season)) query.seasonId = season;
      if (params.has('division')) query.division = params.get('division');
      eventQuery = query;
      // Only the calendar says which grade an RECF event is for.
      const grades = isRecf(season) ? recentApi('events', {seasonId: season}, 10).then((list) => list.find((entry) => entry.sku === code)?.grades).catch(() => null) : null;
      const graded = async (payload) => { const known = await grades; if (known && payload.event) payload.event.grades = known; return payload; };
      const asked = recentApi('event', query).then(graded);
      const data = await Promise.race([asked, new Promise((done) => setTimeout(done, 300)).then(() => id === detailId && !query.division ? calendarEvent(code, season, id) : null).then((early) => early || asked)]);
      if (id === detailId) {
        let extrasWanted = false;
        const extrasRequested = new Set();
        let current = data;
        let partials = data.partial ? 1 : 0;
        const update = renderEvent(data, (again) => loadExtras(again));
        function loadExtras(again) {
          extrasWanted = true;
          if (again) extrasRequested.delete(again);
          if (!current.matches?.length) return;
          // Each is asked for once; a failed one is asked for again.
          for (const kind of ['history', 'streams']) {
            if (extrasRequested.has(kind)) continue;
            extrasRequested.add(kind);
            const request = kind === 'streams' ? withStreamMarks(api('event', {...query, [kind]: 1}).catch(() => ({})), query.sku, current.matches, current.event.seasonId) :
              api('event', {...query, [kind]: 1});
            request.then((payload) => {
              if (id === detailId) update(kind, payload);
            }).catch(() => extrasRequested.delete(kind));
          }
        }
        // Standings RobotEvents hasn't sent yet (or a request that failed) are checked again
        // here too, so they appear without a reload.
        const waiting = (payload) => ['retrying', 'missing', 'previous'].includes(payload.standingsSource);
        // Standings or results still on their way are asked for again every half minute.
        const eventDelay = (payload) => refreshDelay(payload) ||
          (payload.monitorResults || payload.matchesStale || waiting(payload) ? 30000 : 0);
        const refresh = async () => {
          if (id !== detailId) return;
          try {
            if (!document.hidden) {
              const latest = await graded(await api('event', query, {quick: true}));
              if (id !== detailId) return;
              if ((latest.partial || latest.matchesStale) && !latest.matches?.length && current.matches?.length) {
                // An answer that lost its matches keeps the ones on screen, marked as the last received.
                current = {...current, matchesStale: true};
                update('event', current);
              } else if (!latest.partial || current.partial) {
                // A partial answer never replaces full results already on screen.
                partials = latest.partial ? partials + 1 : 0;
                // A match that just started has a place in the livestream too.
                const begun = (payload) => (payload.matches || []).filter((match) => match.started).length;
                if (begun(latest) > begun(current)) extrasRequested.delete('streams');
                current = {...latest, stalled: partials >= STALLED_AFTER};
                update('event', current);
              }
              if (extrasWanted) loadExtras();
            }
          } catch {
            // Keep the last usable event visible during an outage.
          }
          const wait = eventDelay(current);
          if (wait && id === detailId) eventRefreshTimer = setTimeout(refresh, wait);
        };
        const wait = eventDelay(data);
        if (wait) eventRefreshTimer = setTimeout(refresh, wait);
        if (data.early) asked.then((latest) => {
          if (id !== detailId) return;
          const same = JSON.stringify([latest.event, latest.division]) === JSON.stringify([data.event, data.division]) && !latest.matches?.length && !latest.standings?.length;
          current = latest;
          if (!same) update('event', latest);
          const next = eventDelay(latest);
          if (next) eventRefreshTimer = setTimeout(refresh, next);
        }, () => {});
      }
    } else {
      await loadTeamDetail(code, season, id);
    }
  } catch (error) {
    if (id === detailId) detailError(error.message, () => loadDetail(kind, code));
  }
}

// A team's season from Solar's own files, which are here long before the live results: null without any matches.
async function savedTeam(code, season) {
  const [found, board, calendar] = await Promise.all([solarResearch.games(season), solarScouting.seasonBoard(season), recentApi('events', {seasonId: season}, 10).catch(() => [])]);
  const row = board?.get(code.toUpperCase()), games = found?.byTeam.get(code.toUpperCase());
  if (!row || !games?.length || !calendar?.length) return null;
  const known = new Map(calendar.map((event) => [event.sku, event])), events = new Map();
  const matches = games.filter((game) => known.has(game.sku)).map((game) => {
    const event = known.get(game.sku), match = solarResearch.asMatch(game, event);
    events.set(event.id, event);
    for (const side of match.alliances) for (const team of side.teams) team.id = board.get(team.number)?.teamId ?? team.number;
    return {...match, event, matchNumber: Number(/(\d+)$/.exec(game.name)?.[1]) || 0, instance: Number(/(\d+)-\d+$/.exec(game.name)?.[1]) || 1};
  });
  return matches.length ? {team: {id: row.teamId, number: row.teamNumber, teamName: row.teamName, organization: row.organization, grade: row.gradeLevel, location: {city: row.city, region: row.region, country: row.country}}, events: [...events.values()], matches, skill: row.skill} : null;
}

async function loadTeamDetail(code, season, id) {
  const query = {seasonId: season, number: code};
  const upcomingRequest = recentApi('team', {...query, upcoming: 1}).then(
    data => Array.isArray(data.events) ? data.events : null, () => null);
  let complete = false;
  let identity;
  let skillsRequest;
  let rankingRequest;
  let awpRequest;
  let failed = false;
  let saved, drawn;
  const show = (data, partial = false) => {
    if (id !== detailId) return;
    // Live results that are not all here yet never take away what is on screen.
    if (saved && partial && (data.matches || []).length < saved.matches.length) {
      if (drawn === saved) return;
      data = saved;
    }
    drawn = data;
    // Drawing again keeps the place on the page.
    if (saved && data !== saved) { ui.detail.style.minHeight = ui.detail.offsetHeight + 'px'; setTimeout(() => { ui.detail.style.minHeight = ''; }, 2500); }
    renderTeam(data, season, {partial, failed, whole: data === saved});
    const schedule = $('teamUpcomingList');
    Promise.all([upcomingRequest, initialize()]).then(([events]) => {
      if (id !== detailId || !schedule.isConnected) return;
      schedule.closest('.upcoming-panel').hidden = !isNewestSeason(season);
      const combined = new Map((data.events || []).map(event => [event.id, event]));
      for (const event of events || []) combined.set(event.id, event);
      renderTeamUpcoming(schedule, [...combined.values()], events === null);
      upcomingChances(schedule, [...combined.values()], data.team.number, season);
    });
    const stats = $('officialStats');
    const awp = stats.querySelector('[data-season-awp]');
    awpRequest ||= recentApi('team', {...query, awp: 1}, 10).catch(() => null);
    awpRequest.then((value) => {
      if (id !== detailId || !awp.isConnected) return;
      const missing = value?.missingDivisions || 0;
      const count = Number.isInteger(value?.awp) && (!missing || value.countedDivisions)
        ? value.awp + (missing ? '+' : '') : '—';
      awp.querySelector('b').textContent = count;
      awp.title = !value ? 'Qualification standings are temporarily unavailable.' : missing
        ? 'Some division standings are missing.'
        : 'Autonomous Win Points from official qualification standings.';
    });
    rankingRequest ||= recentApi('openskill', {seasonId:season, gradeLevel:'All'}, 10).catch(() => null);
    rankingRequest.then((leaderboard) => {
      if (id !== detailId || !stats.isConnected) return;
      const row = leaderboard?.rows.find((item) => item.teamNumber === data.team.number);
      // The same rating as the rankings: it knows how strong every partner and opponent was, which
      // this team's matches alone don't show.
      const skill = row?.skill?.matches ? row.skill : data.skill;
      if (skill?.matches) for (const [key, text] of [['rating', oneDecimal(skill.rating)], ['mean', oneDecimal(skill.mean)],
        ['uncertainty', '±' + oneDecimal(skill.uncertainty)], ['rated', skill.matches]]) stats.querySelector('[data-stat=' + key + '] b')?.replaceChildren(String(text));
      else if (!data.skill?.matches && !partial) stats.querySelector('[data-stat=score] b').textContent = 'Unrated';
      if (!row) {
        // In nobody's results this season: registered, but still to play.
        const waiting = ui.detail.querySelector('.awaiting-matches');
        if (waiting && leaderboard?.rows.length) waiting.innerHTML = '<p class="status" role="status">' + escape(data.team.number) + (isNewestSeason(season) ? ' has not played a match this season.' : ' did not play in this season.') + '</p>';
        return;
      }
      const ranks = row.componentRanks || {};
      if (Number.isFinite(row.score) && row.skill?.matches) stats.querySelector('[data-stat=score] b').textContent = oneDecimal(row.score);
      if (!data.skill && skill?.matches) stats.querySelector('[data-stat=record] b').textContent = [skill.wins, skill.losses, skill.draws].join('–');
      if (row.rank) stats.querySelector('[data-stat=solar] b').textContent = '#' + row.rank.toLocaleString();
      stats.querySelector('.more-stats .stats').insertAdjacentHTML('beforeend', [
        ['OpenSkill rank', ranks.openskill],
        ['Teamwork rank', ranks.teamwork], ['Programming rank', ranks.programming],
        ...(isFtc(season) ? [] : [[isRecf(season) ? 'Overall Solo rank' : 'Overall Skills rank', ranks.skills]]), ['Awards rank', ranks.awards],
      ].filter(([, rank]) => rank).map(([label, rank]) => metric(label, '#' + rank)).join(''));
    });
    // A team that moved up to High School is still in the Middle School list of the season before.
    const lists = ['High School', 'Middle School'], skillsOf = (gradeLevel) => recentApi('skills', {seasonId: season, gradeLevel}, 10).catch(() => []);
    if (data.team.grade?.toLowerCase().includes('middle')) lists.reverse();
    skillsRequest ||= skillsOf(lists[0]).then(async (rows) => isNewestSeason(season) && data.team.grade || rows.some((row) => row.teamId === data.team.id) ? rows : skillsOf(lists[1]));
    skillsRequest.then((rankings) => {
      if (id !== detailId || !stats.isConnected) return;
      const skills = rankings.find((row) => row.teamId === data.team.id);
      if (!skills) return;
      stats.querySelector('[data-stat=skills] b').textContent = '#' + skills.rank.toLocaleString();
      stats.querySelector('.more-stats .stats').insertAdjacentHTML('beforeend', metric(isRecf(season) ? 'Solo score' : 'Skills score', skills.combinedScore));
    });
    // Nothing to show this season: no row of dashes.
    Promise.all([rankingRequest, skillsRequest]).then(([leaderboard]) => setTimeout(() => {
      if (id !== detailId || !stats.isConnected || !leaderboard?.rows.length) return;
      const empty = [...stats.querySelectorAll('.season-stats>:not([hidden]) b')].every((value) => ['—', 'Unrated'].includes(value.textContent));
      for (const part of stats.querySelectorAll('.season-stats,.more-stats')) part.hidden = empty;
    }));
  };
  let summaryRequest;
  const loadSummary = () => {
    if (complete || id !== detailId) return;
    summaryRequest ||= recentApi('team', {...query, summary: 1}, 10).then((data) => {
      if (!complete && !saved && data.team) {
        identity = data;
        show(data, true);
      }
    }).catch(() => {});
    return summaryRequest;
  };
  void loadSummary();
  setTimeout(() => {
    if (complete || id !== detailId) return;
    savedTeam(code, season).catch(() => null).then((found) => {
      if (complete || !found || id !== detailId) return;
      saved = identity = found;
      show(found, true);
    });
  }, 350);
  try {
    const data = await recentApi('team', query);
    complete = true;
    if (id !== detailId) return;
    if (!data.team) return detailError('Team not found.');
    let lastVersion = teamVersion(data);
    let current = data;
    let partials = data.partial ? 1 : 0;
    show(data, data.partial === true);
    if (!saved && data.partial && !data.team.teamName && !data.matches?.length && !data.events?.length && isNewestSeason(season)) {
      // Nobody has heard of this number: say so instead of looking busy.
      Promise.all([recentApi('team', {...query, summary: 1}, 10).catch(() => null), upcomingRequest]).then(([known, events]) => {
        if (id !== detailId || !known || known.team || events?.length) return;
        detailId++;
        clearTimeout(eventRefreshTimer);
        detailError('There is no team ' + code.toUpperCase() + (isRecf(season) ? ' in RECF Achieve' : isFtc(season) ? ' in FTC' : '') + ' this season. Check the number and try again.');
      });
    }
    const refresh = async () => {
      if (id !== detailId) return;
      try {
        if (!document.hidden) {
          const latest = await api('team', query);
          if (id !== detailId) return;
          // A partial answer never replaces full results already on screen.
          if (!latest.partial || current.partial) {
            current = latest;
            if (!latest.partial && !latest.team) return detailError('Team not found.');
            partials = latest.partial ? partials + 1 : 0;
            // Nothing but placeholders for a while: say so and offer a retry.
            const stalled = partials >= STALLED_AFTER && !latest.matches?.length;
            const version = teamVersion(latest);
            if (latest.team && (stalled !== failed || version !== lastVersion)) {
              lastVersion = version;
              failed = stalled;
              awpRequest = null;
              show(latest, latest.partial === true);
            }
          }
        }
      } catch {}
      const wait = refreshDelay(current);
      if (wait && id === detailId) eventRefreshTimer = setTimeout(refresh, wait);
    };
    const wait = refreshDelay(data);
    if (wait) eventRefreshTimer = setTimeout(refresh, wait);
  } catch (error) {
    failed = true;
    if (identity) show(identity, true);
    else {
      await loadSummary();
      if (!identity) {
        // A team never opened here can still be in the season's saved ratings, with its statistics.
        const row = (await solarScouting.seasonBoard(season))?.get(code.toUpperCase());
        if (id !== detailId) return;
        if (!row) throw error;
        identity = {team: {id: row.teamId, number: row.teamNumber, teamName: row.teamName, organization: row.organization, location: {city: row.city, region: row.region, country: row.country}}, events: [], matches: []};
        show(identity, true);
      }
    }
  }
}

function renderEvent(data, loadExtras) {
  const {event, division} = data;
  eventOnPage = data;
  let {standings = [], matches = []} = data;
  let forecasts = {};
  let replays = {};
  let information;
  let informationPending = false;
  let infoSelection = 0;
  let roster;
  let rosterError = '';
  let rosterLoading = false;
  let awards;
  let awardsError = false;
  let awardsLoading = false;
  // Skills runs come back with the awards (one request), so the two tabs share a loader.
  let skills;
  // What the Stats tab compares this event with: every team's season, and every other event.
  let board;
  let trends;
  let seasonTeams;
  let breakdowns;
  let seasonAwards;
  let comparisonAsked = false;
  // Everything the pick list weighs up, drawn again only when nobody is typing a note in it.
  const loadComparison = () => {
    if (comparisonAsked || !event.seasonId) return;
    comparisonAsked = true;
    const redraw = () => { if (content.isConnected && ['stats', 'picklist', 'myteam', 'bracket', 'scout', 'roster', 'watch', 'skills', 'awards'].includes(section)) renderSoon(); };
    solarAwards.season(event.seasonId).then((data) => { seasonAwards = data; if (data) redraw(); });
    solarScouting.seasonFile('trends', event.seasonId).then((data) => { trends = data; redraw(); });
    solarScouting.seasonBoard(event.seasonId).then((data) => { board = data || new Map(); redraw(); });
    solarScouting.seasonTeams(event.seasonId).then((data) => { seasonTeams = data; redraw(); });
    if (isVex(event.seasonId)) solarTools.breakdownFile(event.seasonId).then((data) => { breakdowns = data?.events?.[event.sku]; if (breakdowns) redraw(); });
  };
  // The morning of an event still belongs to the preview: it ends with the first score, not at midnight.
  const over = () => Date.parse(event.end || event.start || '') + 864e5 < Date.now();
  const upcoming = Boolean(event.start) && (new Date(event.start) > new Date() || !over() && !data.partial && !matches.some((match) => match.completed));
  const recf = isRecf(event.seasonId), ftc = isFtc(event.seasonId);
  // Over, and nobody ever posted a match: only what there is.
  const bare = over() && !data.partial && !data.stalled && !data.matchesStale && !matches.length && !standings.length;
  const sections = bare ? [['roster', 'Teams'], ...(ftc ? [] : [['skills', recf ? 'Solo' : 'Skills']]), ['awards', 'Awards'], ['information', 'Information']] : [
    ...(upcoming ? [['roster', 'Teams'], ['stats', 'Preview']] : []),
    ['standings', 'Standings'], ...(!upcoming && solarAdvance.counts(event) ? [['advance', 'Advancement']] : []), ...(upcoming ? [] : [['stats', 'Stats']]), ['matches', 'Matches'], ['watch', 'Watch'], ['myteam', 'My team'], ['picklist', 'Pick list'], ['scout', 'Scout'], ...(ftc ? [] : [['skills', recf ? 'Solo' : 'Skills']]),
    ...(!upcoming ? [['roster', 'Teams']] : []),
    ['bracket', '<span class="hide-narrow">Alliance bracket</span><span class="show-small">Bracket</span>'], ['awards', 'Awards'], ['information', 'Information'],
  ];
  let section = sectionFromAddress(sections.map(([key]) => key)) || sections[0][0];
  let version = eventVersion(data);
  const extrasIn = new Set();
  document.title = event.name + ' · solarscout.';
  const divPicker = event.divisions.length > 1 ? '<label>Division <select id="division">' +
    event.divisions.map((item) => '<option value="' + escape(item.id) + '"' +
      (item.id === division?.id ? ' selected' : '') + '>' + escape(item.name) + '</option>').join('') +
    '</select></label>' : '';
  ui.detail.innerHTML = '<div class="detail-intro"><a class="back-link" href="/#events">← Events</a><h1 title="' + escape(event.name) + '">' + escape(shortEvent(event.name)) + '</h1><p>' +
    escape([dateRange(event), locationText(event.location), solarLists.gradeNote(event)].filter(Boolean).join(' · ')) + '</p>' +
    '<div class="detail-actions"><button type="button" class="quiet-button hide-small" id="bigScreen" title="The next matches, scores and standings for a television or projector">Big screen</button>' + (upcoming ? '<button type="button" class="quiet-button" id="addToCalendar"><span class="hide-small">Add to calendar</span><span class="show-small">Calendar</span></button>' : '') +
      (navigator.serviceWorker && Date.parse(event.end || event.start || '') + 2 * 864e5 > Date.now() ? '<button type="button" class="quiet-button" id="saveOffline" title="Keeps this event on this device, for halls without Wi-Fi">Save offline</button>' : '') + '<button type="button" class="quiet-button" data-share>Share</button>' +
    '<button type="button" class="favorite-button" aria-pressed="false" data-favorite-event="' + escape(event.sku) + '" data-name="' + escape(event.name) + '">☆ Favorite</button></div></div>' +
    '<div class="detail-toolbar event-toolbar"><div class="detail-tabs" role="group" aria-label="Event sections">' +
    '<span class="nav-indicator" aria-hidden="true"></span>' +
    sections.map(([key, label]) => '<button type="button" data-section="' + key + '" aria-pressed="' +
      (key === section) + '">' + label + '</button>').join('') + '</div>' +
    '<div class="event-tools">' + divPicker +
    '<button type="button" class="metrics-help" id="showMetrics" aria-haspopup="dialog" aria-label="Explain standings metrics">?</button></div>' +
    '</div><div id="eventContent"></div>';
  const decimalCell = (value) => '<td class="numeric">' + (Number.isFinite(value) ? oneDecimal(value) : '—') + '</td>';
  const number = (key, label, title, low) => ({key, label, title, low, format: (row) => Number.isFinite(row[key]) ? oneDecimal(row[key]) : '—'});
  const points = (key, title) => ({key, label: key.toUpperCase(), title, format: (row) => shown(row[key])});
  const league = /\bleague\b/i.test(event.name || '');
  const standingsTable = () => standings.length ? (data.standingsSource === 'previous'
    ? '<p class="status" role="status">Showing the last posted standings while the event’s site updates them.</p>' : '') + solarStats.table(
    standings.map((row) => ({...row, played: row.wins + row.losses + row.ties, rating: row.skill?.matches ? row.skill.rating : null,
      extra: solarStats.autoWinPoints(row, league, event.seasonId), autos: solarStats.autoShare(row.ap, row.wins + row.losses + row.ties, event.seasonId)})), [
      {key: 'rank', label: '#', ...(recf && !standings.some((row) => row.wp > 0) ? {title: 'The RECF’s own order. It did not post this event’s Ranking Points'} : {}), low: true, text: true, className: 'rank', sort: (row) => row.rank > 0 ? row.rank : null, format: (row) => shown(row.rank)},
      {key: 'team', label: 'Team', text: true, className: 'stat-team', sort: (row) => row.team.number, format: (row) =>
        '<button type="button" class="scout-report-link" data-report-team="' + escape(row.team.id) + '">' + escape(row.team.number) + '</button>'},
      {key: 'record', label: 'W–L–T', text: true, sort: (row) => -(row.wins + row.ties / 2) / Math.max(1, row.played), format: (row) => [row.wins, row.losses, row.ties].map(shown).join('–')},
      // Many RECF events post the records and leave this at zero.
      ...(ftc ? [{key: 'rp', label: 'RP', title: 'Ranking Points per match, what teams are ranked by', format: (row) => Number.isFinite(row.rp) ? row.rp.toFixed(2) : '—'}, number('autoAverage', 'Auto', 'Average autonomous points of its alliance')] : recf ? standings.some((row) => row.wp > 0) ? [{...points('wp', 'Ranking Points'), label: 'RP'}] : [] : [points('wp', 'Win Points'), points('ap', 'Autonomous Points'), points('sp', 'Strength of Schedule Points')]),
      ...(recf || ftc ? [] : [{key: 'extra', label: 'AWP', title: 'Autonomous Win Points: extra Win Points earned in autonomous', format: (row) => row.extra ?? '—'}]),
      ...(standings.some((row) => solarStats.autoShare(row.ap, row.wins + row.losses + row.ties, event.seasonId) !== null) ? [{key: 'autos', label: 'Auto',
        title: 'Share of autonomous periods won. Ties count half', format: (row) => row.autos === null ? '—' : percent(row.autos)}] : []),
      number('averagePoints', 'Avg', 'Average alliance score'),
      {key: 'highScore', label: 'High', title: 'Highest alliance score', format: (row) => shown(row.highScore)},
      number('opr', 'OPR', 'Points a team adds to its alliance each match'), number('dpr', 'DPR', 'Points opponents score against a team. Lower is better', true),
      number('ccwm', 'CCWM', 'OPR minus DPR'), number('rating', 'OpenSkill', 'Solar’s strength estimate from this division’s matches'),
    ], {id: 'standings-' + event.sku + '-' + division?.id, sort: 'rank', rowAttributes: (row) => 'data-team-report="' + escape(row.team.id) + '"'})
    : data.standingsSource === 'retrying' ? skeletonTable(['', 'Team', 'W–L–T', 'WP', 'AP', 'SP'], 8)
    : '<p class="status">' + (data.standingsSource === 'missing'
      ? 'Matches have been scored but no standings are posted yet. Solar checks again every minute.'
      : 'Standings have not been posted.') + '</p>';
  const content = $('eventContent');
  let planHolder, pastHolder, raceHolder;
  const tabs = ui.detail.querySelector('.detail-tabs');
  disconnectEventIndicator?.();
  const indicator = wireSlidingIndicator(tabs, 'button', '[aria-pressed="true"]', false);
  disconnectEventIndicator = indicator.disconnect;
  showOpenTab(tabs, false);
  const renderRoster = () => {
    loadComparison();
    const here = new Map(standings.map((row) => [row.team.number, row]));
    return roster?.length ? solarScouting.rosterTable(event, roster, {board, teams: seasonTeams, awards: seasonAwards, here}) : '<p class="status" role="status">' + (rosterError
    ? escape(rosterError) + ' <button type="button" id="retryRoster">Retry</button> ' +
      (ftc ? externalLink('https://ftcscout.org/events/' + event.sku.slice(3, 7) + '/' + encodeURIComponent(event.sku.slice(7)), 'Open on FTCScout') : recf ? externalLink('https://recfevents.org/Events/Details/' + event.id, 'Open on RECF Events') : externalLink('https://events.vex.com/robot-competitions/vex-robotics-competition/' +
        encodeURIComponent(event.sku) + '.html', 'Open on VEX Events'))
    : roster ? 'No registered teams have been posted.' : 'Loading registered teams…') + '</p>';
  };
  const renderAwards = () => {
    if (!awards) {
      return '<p class="status" role="status">' + (awardsError
        ? 'Could not load awards. <button type="button" id="retryAwards">Retry</button>'
        : 'Loading awards…') + '</p>';
    }
    if (!awards.length) {
      return '<p class="status" role="status">' +
        (upcoming ? 'Awards are posted after the event.' : 'No awards have been posted.') + '</p>';
    }
    // "Excellence Award - High School (VRC/VEXU/VEXAIR)" → "Excellence Award - High School"
    const title = (text) => String(text || 'Award').replace(/\s*\((?:[A-Z0-9]+\/)*[A-Z0-9]+\)\s*$/, '');
    const winner = (name) => name === 'Recipient pending'
      ? '<span class="muted">Not announced</span>' : teamLink(name, event.seasonId);
    const qualifies = awards.some((award) => award.qualifications?.length);
    return table([['Award'], ['Winner'], ...(qualifies ? [['Qualifies for']] : [])],
      [...awards].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map((award) =>
        '<tr><td>' + escape(title(award.title)) + '</td><td>' +
        '<span class="award-winners">' + (award.recipients || []).map(winner).join(', ') + '</span></td>' + (qualifies ? '<td class="muted">' +
        escape((award.qualifications || []).join(', ') || '—') + '</td>' : '') + '</tr>'));
  };
  // Skills runs and awards keep coming in while the event is on. The first answer may be a saved one that is
  // being replaced right then, so it is soon asked again.
  const AWARDS_IN = ['awards', 'skills', 'stats', 'picklist', 'advance', 'myteam'];
  let followed = false;
  async function followAwards() {
    if (!content.isConnected || !(data.active || data.monitorResults)) { followed = false; return; }
    if (!document.hidden && AWARDS_IN.includes(section)) {
      const latest = await api('event', {sku: event.sku, scouting: 1}, {quick: true}).catch(() => null), before = JSON.stringify([awards, skills]);
      if (latest?.awards) awards = latest.awards;
      if (latest?.skills) skills = latest.skills;
      if (JSON.stringify([awards, skills]) !== before && content.isConnected && AWARDS_IN.includes(section)) renderSoon();
    }
    setTimeout(followAwards, 60000);
  }
  const loadAwards = () => {
    if (!followed && (data.active || data.monitorResults)) { followed = true; setTimeout(followAwards, 15000); }
    if (awardsLoading || (awards && skills)) return;
    awardsLoading = true;
    awardsError = false;
    api('event', {sku: event.sku, scouting: 1}, {quick: true}).then((result) => {
      awards = result.awards ?? awards;
      skills = result.skills ?? skills;
      awardsError = !awards || !skills;
    }).catch(() => { awardsError = true; }).finally(() => {
        awardsLoading = false;
        if (content.isConnected && AWARDS_IN.includes(section)) renderSoon();
      });
  };
  // One row per team: driver and autonomous runs side by side, ranked as RobotEvents ranks them.
  const renderSkills = () => {
    if (!skills) {
      return awardsError ? '<p class="status" role="status">Could not load skills. ' +
        '<button type="button" id="retryAwards">Retry</button></p>' : skeletonTable(['', 'Team', 'Score', 'Driver', 'Autonomous'], 8);
    }
    return solarSkillsDay.html({event, skills, roster, board: board?.size ? board : null, mine: globalThis.solarProfile?.team, over: over()});
  };
  const renderStats = () => {
    const html = !upcoming || matches.some((match) => match.completed)
      ? solarScouting.event({event, standings, matches, skills, board: board?.size ? board : null, trends, breakdowns}) : '';
    const named = upcoming && ui.detail.querySelector('[data-section="stats"]'), name = html ? 'Stats' : 'Preview';
    if (named && named.textContent !== name) named.textContent = name;
    if (html) return html;
    if (upcoming || !over() && !data.partial) return solarScouting.preview({event, matches, roster, board, teams: seasonTeams, trends});
    return data.partial ? skeletonTable(['', '', '', '', ''], 8) : '<p class="status">' + (Date.parse(event.end || '') + 864e5 < Date.now() ? 'No scored matches were posted for this event.' : 'Stats appear once the first match is scored.') + '</p>';
  };
  const markDisqualified = () => { if (!league && !data.partial) markDqs(matches, solarStats.disqualifications(matches, standings)); };
  markDisqualified();
  loadAnalyses({sku: event.sku}).then((added) => { if (added) markAnalyses(content); });
  // Data that arrives together is drawn together, and never in the middle of a section sliding in.
  let renderTimer, enteredAt = 0, drawn = '';
  const renderSoon = () => {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(() => { if (content.isConnected) renderSection(); }, Math.max(20, enteredAt + 320 - performance.now()));
  };
  solarScouting.markChances(matches, event.seasonId, renderSoon);
  const onScreen = () => ({event, matches, standings, board: board?.size ? board : null});
  const renderSection = (animate = false) => {
    clearTimeout(renderTimer);
    solarBigScreen.update(onScreen());
    // New results wait until an open dropdown is closed, so a choice is never lost.
    if (!animate && content.querySelector('.select-wrap.open')) { renderTimer = setTimeout(renderSection, 400); return; }
    if (animate) enteredAt = performance.now();
    if (section === 'picklist') {
      if (!animate && content.contains(document.activeElement) && document.activeElement.matches('input')) return;
      content.dataset.drawn = section;
      content.innerHTML = '<div class="stats-page' + (animate ? ' event-section-enter' : '') + '"></div>';
      const ready = board && (standings.length || matches.length || roster || rosterError);
      if (!ready) content.firstChild.innerHTML = skeletonTable(['', '', '', '', ''], 8);
      else solarTools.pickList(content.firstChild, {event, roster, board: board.size ? board : null, teams: seasonTeams, skills: solarScouting.skillsTotals(skills),
        lines: solarScouting.eventLines({event, standings, matches, board: board.size ? board : null})});
      return;
    }
    if (section === 'myteam') {
      if (!animate && content.contains(document.activeElement) && document.activeElement.matches('select')) return;
      // The page part stays the same one, so an update never ends the full screen.
      content.dataset.drawn = section;
      let holder = animate ? null : content.querySelector(':scope > .matchday');
      if (!holder) {
        content.innerHTML = '<div class="stats-page matchday event-section-enter"></div>';
        holder = content.firstChild;
      }
      if (board && (standings.length || matches.length || roster || rosterError)) solarMatchday.open(holder, {event, matches, standings, skills, awards, roster, board: board.size ? board : null, teams: seasonTeams,
        agenda: matches.length ? '' : solarAgenda.schedule(event, information?.sections?.find(({title}) => title === 'Agenda')?.text)});
      else holder.innerHTML = skeletonTable(['', '', '', '', ''], 8);
      return;
    }
    if (section === 'scout') {
      let holder = animate ? null : content.querySelector(':scope > .scout');
      if (!holder) {
        content.innerHTML = '<div class="stats-page scout event-section-enter"></div>';
        content.dataset.drawn = section;
        holder = content.firstChild;
      }
      if (standings.length || matches.length || roster || rosterError || !data.partial) solarScout.open(holder, {event, matches, standings, roster, board: board?.size ? board : null, teams: seasonTeams});
      else holder.innerHTML = skeletonTable(['', '', '', '', ''], 8);
      return;
    }
    if (section === 'watch') {
      let holder = content.firstElementChild;
      if (!holder?.watch) {
        content.innerHTML = '<div></div><div class="study"></div>';
        content.dataset.drawn = 'watch';
        holder = content.firstChild;
      }
      const posted = [...new Set([...(information?.webcasts || []), event.livestreamLink].filter(Boolean))], ids = [], links = [];
      for (const address of posted) {
        let url;
        try { url = new URL(address); } catch { continue; }
        const id = /(?:^|\.)youtu\.?be/.test(url.hostname) && (url.searchParams.get('v') || url.pathname.match(/\/(?:live\/|embed\/)?([\w-]{11})$/)?.[1]);
        if (id && !/^\/@/.test(url.pathname)) ids.push(id);
        else if (/twitch\.tv$/.test(url.hostname) && streams?.get(event.sku)?.some((video) => video.twitch)) continue;
        else if (['http:', 'https:'].includes(url.protocol)) links.push({href: url.href, name: /youtube/.test(url.hostname) ? 'Organizer’s channel' : url.hostname.replace(/^www\./, '')});
      }
      solarWatch.open(holder, {event, matches, videos: streams?.get(event.sku) || [], posted: ids, links, read: replays.read, relined: () => { loadExtras?.('streams'); solarWatch.load(event.seasonId).then((found) => { streams = found; }); }, loading: !streams || informationPending || (!extrasIn.has('streams') && matches.length > 0), over: Date.parse(event.end || event.start) + 864e5 < Date.now()});
      if (!over() && roster?.length && streams && board) solarStudy.open(content.lastElementChild, {event, roster, board, videos: streams});
      return;
    }
    const webcastLinks = section === 'matches' && !isVex(event.seasonId) && !streams?.get(event.sku)?.length ? eventWebcastLinks(event, information) : [];
    const matchRows = section === 'matches' && information?.webcasts?.length ?
      matches.map((match) => ({...match, webcast: match.completed ? information.webcasts[0] : null})) : matches;
    const html = section === 'information' ? eventInformation(event, information, informationPending, infoSelection) :
      section === 'awards' ? renderAwards() + (skills && !upcoming ? solarSkillsDay.excellenceHtml({event, standings, skills, awards, board: board?.size ? board : null, mine: globalThis.solarProfile?.team}) : '') :
      section === 'stats' ? renderStats() :
      section === 'advance' ? solarAdvance.table(event, {standings, matches, awards: awards || []}, board) :
      section === 'skills' ? renderSkills() :
      section === 'roster' ? renderRoster() :
      section === 'standings' ? standingsTable() :
      section === 'matches' ? (webcastLinks.length ?
        '<div class="event-webcasts">' + webcastLinks.join('') + '</div>' : '') + (matches.length > 1 ? solarMatchFind.bar(event.sku, over() ? null : solarMatchFind.upNext(matches), orderControl()) : '') +
        matchTable(matchRows, event.seasonId, true, undefined, {fold: event.sku, longitude: Number(event.location?.longitude ?? NaN)}) : bracket(matches, event.seasonId);
    const waiting = data.partial && ['standings', 'matches', 'bracket'].includes(section);
    // Until the full results arrive, an empty list means "not loaded", not "nothing posted".
    const empty = section === 'standings' ? !standings.length : !matches.length;
    const noneYet = Date.parse(event.end || event.start) + 2 * 864e5 < Date.now() ? 'The results have not arrived yet.' : 'No matches yet.';
    const agenda = empty && !matches.length && ['standings', 'matches'].includes(section) && Date.parse(event.end || event.start) + 864e5 > Date.now() ? solarAgenda.schedule(event, information?.sections?.find(({title}) => title === 'Agenda')?.text) : '';
    const page = (bare && section === 'roster' ? '<p class="status">No match results were posted.</p>' : '') + '<div class="' + (section === 'information' ? '' : ['stats', 'advance', 'skills'].includes(section) ? 'stats-page ' : 'panel ') +
      (animate ? 'event-section-enter' : '') + '">' +
      (data.matchesStale && ['matches', 'bracket'].includes(section) ?
        '<p class="status" role="status">' + (matches.length
          ? 'Showing the last match results received. Checking for updates…</p>' + html : noneYet + '</p>') :
      (waiting ? '<p class="status" role="status">' + (data.stalled && empty ? noneYet : empty ?
        'Loading event results…' : 'Showing saved results while full event data loads.') + '</p>' : '') +
      (waiting && empty ? (data.stalled ? '' : skeletonTable(['', '', '', '', ''], 6)) : html)) + agenda + '</div>';
    // Nothing new: whatever is open or scrolled on the page stays as it is.
    if (!animate && section !== 'bracket' && content.dataset.drawn === section && drawn === page) return;
    const typing = content.querySelector('.match-bar input') === document.activeElement && document.activeElement?.selectionStart;
    content.innerHTML = drawn = page;
    if (section === 'matches') {
      solarMatchFind.wire(content, event.sku, matches, (number) => board?.get(number)?.teamName);
      // New results while somebody is typing: they go on where they were.
      if (Number.isInteger(typing)) { const input = content.querySelector('.match-bar input'); input?.focus({preventScroll: true}); input?.setSelectionRange(typing, typing); }
    }
    content.dataset.drawn = section;
    if (section === 'information') wireListGlide(content);
    markAnalyses(content);
    if (section === 'stats' && isVex(event.seasonId) && !/\bleague\b/i.test(event.name)) {
      pastHolder ??= Object.assign(document.createElement('div'), {className: 'stats-page past-years'});
      content.append(pastHolder);
      solarPastYears.open(pastHolder, event, (roster?.length ? roster.map((team) => team.number) : standings.map((row) => row.team.number)));
    }
    if (section === 'bracket' && board) {
      const race = solarTitleRace.block(event, matches, {standings, board, mine: solarProfile?.team});
      if (race) { raceHolder ??= Object.assign(document.createElement('div'), {className: 'stats-page planner-page'}); raceHolder.innerHTML = race; content.append(raceHolder); }
    }
    // Playoffs: plan the alliances before they are made, or try other ones afterwards.
    const seeds = section !== 'bracket' || !board ? [] : standings.length || !roster ? standings : solarMatchday.guessedRanking(event, roster, board), guessed = seeds !== standings;
    if (seeds.length) {
      const played = solarStats.played(matches), posted = matches.some(solarStats.isElimination);
      if (planHolder) content.append(planHolder);
      const now = String(posted) + guessed + Boolean(trends) + seeds.map((row) => row.team.number).join() + played.length;
      if (!planHolder || planHolder.dataset.now !== now) {
        planHolder ??= Object.assign(document.createElement('div'), {className: 'stats-page planner-page'});
        planHolder.dataset.now = now;
        if (!posted) content.firstChild.replaceChildren();
        content.append(planHolder);
        solarMatchday.planner(planHolder, {event, standings: seeds, guessed, trends, board: board.size ? board : null, actual: posted ? solarStats.alliances(played, standings) : []});
      } else if (!posted) content.firstChild.replaceChildren();
    }
  };
  const loadRoster = () => {
    if (rosterLoading || roster) return;
    rosterLoading = true;
    rosterError = '';
    api('event', {sku: event.sku, roster: 1}, {quick: true}).then((teams) => { roster = teams; })
      .catch((error) => {
        rosterError = error.status === 503 ? error.message : 'Could not load registered teams.';
      }).finally(() => {
        rosterLoading = false;
        if (content.isConnected && ['roster', 'stats', 'picklist', 'myteam', 'scout', 'bracket', 'watch', 'skills'].includes(section)) renderSoon();
      });
  };
  content.addEventListener('click', (event) => {
    const item = event.target.closest('[data-info-section]');
    if (item) {
      infoSelection = Number(item.dataset.infoSection);
      renderSection();
      content.querySelector('[aria-current="true"]')?.focus({preventScroll:true});
    } else if (event.target.id === 'retryRoster') {
      loadRoster();
      renderSection();
    } else if (event.target.id === 'retryAwards') {
      loadAwards();
      renderSection();
    } else if (!event.target.closest('a, input, select') || event.target.closest('[data-report-team]')) {
      const row = event.target.closest('[data-team-report]');
      const team = standings.find((entry) => String(entry.team.id) === row?.dataset.teamReport)?.team;
      if (team) openTeamEvent(team, data.event, data.event.seasonId, matches.filter((match) =>
        match.alliances.some((side) => side.teams.some((member) => member.id === team.id))), division?.id);
    }
  });
  let streams;
  const loadStreams = () => { if (!streams) solarWatch.load(event.seasonId).then((found) => { streams = found; if (content.isConnected && ['watch', 'matches', 'scout'].includes(section)) renderSoon(); }); };
  // While the event is on, a new stream shows up by itself a minute or two after it begins.
  let looking = false;
  async function lookLive() {
    if (!content.isConnected) return;
    if (!document.hidden && ['watch', 'matches'].includes(section) && await solarWatch.lookLive(event) && content.isConnected) {
      streams = await solarWatch.load(event.seasonId);
      loadExtras?.('streams');
      renderSoon();
    }
    setTimeout(lookLive, 95000);
  }
  function loadSection() {
    if (['watch', 'matches', 'scout'].includes(section)) loadStreams();
    if (!looking && ['watch', 'matches'].includes(section) && solarWatch.during(event)) { looking = true; lookLive(); }
    if (section === 'roster') loadRoster();
    if (section === 'awards') loadComparison();
    if (section === 'skills') { loadComparison(); if (upcoming) loadRoster(); }
    if (section === 'watch' && !over()) { loadComparison(); loadRoster(); }
    if (['stats', 'picklist', 'myteam', 'bracket', 'scout'].includes(section)) {
      loadComparison();
      if (upcoming || !matches.length) loadRoster();
    }
    if (AWARDS_IN.includes(section)) loadAwards();
    if (['matches', 'watch', 'bracket', 'stats', 'myteam', 'scout'].includes(section)) loadExtras?.();
    if (['information', 'matches', 'watch', ...(matches.length ? [] : ['standings', 'myteam'])].includes(section) && !information && !informationPending) {
      informationPending = true;
      api('event', {sku: event.sku, information: 1}).then((result) => {
        information = result;
      }).catch(() => {}).finally(() => {
        informationPending = false;
        if (['information', 'matches', 'watch', 'standings', 'myteam'].includes(section) && content.isConnected) renderSoon();
      });
    }
  }
  $('bigScreen').addEventListener('click', () => solarBigScreen.start(onScreen()));
  $('saveOffline')?.addEventListener('click', (click) => saveOffline(click.currentTarget, event, eventQuery));
  $('addToCalendar')?.addEventListener('click', () => solarStats.saveFile(event.sku + '.ics', solarMatchday.calendarFile(event, location.origin + '/event/' + encodeURIComponent(event.sku)), 'text/calendar;charset=utf-8'));
  $('showMetrics').addEventListener('click', () => $('metricsDialog').showModal());
  renderSection();
  if (upcoming || bare) loadRoster();
  tabs.querySelectorAll('[data-section]').forEach((button) => {
    button.addEventListener('click', () => {
      if (section === button.dataset.section) return;
      tabs.querySelectorAll('[data-section]').forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
      section = button.dataset.section;
      indicator.sync();
      showOpenTab(tabs);
      rememberSection(section);
      loadSection();
      renderSection(true);
    });
  });
  // A page opened straight at a section needs that section's data too.
  if (section !== sections[0][0]) queueMicrotask(loadSection);
  $('division')?.addEventListener('change', (change) => {
    const url = new URL(location.href);
    url.searchParams.set('division', change.target.value);
    history.replaceState(history.state, '', url);
    routed = location.href;
    loadDetail('event', event.sku);
  });
  return (kind, payload) => {
    extrasIn.add(kind);
    if (kind === 'event') {
      const next = eventVersion(payload);
      if (next === version) return;
      version = next;
      data = eventOnPage = payload;
      standings = payload.standings || [];
      matches = payload.matches || [];
      markDisqualified();
    } else if (kind === 'history') forecasts = payload;
    else replays = payload;
    for (const match of matches) {
      if (Object.hasOwn(forecasts, match.id) && !match.forecast) match.forecast = forecasts[match.id];
      match.replay = replays[match.id];
    }
    if (kind !== 'streams') solarScouting.markChances(matches, event.seasonId, renderSoon);
    if (section !== 'information' && section !== 'roster' &&
        (kind === 'event' || section !== 'standings')) renderSoon();
  };
}

function externalLink(value, label) {
  try {
    const url = new URL(value);
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) {
      return '<a href="' + escape(url.href) + '" target="_blank" rel="noopener noreferrer">' + escape(label) + ' ↗</a>';
    }
  } catch {
    // Invalid or missing source links are omitted.
  }
  return '';
}

function eventInformation(event, information, loading, selected) {
  const official = isVex(event.seasonId) ? 'https://events.vex.com/robot-competitions/vex-robotics-competition/' +
    encodeURIComponent(event.sku) + '.html' : information?.source || LEAGUES[isFtc(event.seasonId) ? 'ftc' : 'recf'].link;
  const venue = [event.location?.venue, event.location?.address1, locationText(event.location)].filter(Boolean);
  const sections = information?.sections || [];
  const webcasts = eventWebcastLinks(event, information);
  const items = [{name:'Information', html:'<header><h2>Event details</h2>' +
    externalLink(official, 'Official event page') + '</header><p>' +
    escape([dateRange(event), ...venue].join(' · ')) + '</p>' +
    (loading ? '<p role="status">Loading organizer information…</p>' : '') +
    (!loading && !sections.length ? '<p class="muted">Open the official event page for the organizer’s agenda and updates.</p>' : '')}];
  for (const {title, text, links} of sections) {
    const html = (text ? '<p class="event-info-copy">' + String(text).split('\n').map((line) => /^[^.!?:]{2,60}:\s*$/.test(line) ? '<b>' + escape(line.trim().slice(0, -1)) + '</b>' : escape(line)).join('\n') + '</p>' : '') +
      (links || []).map(({url, label}) => externalLink(url, label)).filter(Boolean).join(' · ');
    if (title === 'General information') items[0].html += '<h2>General information</h2>' + html;
    else items.push({name:title, html:'<h2>' + escape(title) + '</h2>' + html});
  }
  if (!loading && !sections.some(({title}) => title === 'Agenda')) {
    items.push({name:'Agenda', html:'<h2>Agenda</h2><p class="muted">Check the organizer’s event page for the latest agenda.</p>' +
      externalLink(isVex(event.seasonId) ? official + '#agenda' : official, 'Open official agenda')});
  }
  if (webcasts.length && !sections.some(({title}) => title === 'Webcast')) {
    items.push({name:'Webcast', html:'<h2>Webcast</h2>' + webcasts.join(' · ')});
  }
  const divisions = event.divisions?.length > 1 ? event.divisions : [null], tables = divisions.flatMap((division) => [['standings', 'Standings'], ['matches', 'Matches']].map(([key, name]) => ({name: name + (division ? ', ' + division.name : ''),
    formula: '=IMPORTDATA("' + location.origin + '/api/sheet/' + key + '.csv?sku=' + event.sku + (division ? '&division=' + division.id : '') + '")'})));
  items.push({name:'Live spreadsheet', html:'<h2>Live spreadsheet</h2><p>Paste one into a cell in Google Sheets. Google refreshes it about once an hour.</p><ul class="sheet-links">' + tables.map(({name, formula}) => '<li><b>' + escape(name) + '</b><code>' + escape(formula) + '</code><button type="button" class="quiet-button" data-copy-text="' + escape(formula) + '">Copy</button></li>').join('') + '</ul>'});
  const index = selected < items.length ? selected : 0;
  return '<div class="split-layout info-layout"><aside class="jump-list info-nav" aria-label="Event information sections"><div>' +
    items.map(({name}, i) => '<button type="button" data-info-section="' + i + '"' +
      (i === index ? ' aria-current="true"' : '') + '>' + escape(name) + '</button>').join('') +
    '</div></aside><section class="panel event-information">' + items[index].html + '</section></div>';
}

function eventWebcastLinks(event, information) {
  const links = [...new Set([...(information?.webcasts || []), event.livestreamLink].filter(Boolean))];
  return links.map((url, index) =>
    externalLink(url, links.length > 1 ? 'Event webcast ' + (index + 1) : 'Event webcast')).filter(Boolean);
}

function dateLabel(date) {
  const day = new Date(date);
  return !date ? '' : Number.isNaN(day.valueOf()) ? 'Date TBD' : fullDates.format(day);
}

function dateRange(event) {
  const start = new Date(event.start);
  const end = new Date(event.end);
  if (!event.start || Number.isNaN(start.valueOf())) return 'Date TBD';
  if (!event.end || Number.isNaN(end.valueOf()) || end < start) return dateLabel(event.start);
  return fullDates.formatRange(start, end);
}


function metric(label, value) {
  return '<span><small>' + label + '</small><b>' + escape(value) + '</b></span>';
}

let reportRequest = 0;
$('closeTeamEvent').onclick = () => $('teamEventDialog').close();

// Event data names a team by its number only; the team's own name comes from its summary.
const teamNames = new Map();
function teamNameOf(team, season) {
  if (team.teamName) return Promise.resolve(team.teamName);
  if (team.name && team.name.toUpperCase() !== String(team.number).toUpperCase()) return Promise.resolve(team.name);
  const key = season + ':' + String(team.number).toUpperCase();
  if (!teamNames.has(key)) {
    teamNames.set(key, api('team', {seasonId: season, number: team.number, summary: 1})
      .then((data) => data.team?.teamName || '', () => { teamNames.delete(key); return ''; }));
  }
  return teamNames.get(key);
}

function openTeamEvent(team, event, season, initialMatches = [], divisionId) {
  const token = ++reportRequest;
  const dialog = $('teamEventDialog');
  const output = $('teamEventReport');
  let divisionRows = [];
  let supplements;
  let supplementaryFailed = false;
  let detailPending = true;
  let standingsPending = false;
  const places = {};
  const title = (name) => {
    const heading = $('teamEventTitle');
    heading.replaceChildren(document.createTextNode(team.number + (name ? ' ' : '')));
    if (name) heading.append(Object.assign(document.createElement('span'), {className: 'team-event-name', textContent: name}));
    heading.append(' · ' + (shortEvent(event.name) || event.sku));
  };
  title('');
  teamNameOf(team, season).then((name) => { if (token === reportRequest && name) title(name); });
  if (!dialog.open) dialog.showModal();
  const redraw = () => {
    if (token !== reportRequest || !dialog.open) return;
    const own = (match) => match.alliances.find((side) => side.teams.some((member) => member.id === team.id));
    for (const division of divisionRows) if (!division.marked) { division.marked = true; solarScouting.markChances(division.matches, season, redraw); if (!division.partial && !/\bleague\b/i.test(event.name || '')) markDqs(division.matches || [], solarStats.disqualifications(division.matches, division.standings)); }
    const published = divisionRows.flatMap((division) => division.matches || []).filter(own);
    const matches = [...new Map([...initialMatches, ...published].map((match) => [match.id, match])).values()];
    for (const match of matches) if (places[match.id]) match.replay = places[match.id];
    const top = dialog.scrollTop;
    output.innerHTML = solarScouting.teamAtEvent({team, event: {...event, seasonId: season}, matches, divisions: divisionRows, supplements, failed: supplementaryFailed, pending: detailPending, standingsPending});
    dialog.scrollTop = top;
    const retryStandings = $('retryTeamStandings');
    if (retryStandings) retryStandings.onclick = loadDetails;
  };
  const divisions = [...new Set(initialMatches.map((match) => match.division.id))];
  if (divisionId != null && !divisions.includes(divisionId)) divisions.push(divisionId);
  solarWatch.load(season);
  for (const division of divisions.length ? divisions : ['']) withStreamMarks(api('event', {sku: event.sku, ...(division !== '' && {division}), streams: 1}, {quick: true}).catch(() => ({})), event.sku, initialMatches, season).then((found) => { Object.assign(places, found); redraw(); }, () => {});
  const loadDetails = async () => {
    detailPending = true;
    redraw();
    const results = await Promise.allSettled((divisions.length ? divisions : [undefined]).map((division) =>
      api('event', {sku:event.sku, ...(division == null ? {} : {division})}, {quick: true})));
    divisionRows = results.filter((result) => result.status === 'fulfilled').map((result) => result.value);
    standingsPending = results.length > divisionRows.length || divisionRows.some((data) =>
      data.standingsSource === 'missing' || (data.partial && !data.standings?.length));
    detailPending = false;
    redraw();
  };
  void loadDetails();
  api('event', {sku:event.sku, scouting:1}).then((data) => { supplements = data; })
    .catch(() => { supplementaryFailed = true; }).finally(redraw);
}

function populateTeamSeasons(picker, season) {
  if (!picker || !season) return;
  const choices = seasonsReady ? [...ui.season.options].map((option) => new Option(option.textContent, option.value)) : [];
  if (!choices.some((option) => option.value === String(season))) choices.unshift(new Option('Selected season', season));
  picker.replaceChildren(...choices);
  picker.value = season;
  picker.disabled = !seasonsReady;
}

// The team page's lower half: stats, a table of its events, who it met, and every match.
// The team's own robot videos, and its page at the source of the results.
function teamElsewhere(team, season) {
  const league = isFtc(season) ? 'FTC' : isRecf(season) ? 'RECF' : 'VEX', outside = (url, label) => '<a target="_blank" rel="noopener" href="' + escape(url) + '">' + label + ' ↗</a>';
  return outside('https://www.youtube.com/results?' + new URLSearchParams({search_query: '"' + team.number + '" ' + league + ' robot'}), 'Robot videos') +
    (isFtc(season) ? outside('https://ftcscout.org/teams/' + encodeURIComponent(team.number), 'FTCScout') : isRecf(season) ? '' : outside('https://events.vex.com/teams/V5RC/' + encodeURIComponent(team.number), 'VEX Events'));
}
// The game's name joins the search once the season menu has it.
document.addEventListener('click', (event) => {
  const link = event.target.closest?.('.team-tools a[href*="youtube.com/results"]'), game = link && ($('teamSeason')?.selectedOptions[0]?.textContent.split(':')[1] || '').trim(), url = game && new URL(link.href);
  if (!url || url.searchParams.get('search_query').endsWith(game)) return;
  url.searchParams.set('search_query', url.searchParams.get('search_query') + ' ' + game);
  link.href = url;
}, true);
const allTeamTabs = [['stats', 'Stats'], ['events', 'Events'], ['people', 'Partners & opponents'], ['watch', 'Watch'], ['matches', 'Matches']];
let teamTabs = allTeamTabs;
let teamTab = teamTabs.some(([key]) => key === stored('solar-team-tab')) ? stored('solar-team-tab') : 'stats';
let disconnectTeamIndicator;
// Official numbers per event, kept while the same team stays open: "season:number" → Map of event id.
let teamDetails = {key: '', found: new Map()};
function wireTeamTabs({team, season, matches, events, byEvent, partial}) {
  const requestId = detailId;
  const bar = $('teamTabs');
  const place = (key) => ui.detail.querySelector('[data-team-section="' + key + '"]');
  const key = season + ':' + team.number;
  if (teamDetails.key !== key) teamDetails = {key, found: new Map(), asked: new Set()};
  const details = teamDetails;
  // An event from the last few days can still gain matches, standings and awards.
  for (const event of events) if (Date.now() - Date.parse(event.end || event.start) < 3 * 864e5) details.asked.delete(event.id);
  const query = {seasonId: season, number: team.number};
  let board, teams, history, awp, progress, breakdowns;
  const codes = new Map(events.map((event) => [event.id, event.sku]));
  const current = () => requestId === detailId && bar.isConnected;
  const draw = () => {
    if (!current() || teamTab === 'matches') return;
    if (teamTab === 'watch') return drawWatch();
    const shared = {team, season, matches, board, teams};
    place(teamTab).innerHTML = teamTab === 'stats' ? solarScouting.teamStats({...shared, history, awp, progress, files: (match) => breakdowns?.[codes.get(match.event?.id)]}) :
      teamTab === 'events' ? solarScouting.teamEvents({...shared, events, details: details.found, history}) : solarScouting.teamPeople(shared);
    const album = place(teamTab).querySelector('[data-team-photos]');
    if (album) solarPhotos.team(album, team.number, season);
  };
  // Every match of the season that has a video, asked for once the tab is open: newest event first,
  // three events at a time.
  let watching;
  const drawWatch = () => {
    const played = matches.filter((match) => match.completed).sort((a, b) => (Date.parse(b.event.start) || 0) - (Date.parse(a.event.start) || 0) || String(a.started || a.scheduled || '').localeCompare(String(b.started || b.scheduled || '')));
    solarWatch.open(place('watch'), {team: team.number, event: {name: 'Team ' + team.number}, matches: played.filter((match) => solarWatch.placeOf(match.replay)), videos: watching?.videos || [], loading: !watching?.done, over: true});
    if (watching) return;
    watching = {videos: [], done: false};
    solarWatch.load(season).then(async (streams) => {
      const waiting = events.filter((event) => event.sku && streams.get(event.sku)?.length && byEvent.get(event.id)?.length).reverse();
      const next = async () => {
        for (let event = waiting.shift(); event && current(); event = waiting.shift()) {
          await loadReplays(event.sku, byEvent.get(event.id), season);
          const used = new Set(byEvent.get(event.id).map((match) => solarWatch.placeOf(match.replay)?.id));
          watching.videos.push(...streams.get(event.sku).filter((video) => used.has(video.id || video.vimeo)));
          if (teamTab === 'watch') drawSoon();
        }
      };
      await Promise.all([next(), next(), next()]);
      watching.done = true;
      if (teamTab === 'watch') drawSoon();
    });
  };
  // Answers that arrive together are drawn together.
  let drawing;
  const drawSoon = () => { clearTimeout(drawing); drawing = setTimeout(draw, 20); };
  const showDqs = (found) => {
    if (!found?.dqs?.size || !current()) return;
    markDqs(matches, found.dqs);
    fillDqs(place('matches'), matches, season, team.id);
  };
  const loadEvents = async () => {
    details.found.forEach(showDqs);
    const waiting = events.filter((event) => event.sku && byEvent.get(event.id)?.length && !details.asked.has(event.id));
    waiting.forEach((event) => details.asked.add(event.id));
    // Newest first, three at a time, so a long season doesn't ask for everything at once.
    waiting.reverse();
    const next = async () => {
      for (let event = waiting.shift(); event; event = waiting.shift()) {
        if (!current()) { details.asked.delete(event.id); continue; }
        const divisions = [...new Set(byEvent.get(event.id).map((match) => match.division.id))];
        const found = await solarScouting.teamEventDetail(team, event, divisions).catch(() => ({}));
        details.found.set(event.id, found);
        showDqs(found);
        if (teamTab === 'events') drawSoon();
      }
    };
    await Promise.all([next(), next(), next()]);
  };
  const open = () => {
    draw();
    if (['events', 'matches'].includes(teamTab) && !partial) loadEvents();
  };
  disconnectTeamIndicator?.();
  const indicator = wireSlidingIndicator(bar, 'button', '[aria-pressed="true"]', false);
  disconnectTeamIndicator = indicator.disconnect;
  showOpenTab(bar, false);
  bar.addEventListener('click', (click) => {
    const button = click.target.closest('[data-team-tab]');
    if (!button || button.dataset.teamTab === teamTab) return;
    teamTab = button.dataset.teamTab;
    try { localStorage.setItem('solar-team-tab', teamTab); } catch {}
    rememberSection(teamTab);
    bar.querySelectorAll('button').forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
    for (const [name] of teamTabs) place(name).hidden = name !== teamTab;
    indicator.sync();
    showOpenTab(bar);
    open();
  });
  open();
  solarScouting.seasonBoard(season).then((data) => { board = data; drawSoon(); });
  solarScouting.seasonTeams(season).then((data) => { teams = data; drawSoon(); });
  solarScouting.seasonProgress(season).then((data) => { progress = data; drawSoon(); });
  if (isVex(season)) solarTools.breakdownFile(season).then((data) => { breakdowns = data?.events; if (breakdowns) drawSoon(); });
  if (partial) return;
  details.history ||= api('team', {...query, history: 1}, {quick: true}).catch(() => null);
  details.awp ||= api('team', {...query, awp: 1}, {quick: true}).catch(() => null);
  details.history.then((data) => { history = data; drawSoon(); });
  details.awp.then((data) => { awp = data; drawSoon(); });
}

// Seasons are listed newest first.
// Until the seasons are here, the one asked for counts as the newest.
const isNewestSeason = (season) => !seasonsReady || String(season) === ui.season.options[0]?.value;
function renderTeam(data, season, {partial = false, failed = false, whole = false} = {}) {
  teamReplayObserver?.disconnect();
  const {team, events = [], skill, matches = []} = data;
  solarScouting.markChances(matches, season, () => fillOdds(ui.detail, matches));
  // The videos are matched to VEX events only.
  teamTabs = allTeamTabs;
  teamTab = sectionFromAddress(teamTabs.map(([key]) => key)) || (teamTabs.some(([key]) => key === teamTab) ? teamTab : 'stats');
  const stat = metric;
  document.title = [team.number, team.teamName, 'solarscout.'].filter(Boolean).join(' · ');
  // Two ranks arrive a moment later (loadTeamDetail fills these in by name).
  const slot = (key, label) => '<span data-stat="' + key + '"><small>' + label + '</small><b>—</b></span>';
  const headline = slot('score', 'Solar score') +
    '<span data-stat="record"><small>Record</small><b>' + (skill?.matches ? [skill.wins, skill.losses, skill.draws].join('–') : '—') + '</b></span>' +
    '<span data-stat="scout" title="' + scoutTitle + '" hidden><small>ScoutVision</small><b></b></span>';
  const ratings = skill?.matches ? slot('rating', 'OpenSkill') + slot('mean', 'Skill mean') + slot('uncertainty', 'Uncertainty') + slot('rated', 'Rated matches') : '';
  const byEvent = new Map();
  for (const match of matches) {
    if (!byEvent.has(match.event.id)) byEvent.set(match.event.id, []);
    byEvent.get(match.event.id).push(match);
  }
  const allEvents = new Map(events.map((event) => [event.id, event]));
  for (const [id, played] of byEvent) {
    if (!allEvents.has(id)) allEvents.set(id, played[0].event);
  }
  const eventRows = [...allEvents.values()]
    .filter(event => !(Date.parse(event.start) > Date.now()) || byEvent.get(event.id)?.length)
    .sort((a, b) => (a.start || '9999').localeCompare(b.start || '9999'));
  const eventCards = (matchOrder === 'last' ? [...eventRows].reverse() : eventRows).map((event) => {
    const played = byEvent.get(event.id) || [];
    const caption = dateRange(event);
    const place = locationText(event.location);
    return {
      id: 'team-event-' + Number(event.id),
      sku: event.sku,
      played,
      name: shortEvent(event.name) || event.sku,
      caption,
      html: '<div class="section-heading team-event-heading"><div><h2><button type="button" class="scout-report-link" data-event-report="' +
        escape(event.id) + '">' + escape(shortEvent(event.name) || event.sku) + '</button></h2><p>' +
        escape([caption, place].filter(Boolean).join(' · ')) + '</p></div>' +
        '<span class="scout-report-arrow" aria-hidden="true">→</span></div>' +
        matchTable(played, season, true, team.id, {longitude: Number(event.location?.longitude ?? NaN)}),
    };
  });
  ui.detail.innerHTML = '<div class="detail-intro"><a class="back-link" href="/#teams">← Teams</a><h1>' + escape(team.number) + '</h1>' +
    (team.teamName ? '<p class="team-name">' + escape(team.teamName) + '</p>' : '') + '<p>' +
    escape([/^unknown$/i.test(team.organization || '') ? '' : team.organization, locationText(team.location)].filter(Boolean).join(' · ')) + '</p>' +
    '<div class="detail-actions">' + (eventCards.length && matches.some((match) => match.completed) ? '<button type="button" class="quiet-button hide-small" id="printTeam" title="The team’s season on one page, with room for notes">Print sheet</button><button type="button" class="quiet-button" id="teamPicture" title="The team’s season as a picture">Picture</button>' : '') + '<button type="button" class="quiet-button" data-share>Share</button><button type="button" class="favorite-button" aria-pressed="false" data-favorite-team="' + escape(team.number.toUpperCase()) + '">☆ Favorite</button></div></div>' +
    '<p class="team-tools"><a href="/#insights/compare/' + encodeURIComponent(team.number) + '">Compare with another team</a><a href="/#insights/predict/' + encodeURIComponent(team.number) + '">Predict a match</a><a href="/#tools/matches/' + encodeURIComponent(team.number) + '">Search its matches</a>' + (isNewestSeason(season) ? '<button type="button" data-team-badge="' + escape(team.number) + '" data-season="' + escape(season) + '" aria-expanded="false">Badge for your website</button>' : '') + teamElsewhere(team, season) + '</p>' +
    '<section class="panel" id="officialStats"><div class="detail-toolbar"><h2>Season</h2><select id="teamSeason" aria-label="Season"></select></div>' +
    '<div class="stats season-stats">' + slot('solar', 'Solar rank') + (isFtc(season) ? '' : slot('skills', isRecf(season) ? 'Solo rank' : 'Skills rank')) + headline + '</div>' +
    '<details class="more-stats"><summary>More stats</summary><div class="stats">' + ratings +
    '<span data-season-awp' + (isVex(season) ? '' : ' hidden') + ' title="Autonomous Win Points"><small><abbr title="Autonomous Win Points">AWP</abbr></small><b>—</b></span>' +
    '</div></details></section>' +
    '<div id="teamClub"></div><div class="stats-page" id="teamAwards"></div>' +
    (partial && !whole && matches.length && !isNewestSeason(season) ? '<p class="stat-note late-note">Some events are missing from this season.</p>' : '') +
    '<section class="panel upcoming-panel"' + (isNewestSeason(season) ? '' : ' hidden') + '><div class="detail-toolbar"><h2>Upcoming events</h2>' + teamCalendars(team.number, season) + '</div>' +
    '<div id="teamUpcomingList" aria-live="polite"></div></section>' +
    (eventCards.length ? '<div class="detail-toolbar"><div class="detail-tabs" id="teamTabs" role="group" aria-label="Team sections">' +
      '<span class="nav-indicator" aria-hidden="true"></span>' + teamTabs.map(([key, label]) => '<button type="button" data-team-tab="' + key +
        '" aria-pressed="' + (key === teamTab) + '">' + label + '</button>').join('') + '</div></div>' +
      teamTabs.filter(([key]) => key !== 'matches').map(([key]) => '<div class="' + (key === 'watch' ? 'watch' : 'stats-page') + '" data-team-section="' + key + '"' + (key === teamTab ? '' : ' hidden') + '></div>').join('') +
      '<div class="split-layout" data-team-section="matches"' + (teamTab === 'matches' ? '' : ' hidden') + '>' + jumpList('Season events', eventCards) +
      '<div class="split-content">' + orderControl() + eventCards.map((event) =>
        '<section class="panel team-event-card" tabindex="-1" id="' + event.id + '">' +
        event.html + '</section>').join('') + '</div></div>' :
      (partial && !failed ? '<section class="panel awaiting-matches">' + skeletonTable(['Match', 'Red', 'Blue', 'Score'], 5) + '</section>' :
      '<section class="panel"><p class="status" role="status">' + (failed ?
        'Season results are temporarily unavailable. <button type="button" id="retryTeamResults">Retry</button>' :
        isNewestSeason(season) ? 'No match history for this season yet.' : 'No matches found for this season.') + '</p></section>'));
  renderTeamUpcoming($('teamUpcomingList'), events, false, true);
  const honors = $('teamAwards'), club = $('teamClub');
  if (!isFtc(season)) solarScouting.seasonBoard(season).then((board) => { if (club.isConnected) club.innerHTML = solarClubs.teamLine(team.number, season, board); });
  solarAwards.season(season).then(async (data) => {
    if (!data) return;
    // While the team's results are still loading, the season's calendar knows the events' names.
    const named = new Set([...allEvents.values()].map((event) => event.sku));
    const calendar = data.wins.some((win) => win.teams.includes(team.number) && !named.has(win.sku)) ? await recentApi('events', {seasonId: season}, 10).catch(() => []) : [];
    if (honors.isConnected) honors.innerHTML = solarAwards.teamBlock(team.number, season, data, new Map([...calendar.map((event) => [event.id, event]), ...allEvents]));
  });
  if (eventCards.length) wireTeamTabs({team, season, matches, events: eventRows, byEvent, partial});
  populateTeamSeasons($('teamSeason'), season);
  const onSheet = async (make) => { const [board, teams] = await Promise.all([solarScouting.seasonBoard(season), solarScouting.seasonTeams(season)]); return make({team, season, matches, board, teams}); };
  $('printTeam')?.addEventListener('click', () => onSheet(solarReport.printTeam));
  $('teamPicture')?.addEventListener('click', () => onSheet(solarReport.saveTeam));
  $('retryTeamResults')?.addEventListener('click', () => loadDetail('team', team.number));
  ui.detail.querySelector('[data-retry-team]')?.addEventListener('click', () => loadDetail('team', team.number));
  wireJumps(ui.detail);
  wireListGlide(ui.detail);
  for (const event of eventRows) {
    const card = $('team-event-' + Number(event.id));
    card?.addEventListener('click', (click) => {
      if (click.target.closest('a, button:not([data-event-report]), input, select, [data-open-match]') ||
          window.getSelection()?.toString()) return;
      openTeamEvent(team, event, season, byEvent.get(event.id) || []);
    });
  }
  const requestId = detailId;
  loadScoutRatings().then((data) => {
    const entry = data?.seasonId === Number(season) && data.teams[team.number.toUpperCase()];
    const tile = ui.detail.querySelector('[data-stat="scout"]');
    if (requestId !== detailId || !entry || !tile) return;
    tile.querySelector('small').textContent = 'ScoutVision (' + entry.matches + ' matches)';
    tile.querySelector('b').textContent = entry.rating;
    tile.hidden = false;
  });
  teamReplayObserver = new IntersectionObserver((entries, observer) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      const card = eventCards.find((event) => event.id === entry.target.id);
      const findRow = (match) => entry.target.querySelector('tr[data-match="' + Number(match.id) + '"]');
      const addVideos = () => {
        for (const match of card.played) {
          const actions = findRow(match)?.querySelector('.match-actions');
          if (!actions) continue;
          actions.querySelector('.play-match,.webcast-fallback')?.remove();
          actions.insertAdjacentHTML('beforeend', replayButton(match));
          markAnalyses(entry.target);
        }
      };
      api('event', {sku: card.sku, information: 1}).then(({webcasts}) => {
        if (requestId !== detailId || !webcasts?.length) return;
        card.played.filter((match) => match.completed).forEach((match) => { match.webcast = webcasts[0]; });
        addVideos();
      }).catch(() => {});
      loadReplays(card.sku, card.played, season).then(() => { if (requestId === detailId) addVideos(); });
    }
  }, {rootMargin: '120px'});
  for (const card of eventCards) {
    if (card.sku && card.played.length) teamReplayObserver.observe($(card.id));
  }
  loadAnalyses({team: team.number}).then(() => { if (requestId === detailId) markAnalyses(ui.detail); });
  $('teamSeason').addEventListener('change', (event) => {
    const selected = event.target.value;
    history.replaceState(history.state, '', teamPath(team.number, selected) + location.hash);
    routed = location.href;
    loadDetail('team', team.number);
  });
}

function renderTeamUpcoming(container, events, failed, loading = false) {
  const now = Date.now();
  const upcoming = events.filter(event => event.sku && Date.parse(event.start) > now)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  if (upcoming.length) {
    const rows = upcoming.map(event =>
      '<li><a href="/event/' + encodeURIComponent(event.sku) + '" data-coming="' + escape(event.sku) + '"><span><strong>' + escape(shortEvent(event.name) || event.sku) +
      '</strong><small>' + escape([dateRange(event), locationText(event.location)].filter(Boolean).join(' · ')) +
      '</small></span><span aria-hidden="true">→</span></a></li>');
    const list = (items) => '<ul class="upcoming-list">' + items.join('') + '</ul>';
    container.innerHTML = rows.length < 5 ? list(rows) : list(rows.slice(0, 3)) +
      '<details class="more-rows"><summary>Show ' + (rows.length - 3) + ' more</summary>' + list(rows.slice(3)) + '</details>';
  } else {
    container.innerHTML = '<p class="status">' + (loading ? 'Checking registrations…' :
      failed ? 'Upcoming registrations are temporarily unavailable.' : 'No upcoming competitions listed for this season.') + '</p>';
  }
}

// Who has signed up for a team's next events, and how far it is likely to get there.
async function upcomingChances(container, events, number, season) {
  const now = Date.now(), next = events.filter((event) => event.sku && Date.parse(event.start) > now).sort((a, b) => Date.parse(a.start) - Date.parse(b.start)).slice(0, 4);
  if (!next.length || !isNewestSeason(season)) return;
  const board = await solarScouting.seasonBoard(season);
  await Promise.all(next.map(async (event) => {
    const roster = await recentApi('event', {sku: event.sku, roster: 1}, 30).catch(() => []), numbers = Array.isArray(roster) ? roster.map((team) => team.number) : [];
    const row = container.isConnected && container.querySelector('[data-coming="' + CSS.escape(event.sku) + '"] > span');
    if (!row || numbers.length < 2 || row.querySelector('.coming-odds')) return;
    const own = (await solarMatchday.outlookSoon({...event, seasonId: Number(season)}, numbers, board))?.get(number), strong = numbers.filter((entry) => board?.get(entry)?.rank <= 100).length;
    if (row.querySelector('.coming-odds')) return;
    row.insertAdjacentHTML('beforeend', '<small class="coming-odds">' + [numbers.length + ' teams', strong && strong + ' of the top 100'].filter(Boolean).join(', ') +
      (own ? ' · likely seed <b>' + solarMatchday.span(own) + '</b> · playoffs <b>' + solarMatchday.likely(own.picked) + '</b> · wins it <b>' + solarMatchday.likely(own.title) + '</b>' : '') + '</small>');
  }));
}

const topNav = document.querySelector('.top-nav');
const replayDialog = $('replayDialog');
let replayFrame = $('replayPlayer');
let replayUrl;
let replayController;
let replaySession = 0;
let replayReadyTimer;
const replayLibraries = {};
const blockedYouTubeVideos = new Map();
$('closeMetrics').addEventListener('click', () => $('metricsDialog').close());

function replayMessage(text, hidePlayer = false) {
  $('replayStatus').textContent = text;
  $('replayStatus').hidden = !text;
  replayFrame.hidden = hidePlayer;
}

function isYouTubeReplay() {
  return replayUrl?.hostname === 'www.youtube.com';
}

function replayPosition() {
  const value = isYouTubeReplay() ? replayUrl.searchParams.get('start') : replayUrl.hash.match(/^#t=(\d+)s$/)?.[1];
  return Number(value) || 0;
}

function updateReplayLink(seconds) {
  const youtube = isYouTubeReplay();
  if (youtube) replayUrl.searchParams.set('start', seconds);
  else replayUrl.hash = 't=' + seconds + 's';
  $('replayExternal').href = youtube ? 'https://www.youtube.com/watch?' +
    new URLSearchParams({v:replayUrl.pathname.split('/').pop(), t:String(seconds)}) : replayUrl.href;
  $('replayExternal').textContent = youtube ? 'YouTube ↗' : 'Vimeo ↗';
}

function loadReplayLibrary(provider) {
  if (provider === 'youtube' && window.YT?.Player) return Promise.resolve();
  if (provider === 'vimeo' && window.Vimeo?.Player) return Promise.resolve();
  replayLibraries[provider] ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = provider === 'youtube' ? 'https://www.youtube.com/iframe_api' : 'https://player.vimeo.com/api/player.js';
    if (provider === 'youtube') window.onYouTubeIframeAPIReady = resolve;
    else script.onload = resolve;
    script.onerror = () => {
      delete replayLibraries[provider];
      script.remove();
      reject(Error('Player controls unavailable'));
    };
    document.head.append(script);
  });
  return replayLibraries[provider];
}

async function attachReplayControls(session) {
  const youtube = isYouTubeReplay();
  await loadReplayLibrary(youtube ? 'youtube' : 'vimeo');
  if (session !== replaySession) return;
  if (youtube) {
    const player = new YT.Player(replayFrame, {events: {
      onReady: ({target}) => {
        if (session !== replaySession) return;
        clearTimeout(replayReadyTimer);
        replayController = {
          time: () => target.getCurrentTime(),
          seek: (seconds) => target.seekTo(seconds, true),
          speed: (rate) => {
            if (!target.getAvailablePlaybackRates().includes(rate)) throw Error('Speed unavailable');
            target.setPlaybackRate(rate);
          },
          play: () => target.playVideo(),
          pause: () => target.pauseVideo(),
        };
        replayDialog.classList.add('ready');
        showPlaying(target.getPlayerState() === 1);
      },
      onStateChange: ({data}) => { if (session === replaySession && [0, 1, 2].includes(data)) showPlaying(data === 1); },
      onError: async ({data}) => {
        if (session !== replaySession) return;
        // One error number, two reasons: the owner said no, or YouTube wants this visitor to sign in.
        if ([101, 150].includes(data)) {
          const id = replayUrl.pathname.split('/').pop(), allowed = await solarWatch.plays(id);
          if (session !== replaySession) return;
          if (allowed) { clearTimeout(replayReadyTimer); replayController = undefined; replayDialog.classList.remove('ready'); replayMessage(solarWatch.CHECK); return; }
          blockedYouTubeVideos.set(replayUrl.pathname, data);
        }
        showYouTubeFallback(data);
      },
    }});
    // Keep the SDK bound to the existing frame while the dialog is open.
    replayFrame.replayInstance = player;
  } else {
    const player = new Vimeo.Player(replayFrame);
    replayFrame.replayInstance = player;
    await player.ready();
    if (session !== replaySession) return;
    clearTimeout(replayReadyTimer);
    replayController = {
      time: () => player.getCurrentTime(),
      seek: (seconds) => player.setCurrentTime(seconds),
      speed: (rate) => player.setPlaybackRate(rate),
      play: () => player.play(),
      pause: () => player.pause(),
    };
    replayDialog.classList.add('ready');
    for (const [name, on] of [['play', true], ['pause', false], ['ended', false]]) player.on(name, () => { if (session === replaySession) showPlaying(on); });
    player.getPaused().then((paused) => { if (session === replaySession) showPlaying(!paused); }, () => {});
  }
}

function showYouTubeFallback(code) {
  clearTimeout(replayReadyTimer);
  replayController = undefined;
  $('replayStatus').dataset.providerError = code;
  replayMessage([101,150].includes(code)
    ? 'This recording’s owner only lets it play on YouTube. It opens right where the match starts.'
    : code === 100 ? 'This recording was taken down or made private.' : 'This recording did not play here. It opens on YouTube right where the match starts.', true);
  const at = replayPosition(), clock = [Math.floor(at / 3600), Math.floor(at / 60) % 60, at % 60].map((part, index) => index ? String(part).padStart(2, '0') : part);
  $('replayPoster').src = 'https://i.ytimg.com/vi/' + encodeURIComponent(replayUrl.pathname.split('/').pop()) + '/hqdefault.jpg';
  $('replayWatch').href = $('replayExternal').href;
  $('replayWatchAt').textContent = 'from ' + (clock[0] ? clock.join(':') : Number(clock[1]) + ':' + clock[2]);
  replayDialog.classList.add('elsewhere');
}

// ---- The bar under the video: a clock, a line to drag, and round buttons, like the app's match timer ----
let replayStart = 0, replayPlaying = false, replayDragging = false, replayTicking;
const replaySeek = $('replaySeek');
function showSpeed(rate) {
  const buttons = [...$('replaySpeed').querySelectorAll('button')], on = buttons.find((button) => Number(button.dataset.rate) === rate) || buttons[1];
  buttons.forEach((button) => button.setAttribute('aria-pressed', String(button === on)));
  $('replaySpeed').style.setProperty('--at', buttons.indexOf(on));
}
function showPlaying(on) {
  replayPlaying = on;
  $('replayPlay').textContent = on ? 'Pause' : 'Play';
}
// [seconds] since the match started; before that it counts down to it.
function showClock(seconds) {
  const whole = Math.floor(Math.abs(seconds));
  $('replayClock').textContent = (seconds <= -1 ? '−' : '') + Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0');
  if (!replayDragging) replaySeek.value = seconds;
  replaySeek.style.setProperty('--done', 100 * Math.max(0, Math.min(1, seconds / replaySeek.max)) + '%');
  replaySeek.setAttribute('aria-valuetext', $('replayClock').textContent);
}
// Where the video is. A player that has not started yet says 0, which is not where it will start.
async function replayNow() {
  try {
    const now = await replayController?.time();
    if (Number.isFinite(now) && (now >= 1 || replayPosition() < 2)) return now;
  } catch {}
  return replayPosition();
}
async function tickReplay() {
  const session = replaySession;
  if (!replayController || replayDragging) return;
  const now = await replayNow();
  if (session === replaySession && !replayDragging) { showClock(now - replayStart); solarFilm.tick(now - replayStart); }
}
async function applyReplaySpeed(rate) {
  if (!replayController) return;
  const session = replaySession;
  try {
    await replayController.speed(rate);
    if (session !== replaySession) return;
    showSpeed(rate);
    if (!replayFrame.hidden) replayMessage('');
  } catch {
    if (session === replaySession) replayMessage('This recording doesn’t offer that speed.', replayFrame.hidden);
  }
}
async function seekReplay(seconds) {
  const session = replaySession, controller = replayController;
  seconds = Math.max(0, seconds);
  updateReplayLink(Math.round(seconds));
  showClock(seconds - replayStart);
  if (controller) {
    try { await controller.seek(seconds); return; } catch {}
  }
  if (session === replaySession && !replayFrame.hidden) replayFrame.src = replayUrl.href;
}
async function shiftReplay(offset) {
  if (!replayUrl) return;
  const session = replaySession;
  const current = await replayNow();
  if (session === replaySession) seekReplay(current + offset);
}
replayDialog.querySelectorAll('[data-skip]').forEach((button) => button.addEventListener('click', () => shiftReplay(Number(button.dataset.skip))));
$('replayPlay').addEventListener('click', () => { if (replayPlaying) replayController?.pause(); else replayController?.play(); });
$('replaySpeed').addEventListener('click', (event) => { const button = event.target.closest('[data-rate]'); if (button) applyReplaySpeed(Number(button.dataset.rate)); });
replaySeek.addEventListener('input', () => { replayDragging = true; showClock(Number(replaySeek.value)); });
replaySeek.addEventListener('change', () => { replayDragging = false; if (replayUrl) seekReplay(replayStart + Number(replaySeek.value)); });
replayDialog.addEventListener('keydown', (event) => {
  if (event.target.matches('input, select') || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
  event.preventDefault();
  shiftReplay(event.key === 'ArrowLeft' ? -5 : 5);
});
document.addEventListener('click', (event) => {
  const row = event.target.closest('[data-row-link]');
  if (row && !event.target.closest('a, button, input, select') && !window.getSelection()?.toString()) {
    const link = row.querySelector('a');
    if (link && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) link.click();
  }
  const button = event.target.closest('[data-replay]');
  if (button) playShown(button);
});
// Plays the video of a button on the page, or of an entry in the list of its neighbors.
function playShown(button) {
  const {match, season} = matchesShown.get(button.dataset.replayMatch) || {};
  // Known to play only on YouTube: straight there, at the second the match starts.
  const place = solarWatch.placeOf(button.dataset.replay);
  if (place && !place.vimeo && solarWatch.outside.has(place.id)) { solarWatch.openOutside(place.id, place.at); return; }
  const page = match && eventOnPage && (!match.event || match.event.id === eventOnPage.event.id) ? eventOnPage : null;
  if (button.isConnected) listFilms(button);
  openReplay(button.dataset.replay, {title: button.dataset.matchTitle, match, about: {season, event: match && eventOf(match), standings: page?.standings.length ? page.standings : undefined}});
}
// Every video beside [element] that can play here, for Previous and Next.
function listFilms(element) {
  solarFilm.place([...(element.closest('[data-team-section], [data-event-section], main') || document).querySelectorAll('[data-replay]')].map((button) => {
    const {match} = matchesShown.get(button.dataset.replayMatch) || {}, place = solarWatch.placeOf(button.dataset.replay);
    return match && !(place && !place.vimeo && solarWatch.outside.has(place.id)) ? {id: String(match.id), time: Date.parse(match.started || match.scheduled || '') || 0, dataset: {...button.dataset}} : null;
  }).filter(Boolean));
}
solarFilm.wire();
// The window with a match's video. With [match], its score, prediction and teams stand beside it.
function openReplay(address, {title, match, about, autoplay = true} = {}) {
  if (!startReplay(address, autoplay)) return;
  const summary = $('replaySummary'), more = $('replayMore');
  $('replayTitle').textContent = match ? solarTools.matchTitle(match, about.event) : title || 'Match replay';
  replayDialog.classList.toggle('with-match', Boolean(match));
  summary.hidden = more.hidden = !match;
  replayDialog.scrollTop = 0;
  const film = match && eventOf(match);
  solarFilm.open(match ? {id: String(match.id), sku: film?.sku || '', name: shortMatch(match), event: film?.name || '', season: Number(about.season), sides: new Map((match.alliances || []).flatMap((side) => side.teams.map((team) => [team.number, side.color]))), play: playShown, seek: (seconds) => { seekReplay(replayStart + seconds); replayController?.play(); }} : null);
  if (!match) { summary.token = null; return; }
  solarTools.matchReport({summary, more, open: () => replayDialog.open, jump: (video, second) => {
    if (solarWatch.outside.has(video) || replayDialog.classList.contains('elsewhere')) { solarWatch.openOutside(video, second); return; }
    if (replayUrl.pathname.endsWith('/' + video)) { seekReplay(second); replayController?.play(); }
    else startReplay('https://www.youtube.com/embed/' + video + '?start=' + second + '&autoplay=1', true);
    if (innerWidth < 900) replayDialog.scrollTo({top: 0, behavior: calm.matches ? 'instant' : 'smooth'});
  }}, match, about);
}
// Puts a video in that window. False for an address that is no player's.
function startReplay(address, autoplay) {
  const url = new URL(address);
  if (url.protocol !== 'https:' || !['player.vimeo.com', 'www.youtube-nocookie.com', 'www.youtube.com'].includes(url.hostname)) return false;
  if (url.hostname !== 'player.vimeo.com') {
    url.hostname = 'www.youtube.com';
    url.searchParams.set('enablejsapi','1');
    url.searchParams.set('origin',location.origin);
  }
  if (!autoplay) url.searchParams.delete('autoplay');
  if (replayFrame.src) freshReplayFrame();
  const place = solarWatch.placeOf(url.href);
  replayUrl = url;
  replayController = undefined;
  const session = ++replaySession;
  if (place && !place.vimeo) solarWatch.plays(place.id).then((yes) => { if (!yes && session === replaySession && replayDialog.open && !replayDialog.classList.contains('elsewhere')) showYouTubeFallback(150); });
  replayMessage('');
  delete $('replayStatus').dataset.providerError;
  replayDialog.classList.remove('elsewhere');
  replayDialog.classList.remove('ready');
  replayStart = replayPosition();
  replayDragging = false;
  showSpeed(1);
  showPlaying(false);
  showClock(0);
  clearInterval(replayTicking);
  replayTicking = setInterval(tickReplay, 250);
  updateReplayLink(replayPosition());
  if (!replayDialog.open) replayDialog.showModal();
  if (isYouTubeReplay() && (blockedYouTubeVideos.has(url.pathname) || place && solarWatch.outside.has(place.id))) {
    showYouTubeFallback(blockedYouTubeVideos.get(url.pathname) || 150);
    return true;
  }
  replayFrame.src = url.href;
  replayReadyTimer = setTimeout(() => {
    if (session === replaySession && !replayController && !replayFrame.hidden) {
      replayMessage('If the player doesn’t start, open the recording with the link at the bottom.');
    }
  }, 8000);
  attachReplayControls(session).catch(() => {
    if (session === replaySession) replayMessage('Pause and speed are not available here, but skipping still works.');
  });
  return true;
}
$('closeReplay').addEventListener('click', () => replayDialog.close());
replayDialog.addEventListener('close', () => {
  clearTimeout(replayReadyTimer);
  clearInterval(replayTicking);
  replaySession++;
  replayUrl = undefined;
  replayController = undefined;
  $('replaySummary').token = null;
  freshReplayFrame();
});
// A new, empty player in place of the old one, whose controls are let go.
function freshReplayFrame() {
  clearTimeout(replayReadyTimer);
  const oldFrame = replayFrame;
  const player = oldFrame.replayInstance;
  replayFrame = oldFrame.cloneNode(false);
  replayFrame.removeAttribute('src');
  oldFrame.replaceWith(replayFrame);
  try {
    const disposal = player?.destroy();
    disposal?.catch?.(() => {});
  } catch {}
}
function wireSlidingIndicator(group, control, selected, hover = true) {
  const indicator = group.querySelector('.nav-indicator');
  function sync(target = group.querySelector(selected)) {
    if (target) {
      indicator.style.transform = 'translateX(' + target.offsetLeft + 'px)';
      indicator.style.width = target.offsetWidth + 'px';
      if (!hover) Object.assign(indicator.style, {top: target.offsetTop + 'px', height: target.offsetHeight + 'px', bottom: 'auto'});
    }
    indicator.classList.toggle('shown', Boolean(target));
  }
  if (hover) group.addEventListener('pointerover', (event) => {
    if (event.pointerType === 'touch') return;
    const target = event.target.closest(control);
    if (target) sync(target);
  });
  group.addEventListener('pointerleave', () => sync());
  if (hover) group.addEventListener('focusin', (event) => sync(event.target));
  group.addEventListener('focusout', (event) => {
    if (!group.contains(event.relatedTarget)) sync();
  });
  const observer = new ResizeObserver(() => sync());
  observer.observe(group);
  group.querySelectorAll(control).forEach((item) => observer.observe(item));
  sync();
  return {sync, disconnect: () => observer.disconnect()};
}
const {sync: syncNav} = wireSlidingIndicator(topNav, '.top-nav > a, .top-nav > .platforms-toggle', '.top-nav > [aria-current]');

// Search from anywhere: a search bar, the button in the masthead, "/", or Ctrl+K. The bar grows until it
// fills the screen, and shrinks back into its place.
const searchDialog = $('searchDialog'), anything = $('anything'), anythingResults = $('anythingResults'), searchStart = $('searchStart');
let anythingTimer, searchFrom = null;
const growth = (from, back) => {
  const box = from.getBoundingClientRect(), form = $('searchAnything'), field = form.getBoundingClientRect(), wide = document.documentElement.clientWidth;
  const small = {clipPath: 'inset(' + box.top + 'px ' + (wide - box.right) + 'px ' + (innerHeight - box.bottom) + 'px ' + box.left + 'px round ' + box.height / 2 + 'px)', backgroundColor: getComputedStyle(from).backgroundColor};
  const large = {clipPath: 'inset(0px 0px 0px 0px round 0px)', backgroundColor: getComputedStyle(searchDialog).backgroundColor};
  const scale = Math.min(1, box.height / field.height);
  const put = {transform: 'translate(' + (box.left - field.left) + 'px,' + (box.top + box.height / 2 - field.top - field.height * scale / 2) + 'px) scale(' + scale + ')'};
  const timing = {duration: back ? 340 : 520, easing: 'cubic-bezier(.32,.72,.1,1)', direction: back ? 'reverse' : 'normal', fill: 'both'};
  if (back) timing.easing = 'cubic-bezier(.5,0,.7,.2)';
  const played = [searchDialog.animate([small, large], timing)];
  if (from !== $('searchToggle')) played.push(form.animate([put, {transform: 'none'}], timing));
  else played.push(form.animate([{opacity: 0}, {opacity: 1}], timing));
  played.push($('searchBelow').animate([{opacity: 0, transform: 'translateY(18px)'}, {opacity: 0, transform: 'translateY(18px)', offset: .35}, {opacity: 1, transform: 'none'}], timing), $('closeSearch').animate([{opacity: 0}, {opacity: 1}], timing));
  return played;
};
const searchAll = () => searchInto(anything, anythingResults, {teams: 8, events: 8});
// The bar of the page that is open, on pages that have one.
const ownSearch = () => !ui.browse.hidden ? ui.search : !$('mapView').hidden ? $('mapSearch') : null;
function openSearch(from = $('searchToggle')) {
  if (searchDialog.open) return;
  // The front page's own bar is the one that grows, whichever way search was asked for.
  if (!ui.home.hidden && from === $('searchToggle')) from = ui.homeForm;
  const box = from.getBoundingClientRect();
  searchFrom = from;
  anything.value = '';
  anythingResults.hidden = true;
  anythingResults.replaceChildren();
  searchStart.hidden = false;
  searchDialog.classList.remove('shrunk');
  searchDialog.showModal();
  anything.focus();
  startSuggestions();
  if (!calm.matches && box.width && box.bottom > 0 && box.top < innerHeight) growth(from, false).forEach((animation) => animation.finished.then(() => animation.cancel(), () => {}));
}
async function closeSearch() {
  if (!searchDialog.open || searchDialog.classList.contains('shrunk')) return;
  const box = searchFrom?.getBoundingClientRect();
  let played = [];
  if (!calm.matches && box?.width && box.bottom > 0 && box.top < innerHeight) {
    searchDialog.classList.add('shrunk');
    played = growth(searchFrom, true);
    await Promise.allSettled(played.map((animation) => animation.finished));
  }
  searchDialog.close();
  setTimeout(() => played.forEach((animation) => animation.cancel()));
}
// Before anything is typed: the next big events.
async function startSuggestions() {
  if (searchStart.dataset.season === ui.season.value || !seasonsReady) return;
  const season = ui.season.value, calendar = await recentApi('events', {seasonId: season}, 10).catch(() => null);
  if (!calendar || season !== ui.season.value) return;
  searchStart.dataset.season = season;
  const big = solarLists.biggest(calendar, 5);
  $('searchSoon').innerHTML = big.length ? '<h2>Coming up</h2>' + solarLists.resultList(big.map((event) => ({href: '/event/' + encodeURIComponent(event.sku), label: '', name: shortEvent(event.name), note: dateRange(event), kind: 'event'}))) : '';
  settleResults($('searchSoon'), new Map());
}
$('searchToggle').addEventListener('click', () => openSearch());
$('closeSearch').addEventListener('click', closeSearch);
searchDialog.addEventListener('cancel', (event) => { event.preventDefault(); closeSearch(); });
$('searchBelow').addEventListener('click', (event) => {
  const example = event.target.closest('[data-try]');
  if (!example) return;
  anything.value = example.dataset.try;
  anything.dispatchEvent(new Event('input'));
  anything.focus();
});
document.addEventListener('keydown', (event) => {
  const typing = event.target.closest?.('input:not([readonly]), textarea, select, [contenteditable]');
  if ((event.key === 'k' && (event.ctrlKey || event.metaKey)) || (event.key === '/' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey)) {
    if (document.querySelector('dialog[open]:not(#searchDialog)')) return;
    event.preventDefault();
    const own = ownSearch();
    if (own) { own.focus(); own.select(); } else openSearch();
  }
});
anything.addEventListener('input', () => {
  clearTimeout(anythingTimer);
  const short = anything.value.trim().length < 2;
  searchStart.hidden = !short;
  if (short) anythingResults.hidden = true;
  else anythingTimer = setTimeout(searchAll, 140);
});
anything.addEventListener('keydown', (event) => { if (event.key === 'Escape') { event.preventDefault(); closeSearch(); } });
wireResults(anything, anythingResults);
wireResults(anything, $('searchSoon'));
$('searchAnything').addEventListener('submit', async (event) => {
  event.preventDefault();
  clearTimeout(anythingTimer);
  const [first] = await searchAll();
  if (first) navigate(first.href, {title: first.label || first.name});
});
document.addEventListener('click', (event) => event.target.closest('[data-close]')?.closest('dialog')?.close());
// Clicking anywhere around an open window closes it. The press has to start outside too, so letting
// go outside after selecting text or dragging a scrollbar keeps it open.
for (const dialog of document.querySelectorAll('dialog:not(#searchDialog)')) {
  const outside = (event) => {
    if (event.target !== dialog) return false;
    const box = dialog.getBoundingClientRect();
    return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
  };
  let pressed = false;
  dialog.addEventListener('pointerdown', (event) => { pressed = outside(event); });
  dialog.addEventListener('click', (event) => { if (pressed && outside(event)) dialog.close(); });
}
// Coming back online reloads whatever failed to load.
window.addEventListener('online', () => {
  if (!seasonsReady) {
    if (!location.pathname.startsWith('/event/')) initialize();
  } else if (!ui.browse.hidden && listError) loadRows();
});

// Pages opened before keep working without a connection (sw.js).
if (navigator.serviceWorker) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
const offlineBar = document.createElement('p');
offlineBar.className = 'offline-bar';
offlineBar.setAttribute('role', 'status');
document.body.append(offlineBar);
const showConnection = () => { offlineBar.textContent = navigator.onLine === false ? 'No connection. Showing what this device saved.' : ''; };
addEventListener('offline', showConnection);
addEventListener('online', showConnection);
showConnection();
// Asks for everything an event's tabs use, so all of them open later without a connection.
async function saveOffline(button, event, query) {
  button.disabled = true;
  button.textContent = 'Saving…';
  const saved = await Promise.race([navigator.serviceWorker.ready, new Promise((resolve) => setTimeout(resolve, 8000))]);
  const season = event.seasonId;
  const wanted = [api('event', query), ...['history', 'streams'].map((kind) => api('event', {...query, [kind]: 1})),
    ...['roster', 'information', 'scouting'].map((kind) => api('event', {sku: event.sku, [kind]: 1})),
    api('openskill', {seasonId: season, gradeLevel: 'All'}), api('trends', {seasonId: season}), api('team-stats', {seasonId: season}), api('events', {seasonId: season}), api('seasons'), api('form', {seasonId: season}), api('odds', {seasonId: season}), ...['matches', 'progress'].map((file) => api(file, {seasonId: season}).catch(() => null))];
  const answers = await Promise.allSettled(wanted);
  // The event itself, its teams and the season's ratings matter; replays and the rest are extra.
  const done = saved && [0, 3, 6].every((at) => answers[at].status === 'fulfilled');
  button.disabled = false;
  button.textContent = done ? 'Saved offline' : 'Could not save. Try again';
}

switchView();
if (!location.pathname.startsWith('/event/')) initialize();

