// An event on a television or projector: the next match, what comes after it, the standings and the last
// scores, large enough to read across a hall. Opened from an event page, which passes on every update.
globalThis.solarBigScreen = (() => {
const S = globalThis.solarStats;
const ROUNDS = ['practice', 'qualification', 'round128', 'round64', 'round32', 'round16', 'quarterfinals', 'semifinals', 'finals'];
const PAGE = 12000;
let open, data;
const time = (match) => { const at = Date.parse(match.scheduled || ''); return at ? new Date(at).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}) : ''; };
// The matches left in the order they will be played, and the ones scored, newest first. Playoff matches are
// posted without a time until they start.
function order(matches) {
  const place = (match) => [ROUNDS.indexOf(match.round), match.instance ?? 0, match.matchNumber ?? 0];
  const sorted = matches.filter((match) => match.round !== 'practice' && match.alliances.some((side) => side.teams.length)).map((match) => ({match, place: place(match), at: Date.parse(match.started || match.scheduled || '') || (match.completed ? 0 : Infinity)}))
    .sort((a, b) => a.place[0] - b.place[0] || (a.place[0] === 1 || a.at === b.at ? 0 : a.at - b.at) || a.place[1] - b.place[1] || a.place[2] - b.place[2]).map((entry) => entry.match);
  const last = sorted.findLastIndex((match) => match.completed), done = sorted.filter((match) => match.completed);
  // A match skipped long ago is not "next".
  const left = sorted.filter((match, at) => !match.completed && (at > last || last - at < 4));
  return {left, done: done.reverse()};
}
const teamsOf = (match, color) => (S.side(match, color)?.teams || []).map((team) => team.number);
function show() {
  if (!open || !data) return;
  const {event, matches, standings, board} = data, {left, done} = order(matches), over = Date.parse(event.end || event.start || '') + 864e5 < Date.now(), next = over ? null : left[0], own = globalThis.solarProfile?.team;
  const name = (number) => board?.get(number)?.teamName || '';
  const mark = (number) => '<b' + (number === own ? ' class="own"' : '') + '>' + escape(number) + '</b>';
  const odds = (match) => { const chance = S.redChance(match); return chance === null ? '' : globalThis.solarTools.chanceBar(chance, 'Red', 'Blue'); };
  const small = (match, scored) => { const red = S.side(match, 'red'), blue = S.side(match, 'blue'), chance = S.redChance(match), won = scored ? red?.score > blue?.score ? 'red' : red?.score < blue?.score ? 'blue' : '' : '';
    return '<li><strong>' + escape(shortMatch(match)) + '</strong><span class="red' + (won === 'blue' ? ' lost' : '') + '">' + teamsOf(match, 'red').map(mark).join(' ') + '</span><em>' + (scored ? '<span class="red">' + escape(red?.score ?? '') + '</span> – <span class="blue">' + escape(blue?.score ?? '') + '</span>' : escape(time(match)) || 'vs') + '</em><span class="blue' + (won === 'red' ? ' lost' : '') + '">' + teamsOf(match, 'blue').map(mark).join(' ') + '</span><small>' + (scored || chance === null ? '' : Math.round(100 * Math.max(chance, 1 - chance)) + '% ' + (chance >= .5 ? 'red' : 'blue')) + '</small></li>'; };
  const side = (color) => '<div class="' + color + '">' + teamsOf(next, color).map((number) => '<p>' + mark(number) + '<small>' + escape(name(number)) + '</small></p>').join('') + '</div>';
  const final = !next && done[0], coming = next ? left.slice(1, 4) : [];
  open.querySelector('.big-main').innerHTML = (next ? '<div class="big-next"><h2>' + escape(shortMatch(next)) + '<span>' + escape([time(next), next.field].filter(Boolean).join(' · ')) + '</span></h2><div class="big-sides">' + side('red') + side('blue') + '</div>' + odds(next) + '</div>' : '') +
    (coming.length ? '<h3>Coming up</h3><ol>' + coming.map((match) => small(match, false)).join('') + '</ol>' : '') + (done.length ? '<h3>' + (final ? 'Results' : 'Latest scores') + '</h3><ol>' + done.slice(0, final ? 12 : coming.length ? 3 : 8).map((match) => small(match, true)).join('') + '</ol>' : '') +
    (!next && !done.length ? '<p class="big-empty">' + (over ? 'No matches were posted.' : 'The match schedule has not been posted yet.') + '</p>' : '');
  // What does not fit goes, from the bottom, and a heading never stands alone.
  const main = open.querySelector('.big-main');
  while (main.scrollHeight > main.clientHeight + 1 && main.lastElementChild?.tagName === 'OL') { const list = main.lastElementChild; list.lastElementChild.remove(); if (!list.children.length) { list.previousElementSibling.remove(); list.remove(); } }
  table();
}
// As many teams as fit, turning the page every few seconds.
function table() {
  const holder = open.querySelector('.big-standings'), rows = [...data.standings].filter((row) => row.rank > 0).sort((a, b) => a.rank - b.rank), own = globalThis.solarProfile?.team;
  // While the playoffs are on, who is likely to win.
  const race = globalThis.solarTitleRace.current(data.event, data.matches, data)?.filter((entry) => entry.title > 1e-9);
  if (race) {
    open.classList.remove('alone');
    holder.innerHTML = '<h3>Wins it all</h3><table><tbody>' + race.slice(0, 8).map((entry) => '<tr' + (entry.teams.includes(own) ? ' class="own"' : '') + '><td>' + entry.seed + '</td><th scope="row">' + entry.teams.map(escape).join(' ') + '</th><td><small>' + escape(entry.where.replace('Plays ', '')) + '</small></td><td>' + globalThis.solarMatchday.chanceText(entry.title) + '</td></tr>').join('') + '</tbody></table>';
    return;
  }
  if (!rows.length) { holder.innerHTML = ''; open.classList.add('alone'); return; }
  open.classList.remove('alone');
  const unit = parseFloat(getComputedStyle(open).fontSize), fits = Math.max(5, Math.floor((holder.clientHeight - unit * 2.6) / (unit * 2.15))), pages = Math.ceil(rows.length / fits), page = open.page % pages, part = rows.slice(page * fits, (page + 1) * fits), usual = isVex(data.event.seasonId) ? 'WP' : 'RP';
  holder.innerHTML = '<h3>Standings' + (pages > 1 ? '<span>' + (page + 1) + ' of ' + pages + '</span>' : '') + '</h3><table><tbody>' + part.map((row) => '<tr' + (row.team.number === own ? ' class="own"' : '') + '><td>' + row.rank + '</td><th scope="row">' + escape(row.team.number) + '</th><td>' + row.wins + '–' + row.losses + (row.ties ? '–' + row.ties : '') + '</td><td>' + (Number.isFinite(row.wp) && row.wp >= 0 ? escape(row.wp) + ' <small>' + usual + '</small>' : '') + '</td></tr>').join('') + '</tbody></table>';
}
let ranks;
const withRanks = (found) => found.board?.size ? found : {...found, board: ranks || found.board};
function start(found) {
  data = withRanks(found);
  // Opened from a page that did not need the season's rankings: team names and odds come with them.
  if (!data.board?.size) globalThis.solarScouting.seasonBoard(found.event.seasonId).then((board) => { ranks = board; if (board && data?.event.sku === found.event.sku) { data = withRanks(data); show(); } }, () => {});
  if (open) return;
  open = document.createElement('div');
  open.className = 'big-screen';
  open.page = 0;
  open.setAttribute('role', 'dialog');
  open.setAttribute('aria-label', 'Big screen');
  open.innerHTML = '<header><strong>' + escape(shortEvent(data.event.name)) + '</strong><button type="button" class="quiet-button" data-overlay title="A link to add to OBS as a browser source, 1920 by 1080. It shows the match, the odds and the last score over your video">Copy stream overlay</button><time></time><button type="button" class="round-button" aria-label="Close big screen"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg></button></header><div class="big-main"></div><div class="big-side"><div class="big-standings"></div><div class="big-code">' + (globalThis.solarCode?.svg(location.origin + location.pathname) || '') + '<p>Every match and score<b>' + escape(location.host) + '</b></p></div></div>';
  document.body.append(open);
  document.documentElement.classList.add('big-screen-open');
  const screen = open, tick = () => { screen.querySelector('time').textContent = new Date().toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}); };
  let still, lock;
  const calm = () => { screen.classList.remove('still'); clearTimeout(still); still = setTimeout(() => screen.classList.add('still'), 3000); };
  const clocks = [setInterval(tick, 5000), setInterval(() => { screen.page++; if (screen.querySelector('.big-standings table')) table(); }, PAGE)];
  const awake = () => { if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').then((found) => { if (open === screen) lock = found; else found.release(); }, () => {}); };
  const key = (event) => { if (event.key === 'Escape') close(); }, left = () => { if (!document.fullscreenElement) close(); }, size = () => show();
  function close() {
    if (open !== screen) return;
    open = undefined;
    clocks.forEach(clearInterval); clearTimeout(still);
    lock?.release().catch(() => {});
    document.removeEventListener('keydown', key); document.removeEventListener('fullscreenchange', left); document.removeEventListener('visibilitychange', awake); removeEventListener('resize', size); removeEventListener('popstate', close);
    document.documentElement.classList.remove('big-screen-open');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    screen.remove();
  }
  screen.querySelector('.round-button').onclick = close;
  screen.querySelector('[data-overlay]').onclick = ({target}) => { const link = new URL(location.href); link.hash = ''; link.searchParams.set('overlay', '1'); navigator.clipboard.writeText(link.href).then(() => { target.textContent = 'Link copied'; }, () => { target.textContent = 'Could not copy'; }); };
  screen.onpointermove = calm;
  document.addEventListener('keydown', key); document.addEventListener('visibilitychange', awake); addEventListener('resize', size); addEventListener('popstate', close);
  (screen.requestFullscreen?.() || Promise.reject()).then(() => document.addEventListener('fullscreenchange', left), () => {});
  tick(); awake(); calm(); show();
  screen.querySelector('.round-button').focus({preventScroll: true});
}
// Over a stream: a clear page with one bar, which a streaming program lays on top of the video.
const overlaid = new URLSearchParams(globalThis.location?.search || '').has('overlay');
if (overlaid) document.documentElement.classList.add('stream-overlay');
let bar;
function overlay({event, matches}) {
  const {left, done} = order(matches), over = Date.parse(event.end || event.start || '') + 864e5 < Date.now(), next = over ? null : left[0], last = done[0], match = next || last;
  const teams = (match, color) => teamsOf(match, color).map((number) => '<b>' + escape(number) + '</b>').join(''), points = (match, color) => escape(S.side(match, color)?.score ?? '');
  const chance = next ? S.redChance(next) : null, red = Math.round(100 * chance);
  const html = !match ? '' : '<strong>' + escape(shortMatch(match)) + '</strong><div class="red">' + teams(match, 'red') + '</div><div class="stream-middle">' + (!next ? '<em>' + points(match, 'red') + ' – ' + points(match, 'blue') + '</em>' : chance === null ? '<em>vs</em>' : '<span>' + red + '%</span><i style="--red:' + red + '%"></i><span>' + (100 - red) + '%</span>') + '</div><div class="blue">' + teams(match, 'blue') + '</div>' +
    (next && last ? '<small>' + escape(shortMatch(last)) + ' <b>' + points(last, 'red') + ' – ' + points(last, 'blue') + '</b></small>' : '');
  if (bar?.dataset.now === html) return;
  bar?.remove();
  bar = Object.assign(document.createElement('div'), {className: 'stream-bar', innerHTML: html, hidden: !html});
  bar.dataset.now = html;
  document.body.append(bar);
}
// New results of the event that is on the screen.
function update(found) { if (overlaid) overlay(found); if (open && data?.event.sku === found.event.sku) { data = withRanks(found); show(); } }
return {start, update, order};
})();
