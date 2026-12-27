// What changed since your last visit: your team, the teams you follow and who signed up for your next event.
// The numbers of the last visit are kept in this browser. Shown on your dashboard (account.js).
globalThis.solarSince = (() => {
const KEY = 'solar-since:', GAP = 3 * 36e5, FEW = 5;
const read = (season) => { try { return JSON.parse(localStorage.getItem(KEY + season) || 'null'); } catch { return null; } };
const write = (season, value) => { try { localStorage.setItem(KEY + season, JSON.stringify(value)); } catch {} };
// Pages opened within three hours of each other are one visit, so a reload still shows the same news.
function visit(kept, numbers, now) {
  if (!kept?.now) return {seen: now, now: numbers, base: null, from: 0};
  const fresh = now - kept.seen > GAP;
  return {seen: now, now: numbers, base: fresh ? kept.now : kept.base, from: fresh ? kept.seen : kept.from};
}
const facts = (row) => row ? {r: row.rank ?? null, w: row.skill?.wins || 0, l: row.skill?.losses || 0, t: row.skill?.draws || 0, s: row.combinedScore || 0} : null;
// Teams with new matches or a better skills score first, then those that only moved in the ranking.
function changes(base, now) {
  return Object.entries(now?.teams || {}).map(([number, own]) => {
    const old = base?.teams?.[number];
    if (!own || !old) return null;
    const row = {number, wins: own.w - old.w, losses: own.l - old.l, ties: own.t - old.t, rank: own.r, moved: own.r && old.r ? old.r - own.r : null, skills: own.s - old.s};
    // A corrected result can take a match away again.
    if (Math.min(row.wins, row.losses, row.ties) < 0) row.wins = row.losses = row.ties = 0;
    row.played = row.wins + row.losses + row.ties;
    return row.played || row.skills > 0 || Math.abs(row.moved || 0) >= FEW ? row : null;
  }).filter(Boolean).sort((a, b) => Boolean(b.played || b.skills > 0) - Boolean(a.played || a.skills > 0) || (a.rank ?? Infinity) - (b.rank ?? Infinity));
}
const joined = (base, now) => base?.next?.sku && base.next.sku === now?.next?.sku && base.next.teams.length ? {came: now.next.teams.filter((number) => !base.next.teams.includes(number)), left: base.next.teams.filter((number) => !now.next.teams.includes(number))} : {came: [], left: []};
// [next]: the event coming up, with the numbers of its teams.
function block({season, board, teams, next}) {
  const C = globalThis.solarScouting, S = globalThis.solarStats, numbers = {teams: Object.fromEntries(teams.map((number) => [number, facts(board?.get(number))])), next: next ? {sku: next.sku, teams: next.teams} : null};
  if (!board) return '';
  const kept = read(season), state = visit(kept, numbers, Date.now());
  // A list of teams that did not load must not look like everyone left.
  if (numbers.next && !numbers.next.teams.length && kept?.now?.next?.sku === numbers.next.sku) numbers.next = kept.now.next;
  write(season, state);
  if (!state.base) return '';
  const rows = changes(state.base, numbers), {came, left} = joined(state.base, numbers), place = (number) => board.get(number)?.rank ?? Infinity;
  if (!rows.length && !came.length && !left.length) return '';
  const day = new Date(state.from), title = 'New since ' + (Date.now() - state.from < 864e5 ? day.toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}) : day.toLocaleDateString('en-US', {month: 'short', day: 'numeric'}));
  const list = (numbers, word) => numbers.length ? '<p class="since-teams">' + word + ' ' + eventLink(next.sku, shortEvent(next.name), season) + ': ' + [...numbers].sort((a, b) => place(a) - place(b)).slice(0, 12).map((number) => teamLink(number, season) + (Number.isFinite(place(number)) ? ' <small>#' + place(number).toLocaleString('en-US') + '</small>' : '')).join(', ') + (numbers.length > 12 ? ' and ' + (numbers.length - 12) + ' more' : '') + '</p>' : '';
  return C.block(title, '', (rows.length ? S.table(rows, [
    {...C.teamColumn(season), format: (row) => teamLink(row.number, season) + '<small>' + escape(board.get(row.number)?.teamName || '') + '</small>'},
    {key: 'played', label: 'Matches', sort: (row) => row.played, format: (row) => row.played ? C.record({...row, matches: row.played}) : '—'},
    {key: 'rank', label: 'Solar rank', low: true, format: (row) => row.rank ? '#' + row.rank.toLocaleString('en-US') : '—'},
    {key: 'moved', label: 'Moved', format: (row) => row.moved ? (row.moved > 0 ? '↑ ' : '↓ ') + Math.abs(row.moved).toLocaleString('en-US') : '—'},
    ...(rows.some((row) => row.skills > 0) ? [{key: 'skills', label: isRecf(season) ? 'Solo' : 'Skills', format: (row) => row.skills > 0 ? '+' + row.skills : '—'}] : []),
  ], {id: 'since', sort: 'played', down: true, rowAttributes: (row) => row.number === teams[0] ? 'class="own"' : ''}) : '') + list(came, 'New at') + list(left, 'No longer at'));
}
return {visit, facts, changes, joined, block};
})();
