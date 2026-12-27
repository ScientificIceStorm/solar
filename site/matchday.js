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
  const skill = (team) => S.teamOf(board, team.number);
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
// The first match still open after the last one played: an earlier one without a score was skipped.
const nextMatch = (own) => own.slice(own.findLastIndex((entry) => entry.done) + 1).find((entry) => !entry.done) || own.find((entry) => !entry.done);
const results = (row) => row.out ? 'DQ' : row.own > row.other ? 'W' : row.own < row.other ? 'L' : 'T';

// Lines of a calendar file longer than 75 bytes go on in the next one, after a space.
const folded = (line) => { const out = ['']; let size = 0; for (const letter of line) { const own = new TextEncoder().encode(letter).length; if (size + own > 73) { out.push(' '); size = 1; } out[out.length - 1] += letter; size += own; } return out.join('\r\n'); };

// An event as a calendar file: whole days, because start times are not published.
function calendarFile(event, link) {
  const text = (value) => String(value || '').replace(/[\\;,]/g, (mark) => '\\' + mark).replace(/\r?\n/g, '\\n'), day = (value) => String(value).slice(0, 10).replaceAll('-', '');
  const last = new Date(String(event.end || event.start).slice(0, 10) + 'T00:00:00Z');
  last.setUTCDate(last.getUTCDate() + 1);
  const place = [event.location?.venue, event.location?.address1, event.location?.city, event.location?.region, event.location?.country].filter(Boolean).join(', ');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SolarScout//Events//EN', 'BEGIN:VEVENT', 'UID:' + text(event.sku) + '@skyloft.tech', 'DTSTAMP:' + new Date().toISOString().replace(/[-:]|\.\d+/g, ''),
    'DTSTART;VALUE=DATE:' + day(event.start), 'DTEND;VALUE=DATE:' + day(last.toISOString()), 'SUMMARY:' + text(event.name), ...(place ? ['LOCATION:' + text(place)] : []), 'URL:' + link, 'END:VEVENT', 'END:VCALENDAR'].map(folded).join('\r\n') + '\r\n';
}

// One team's own matches as a calendar file, each with a reminder ten minutes before.
function matchesFile(event, rows, team, link) {
  const text = (value) => String(value || '').replace(/[\\;,]/g, (mark) => '\\' + mark).replace(/\r?\n/g, '\\n'), stamp = (time) => new Date(time).toISOString().replace(/[-:]|\.\d+/g, '');
  const place = [event.location?.venue, event.location?.city, event.location?.region].filter(Boolean).join(', ');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SolarScout//Matches//EN', ...rows.filter((row) => Number.isFinite(row.time)).flatMap((row) => ['BEGIN:VEVENT', 'UID:' + text(event.sku + '-' + team + '-' + row.match.id) + '@skyloft.tech', 'DTSTAMP:' + stamp(Date.now()),
    'DTSTART:' + stamp(row.time), 'DTEND:' + stamp(row.time + 5 * 60000), 'SUMMARY:' + text(row.match.name + ' ' + (row.color === 'red' ? 'Red' : 'Blue') + (row.partners.length ? ' with ' + row.partners.join(', ') : '')),
    'DESCRIPTION:' + text('Against ' + (row.rivals.join(', ') || 'not known yet')), ...([row.match.field, place].some(Boolean) ? ['LOCATION:' + text([row.match.field, place].filter(Boolean).join(', '))] : []), 'URL:' + link,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + text(row.match.name), 'TRIGGER:-PT10M', 'END:VALARM', 'END:VEVENT']), 'END:VCALENDAR'].map(folded).join('\r\n') + '\r\n';
}
// Minutes between two of a team's matches on the same day.
const restBefore = (rows, at) => { const [before, now] = [rows[at - 1]?.time, rows[at].time]; return Number.isFinite(before) && Number.isFinite(now) && now > before && now - before < 5 * 36e5 ? Math.round((now - before) / 60000) : null; };
const restText = (minutes) => minutes === null ? '—' : minutes < 60 ? minutes + ' min' : Math.floor(minutes / 60) + ' h' + (minutes % 60 ? ' ' + minutes % 60 + ' min' : '');

