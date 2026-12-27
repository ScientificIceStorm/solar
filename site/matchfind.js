// The bar over an event's matches: find a team or a match in the list, and jump to the one that is up next.
globalThis.solarMatchFind = (() => {
const asked = {event: '', text: ''}, timeOf = (match) => Date.parse(match.started || match.scheduled || '') || Infinity;
// The matches [text] is about: a match name, the start of a team number, or part of a team name. Null keeps all.
function finds(matches, text, nameOf = () => '') {
  const want = text.trim().toUpperCase();
  if (!want) return null;
  const said = (number) => number.toUpperCase().startsWith(want) || (want.length > 1 && String(nameOf(number) || '').toUpperCase().includes(want));
  // "Q12" is that match only, not Q120 to Q129.
  const exact = matches.filter((match) => shortMatch(match).toUpperCase() === want);
  return new Set((exact.length ? exact : matches.filter((match) => match.alliances.some((side) => side.teams.some((team) => said(team.number))))).map((match) => String(match.id)));
}
// The first match after the last one played. A match that was skipped earlier in the day is not up next, and
// playoff matches are posted without a time.
function upNext(matches) {
  const order = matches.filter((match) => match.round !== 'practice' && match.round !== 'none' && !(match.completed && timeOf(match) === Infinity)).sort((a, b) => timeOf(a) === timeOf(b) ? 0 : timeOf(a) - timeOf(b));
  const last = order.findLastIndex((match) => match.completed);
  return last < 0 ? null : order.slice(last + 1).find((match) => !match.completed) || null;
}
const bar = (event, next, order) => '<div class="match-bar"><div class="search-field"><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg><input type="search" placeholder="Team or match" aria-label="Find a match by team or name" autocomplete="off" value="' + (asked.event === event ? escape(asked.text) : '') + '"></div>' +
  (next ? '<button type="button" class="quiet-button" data-up-next="' + escape(next.id) + '">Up next: ' + escape(shortMatch(next)) + '</button><a class="quiet-button" href="/#tools/calls/' + encodeURIComponent(event) + '">Call winners</a>' : '') + order + '</div>';
let now = null;
function apply(root) {
  const tables = root.querySelector('.match-tables');
  if (!tables || !now || tables.dataset.list !== now.event) return;
  const found = finds(now.matches, asked.text, now.nameOf);
  for (const row of tables.querySelectorAll('tr[data-match]')) row.hidden = Boolean(found) && !found.has(row.dataset.match);
  for (const day of tables.querySelectorAll('.day-row')) {
    let row = day.nextElementSibling, left = 0;
    for (; row && !row.classList.contains('day-row'); row = row.nextElementSibling) if (!row.hidden) left++;
    day.hidden = !left;
    day.querySelector('small').textContent = left + (left === 1 ? ' match' : ' matches');
  }
  for (const round of tables.querySelectorAll('.match-round')) {
    const rows = [...round.querySelectorAll('tr[data-match]')], left = rows.filter((row) => !row.hidden).length;
    round.hidden = !left;
    round.querySelector('summary span').textContent = left + (left === 1 ? ' match' : ' matches');
    // Rounds open while something is looked for, and close again after.
    if (found && left && !round.open) { round.dataset.was = 'closed'; round.open = true; }
    else if (!found && round.dataset.was) { delete round.dataset.was; round.open = false; }
  }
  const none = Boolean(found) && !found.size;
  if (none && !tables.querySelector('.nothing')) tables.insertAdjacentHTML('beforeend', '<p class="status nothing">No matches found.</p>');
  else if (!none) tables.querySelector('.nothing')?.remove();
}
function wire(root, event, matches, nameOf) {
  const holder = root.querySelector('.match-bar'), input = holder?.querySelector('input');
  if (!input) return;
  if (asked.event !== event) Object.assign(asked, {event, text: ''});
  now = {event, matches, nameOf};
  input.oninput = () => { asked.text = input.value; apply(root); };
  const jump = holder.querySelector('[data-up-next]');
  if (jump) jump.onclick = () => {
    if (asked.text) { input.value = asked.text = ''; apply(root); }
    const row = root.querySelector('tr[data-match="' + CSS.escape(jump.dataset.upNext) + '"]'), round = row?.closest('details'), still = matchMedia('(prefers-reduced-motion:reduce)').matches;
    if (!row) return;
    if (round) round.open = true;
    row.scrollIntoView({block: 'center', behavior: still ? 'auto' : 'smooth'});
    row.classList.remove('found'); void row.offsetWidth; row.classList.add('found');
  };
  apply(root);
}
return {finds, upNext, bar, wire, apply};
})();
