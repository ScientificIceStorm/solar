// "My team" on an event page: the next match with a countdown, every match with its odds, where the
// ranking is heading and who is still to come. It can fill the screen, for a display in the pit.
(() => {
const S = globalThis.solarStats, C = globalThis.solarScouting, T = globalThis.solarTools;
const {one, whole, tile, block, record, autoText} = C;
const byNumber = (a, b) => a.localeCompare(b, undefined, {numeric: true});
const startOf = (match) => Date.parse(match.started || match.scheduled || '');
const clock = (time) => Number.isFinite(time) ? new Date(time).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}) : '';
const ORDER = ['practice', 'qualification', 'round-robin', 'round128', 'round64', 'round32', 'round16', 'quarterfinals', 'semifinals', 'finals'];
const inOrder = (a, b) => ORDER.indexOf(a.round) - ORDER.indexOf(b.round) || (a.instance ?? 0) - (b.instance ?? 0) || (a.matchNumber ?? 0) - (b.matchNumber ?? 0);

// "in 12 min", "in 2 h 5 min", "tomorrow". A match that is due stays on screen until its score is in.
function until(time, now = Date.now()) {
  if (!Number.isFinite(time)) return '';
  const minutes = Math.round((time - now) / 60000);
  if (minutes < -3) return 'due ' + (minutes > -90 ? -minutes + ' min ago' : 'earlier');
  if (minutes < 1) return 'now';
  if (minutes < 60) return 'in ' + minutes + ' min';
  if (minutes < 24 * 60) return 'in ' + Math.floor(minutes / 60) + ' h' + (minutes % 60 ? ' ' + minutes % 60 + ' min' : '');
  const days = Math.round(minutes / 1440);
  return 'in ' + days + (days === 1 ? ' day' : ' days');
}

// Every match of one team, from its side: who with, against whom, the odds and how it ended.
function teamMatches(matches, number, board) {
  const skill = (team) => { const own = board?.get(team.number)?.skill; return Number.isFinite(own?.mean) && Number.isFinite(own?.uncertainty) ? own : null; };
  return matches.filter((match) => match.round !== 'practice' && match.alliances.some((side) => side.teams.some((team) => team.number === number))).sort(inOrder).map((match) => {
    const color = S.side(match, 'red')?.teams.some((team) => team.number === number) ? 'red' : 'blue';
    const own = S.side(match, color), other = S.side(match, color === 'red' ? 'blue' : 'red');
    let chance = S.redChance(match);
    if (chance === null && other) {
      const mine = own.teams.map(skill), theirs = other.teams.map(skill);
      if (mine.length && theirs.length && [...mine, ...theirs].every(Boolean)) chance = color === 'red' ? S.winChance(mine, theirs) : 1 - S.winChance(theirs, mine);
    }
    const out = own.disqualifiedTeamIds?.includes(own.teams.find((team) => team.number === number)?.id);
    return {match, color, own: own.score, other: other?.score, partners: own.teams.filter((team) => team.number !== number).map((team) => team.number), rivals: (other?.teams || []).map((team) => team.number),
      done: Boolean(match.completed && own.score >= 0 && other?.score >= 0), out, chance: chance === null ? null : color === 'red' ? chance : 1 - chance, time: startOf(match)};
  });
}
const results = (row) => row.out ? 'DQ' : row.own > row.other ? 'W' : row.own < row.other ? 'L' : 'T';

