// What is being played right now: on the front page, every event with matches today, its newest results
// and what comes next. Looks again by itself while the page is on screen.
globalThis.solarLive = (() => {
const S = globalThis.solarStats, HOUR = 36e5, SHOWN = 4, ASKED = 12;
const ORDER = ['practice', 'qualification', 'round-robin', 'round128', 'round64', 'round32', 'round16', 'quarterfinals', 'semifinals', 'finals'];
const NAMES = {qualification: 'qualifiers', 'round-robin': 'round robin', round128: 'Round of 128', round64: 'Round of 64', round32: 'Round of 32', round16: 'Round of 16', quarterfinals: 'Quarterfinals', semifinals: 'Semifinals', finals: 'Finals'};
const inOrder = (a, b) => ORDER.indexOf(a.round) - ORDER.indexOf(b.round) || (a.instance ?? 0) - (b.instance ?? 0) || (a.matchNumber ?? 0) - (b.matchNumber ?? 0);
const at = (match) => Date.parse(match.started || match.scheduled || '');
// Events that could be playing: today's and yesterday's by date (the calendar knows days, not hours or time
// zones). Leagues run for months, so they are left out.
const LEVEL = {Worlds: 0, Championship: 1, Signature: 1};
function candidates(calendar, now = Date.now(), favorites = []) {
  const weight = (event) => favorites.includes(event.sku) ? -1 : LEVEL[S.eventLevel(event.name)] ?? 2;
  return calendar.filter((event) => { const start = Date.parse(event.start), end = Date.parse(event.end || event.start); return start - 14 * HOUR < now && end + 26 * HOUR > now && end - start < 5 * 24 * HOUR && !/cancell?ed/i.test(event.name); })
    .sort((a, b) => weight(a) - weight(b) || Date.parse(b.start) - Date.parse(a.start));
}
// How an event stands, or null when nothing was played lately and nothing comes soon.
function standing(matches, now = Date.now()) {
  const list = matches.filter((match) => match.round !== 'practice').sort(inOrder), done = list.filter((match) => match.completed && match.alliances.every((side) => side.score >= 0));
  if (!done.length) return null;
  const left = list.slice(list.indexOf(done.at(-1)) + 1).filter((match) => !match.completed), last = done.at(-1), soon = left.map(at).filter(Number.isFinite)[0];
  const active = Math.abs(now - at(last)) < 1.5 * HOUR || left.length > 0 && Math.abs(soon - now) < 1.5 * HOUR;
  if (!active) return null;
  const stage = left[0]?.round || last.round, quals = list.filter((match) => match.round === 'qualification'), played = quals.filter((match) => done.includes(match)).length;
  return {stage, played: stage === 'qualification' ? played : null, total: quals.length, over: last.round === 'finals' && !left.length, latest: done.slice(-3).reverse(), next: left.slice(0, 3)};
}
const teams = (match, color) => '<span class="' + color + '">' + S.side(match, color).teams.map((team) => escape(team.number)).join(' ') + '</span>';
const label = (match, season) => '<button type="button" class="match-label" data-open-match="' + rememberMatch(match, season) + '" title="' + escape(match.name) + '">' + escape(shortMatch(match)) + '</button>';
function result(match, season) {
  const [red, blue] = ['red', 'blue'].map((color) => S.side(match, color).score);
  return '<li>' + label(match, season) + teams(match, 'red') + '<b><span class="' + (red >= blue ? 'red' : 'lost') + '">' + red + '</span>–<span class="' + (blue >= red ? 'blue' : 'lost') + '">' + blue + '</span></b>' + teams(match, 'blue') + '</li>';
}
function ahead(match, season) {
  const chance = S.redChance(match), time = Date.parse(match.scheduled || '');
  return '<li>' + label(match, season) + teams(match, 'red') + '<b>' + (Number.isFinite(chance) ? '<span class="' + (chance >= .5 ? 'red' : 'blue') + '" title="Chance to win">' + Math.round(100 * Math.max(chance, 1 - chance)) + '%</span>' : 'vs') + '</b>' + teams(match, 'blue') + (Number.isFinite(time) ? '<small>' + new Date(time).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}) + '</small>' : '') + '</li>';
}
function row({event, now, video}, season) {
  const place = locationText({city: event.location?.city, region: event.location?.region || event.location?.country}), link = '/event/' + encodeURIComponent(event.sku);
  return '<article class="live-event" data-live="' + escape(event.sku) + '"><div><h3>' + eventLink(event.sku, event.name, season) + '</h3><p>' + escape(place) + '</p>' +
    '<p class="live-stage">' + (now.played === null ? escape(now.over ? 'Finished' : NAMES[now.stage] || 'Playoffs') : now.played + ' of ' + now.total + ' qualifiers') + (video ? '<a href="' + link + '#watch">Watch live</a>' : '') + '</p>' +
    (now.played === null ? '' : '<i class="live-bar" style="--done:' + (100 * now.played / now.total).toFixed(1) + '%"></i>') + '</div>' +
    '<ol class="live-matches" aria-label="Latest results">' + now.latest.map((match) => result(match, season)).join('') + '</ol>' +
    '<ol class="live-matches next" aria-label="Next matches">' + (now.next.length ? now.next.map((match) => ahead(match, season)).join('') : '') + '</ol></article>';
}
let turn = 0, again;
// The same odds as on the event's own page.
async function marked(matches, season) {
  if (!matches) return;
  await globalThis.solarScouting.seasonChances(season).catch(() => null);
  globalThis.solarScouting.markChances(matches, season);
}
// Fills [root] with the events of [season] on now, and keeps it up to date.
async function open(root, season, calendar) {
  const own = ++turn;
  clearTimeout(again);
  const favorites = (globalThis.solarProfile?.favorites.events || []).map((event) => event.sku), list = candidates(calendar, Date.now(), favorites).slice(0, ASKED), playing = new Map();
  if (!list.length) return;
  const watch = await globalThis.solarWatch?.load(season).catch(() => null);
  const draw = () => {
    const rows = list.filter((event) => playing.has(event.sku)).slice(0, SHOWN), html = rows.length ? '<h2>On now</h2>' + rows.map((event) => row({event, now: playing.get(event.sku), video: watch?.get?.(event.sku)?.some((video) => video.live)}, season)).join('') : '';
    // What is shown here is not also coming up.
    const shown = new Set(rows.map((event) => event.sku));
    root.parentElement?.querySelectorAll('[data-coming]').forEach((item) => { item.hidden = shown.has(item.dataset.coming); });
    if (root.drawn === html) return;
    const first = !root.childElementCount, before = new Map([...root.querySelectorAll('[data-live]')].map((node) => [node.dataset.live, node.querySelector('.live-matches')?.textContent]));
    root.innerHTML = root.drawn = html;
    root.classList.toggle('event-section-enter', first);
    // A new result shows where it landed.
    if (!first) root.querySelectorAll('[data-live]').forEach((node) => { const results = node.querySelector('.live-matches'); if (before.has(node.dataset.live) && before.get(node.dataset.live) !== results.textContent) results.firstElementChild.classList.add('fresh'); });
  };
  const look = async () => {
    if (own !== turn || !root.isConnected) return;
    if (!document.hidden && root.offsetParent !== null) {
      const waiting = playing.size ? list.filter((event) => playing.has(event.sku)) : [...list];
      const work = async () => { for (let event = waiting.shift(); event; event = waiting.shift()) {
        const data = await recentApi('event', {sku: event.sku}, .5).catch(() => null);
        await marked(data?.matches, season);
        if (own !== turn) return;
        const now = data?.matches && standing(data.matches);
        if (now) playing.set(event.sku, now); else if (data?.matches) playing.delete(event.sku);
        // Enough found: the rest stays unasked.
        if (playing.size >= SHOWN) waiting.length = 0;
      } };
      await Promise.all([work(), work(), work()]);
      if (own !== turn || !root.isConnected) return;
      draw();
    }
    again = setTimeout(look, playing.size ? 45000 : 240000);
  };
  look();
}
// The newest result of an event and the match after it, for a screen on the wall (wall.js).
function lines(matches, season) {
  const list = matches.filter((match) => match.round !== 'practice').sort(inOrder), done = list.filter((match) => match.completed && match.alliances.every((side) => side.score >= 0)), last = done.at(-1), next = last ? list.slice(list.indexOf(last) + 1).find((match) => !match.completed) : list[0];
  return last || next ? '<ol class="live-matches">' + (last ? result(last, season) : '') + (next && !next.completed ? ahead(next, season) : '') + '</ol>' : '';
}
const close = () => { turn++; clearTimeout(again); };
return {open, close, candidates, standing, lines, marked};
})();