// Alerts come from this open page, so they need it to stay open (it may be in the background).
const alerted = new Set();
let alertsFor = '';
// Every match left is checked, because results do not refresh while the page is in the background.
const remindAll = (holder, rows, event) => rows.forEach((row) => remind(holder, row, event));
function remind(holder, row, event) {
  const {time, match} = row, minutes = Math.round((time - Date.now()) / 60000);
  if (alertsFor !== holder.dataset.team + event.sku || globalThis.Notification?.permission !== 'granted' || !(minutes >= 0 && minutes <= 10) || alerted.has(match.id)) return;
  alerted.add(match.id);
  const words = [match.name + (minutes < 1 ? ' is now' : ' in ' + minutes + ' min'), {body: [(row.color === 'red' ? 'Red' : 'Blue') + ' with ' + (row.partners.join(' and ') || 'no partner yet'), 'against ' + row.rivals.join(' and '), match.field].filter(Boolean).join(', '), tag: event.sku + match.id, icon: '/icon-192.png', data: {url: location.href}}];
  // Phones only allow notifications that a service worker shows.
  if (navigator.serviceWorker?.controller) { navigator.serviceWorker.ready.then((worker) => worker.showNotification(...words)).catch(() => {}); return; }
  let note;
  try { note = new Notification(...words); } catch { return; }
  note.onclick = () => { focus(); note.close(); };
}
// One page half for each match left: who is in it, what is known about them, and room to write the plan.
function sheetsHtml({event, standings, board, teams, roster}, rows, team, saved) {
  const here = new Map(standings.map((row) => [row.team.number, row])), seen = globalThis.solarScout?.teamsAt(event.sku, event.seasonId) || new Map();
  const name = (number) => board?.get(number)?.teamName || (roster || []).find((entry) => entry.number === number)?.teamName || '';
  const line = (number, color) => {
    const now = here.get(number), away = board?.get(number), season = teams?.get(number), rate = now && Number.isFinite(now.opr) && now.wins + now.losses + now.ties >= 3 ? now : away;
    return '<tr' + (number === team ? ' class="own"' : '') + '><td class="' + color + '"><b>' + escape(number) + '</b> ' + escape(name(number)) + '</td><td>' + (now?.rank > 0 ? '#' + now.rank : '—') + '</td><td>' + (now ? record(now) : '—') + '</td><td>' + one(rate?.opr) + '</td><td>' + one(now?.averagePoints ?? away?.averagePoints) + '</td><td>' + whole(season?.high) + '</td><td>' + autoText(season?.autoPoints, event.seasonId) +
      '</td><td class="sheet-note">' + escape([saved.notes[number], seen.get(number)?.notes.at(-1)].filter(Boolean).join('. ')) + '</td></tr>';
  };
  return rows.map((row) => '<section class="match-sheet"><h2>' + escape(row.match.name) + '<span>' + escape([clock(row.time), row.match.field].filter(Boolean).join(', ')) + '</span><i class="' + row.color + '">' + (row.color === 'red' ? 'Red' : 'Blue') + '</i>' + (row.chance === null ? '' : '<small>' + percent(row.chance) + ' to win</small>') + '</h2>' +
    '<table><thead><tr><th>Team</th><th>Rank</th><th>Record</th><th>OPR</th><th>Avg</th><th>High</th><th>Auto</th><th>Notes</th></tr></thead><tbody>' + [team, ...row.partners].map((number) => line(number, row.color)).join('') + row.rivals.map((number) => line(number, row.color === 'red' ? 'blue' : 'red')).join('') + '</tbody></table>' +
    ['Autonomous', 'Driver', 'Endgame'].map((part) => '<div class="sheet-plan"><b>' + part + '</b><i></i><i></i></div>').join('') + '</section>').join('');
}
function printSheets(data, rows, team, saved) {
  document.querySelector('.match-sheets')?.remove();
  const sheets = document.createElement('div');
  sheets.className = 'match-sheets';
  sheets.innerHTML = '<header><b>' + escape(team) + '</b> ' + escape(shortEvent(data.event.name)) + '</header>' + sheetsHtml(data, rows, team, saved);
  document.body.append(sheets);
  document.documentElement.classList.add('print-sheets');
  addEventListener('afterprint', () => { document.documentElement.classList.remove('print-sheets'); sheets.remove(); }, {once: true});
  print();
}
// The matches [number] still plays before [match]: when to go and watch it.
function seeBefore(matches, number, match, mine) {
  const at = startOf(match);
  return matches.filter((other) => other !== match && !(other.completed && other.alliances.every((side) => side.score >= 0)) && other.round !== 'practice' && (at && startOf(other) ? startOf(other) < at : inOrder(other, match) < 0) &&
    other.alliances.some((side) => side.teams.some((team) => team.number === number)) && !other.alliances.some((side) => side.teams.some((team) => team.number === mine))).sort(inOrder);
}
let ticking, awake;
function open(holder, data) {
  const {event, matches, standings, board, teams, roster} = data, season = event.seasonId;
  const saved = T.savedPicks(event), store = () => { try { localStorage.setItem('solar-picks:' + event.sku, JSON.stringify(saved)); } catch {} };
  const rows = new Map(standings.map((row) => [row.team.number, row]));
  const numbers = [...new Set([...rows.keys(), ...matches.flatMap((match) => match.alliances.flatMap((side) => side.teams.map((team) => team.number))), ...(roster || []).map((team) => team.number)])].filter(Boolean).sort(byNumber);
  if (!numbers.length) { holder.innerHTML = '<p class="status">The teams have not been posted yet.</p>'; return; }
  if (!numbers.includes(saved.mine)) {
    const profile = globalThis.solarProfile, mine = profile?.team;
    saved.mine = [mine, ...(profile?.favorites.teams || [])].find((number) => numbers.includes(number)) || '';
  }
  const name = (number) => board?.get(number)?.teamName || (roster || []).find((team) => team.number === number)?.teamName || '';
  const picker = '<div class="pick-setup matchday-setup">' + (saved.mine ? '<strong class="pit-team">' + escape(saved.mine) + '</strong>' : '') + '<label>Your team <select data-mine><option value="">Choose…</option>' + numbers.map((number) => '<option data-note="' + escape(name(number)) + '"' + (number === saved.mine ? ' selected' : '') + '>' + escape(number) + '</option>').join('') + '</select></label>' +
    (saved.mine && matches.length && globalThis.Notification && (navigator.serviceWorker || !/Android/i.test(navigator.userAgent)) && Date.parse(event.end || event.start || '') + 864e5 > Date.now() ? '<button type="button" class="quiet-button" data-alerts aria-pressed="' + (alertsFor === saved.mine + event.sku) + '" title="A notification 10 minutes before each of your matches, as long as this page stays open">' + (alertsFor === saved.mine + event.sku ? 'Alerts on' : 'Alert me before matches') + '</button>' : '') +
    (saved.mine ? '<span class="matchday-files"></span>' : '') +
    (saved.mine && holder.requestFullscreen ? '<button type="button" class="quiet-button" data-full>' + (document.fullscreenElement === holder ? 'Leave full screen' : 'Full screen') + '</button>' : '') + '</div>';
  const mine = saved.mine, row = rows.get(mine);
  let toPlay = [];
  holder.dataset.team = mine;
  if (!mine) {
    holder.innerHTML = picker + '<p class="status">Choose your team.</p>';
  } else {
    const own = teamMatches(matches, mine, board), done = own.filter((entry) => entry.done), left = own.filter((entry) => !entry.done), next = nextMatch(own), over = Date.parse(event.end || '') + 864e5 < Date.now();
    toPlay = over ? [] : left;
    const plans = toPlay.length && globalThis.solarPlans ? globalThis.solarPlans.load(isRecf(season) ? 'recf' : isFtc(season) ? 'ftc' : 'vex').plans : [], plan = (match) => globalThis.solarPlans?.made(match, plans);
    const planLink = (match, words) => globalThis.solarPlans ? '<a class="plan-link" href="' + escape(globalThis.solarPlans.linkFor(match)) + '">' + words + '</a>' : '', nextPlan = next && !over ? plan(next.match) : null;
    const swings = !over && row && left.length ? T.stakes(matches, standings, mine, season) : [], stake = new Map(swings.filter((entry) => entry.own).map((entry) => [entry.match.id, entry]));
    const projection = left.some((entry) => entry.match.round === 'qualification') ? T.simulate(matches, standings, {season}).find((entry) => entry.number === mine) : null;
    const rate = (number) => { const here = rows.get(number); return here && Number.isFinite(here.opr) && here.wins + here.losses + here.ties >= 3 ? here : board?.get(number); };
    const about = (number) => { const here = rows.get(number), away = board?.get(number); return [here?.rank > 0 ? '#' + here.rank + ' here' : away?.rank ? '#' + away.rank.toLocaleString('en-US') + ' in the season' : '', Number.isFinite(rate(number)?.opr) ? 'OPR ' + one(rate(number).opr) : ''].filter(Boolean).join(', '); };
    const person = (number) => '<li>' + teamLink(number, season) + '<span>' + escape(name(number)) + '</span><small>' + about(number) + '</small></li>';
    const upNext = next && !over ? '<section class="next-match"><div class="next-when"><h2>' + escape(next.match.name || 'Next match') + '</h2><p><b data-until="' + (next.time || '') + '">' + escape(until(next.time)) + '</b><span>' + escape([clock(next.time), next.match.field].filter(Boolean).join(', ')) + '</span></p></div>' +
      '<div class="next-sides"><div><h3><span class="' + next.color + '">' + (next.color === 'red' ? 'Red' : 'Blue') + '</span>, with</h3><ul>' + (next.partners.map(person).join('') || '<li class="muted">No partner yet</li>') + '</ul></div>' +
      '<div><h3><span class="' + (next.color === 'red' ? 'blue">Blue' : 'red">Red') + '</span>, against</h3><ul>' + (next.rivals.map(person).join('') || '<li class="muted">Not known yet</li>') + '</ul></div></div>' +
      (next.chance === null ? '' : '<p class="next-chance"><b>' + percent(next.chance) + '</b> chance to win</p>') +
      '<div class="next-plan">' + (nextPlan ? nextPlan.notes.map(([phase, words]) => '<p><b>' + phase + '</b> ' + escape(words) + '</p>').join('') : '') + planLink(next.match, nextPlan ? 'Open the plan' : 'Plan this match') + '</div></section>' : '';
    // Qualifications are over and the playoffs are not posted: alliances are about to be picked.
    const quals = matches.filter((match) => match.round === 'qualification'), choosing = !over && !upNext && row?.rank > 0 && quals.length > 0 && quals.some((match) => match.completed) && quals.every((match) => match.completed || startOf(match) < Date.now() - 36e5) && !matches.some(S.isElimination);
    const choice = !choosing ? '' : (() => {
      const ftc = isFtc(season), ranked = standings.filter((entry) => entry.rank > 0).sort((a, b) => a.rank - b.rank).map((entry) => entry.team.number);
      let state = {count: allianceCount(ranked.length, ftc), picks: {}};
      try { state = {...state, ...JSON.parse(localStorage.getItem('solar-alliances:' + event.sku) || 'null')}; } catch {}
      const {leads, offers, goal} = offersFor(ranked, state, mine, judge(standings, board, ftc, longFinal(event))), page = '/event/' + encodeURIComponent(event.sku) + '?season=' + season;
      return !offers.length ? '' : '<section class="next-match choosing"><div class="next-when"><h2>Alliance selection</h2><p><b>#' + row.rank + '</b><span>' + (leads ? 'You are likely to be a captain' : 'After qualifications') + '</span></p></div>' +
        '<div><h3>' + (leads ? 'Best partners' : 'Best captains for you') + '</h3><ul>' + offers.slice(0, 6).map((entry) => '<li>' + teamLink(entry.number, season) + '<span>' + escape(name(entry.number)) + '</span><small>#' + rows.get(entry.number)?.rank + ' here, ' + chanceText(entry.odds?.[goal] ?? 0) + ' to ' + reach(goal, ftc) + '</small></li>').join('') + '</ul></div>' +
        '<div class="next-plan"><a class="plan-link" href="' + escape(page) + '#bracket">Try alliances</a><a class="plan-link" href="' + escape(page) + '#picklist">Pick list</a></div></section>';
    })();
    const played = row ? row.wins + row.losses + row.ties : 0, qualDone = done.filter((entry) => entry.match.round === 'qualification' && !entry.out), form = done.slice(-6);
    const finish = projection ? projection.best === projection.worst ? '#' + projection.best : '#' + projection.best + ' to ' + projection.worst : '';
    // Where the season's ratings put this team among everyone here, shown until it has played.
    const ratings = numbers.map((number) => board?.get(number)?.score).filter(Number.isFinite), strength = board?.get(mine)?.score, ownSeason = board?.get(mine);
    const odds = !matches.length && !over ? outlook(event, numbers, board) : null;
    const before = !done.length && Number.isFinite(strength) ? (odds?.has(mine) ? tile('Favorite', '#' + ([...odds.values()].filter((entry) => entry.title > odds.get(mine).title).length + 1), 'Place by chance to win', 'of ' + odds.size) : tile('Strength here', '#' + (ratings.filter((value) => value > strength).length + 1), 'By season Solar score', 'of ' + ratings.length)) + (ownSeason.rank > 0 ? tile('Solar rank', '#' + ownSeason.rank.toLocaleString('en-US'), '') : '') +
      tile('Season average', one(ownSeason.averagePoints), 'Average alliance score') + tile('Season high', whole(teams?.get(mine)?.high), '') + (teams?.get(mine) ? tile('Last ' + (teams.get(mine).recentWins + teams.get(mine).recentLosses), teams.get(mine).recentWins + '–' + teams.get(mine).recentLosses, 'Wins and losses') : '') : '';
    const race = !over && matches.some(S.isElimination) ? globalThis.solarTitleRace?.current(event, matches, {standings, board})?.find((entry) => entry.teams.includes(mine)) : null;
    const facts = before + (race ? tile('Wins it all', race.title < 1e-9 ? '—' : chanceText(race.title), '', race.where) : '') + (row ? tile('Rank', shown(row.rank), 'of ' + standings.length) + tile('Record', record(row), 'Qualifications') + tile(isVex(season) ? 'WP' : 'RP', shown(row.wp), played ? one(row.wp / played) + ' per match' : '') : '') +
        (projection ? tile('Likely finish', finish, Math.round(100 * projection.eight) + '% chance of top 8') : '') +
        (qualDone.length ? tile('Average score', one(S.mean(qualDone.map((entry) => entry.own))), 'Best ' + Math.max(...qualDone.map((entry) => entry.own))) : '') +
        (form.length ? tile('Last ' + form.length, form.map(results).join(' '), '') : '');
    // Where you would likely finish after winning and after losing a match.
    const ifs = (entry) => { const found = stake.get(entry.match.id); return found ? [found.red, found.blue][entry.color === 'red' ? 0 : 1] : null; };
    const ifText = (entry) => { const found = stake.get(entry.match.id); if (!found) return '—'; const [win, lose] = entry.color === 'red' ? [found.red, found.blue] : [found.blue, found.red]; return '<b>#' + Math.round(win) + '</b> / #' + Math.round(lose); };
    const days = new Set(own.filter((entry) => entry.time).map((entry) => new Date(entry.time).toDateString())).size;
    const others = swings.filter((entry) => !entry.own).sort((a, b) => b.swing - a.swing).slice(0, 8);
    holder.innerHTML = picker + upNext + choice + (facts ? '<div class="stats stat-tiles">' + facts + '</div>' : '') +
      (own.length ? block('Matches', next && !over ? left.length + ' still to play.' : '', S.table(own.map((entry, index) => ({...entry, index})), [
        {key: 'index', label: 'Match', text: true, low: true, format: (entry) => '<button type="button" class="match-label match-name" data-open-match="' + rememberMatch(entry.match, season) + '">' + escape(entry.match.name) + '</button>'},
        {key: 'time', label: 'Time', text: true, low: true, sort: (entry) => entry.time || null, format: (entry) => escape((days > 1 && entry.time ? new Date(entry.time).toLocaleDateString('en-US', {weekday: 'short'}) + ' ' : '') + clock(entry.time)) || '—'},
        ...(own.some((entry, index) => restBefore(own, index) !== null) ? [{key: 'rest', label: 'Break', title: 'Time since your match before', low: true, sort: (entry) => restBefore(own, entry.index), format: (entry) => restText(restBefore(own, entry.index))}] : []),
        {key: 'partners', label: 'With', text: true, format: (entry) => '<span class="' + entry.color + '">' + (entry.partners.map((team) => teamLink(team, season)).join(' ') || '—') + '</span>'},
        {key: 'rivals', label: 'Against', text: true, format: (entry) => '<span class="' + (entry.color === 'red' ? 'blue' : 'red') + '">' + entry.rivals.map((team) => teamLink(team, season)).join(' ') + '</span>'},
        {key: 'chance', label: 'Chance', title: 'Chance to win before the match', format: (entry) => entry.chance === null ? '—' : percent(entry.chance)},
        ...(stake.size ? [{key: 'ifs', label: 'Win / lose', title: 'Your likely finish if you win this match, and if you lose it', low: true, sort: ifs, format: ifText}] : []),
        {key: 'score', label: 'Score', sort: (entry) => entry.done ? entry.own - entry.other : null, format: (entry) => entry.done ? '<b>' + entry.own + '</b>–' + entry.other + ' <i class="result ' + results(entry) + '">' + results(entry) + '</i>' : '—'},
        ...(toPlay.length ? [{key: 'plan', label: 'Plan', text: true, sort: (entry) => !entry.done && plan(entry.match) ? 1 : 0, file: (entry) => !entry.done && plan(entry.match) ? 'Yes' : '', format: (entry) => entry.done ? '' : planLink(entry.match, plan(entry.match) ? 'Open' : 'Make')}] : []),
      ], {id: 'matchday-' + event.sku + mine, sort: 'index'})) : !matches.length && !over ? homework() : '<p class="status">The match schedule has not been posted yet.</p>') + '<div class="what-if-slot"></div>' + rooting(others) + upcoming() + (globalThis.solarClubDay?.html({event, matches, standings, board, numbers, mine, over}) || '');
    if (projection && row) globalThis.solarWhatIf.open(holder.querySelector('.what-if-slot'), {event, matches, standings, team: mine, own: left, others: others.slice(0, 5), clock});
    const files = holder.querySelector('.matchday-files'), timed = toPlay.filter((entry) => entry.time > Date.now() - 6e5);
    if (files) files.innerHTML = (timed.length ? '<button type="button" class="quiet-button" data-own-calendar>Add to calendar</button>' : '') + (toPlay.length ? '<button type="button" class="quiet-button" data-sheets>Print match sheets</button><button type="button" class="quiet-button" data-schedule-text title="Your matches still to play as text, to paste in a chat">Copy schedule</button>' : '') + (done.length && !toPlay.length ? '<button type="button" class="quiet-button" data-event-paper title="Every match, a graph and room to write, for your notebook">Print event report</button><button type="button" class="quiet-button" data-event-text title="Your results as a short text, to paste in a chat">Copy summary</button>' : '');
    // Before the schedule is out: your chances, the day, and the teams here you already know.
    function homework() {
      const past = pastOf(season, mine), known = [...met(past || [], mine, numbers).values()], total = (pair) => pair[0] + pair[1];
      if (!past) pastMatches(season).then((found) => { if (found && holder.isConnected && holder.dataset.team === mine && !matches.length) open(holder, data); });
      return (odds ? ownOutlook(event, odds, board, mine, past, 'Your chances') : '') + (known.length ? block('Teams here you have played', '', S.table(known, [
        {...C.teamColumn(season), format: (entry) => teamLink(entry.number, season) + '<small>' + escape(name(entry.number)) + '</small>'},
        {key: 'rank', label: 'Solar rank', low: true, sort: (entry) => board?.get(entry.number)?.rank || null, format: (entry) => board?.get(entry.number)?.rank ? '#' + board.get(entry.number).rank.toLocaleString('en-US') : '—'},
        {key: 'with', label: 'With you', sort: (entry) => total(entry.with) || null, format: (entry) => total(entry.with) ? entry.with.join('–') : '—'},
        {key: 'against', label: 'You against them', sort: (entry) => total(entry.against) || null, format: (entry) => total(entry.against) ? entry.against.join('–') : '—'},
        {key: 'last', label: 'Last match', text: true, className: 'hide-small', sort: (entry) => startOf(entry.last) || null, format: (entry) => '<button type="button" class="match-label match-name" data-open-match="' + rememberMatch(entry.last, season) + '">' + (entry.own === entry.other ? 'T' : entry.own > entry.other ? 'W' : 'L') + ' ' + entry.own + '–' + entry.other + '</button> <span class="muted">' + escape(shortEvent(entry.last.event.name)) + '</span>'},
      ], {id: 'known-' + event.sku + mine, sort: 'rank', limit: 12})) : '') + (data.agenda || '') || '<p class="status">The match schedule has not been posted yet.</p>';
    }
    // Matches between other teams that move your own rank.
    function rooting(list) {
      if (!list.length) return '';
      const side = (entry, color) => { const teams = S.side(entry.match, color).teams.map((team) => teamLink(team.number, season)).join(' '); return '<span class="' + color + '">' + teams + '</span>'; };
      return block('Other matches that move your rank', '', S.table(list, [
        {key: 'match', label: 'Match', text: true, low: true, sort: (entry) => matches.indexOf(entry.match), format: (entry) => '<button type="button" class="match-label match-name" data-open-match="' + rememberMatch(entry.match, season) + '">' + escape(entry.match.name) + '</button>'},
        {key: 'time', label: 'Time', text: true, low: true, sort: (entry) => startOf(entry.match) || null, format: (entry) => escape(clock(startOf(entry.match))) || '—'},
        {key: 'better', label: 'Root for', text: true, format: (entry) => side(entry, entry.better)}, {key: 'worse', label: 'Over', text: true, format: (entry) => side(entry, entry.better === 'red' ? 'blue' : 'red')},
        {key: 'odds', label: 'Chance', sort: (entry) => entry.better === 'red' ? entry.chance : 1 - entry.chance, format: (entry) => percent(entry.better === 'red' ? entry.chance : 1 - entry.chance)},
        {key: 'swing', label: 'Places', title: 'How much better you finish on average if they win', format: (entry) => '+' + one(entry.swing)},
      ], {id: 'root-' + event.sku + mine, sort: 'swing', down: true}));
    }
    function upcoming() {
      const people = new Map();
      for (const entry of over ? [] : left) for (const [list, side] of [[entry.partners, 'With'], [entry.rivals, 'Against']]) for (const number of list) {
        if (number !== mine) people.set(number + side, {number, side, when: entry, at: left.indexOf(entry)});
      }
      if (!people.size) return '';
      const seen = globalThis.solarScout?.teamsAt(event.sku, season) || new Map(), written = (number) => [saved.notes[number], seen.get(number)?.notes.at(-1)].filter(Boolean).join('. ');
      const before = new Map(), toSee = (entry) => { const key = entry.number + entry.side; if (!before.has(key)) before.set(key, seeBefore(matches, entry.number, entry.when.match, mine)); return before.get(key); };
      return block('Upcoming partners and opponents', '', S.table([...people.values()], [
        {...C.teamColumn(season), format: (entry) => teamLink(entry.number, season) + '<small>' + escape(name(entry.number)) + '</small>'},
        {key: 'at', label: 'Match', text: true, low: true, format: (entry) => escape(entry.when.match.name)}, {key: 'side', label: 'Role', text: true, format: (entry) => entry.side === 'With' ? 'Partner' : 'Opponent'},
        {key: 'see', label: 'See them in', title: 'Their matches before this one that you are not in', text: true, sort: (entry) => -toSee(entry).length, file: (entry) => toSee(entry).map((match) => match.name).join(', '), format: (entry) => toSee(entry).slice(0, 3).map((match) => '<button type="button" class="match-label match-name" data-open-match="' + rememberMatch(match, season) + '" title="' + escape(clock(startOf(match))) + '">' + escape(shortMatch(match)) + '</button>').join('<span class="muted">, </span>') || '—'},
        {key: 'rank', label: 'Rank', low: true, sort: (entry) => rows.get(entry.number)?.rank ?? null, format: (entry) => shown(rows.get(entry.number)?.rank ?? -1)},
        {key: 'rating', label: 'OpenSkill', sort: (entry) => board?.get(entry.number)?.skill?.rating ?? null, format: (entry) => one(board?.get(entry.number)?.skill?.rating)},
        {key: 'opr', label: 'OPR', sort: (entry) => rate(entry.number)?.opr ?? null, format: (entry) => one(rate(entry.number)?.opr)}, {key: 'dpr', label: 'DPR', low: true, sort: (entry) => rate(entry.number)?.dpr ?? null, format: (entry) => one(rate(entry.number)?.dpr)},
        {key: 'high', label: 'High', title: 'Highest alliance score this season', sort: (entry) => teams?.get(entry.number)?.high ?? null, format: (entry) => whole(teams?.get(entry.number)?.high)},
        {key: 'auto', label: 'Auto', title: 'Share of autonomous periods won this season', sort: (entry) => teams?.get(entry.number)?.autoPoints ?? null, format: (entry) => autoText(teams?.get(entry.number)?.autoPoints, season)},
        {key: 'note', label: 'Your note', text: true, sort: (entry) => written(entry.number) ? 0 : 1, format: (entry) => escape(written(entry.number) || '—')},
      ], {id: 'ahead-' + event.sku + mine, sort: 'at', limit: 24}));
    }
  }
  holder.onchange = (change) => { if (change.target.matches('[data-mine]')) { saved.mine = change.target.value; store(); open(holder, data); } };
  holder.onclick = async (click) => {
    const alerts = click.target.closest('[data-alerts]');
    if (alerts) {
      if (alertsFor === mine + event.sku) alertsFor = '';
      else if (await Notification.requestPermission().catch(() => '') === 'granted') alertsFor = mine + event.sku;
      else { alerts.textContent = 'Allow notifications for this site first'; return; }
      alerts.setAttribute('aria-pressed', String(Boolean(alertsFor)));
      alerts.textContent = alertsFor ? 'Alerts on' : 'Alert me before matches';
      remindAll(holder, toPlay, event);
      return;
    }
    if (click.target.closest('[data-own-calendar]')) { S.saveFile(mine + '-' + event.sku + '.ics', matchesFile(event, toPlay, mine, location.origin + '/event/' + encodeURIComponent(event.sku) + '#myteam'), 'text/calendar;charset=utf-8'); return; }
    const list = click.target.closest('[data-schedule-text]');
    if (list) { navigator.clipboard.writeText(globalThis.solarReport.scheduleText(event, teamMatches(matches, mine, board).filter((entry) => !entry.done), mine, location.origin + '/event/' + encodeURIComponent(event.sku) + '?season=' + season + '#myteam')).then(() => { list.textContent = 'Copied'; }, () => { list.textContent = 'Could not copy'; }).then(() => setTimeout(() => { list.textContent = 'Copy schedule'; }, 1800)); return; }
    const words = click.target.closest('[data-event-text]');
    if (words) { navigator.clipboard.writeText(globalThis.solarReport.eventText(data, teamMatches(matches, mine, board), mine, location.origin + '/event/' + encodeURIComponent(event.sku) + '?season=' + season)).then(() => { words.textContent = 'Copied'; setTimeout(() => { words.textContent = 'Copy summary'; }, 1800); }, () => { words.textContent = 'Could not copy'; }); return; }
    if (click.target.closest('[data-event-paper]')) { globalThis.solarReport.print(data, teamMatches(matches, mine, board), mine); return; }
    if (click.target.closest('[data-sheets]')) { printSheets(data, toPlay, mine, saved); return; }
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
    remindAll(holder, toPlay, event);
  }, 10000);
}

