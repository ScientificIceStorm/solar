// An event's My team tab: say who wins the matches left and see where that puts your team.
globalThis.solarWhatIf = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting;
// Kept while the page is open, so that new results do not wipe the choices.
const choices = new Map();
const share = (value) => value > .995 ? '>99%' : value < .005 ? value ? '<1%' : '0%' : Math.round(100 * value) + '%';
const range = (row) => row.best === row.worst ? '#' + row.best : '#' + row.best + ' to ' + row.worst;
const moved = (now, before, better) => { const change = Math.round(100 * (now - before)); return change ? ' <i class="' + (change > 0 === better ? 'up' : 'down') + '">' + (change > 0 ? '+' : '−') + Math.abs(change) + '</i>' : ''; };
// The places it finishes in, one bar each; the line is what the predictions alone give.
function bars(row, usual) {
  const end = Math.max(8, ...[row, usual].map((entry) => entry.shares.findLastIndex((value) => value >= .003))), list = Array.from({length: end}, (_, at) => at + 1), most = Math.max(...row.shares, ...usual.shares);
  return '<div class="finish-bars" role="img" aria-label="Chance of each finish: ' + list.filter((place) => row.shares[place] >= .05).map((place) => '#' + place + ' ' + share(row.shares[place])).join(', ') + '">' + list.map((place) => '<span' + (place <= 8 ? ' class="in"' : '') + ' title="#' + place + ': ' + share(row.shares[place] || 0) + '"><i style="height:' + (100 * (row.shares[place] || 0) / most).toFixed(1) + '%"></i>' + (row === usual ? '' : '<u style="bottom:' + (100 * (usual.shares[place] || 0) / most).toFixed(1) + '%"></u>') + (place === 1 || place === 8 || place % 10 === 0 && end - place > 1 || place === end && end % 10 > 2 && end !== 8 ? '<small>' + place + '</small>' : '') + '</span>').join('') + '</div>';
}
// [own]: the team's matches left, each {match, color, partners, rivals, chance, time}. [others]: matches of other
// teams that move its rank, each {match, better}.
function open(slot, {event, matches, standings, team, own, others, clock}) {
  const season = event.seasonId, key = event.sku + team, simulate = (set) => globalThis.solarTools.simulate(matches, standings, {season, set}).find((row) => row.number === team);
  const usual = simulate();
  if (!usual) { slot.innerHTML = ''; return; }
  const mine = own.filter((entry) => entry.match.round === 'qualification'), known = new Set([...mine, ...others].map((entry) => String(entry.match.id)));
  const set = choices.get(key) || choices.set(key, new Map()).get(key);
  for (const id of [...set.keys()]) if (!known.has(id)) set.delete(id);
  const numbers = (list) => list.map((number) => teamLink(number, season)).join(' '), side = (match, color) => '<span class="' + color + '">' + numbers(S.side(match, color).teams.map((entry) => entry.number)) + '</span>';
  const pick = (id, options) => '<span class="picks" role="group">' + options.map(([value, label, tone = '']) => '<button type="button" class="' + tone + '" data-if="' + escape(id) + '" data-to="' + value + '" aria-pressed="false">' + label + '</button>').join('') + '</span>';
  const about = (match, time) => '<div><button type="button" class="match-label match-name" data-open-match="' + rememberMatch(match, season) + '">' + escape(match.name) + '</button><small>' + escape(clock(time)) + '</small></div>';
  const line = (match, time, words, options) => '<li>' + about(match, time) + '<p>' + words + '</p>' + pick(String(match.id), options) + '</li>';
  slot.innerHTML = C.block('What if', '', '<div class="what-if"><div><div class="what-if-all"><button type="button" class="quiet-button" data-all="win">Win them all</button><button type="button" class="quiet-button" data-all="lose">Lose them all</button><button type="button" class="quiet-button" data-all="">Clear</button></div><ol>' +
    mine.map((entry) => { const other = entry.color === 'red' ? 'blue' : 'red'; return line(entry.match, entry.time, (entry.partners.length ? '<span class="' + entry.color + '">with ' + numbers(entry.partners) + '</span> ' : '') + '<span class="' + other + '">against ' + numbers(entry.rivals) + '</span>', [[entry.color, 'Win'], [other, 'Lose']]); }).join('') + '</ol>' +
    (others.length ? '<h3>Other matches</h3><ol>' + others.map(({match}) => line(match, Date.parse(match.started || match.scheduled), side(match, 'red') + ' <span class="muted">against</span> ' + side(match, 'blue'), [['red', 'Red', 'red'], ['blue', 'Blue', 'blue']])).join('') + '</ol>' : '') + '</div><div class="what-if-out" aria-live="polite"></div></div>');
  const out = slot.querySelector('.what-if-out');
  function show() {
    const row = set.size ? simulate(set) : usual;
    slot.querySelectorAll('[data-if]').forEach((button) => button.setAttribute('aria-pressed', String(set.get(button.dataset.if) === button.dataset.to)));
    slot.querySelector('[data-all=""]').disabled = !set.size;
    out.innerHTML = '<p class="what-if-place"><b>' + range(row) + '</b><small>' + (set.size ? 'Likely finish, was ' + range(usual) : 'Likely finish') + '</small></p><dl><div><dt>Top 8</dt><dd>' + share(row.eight) + moved(row.eight, usual.eight, true) + '</dd></div><div><dt>First seed</dt><dd>' + share(row.first) + moved(row.first, usual.first, true) + '</dd></div><div><dt>Average</dt><dd>#' + C.one(row.place) + '</dd></div></dl>' + bars(row, usual);
  }
  slot.onclick = (click) => {
    const button = click.target.closest('[data-if],[data-all]');
    if (!button) return;
    if (button.dataset.if) { if (set.get(button.dataset.if) === button.dataset.to) set.delete(button.dataset.if); else set.set(button.dataset.if, button.dataset.to); }
    else if (!button.dataset.all) set.clear();
    else for (const {match, color} of mine) set.set(String(match.id), button.dataset.all === 'win' ? color : color === 'red' ? 'blue' : 'red');
    show();
  };
  show();
}
return {open};
})();
