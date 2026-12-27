// My team at an event, for clubs with more than one team there: how each is doing, and one schedule for all.
globalThis.solarClubDay = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting;
// The club's matches still to come, each once: which of its teams play in it, whether they meet each other,
// and whether another of its matches starts within [apart] minutes.
function plan(lists, apart = 6) {
  const found = new Map();
  for (const [number, rows] of lists) for (const row of rows) if (!row.done) {
    const entry = found.get(row.match.id) || found.set(row.match.id, {match: row.match, time: row.time, own: []}).get(row.match.id);
    entry.own.push({number, color: row.color, partners: row.partners, rivals: row.rivals, chance: row.chance});
  }
  const list = [...found.values()];
  list.forEach((entry, at) => {
    entry.at = at;
    entry.meet = new Set(entry.own.map((one) => one.color)).size > 1;
    entry.clash = Number.isFinite(entry.time) && list.some((other) => other !== entry && Math.abs(other.time - entry.time) < apart * 6e4);
  });
  return list;
}
function html({event, matches, standings, board, numbers, mine, over}) {
  const M = globalThis.solarMatchday, season = event.seasonId, clubOf = globalThis.solarClubs?.clubOf, club = clubOf?.(mine), teams = club ? numbers.filter((number) => clubOf(number) === club) : [];
  if (teams.length < 2 || !matches.length) return '';
  const time = (value) => Number.isFinite(value) ? new Date(value).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}) : '', percent = (value) => Number.isFinite(value) ? Math.round(100 * value) + '%' : '—', table = new Map(standings.map((row) => [row.team.number, row]));
  const lists = new Map(teams.map((number) => [number, M.teamMatches(matches, number, board)])), left = over ? [] : plan(lists).sort((a, b) => (a.time || Infinity) - (b.time || Infinity) || a.at - b.at).map((entry, order) => ({...entry, order}));
  const reach = over ? new Map(S.alliances(S.played(matches), standings).flatMap((row) => row.teams.map((number) => [number, row.finish]))) : new Map();
  const open = (match) => '<button type="button" class="match-label match-name" data-open-match="' + rememberMatch(match, season) + '">' + escape(match.name) + '</button>', names = (list, color) => '<span class="' + color + '">' + (list.map((number) => teamLink(number, season)).join(' ') || '—') + '</span>';
  const rows = teams.map((number) => ({number, row: table.get(number), next: over ? null : M.nextMatch(lists.get(number)), finish: reach.get(number)}));
  return C.block(escape(club) + ' at this event', '', S.table(rows, [
    {...C.teamColumn(season), format: (entry) => teamLink(entry.number, season) + '<small>' + escape(board?.get(entry.number)?.teamName || '') + '</small>'},
    {key: 'rank', label: 'Rank', low: true, sort: (entry) => entry.row?.rank > 0 ? entry.row.rank : null, format: (entry) => entry.row?.rank > 0 ? String(entry.row.rank) : '—'},
    {key: 'record', label: 'Record', sort: (entry) => entry.row ? entry.row.wins - entry.row.losses : null, format: (entry) => entry.row ? C.record(entry.row) : '—'},
    ...(rows.some((entry) => entry.next) ? [{key: 'next', label: 'Next match', text: true, low: true, sort: (entry) => entry.next?.time || null, format: (entry) => entry.next ? open(entry.next.match) : '—'}, {key: 'time', label: 'Time', text: true, low: true, sort: (entry) => entry.next?.time || null, format: (entry) => escape(time(entry.next?.time)) || '—'}, {key: 'chance', label: 'Chance', sort: (entry) => entry.next?.chance ?? null, format: (entry) => percent(entry.next?.chance)}] : []),
    ...(rows.some((entry) => entry.finish) ? [{key: 'finish', label: 'Finish', text: true, format: (entry) => entry.finish || '—'}] : []),
  ], {id: 'club-' + event.sku + club, sort: 'rank', rowAttributes: (entry) => entry.number === mine ? 'class="own"' : ''})) +
  (left.length > 1 ? C.block('Every ' + escape(club) + ' match to come', '', S.table(left, [
    {key: 'order', label: 'Match', text: true, low: true, format: (entry) => open(entry.match)}, {key: 'time', label: 'Time', text: true, low: true, sort: (entry) => entry.time || null, format: (entry) => escape(time(entry.time)) || '—'},
    {key: 'own', label: escape(club), text: true, sort: (entry) => entry.own[0].number, format: (entry) => entry.own.map((one) => names([one.number], one.color)).join(' ')},
    {key: 'with', label: 'With', text: true, className: 'hide-small', format: (entry) => entry.meet || entry.own.length > 1 ? '—' : names(entry.own[0].partners, entry.own[0].color)},
    {key: 'rivals', label: 'Against', text: true, format: (entry) => entry.meet ? 'Each other' : names(entry.own[0].rivals, entry.own[0].color === 'red' ? 'blue' : 'red')},
    {key: 'chance', label: 'Chance', sort: (entry) => entry.meet ? null : entry.own[0].chance, format: (entry) => entry.meet ? '—' : percent(entry.own[0].chance)},
    ...(left.some((entry) => entry.clash) ? [{key: 'clash', label: '', text: true, sort: (entry) => entry.clash ? 0 : 1, format: (entry) => entry.clash ? 'Close together' : ''}] : []),
  ], {id: 'club-left-' + event.sku + club, sort: 'order', limit: 20})) : '');
}
return {html, plan};
})();