// ---- Alliance selection ----
// How many alliances events of each size really make: 16 from 32 teams, 12 from 24, otherwise up to 8.
// FTC's manual sets them: 2 up to 10 teams, 4 up to 20, 6 up to 40, then 8.
const allianceCount = (teams, ftc = false) => ftc ? teams <= 10 ? 2 : teams <= 20 ? 4 : teams <= 40 ? 6 : 8 : teams >= 32 ? 16 : teams >= 24 ? 12 : Math.min(8, Math.floor(teams / 2));
// Seeds in bracket order: 1 meets 8, 4 meets 5, and 1 and 2 can only meet in the final.
function bracketOrder(size) {
  let order = [1];
  while (order.length < size) { const next = order.length * 2 + 1; order = order.flatMap((seed) => [seed, next - seed]); }
  return order;
}
// Each alliance's exact chance to reach the semifinals, reach the final and win, given win(a, b).
// Top seeds without an opponent move on, as they do at events with 12 alliances. [last]: the same for the
// final, where it is not a single match.
const ofThree = (chance) => chance * chance * (3 - 2 * chance);
// Signature events and Worlds play the final best of three; elsewhere it is one match, at 430 of 460 events this season.
const longFinal = (event) => !isFtc(event.seasonId) && ['Signature', 'Worlds'].includes(S.eventLevel(event.name));
function titleOdds(count, win, last = win) {
  const size = 2 ** Math.ceil(Math.log2(Math.max(1, count))), reach = Array.from({length: count}, () => ({semis: 0, final: 0, title: 0}));
  let places = bracketOrder(size).map((seed) => seed <= count ? new Map([[seed - 1, 1]]) : new Map());
  const note = () => { for (const place of places) for (const [who, chance] of place) { if (places.length <= 4) reach[who].semis = Math.max(reach[who].semis, chance); if (places.length <= 2) reach[who].final = Math.max(reach[who].final, chance); if (places.length === 1) reach[who].title = chance; } };
  note();
  while (places.length > 1) {
    const next = [];
    for (let at = 0; at < places.length; at += 2) {
      const [a, b] = [places[at], places[at + 1]], through = new Map();
      if (!a.size || !b.size) { next.push(a.size ? a : b); continue; }
      for (const [x, px] of a) for (const [y, py] of b) {
        const wins = (places.length === 2 ? last : win)(x, y);
        through.set(x, (through.get(x) || 0) + px * py * wins);
        through.set(y, (through.get(y) || 0) + px * py * (1 - wins));
      }
      next.push(through);
    }
    places = next;
    note();
  }
  return reach;
}
// FTC's double elimination: each match as its two sides, a seed or the winner (W) or loser (L) of an earlier
// match, up to the two that meet in the final. The same at all 197 events played by Dec 27, 2026.
const DOUBLE = Object.fromEntries(Object.entries({
  2: '1 2',
  4: '1 4, 2 3, L1 L2, W1 W2, L4 W3, W4 W5',
  6: '4 5, 3 6, 1 W1, 2 W2, L3 L2, L4 L1, W3 W4, W6 W5, L7 W8, W7 W9',
  8: '1 8, 4 5, 2 7, 3 6, L1 L2, L3 L4, W1 W2, W3 W4, L7 W6, L8 W5, W7 W8, W10 W9, L11 W12, W11 W13',
}).map(([count, games]) => [count, games.split(', ').map((game) => game.split(' ').map((side) => /\d+$/.test(side) && !/^[WL]/.test(side) ? {seed: Number(side) - 1} : {won: side[0] === 'W', game: Number(side.slice(1)) - 1}))]));
// The same chances for it. Here "semis" is a place among the first four.
// [known]: who won the matches played so far, by their place in the list; the second final comes last.
function doubleOdds(count, win, known = []) {
  const games = DOUBLE[count], reach = Array.from({length: count}, () => ({semis: 0, final: 0, title: 0})), last = games.length - 1, results = [];
  const chance = Array.from({length: count}, (_, a) => Array.from({length: count}, (_, b) => a === b ? 0 : win(a, b)));
  const play = (at, share, lost, out) => {
    const [a, b] = games[at].map((side) => side.seed ?? results[side.game][side.won ? 0 : 1]);
    if (at === last) {
      const p = chance[a][b];
      // Two alliances play best of three. Otherwise [a] is unbeaten, so [b] has to win twice.
      const title = count === 2 ? ofThree(p) : known[at] === a ? 1 : known[at] === b ? known[at + 1] === undefined ? p : Number(known[at + 1] === a) : 1 - (1 - p) ** 2;
      for (const [who, wins] of [[a, title], [b, 1 - title]]) { reach[who].title += share * wins; reach[who].final += share; reach[who].semis += share; }
      return;
    }
    for (const [winner, loser] of [[a, b], [b, a]]) {
      const now = share * (known[at] === undefined ? chance[winner][loser] : Number(known[at] === winner));
      if (now < 1e-7) continue;
      results[at] = [winner, loser];
      const gone = lost & 1 << loser ? out + 1 : out;
      if (gone > out && count - gone < 4) reach[loser].semis += now;
      play(at + 1, now, lost | 1 << loser, gone);
    }
  };
  play(0, 1, 0, 0);
  return reach;
}
// Goes down the ranking: the best team left leads, and takes the partner that was chosen for it, or
// the strongest one left. [picks] holds the choices by captain.
function selection(ranked, count, picks, strength) {
  const left = [...ranked], alliances = [];
  while (alliances.length < count && left.length > 1) {
    const captain = left.shift(), chosen = left.includes(picks[captain]);
    const partner = chosen ? picks[captain] : left.reduce((best, team) => strength(team) > strength(best) ? team : best);
    left.splice(left.indexOf(partner), 1);
    alliances.push({captain, partner, chosen, open: [partner, ...left]});
  }
  return {alliances, left};
}
// Every captain that could pick [team], with the alliances that would follow: nobody else takes it first.
function captainsFor(ranked, count, picks, strength, team) {
  const others = Object.fromEntries(Object.entries(picks).filter(([, partner]) => partner !== team)), last = (number) => number === team ? -Infinity : strength(number);
  return ranked.slice(0, Math.max(0, ranked.indexOf(team))).flatMap((captain) => {
    const {alliances} = selection(ranked, count, {...others, [captain]: team}, last), seat = alliances.findIndex((row) => row.captain === captain && row.partner === team);
    return seat < 0 ? [] : [{captain, seat, alliances}];
  });
}
// ---- Who is likely to win an event that has not started ----
// Plays the whole event [runs] times: a random schedule, the ranking, alliance selection and the
// playoffs. Every run draws each team's true strength from what it adds to a score and how sure
// that is. The three constants were chosen on 65 events before Nov 14, 2026 and checked once on the
// 143 after it: teams given 14% won 14% of the time, those given 26% won 29%. FTC's events, with their own
// bracket, came out right with the same constants: on 27 from Dec 12, 2026 on, 26% won 24% and 43% won 45%.
const RULES = {vex: {form: .1, luck: .55, upset: .03, rounds: 7}, ftc: {form: .1, luck: .55, upset: .03, rounds: 5, double: true}};
const chances = new Map();
// Returns team number → {title, final, semis, picked, top, low, mid, high}: chances to get that far, and the
// seeds it lands between in 8 of 10 runs; and who it ends up playing with.
function playOut(...asked) {
  const work = playing(...asked);
  for (;;) { const step = work.next(); if (step.done) return step.value; }
}
// The same a little at a time, so that a phone can scroll and draw in between.
async function playOutSoon(...asked) {
  const work = playing(...asked);
  for (let since = performance.now(); ;) {
    const step = work.next();
    if (step.done) return step.value;
    if (performance.now() - since > 10) { await new Promise((done) => setTimeout(done)); since = performance.now(); }
  }
}
function* playing(teams, runs = 2000, rules = RULES.vex) {
  const {form: FORM, luck: LUCK, upset: UPSET, rounds: ROUNDS, double} = rules, key = [FORM, LUCK, UPSET, ROUNDS, double, ...teams.map((team) => team.number + ':' + team.value)].join();
  if (chances.has(key)) return chances.get(key);
  const size = teams.length, count = allianceCount(size, double), places = bracketOrder(2 ** Math.ceil(Math.log2(Math.max(1, count))));
  const means = teams.map((team) => team.value), spreads = teams.map((team) => Math.hypot(Math.sqrt(team.doubt), FORM));
  let seed = 204, spare = null;
  const random = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const bell = () => {
    if (spare !== null) { const value = spare; spare = null; return value; }
    const far = Math.sqrt(-2 * Math.log(1 - random())), turn = 2 * Math.PI * random();
    spare = far * Math.sin(turn);
    return far * Math.cos(turn);
  };
  const beats = (edge) => random() < UPSET ? random() < .5 : edge + LUCK * bell() > 0;
  const skill = new Float64Array(size), points = new Float64Array(size), titles = new Uint32Array(size), finals = new Uint32Array(size), semis = new Uint32Array(size), picked = new Uint32Array(size), seeds = new Uint16Array(size * size), pairs = new Uint16Array(size * size), order = teams.map((_, at) => at), spots = teams.map((_, at) => at);
  const schedule = new Int32Array(size * ROUNDS), taken = new Uint8Array(size);
  for (let run = 0; run < runs; run++) {
    if (run % 20 === 19) yield;
    for (let at = 0; at < size; at++) { skill[at] = means[at] + spreads[at] * bell(); points[at] = .9 * random(); }
    for (let round = 0; round < ROUNDS; round++) {
      for (let at = size - 1; at > 0; at--) { const other = Math.floor(random() * (at + 1)), held = spots[at]; spots[at] = spots[other]; spots[other] = held; }
      for (let at = 0; at < size; at++) schedule[round * size + at] = spots[at];
    }
    for (let at = 0; at + 3 < schedule.length; at += 4) {
      const a = schedule[at], b = schedule[at + 1], c = schedule[at + 2], d = schedule[at + 3];
      if (beats(skill[a] + skill[b] - skill[c] - skill[d])) { points[a]++; points[b]++; } else { points[c]++; points[d]++; }
    }
    order.sort((a, b) => points[b] - points[a]);
    for (let at = 0; at < size; at++) seeds[order[at] * size + at]++;
    // The same as selection() above: the best team left leads and takes the strongest one left.
    const alliances = [];
    taken.fill(0);
    for (let at = 0; at < size && alliances.length < count; at++) {
      const captain = order[at];
      if (taken[captain]) continue;
      taken[captain] = 1;
      let partner = -1;
      for (let next = at + 1; next < size; next++) if (!taken[order[next]] && (partner < 0 || skill[order[next]] > skill[partner])) partner = order[next];
      if (partner < 0) break;
      taken[partner] = 1;
      alliances.push([captain, partner]);
      picked[captain]++; picked[partner]++;
      pairs[captain * size + partner]++; pairs[partner * size + captain]++;
    }
    const edge = (first, second) => skill[first[0]] + skill[first[1]] - skill[second[0]] - skill[second[1]];
    if (double) {
      const games = DOUBLE[alliances.length], results = [], losses = new Uint8Array(alliances.length);
      if (!games) continue;
      let out = 0;
      games.forEach((game, at) => {
        const [a, b] = game.map((side) => side.seed ?? results[side.game][side.won ? 0 : 1]), lead = edge(alliances[a], alliances[b]);
        let won = beats(lead);
        if (at === games.length - 1) {
          if (alliances.length === 2) { const again = beats(lead); if (again !== won) won = beats(lead); } else if (!won) won = beats(lead);
          for (const side of [a, b]) for (const team of alliances[side]) { finals[team]++; semis[team]++; }
          for (const team of alliances[won ? a : b]) titles[team]++;
          return;
        }
        const loser = won ? b : a;
        results[at] = won ? [a, b] : [b, a];
        if (++losses[loser] === 2 && alliances.length - ++out < 4) for (const team of alliances[loser]) semis[team]++;
      });
      continue;
    }
    let left = places.map((seedAt) => alliances[seedAt - 1] || null);
    while (left.length > 1) {
      const next = [], stage = left.length === 4 ? semis : left.length === 2 ? finals : null;
      if (stage) for (const pair of left) for (const at of pair || []) stage[at]++;
      for (let at = 0; at < left.length; at += 2) {
        const [first, second] = [left[at], left[at + 1]];
        if (!first || !second) { next.push(first || second); continue; }
        const lead = edge(first, second);
        // The final as best of three, also where it is one match: on 135 past events that came out no worse.
        let won = beats(lead);
        if (left.length === 2) { const again = beats(lead); if (again !== won) won = beats(lead); }
        next.push(won ? first : second);
      }
      left = next;
    }
    for (const at of left[0] || []) titles[at]++;
  }
  const result = new Map(teams.map((team, at) => {
    let sum = 0, low = 0, mid = 0, high = 0, top = 0;
    for (let place = 0; place < size; place++) {
      sum += seeds[at * size + place];
      if (place < 8) top = sum;
      if (!low && sum >= .1 * runs) low = place + 1;
      if (!mid && sum >= .5 * runs) mid = place + 1;
      if (!high && sum >= .9 * runs) high = place + 1;
    }
    const partners = () => teams.map((other, to) => ({number: other.number, share: pairs[at * size + to] / Math.max(1, picked[at])})).filter((row) => row.share > 0).sort((a, b) => b.share - a.share);
    return [team.number, {title: titles[at] / runs, final: finals[at] / runs, semis: semis[at] / runs, picked: picked[at] / runs, top: top / runs, low, mid, high, partners}];
  }));
  chances.set(key, result);
  return result;
}
const titleChances = (teams, runs) => new Map([...playOut(teams, runs)].map(([number, row]) => [number, row.title]));
// Only for the kind of event it was checked on: one division, at least 12 teams, and at least half
// of them with results this season. Returns what playOut does, or null.
const outlook = (event, numbers, board) => { const field = fieldOf(event, numbers, board); return field && playOut(...field); };
const outlookSoon = async (event, numbers, board) => { const field = fieldOf(event, numbers, board); return field && playOutSoon(...field); };
function fieldOf(event, numbers, board) {
  const known = numbers.filter((number) => board?.get(number)?.skill?.matches > 0).length;
  const ftc = isFtc(event.seasonId);
  if (ftc && !/^(qualifier|league tournament|championship|super qualifier|premier)/i.test(event.kind || '')) return null;
  if (!board?.size || !board.form || numbers.length < 12 || known < numbers.length / 2 || event.divisions?.length > 1 || ['League', 'Skills only', 'Worlds'].includes(S.eventLevel(event.name))) return null;
  const strengths = [...board.form.teams.values()].some((team) => Number.isFinite(team.strength));
  // Always in the same order, so that every page gives the same odds.
  return [[...numbers].sort(byNumber).map((number) => { const team = S.formOf(board.form.teams, String(number).toUpperCase(), Date.parse(event.start || '') || Date.now()); return {number, doubt: team.doubt, value: strengths ? S.powerOf(team) : team.value}; }), 2000, ftc ? RULES.ftc : RULES.vex];
}
const favorites = (event, numbers, board) => { const rows = outlook(event, numbers, board); return rows && new Map([...rows].map(([number, row]) => [number, row.title])); };
// The average alliance score to expect. On 143 past events it was 5 points off on average.
function expectedAverage(event, numbers, board) {
  const values = numbers.map((number) => S.formOf(board.form.teams, String(number).toUpperCase(), Date.parse(event.start || '') || Date.now()).value);
  return S.expectedScore([{value: S.mean(values), doubt: 0}, {value: S.mean(values), doubt: 0}], board.form.usual);
}
const span = (row) => row.low === row.high ? '#' + row.low : '#' + row.low + ' to ' + row.high;
// The teams [mine] already played this season among [numbers]: how often with and against, and how it went.
function met(matches, mine, numbers) {
  const here = new Set(numbers), found = new Map();
  for (const entry of teamMatches(matches || [], mine, null)) if (entry.done) for (const [list, side] of [[entry.partners, 'with'], [entry.rivals, 'against']]) for (const number of list) {
    if (!here.has(number) || number === mine) continue;
    if (!found.has(number)) found.set(number, {number, with: [0, 0], against: [0, 0]});
    Object.assign(found.get(number), {last: entry.match, own: entry.own, other: entry.other});
    if (entry.own !== entry.other) found.get(number)[side][entry.own > entry.other ? 0 : 1]++;
  }
  return found;
}
// A team's matches of this season so far: null until the season's match list is here.
const pastSeasons = new Map();
const pastMatches = (season) => Promise.all([globalThis.solarResearch?.games(season), recentApi('events', {seasonId: season}, 10).catch(() => [])]).then(([found, calendar]) => {
  if (found) pastSeasons.set(Number(season), {...found, names: new Map((calendar || []).map((event) => [event.sku, event.name]))});
  return found;
}).catch(() => null);
function pastOf(season, team) {
  const found = pastSeasons.get(Number(season));
  return found ? (found.byTeam.get(team) || []).map((game) => globalThis.solarResearch.asMatch(game, {name: found.names.get(game.sku) || ''})) : null;
}
// Before the first match: how far each team is likely to get.
function outlookBlock(event, rows, board, mine, title = 'Event odds') {
  if (!rows) return '';
  const season = event.seasonId, list = [...rows].map(([number, row]) => ({number, ...row}));
  const cell = (key) => (row) => likely(row[key]);
  return block(title, '', S.table(list, [
    {...C.teamColumn(season), format: (row) => teamLink(row.number, season) + '<small>' + escape(board.get(row.number)?.teamName || '') + '</small>'},
    {key: 'mid', label: 'Seed', title: 'Where it is likely to rank after qualifications', low: true, format: span},
    {key: 'top', label: 'Top 8', title: 'Chance to be a top 8 seed', format: cell('top')},
    {key: 'picked', label: 'Playoffs', title: 'Chance to play in the playoffs, as a captain or a partner', format: cell('picked')},
    {key: 'semis', label: isFtc(season) ? 'Top 4' : 'Semifinals', title: isFtc(season) ? 'Chance to finish the playoffs among the first four alliances' : '', format: cell('semis')}, {key: 'final', label: 'Final', format: cell('final')},
    {key: 'title', label: 'Wins it', format: (row) => '<b>' + likely(row.title) + '</b>'},
  ], {id: 'outlook-' + event.sku, sort: 'title', down: true, limit: 16, rowAttributes: (row) => row.number === mine ? 'class="own"' : ''}));
}
const pastWords = (row) => row ? [row.with[0] + row.with[1] ? row.with.join('–') + ' with you' : '', row.against[0] + row.against[1] ? row.against.join('–') + ' against' : ''].filter(Boolean).join(', ') : '';
// The season's matches came after the page: say it on what is shown already.
function fillPast(rows, season, mine) {
  const known = met(pastOf(season, mine), mine, [...rows.keys()]);
  document.querySelectorAll('.own-outlook').forEach((block) => { if (block.dataset.outlookOf === mine) block.querySelectorAll('small[data-past]').forEach((small) => { const words = pastWords(known.get(small.dataset.past)); if (words) small.textContent = words; }); });
}
// The same for one team: its own chances, who it may play with, and who stands in the way.
function ownOutlook(event, rows, board, mine, matches, title) {
  const own = rows?.get(mine);
  if (!own) return '';
  const season = event.seasonId || '';
  matches ||= pastOf(season, mine);
  if (!matches) pastMatches(season).then((found) => { if (found) fillPast(rows, season, mine); });
  const known = met(matches, mine, [...rows.keys()]);
  const steps = [['Playoffs', own.picked], [isFtc(season) ? 'Top 4' : 'Semifinals', own.semis], ['Final', own.final], ['Wins it', own.title]];
  const rivals = [...rows].filter(([number]) => number !== mine).sort((a, b) => b[1].title - a[1].title).slice(0, 5);
  const past = (number) => pastWords(known.get(number));
  const list = (title, items) => '<div><h3>' + title + '</h3><ol class="team-list">' + items.join('') + '</ol></div>';
  return '<section class="stat-block own-outlook" data-outlook-of="' + escape(mine) + '"><h2>' + (title || escape(mine) + ' here') + '</h2><div class="outlook-steps"><div><b>' + span(own) + '</b><small>Likely seed</small></div>' +
    steps.map(([label, value]) => '<div><b>' + likely(value) + '</b><i><u style="width:' + (100 * value).toFixed(1) + '%"></u></i><small>' + label + '</small></div>').join('') + '</div>' +
    '<div class="outlook-lists">' + list('Likely partners', own.partners().slice(0, 5).map((row) => '<li>' + teamLink(row.number, season) + '<small data-past="' + escape(row.number) + '">' + escape(past(row.number) || board.get(row.number)?.teamName || '') + '</small><b>' + likely(row.share) + '</b></li>')) +
    list('Teams to beat', rivals.map(([number, row]) => '<li>' + teamLink(number, season) + '<small data-past="' + escape(number) + '">' + escape(past(number) || board.get(number)?.teamName || '') + '</small><b>' + likely(row.title) + '</b></li>')) + '</div></section>';
}
const likely = (value) => value < .01 ? '<1%' : value > .99 ? '>99%' : Math.round(100 * value) + '%';
function favoritesBlock(event, chance, board, mine) {
  if (!chance) return '';
  const rows = [...chance].sort((a, b) => b[1] - a[1]), shownRows = rows.slice(0, 10);
  const most = rows[0][1];
  return block('Favorites', 'Chance to win. Adds up to 200% because two teams win.',
    '<ol class="favorites-list">' + shownRows.map(([number, value]) => '<li' + (number === mine ? ' class="mine"' : '') + '><span>' + teamLink(number, event.seasonId) + '<small>' + escape(board.get(number)?.teamName || '') + '</small></span><i><u style="width:' + (100 * value / most).toFixed(1) + '%"></u></i><b>' + likely(value) + '</b></li>').join('') +
    '</ol>');
}
// Before the first match: the teams in the order Solar expects them to finish qualifications.
function guessedRanking(event, roster, board) {
  const rows = outlook(event, roster.map((team) => team.number), board);
  return rows ? [...rows].sort(([, a], [, b]) => a.mid - b.mid || b.top - a.top || b.title - a.title).map(([number], index) => ({rank: index + 1, team: {number}})) : [];
}
// How strong the teams of an event are, and the chances of a set of alliances.
function judge(standings, board, ftc, long = false) {
  const own = new Map(standings.map((row) => [row.team.number, row]));
  const skill = (number) => { const known = S.teamOf(board, number) || own.get(number)?.skill; return Number.isFinite(known?.mean) && Number.isFinite(known?.uncertainty) ? known : {mean: 25, uncertainty: 25 / 3, rating: 0}; };
  // A team without season ratings still gets a starting value, so every pair is compared the same way.
  const sided = (number) => { const known = skill(number); return board?.form && !Number.isFinite(known.value) ? {...known, ...S.formOf(board.form.teams, number, Date.now())} : known; };
  const strength = (number) => { const known = sided(number); return Number.isFinite(known.value) ? S.powerOf(known) : known.rating ?? 0; }, pair = (row) => [sided(row.captain), sided(row.partner)];
  return {strength, chanceOf: (one, other) => S.winChance(one.map(sided), other.map(sided)), oddsOf: (alliances) => { const win = (a, b) => S.winChance(pair(alliances[a]), pair(alliances[b])); return ftc && DOUBLE[alliances.length] ? doubleOdds(alliances.length, win) : titleOdds(alliances.length, win, long ? (a, b) => ofThree(win(a, b)) : win); }};
}
// A captain's best partners, or for anybody else the best captains to play for, and how far they would get.
function offersFor(ranked, {count, picks}, mine, {strength, oddsOf}) {
  if (!ranked.includes(mine)) return {leads: false, offers: [], goal: 'title'};
  const {alliances} = selection(ranked, count, picks, strength), at = alliances.findIndex((row) => row.captain === mine), leads = at >= 0;
  const offers = leads ? alliances[at].open.map((number) => ({number, odds: oddsOf(selection(ranked, count, {...picks, [mine]: number}, strength).alliances)[at]})) :
    captainsFor(ranked, count, picks, strength, mine).map((row) => ({number: row.captain, odds: oddsOf(row.alliances)[row.seat]}));
  // For teams that hardly ever win it all, how far they get says more.
  const goal = ['title', 'final', 'semis'].find((key) => Math.max(0, ...offers.map((row) => row.odds?.[key] ?? 0)) >= .02) || 'title';
  return {leads, goal, offers: offers.sort((a, b) => (b.odds?.[goal] ?? 0) - (a.odds?.[goal] ?? 0) || (b.odds?.title ?? 0) - (a.odds?.title ?? 0)).slice(0, 8)};
}
const reach = (goal, ftc) => ({title: 'win it all', final: 'reach the final', semis: ftc ? 'reach the top 4' : 'reach the semifinals'})[goal];
const chanceText = (value) => value >= .995 ? '>99%' : value < .005 ? '<1%' : Math.round(100 * value) + '%';
function planner(holder, {event, standings, board, trends, guessed = false, actual = []}) {
  const saved = T.savedPicks(event), season = event.seasonId, ftc = isFtc(season);
  let ranked = standings.filter((row) => row.rank > 0).sort((a, b) => a.rank - b.rank).map((row) => row.team.number);
  const rank = new Map(ranked.map((number, index) => [number, index + 1]));
  if (ranked.length < 4) { holder.innerHTML = '<p class="status">Playoff pairings have not been posted.</p>'; return; }
  const real = actual.length && actual.every((row) => row.teams.length === 2) ? {count: actual.length, picks: Object.fromEntries(actual.map((row) => row.teams))} : null;
  // A plan made before the playoffs is kept apart from changes to the real alliances.
  const key = (real ? 'solar-what-if:' : guessed ? 'solar-mock:' : 'solar-alliances:') + event.sku;
  if (!rank.has(saved.mine) && rank.has(globalThis.solarProfile?.team)) saved.mine = globalThis.solarProfile.team;
  if (real) {
    const took = new Set(actual.flatMap((row) => row.teams));
    // Teams that left before the selection can still be tried as partners, but were never captains.
    ranked = [...ranked.filter((number) => took.has(number)), ...ranked.filter((number) => !took.has(number))];
  }
  const fresh = () => real ? {count: real.count, picks: {...real.picks}} : {count: allianceCount(ranked.length, ftc), picks: {}};
  let state = fresh();
  try { state = {...state, ...JSON.parse(localStorage.getItem(key) || 'null')}; } catch {}
  const keep = () => { try { localStorage.setItem(key, JSON.stringify(state)); } catch {} };
  const {strength, oddsOf} = judge(standings, board, ftc, longFinal(event));
  const chance = chanceText;
  const draw = () => {
    const {alliances, left} = selection(ranked, state.count, state.picks, strength), odds = oddsOf(alliances);
    const mine = alliances.findIndex((row) => row.captain === saved.mine || row.partner === saved.mine), leads = mine >= 0 && alliances[mine].captain === saved.mine;
    const {offers, goal} = offersFor(ranked, state, saved.mine, {strength, oddsOf});
    const best = Math.max(...odds.map((row) => row.title), .01), touched = Object.keys(state.picks).length && JSON.stringify(state) !== JSON.stringify(fresh());
    holder.innerHTML = '<section class="stat-block"><h2>' + (real ? 'Try other alliances' : 'Alliance selection') + '</h2>' + (real ? '' : '<p class="stat-note">' + (guessed ? 'Solar’s guess of the ranking and the partners. Choose other partners to try them.' : 'Partners are guesses until you choose them.') + '</p>') +
      '<div class="pick-actions"><label>Alliances <select data-count>' + (ftc ? [2, 4, 6, 8].filter((value) => 2 * value <= ranked.length) : Array.from({length: Math.min(16, Math.floor(ranked.length / 2)) - 1}, (_, index) => index + 2)).map((value) => '<option' + (value === state.count ? ' selected' : '') + '>' + value + '</option>').join('') + '</select></label><label>Your team <select data-mine><option value="">Choose…</option>' + [...ranked].sort(byNumber).map((number) => '<option data-note="' + escape(board?.get(number)?.teamName || '') + '"' + (number === saved.mine ? ' selected' : '') + '>' + escape(number) + '</option>').join('') + '</select></label>' + (touched ? '<button type="button" data-start-over>Start over</button>' : '') + '</div>' +
      '<div class="table-wrap"><table class="planner"><thead><tr><th scope="col">Seed</th><th scope="col">Captain</th><th scope="col">Partner</th><th scope="col" class="numeric">' + (ftc ? 'Top 4' : 'Semifinals') + '</th><th scope="col" class="numeric">Final</th><th scope="col">Wins it all</th></tr></thead><tbody>' + alliances.map((row, index) =>
        '<tr' + (index === mine ? ' class="own"' : '') + '><td>' + (index + 1) + '</td><td>' + teamLink(row.captain, season) + '<small>#' + rank.get(row.captain) + '</small></td><td><select data-partner="' + escape(row.captain) + '" class="' + (row.chosen ? 'chosen' : '') + '" aria-label="Partner of ' + escape(row.captain) + '">' + row.open.map((number) => '<option value="' + escape(number) + '"' + (number === row.partner ? ' selected' : '') + '>' + escape(number) + ' (#' + rank.get(number) + ')</option>').join('') + '</select></td>' +
        '<td class="numeric">' + chance(odds[index].semis) + '</td><td class="numeric">' + chance(odds[index].final) + '</td><td class="title-odds"><i style="width:' + (62 * odds[index].title / best).toFixed(1) + '%"></i><b>' + chance(odds[index].title) + '</b></td></tr>').join('') + '</tbody></table></div>' +
      (left.length ? '<p class="stat-note">Not picked: ' + left.length + (left.length === 1 ? ' team' : ' teams') + '</p>' : '') + '</section>' +
      (offers.length > 1 ? block('Best ' + (leads ? 'partners' : 'captains') + ' for ' + escape(saved.mine), 'Chance to ' + reach(goal, ftc) + ' together', '<ol class="team-list">' + offers.map((row) => '<li>' + teamLink(row.number, season) + '<small>#' + rank.get(row.number) + ' here</small><b>' + chance(row.odds?.[goal] ?? 0) + '</b></li>').join('') + '</ol>') : '');
  };
  draw();
  holder.onchange = (change) => {
    const {target} = change;
    if (target.matches('[data-count]')) state.count = Number(target.value);
    else if (target.matches('[data-partner]')) state.picks[target.dataset.partner] = target.value;
    else if (target.matches('[data-mine]')) { saved.mine = target.value; try { localStorage.setItem('solar-picks:' + event.sku, JSON.stringify(saved)); } catch {} }
    else return;
    const again = target.dataset.partner ? '[data-partner="' + CSS.escape(target.dataset.partner) + '"]' : target.matches('[data-count]') ? '[data-count]' : '[data-mine]';
    if (!target.matches('[data-mine]')) keep();
    draw();
    holder.querySelector(again)?.focus({preventScroll: true});
  };
  holder.onclick = (click) => {
    if (!click.target.closest('[data-start-over]')) return;
    state = fresh();
    try { localStorage.removeItem(key); } catch {}
    draw();
  };
}
globalThis.solarMatchday = {judge, chanceText, longFinal, seeBefore, guessedRanking, calendarFile, matchesFile, sheetsHtml, restBefore, open, until, teamMatches, nextMatch, remindAll, allianceCount, bracketOrder, titleOdds, doubleOdds, playOut, RULES, selection, captainsFor, titleChances, favorites, outlook, outlookSoon, playOutSoon, outlookBlock, ownOutlook, expectedAverage, met, span, favoritesBlock, likely, planner};
})();