let ticking, awake;
function open(holder, data) {
  const {event, matches, standings, board, teams, roster} = data, season = event.seasonId;
  const saved = T.savedPicks(event), store = () => { try { localStorage.setItem('solar-picks:' + event.sku, JSON.stringify(saved)); } catch {} };
  const rows = new Map(standings.map((row) => [row.team.number, row]));
  const numbers = [...new Set([...rows.keys(), ...matches.flatMap((match) => match.alliances.flatMap((side) => side.teams.map((team) => team.number))), ...(roster || []).map((team) => team.number)])].filter(Boolean).sort(byNumber);
  if (!numbers.length) { holder.innerHTML = '<p class="status">Your team’s day appears here once the teams are posted.</p>'; return; }
  if (!numbers.includes(saved.mine)) {
    const profile = globalThis.solarProfile, mine = profile?.session?.user.user_metadata?.team;
    saved.mine = [mine, ...(profile?.favorites.teams || [])].find((number) => numbers.includes(number)) || '';
  }
  const name = (number) => board?.get(number)?.teamName || (roster || []).find((team) => team.number === number)?.teamName || '';
  const picker = '<div class="pick-setup matchday-setup">' + (saved.mine ? '<strong class="pit-team">' + escape(saved.mine) + '</strong>' : '') + '<label>Your team <select data-mine><option value="">Choose…</option>' + numbers.map((number) => '<option' + (number === saved.mine ? ' selected' : '') + '>' + escape(number) + '</option>').join('') + '</select></label>' +
    (saved.mine && holder.requestFullscreen ? '<button type="button" class="quiet-button" data-full>' + (document.fullscreenElement === holder ? 'Leave full screen' : 'Full screen') + '</button>' : '') + '</div>';
  const mine = saved.mine, row = rows.get(mine);
  holder.dataset.team = mine;
  if (!mine) {
    holder.innerHTML = picker + '<p class="status">Choose your team to see its next match, odds and likely finish.</p>';
  } else {
    const own = teamMatches(matches, mine, board), done = own.filter((entry) => entry.done), left = own.filter((entry) => !entry.done), next = left[0], over = Date.parse(event.end || '') + 864e5 < Date.now();
    const projection = left.some((entry) => entry.match.round === 'qualification') ? T.simulate(matches, standings).find((entry) => entry.number === mine) : null;
    const rate = (number) => { const here = rows.get(number); return here && Number.isFinite(here.opr) && here.wins + here.losses + here.ties >= 3 ? here : board?.get(number); };
    const about = (number) => { const here = rows.get(number), away = board?.get(number); return [here?.rank > 0 ? '#' + here.rank + ' here' : away?.rank ? '#' + away.rank.toLocaleString('en-US') + ' in the season' : '', Number.isFinite(rate(number)?.opr) ? 'OPR ' + one(rate(number).opr) : ''].filter(Boolean).join(', '); };
    const person = (number) => '<li>' + teamLink(number, season) + '<span>' + escape(name(number)) + '</span><small>' + about(number) + '</small></li>';
    const upNext = next && !over ? '<section class="next-match"><div class="next-when"><h2>' + escape(next.match.name || 'Next match') + '</h2><p><b data-until="' + (next.time || '') + '">' + escape(until(next.time)) + '</b><span>' + escape([clock(next.time), next.match.field].filter(Boolean).join(', ')) + '</span></p></div>' +
      '<div class="next-sides"><div><h3><span class="' + next.color + '">' + (next.color === 'red' ? 'Red' : 'Blue') + '</span>, with</h3><ul>' + (next.partners.map(person).join('') || '<li class="muted">No partner yet</li>') + '</ul></div>' +
      '<div><h3><span class="' + (next.color === 'red' ? 'blue">Blue' : 'red">Red') + '</span>, against</h3><ul>' + (next.rivals.map(person).join('') || '<li class="muted">Not known yet</li>') + '</ul></div></div>' +
      (next.chance === null ? '' : '<p class="next-chance"><b>' + percent(next.chance) + '</b> chance to win</p>') + '</section>' : '';
    const played = row ? row.wins + row.losses + row.ties : 0, qualDone = done.filter((entry) => entry.match.round === 'qualification' && !entry.out), form = done.slice(-6);
    const finish = projection ? projection.best === projection.worst ? '#' + projection.best : '#' + projection.best + ' to ' + projection.worst : '';
    holder.innerHTML = picker + upNext + '<div class="stats stat-tiles">' + (row ? tile('Rank', shown(row.rank), 'of ' + standings.length) + tile('Record', record(row), 'Qualifications') + tile('WP', shown(row.wp), played ? one(row.wp / played) + ' per match' : '') : '') +
        (projection ? tile('Likely finish', finish, Math.round(100 * projection.eight) + '% chance of top 8') : '') +
        (qualDone.length ? tile('Average score', one(S.mean(qualDone.map((entry) => entry.own))), 'Best ' + Math.max(...qualDone.map((entry) => entry.own))) : '') +
        (form.length ? tile('Last ' + form.length, form.map(results).join(' '), '') : '') + '</div>' +
      (own.length ? block('Matches', next && !over ? left.length + ' still to play.' : '', S.table(own.map((entry, index) => ({...entry, index})), [
        {key: 'index', label: 'Match', text: true, low: true, format: (entry) => '<button type="button" class="match-name" data-open-match="' + rememberMatch(entry.match, season) + '">' + escape(entry.match.name) + '</button>'},
        {key: 'time', label: 'Time', text: true, low: true, sort: (entry) => entry.time || null, format: (entry) => escape(clock(entry.time)) || '—'},
        {key: 'partners', label: 'With', text: true, format: (entry) => '<span class="' + entry.color + '">' + (entry.partners.map((team) => teamLink(team, season)).join(' ') || '—') + '</span>'},
        {key: 'rivals', label: 'Against', text: true, format: (entry) => '<span class="' + (entry.color === 'red' ? 'blue' : 'red') + '">' + entry.rivals.map((team) => teamLink(team, season)).join(' ') + '</span>'},
        {key: 'chance', label: 'Chance', title: 'Chance to win before the match', format: (entry) => entry.chance === null ? '—' : percent(entry.chance)},
        {key: 'score', label: 'Score', sort: (entry) => entry.done ? entry.own - entry.other : null, format: (entry) => entry.done ? '<b>' + entry.own + '</b>–' + entry.other + ' <i class="result ' + results(entry) + '">' + results(entry) + '</i>' : '—'},
      ], {id: 'matchday-' + event.sku + mine, sort: 'index'})) : '<p class="status">The match schedule has not been posted yet.</p>') + upcoming();
    function upcoming() {
      const people = new Map();
      for (const entry of over ? [] : left) for (const [list, side] of [[entry.partners, 'With'], [entry.rivals, 'Against']]) for (const number of list) {
        if (number !== mine) people.set(number + side, {number, side, when: entry, at: left.indexOf(entry)});
      }
      if (!people.size) return '';
      return block('Who is still to come', 'Partners and opponents in the matches left, in the order you meet them.', S.table([...people.values()], [
        {...C.teamColumn(season), format: (entry) => teamLink(entry.number, season) + '<small>' + escape(name(entry.number)) + '</small>'},
        {key: 'at', label: 'Match', text: true, low: true, format: (entry) => escape(entry.when.match.name)}, {key: 'side', label: 'Role', text: true, format: (entry) => entry.side === 'With' ? 'Partner' : 'Opponent'},
        {key: 'rank', label: 'Rank', low: true, sort: (entry) => rows.get(entry.number)?.rank ?? null, format: (entry) => shown(rows.get(entry.number)?.rank ?? -1)},
        {key: 'rating', label: 'OpenSkill', sort: (entry) => board?.get(entry.number)?.skill?.rating ?? null, format: (entry) => one(board?.get(entry.number)?.skill?.rating)},
        {key: 'opr', label: 'OPR', sort: (entry) => rate(entry.number)?.opr ?? null, format: (entry) => one(rate(entry.number)?.opr)}, {key: 'dpr', label: 'DPR', low: true, sort: (entry) => rate(entry.number)?.dpr ?? null, format: (entry) => one(rate(entry.number)?.dpr)},
        {key: 'high', label: 'High', title: 'Highest alliance score this season', sort: (entry) => teams?.get(entry.number)?.high ?? null, format: (entry) => whole(teams?.get(entry.number)?.high)},
        {key: 'auto', label: 'Auto', title: 'Share of autonomous periods won this season', sort: (entry) => teams?.get(entry.number)?.autoPoints ?? null, format: (entry) => autoText(teams?.get(entry.number)?.autoPoints, season)},
        {key: 'note', label: 'Your note', text: true, sort: (entry) => saved.notes[entry.number] ? 0 : 1, format: (entry) => escape(saved.notes[entry.number] || '—')},
      ], {id: 'ahead-' + event.sku + mine, sort: 'at', limit: 24}));
    }
  }
  holder.onchange = (change) => { if (change.target.matches('[data-mine]')) { saved.mine = change.target.value; store(); open(holder, data); } };
  holder.onclick = (click) => {
    if (!click.target.closest('[data-full]')) return;
    if (document.fullscreenElement) document.exitFullscreen(); else holder.requestFullscreen().catch(() => {});
  };
  holder.onfullscreenchange = () => {
    const full = document.fullscreenElement === holder, button = holder.querySelector('[data-full]');
    if (button) button.textContent = full ? 'Leave full screen' : 'Full screen';
    // A pit display should not go to sleep.
    awake?.release?.().catch(() => {});
    awake = null;
    if (full) navigator.wakeLock?.request('screen').then((lock) => { awake = lock; }, () => {});
  };
  clearInterval(ticking);
  ticking = setInterval(() => {
    if (!holder.isConnected) return clearInterval(ticking);
    const label = holder.querySelector('[data-until]');
    if (label?.dataset.until) label.textContent = until(Number(label.dataset.until));
  }, 10000);
}
globalThis.solarMatchday = {open, until, teamMatches};
})();
