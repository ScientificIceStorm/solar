// Tools: a practice tournament. Makes a fair schedule for any teams, takes the scores and keeps the
// standings. Everything stays on this device.
globalThis.solarScrimmage = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting;
const KEY = 'solar-scrimmage', MOST = 64, clean = (text) => String(text || '').replace(/\s+/g, ' ').trim().slice(0, 24);
const namesOf = (text) => [...new Set(String(text || '').split(/[\n,;]+/).map(clean).filter(Boolean))].slice(0, MOST);
// The same seed always gives the same schedule.
function dice(seed) { let state = seed >>> 0 || 1; return () => { state = (state + 0x6D2B79F5) >>> 0; let mixed = Math.imul(state ^ state >>> 15, 1 | state); mixed = mixed + Math.imul(mixed ^ mixed >>> 7, 61 | mixed) ^ mixed; return ((mixed ^ mixed >>> 14) >>> 0) / 4294967296; }; }
// [count] teams, [each] matches a team, two a side: [[red, red, blue, blue]…] as places in the list. A few teams
// play once more when the numbers do not divide. Starts from a random order and keeps every swap that
// repeats fewer partners and rivals or gives more rest.
function schedule(count, each, seed = 1) {
  if (count < 4) return [];
  const roll = dice(seed), total = Math.ceil(count * each / 4), slots = [], pairs = count * count;
  const shuffled = () => { const list = Array.from({length: count}, (_, at) => at); for (let at = count - 1; at > 0; at--) { const other = Math.floor(roll() * (at + 1)); [list[at], list[other]] = [list[other], list[at]]; } return list; };
  while (slots.length < total * 4) slots.push(...shuffled());
  slots.length = total * 4;
  const rest = Math.max(1, Math.min(4, Math.floor(count / 4) - 1));
  const partners = new Int16Array(pairs), rivals = new Int16Array(pairs);
  function cost() {
    partners.fill(0); rivals.fill(0);
    let sum = 0;
    const last = new Int32Array(count).fill(-99);
    for (let match = 0; match < total; match++) {
      const [a, b, c, d] = [slots[match * 4], slots[match * 4 + 1], slots[match * 4 + 2], slots[match * 4 + 3]];
      if (a === b || a === c || a === d || b === c || b === d || c === d) sum += 5000;
      // Each repeat costs more than the one before.
      for (const [one, two] of [[a, b], [c, d]]) sum += 14 * (partners[one < two ? one * count + two : two * count + one]++) ** 2;
      for (const one of [a, b]) for (const two of [c, d]) sum += 5 * (rivals[one < two ? one * count + two : two * count + one]++) ** 2;
      for (const team of [a, b, c, d]) { const gap = match - last[team]; if (gap <= rest) sum += gap === 1 ? 40 : 8 * (rest + 1 - gap); last[team] = match; }
    }
    return sum;
  }
  let now = cost();
  const tries = Math.min(60000, Math.round(3.6e6 / total));
  for (let at = 0; at < tries && now > 0; at++) {
    const one = Math.floor(roll() * slots.length), two = Math.floor(roll() * slots.length);
    if (slots[one] === slots[two]) continue;
    [slots[one], slots[two]] = [slots[two], slots[one]];
    const next = cost(), heat = 12 * (1 - at / tries);
    if (next <= now || heat > .5 && next < now + 60 && roll() < Math.exp((now - next) / heat)) now = next; else [slots[one], slots[two]] = [slots[two], slots[one]];
  }
  return Array.from({length: total}, (_, match) => slots.slice(match * 4, match * 4 + 4));
}
// Points each team adds, from who was in each match: a least squares fit, pulled a little to the average
// so that a few matches already give something sensible.
function adds(games, count) {
  const played = games.filter((game) => game.score), mean = played.length ? S.mean(played.flatMap((game) => game.score)) / 2 : 0, guess = new Array(count).fill(mean), PULL = .35;
  const own = Array.from({length: count}, () => []);
  for (const {teams, score} of played) { own[teams[0]].push([teams[1], score[0]]); own[teams[1]].push([teams[0], score[0]]); own[teams[2]].push([teams[3], score[1]]); own[teams[3]].push([teams[2], score[1]]); }
  for (let round = 0; round < 200; round++) for (let team = 0; team < count; team++) guess[team] = (PULL * mean + own[team].reduce((sum, [mate, score]) => sum + score - guess[mate], 0)) / (PULL + own[team].length);
  return guess.map((value, team) => own[team].length ? value : null);
}
function standings(teams, games) {
  const worth = adds(games, teams.length), rows = teams.map((name, at) => ({name, at, played: 0, wins: 0, losses: 0, ties: 0, scored: 0, against: 0, best: 0, adds: worth[at]}));
  for (const {teams: four, score} of games) if (score) four.forEach((team, seat) => {
    const row = rows[team], side = seat < 2 ? 0 : 1, mine = score[side], other = score[1 - side];
    row.played++; row.scored += mine; row.against += other; row.best = Math.max(row.best, mine); row[mine > other ? 'wins' : mine < other ? 'losses' : 'ties']++;
  });
  for (const row of rows) { row.share = row.played ? (row.wins + row.ties / 2) / row.played : null; row.average = row.played ? row.scored / row.played : null; row.margin = row.played ? (row.scored - row.against) / row.played : null; }
  return rows.sort((a, b) => (b.share ?? -1) - (a.share ?? -1) || (b.margin ?? -999) - (a.margin ?? -999) || a.at - b.at).map((row, place) => ({...row, place: place + 1}));
}
const NEW = {names: '', each: 6, start: '', gap: 6, teams: [], games: []};
function load() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch {}
  const state = {...NEW, ...saved}, teams = Array.isArray(state.teams) ? state.teams.map(clean) : [], fits = (team) => Number.isInteger(team) && team >= 0 && team < teams.length;
  const number = (score) => Number.isInteger(score) && score >= 0 && score < 1000;
  return {...state, names: String(state.names).slice(0, 2000), teams, games: (Array.isArray(state.games) ? state.games : []).filter((game) => Array.isArray(game?.teams) && game.teams.length === 4 && game.teams.every(fits)).map((game) => ({teams: game.teams, typed: Array.isArray(game.typed) ? game.typed.map((score) => number(score) ? score : null) : [null, null]}))};
}
function open(body) {
  const state = load(), save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} };
  const scored = () => state.games.map((game) => ({...game, score: game.typed.every((score) => score !== null) ? game.typed : null}));
  const time = (at) => { const [hours, minutes] = String(state.start).split(':').map(Number); if (!state.start || !Number.isFinite(hours)) return ''; const all = hours * 60 + minutes + at * state.gap; return new Date(2026, 0, 1, Math.floor(all / 60) % 24, all % 60).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}); };
  body.innerHTML = '<div class="scrimmage"><form class="scrimmage-setup"><label class="wide">Teams<textarea rows="5" data-names spellcheck="false" placeholder="One team on each line">' + escape(state.names) + '</textarea></label>' +
    '<label>Matches each<select data-each aria-label="Matches each">' + [2, 3, 4, 5, 6, 7, 8, 10, 12].map((each) => '<option' + (each === Number(state.each) ? ' selected' : '') + '>' + each + '</option>').join('') + '</select></label><label>First match<input type="time" data-start value="' + escape(state.start) + '"></label>' +
    '<label>Minutes apart<select data-gap aria-label="Minutes apart">' + [3, 4, 5, 6, 7, 8, 10, 12, 15].map((gap) => '<option' + (gap === Number(state.gap) ? ' selected' : '') + '>' + gap + '</option>').join('') + '</select></label><div class="scrimmage-make"></div></form><div class="scrimmage-play"></div></div>';
  const make = body.querySelector('.scrimmage-make'), play = body.querySelector('.scrimmage-play');
  let sure = false;
  function button() {
    const names = namesOf(state.names), some = state.games.some((game) => game.typed.some((score) => score !== null));
    make.innerHTML = '<button class="solid-button"' + (names.length < 4 ? ' disabled' : '') + '>' + (sure ? 'Clear the scores and start again' : state.games.length ? 'New schedule' : 'Make schedule') + '</button><small>' + (names.length < 4 ? 'At least four teams' : names.length + ' teams, ' + Math.ceil(names.length * state.each / 4) + ' matches') + '</small>';
    return some;
  }
  function table() {
    const holder = play.querySelector('.scrimmage-table'), rows = standings(state.teams, scored());
    if (holder) holder.innerHTML = S.table(rows, [
      {key: 'place', label: '#', className: 'rank', low: true, format: (row) => String(row.place)}, {key: 'name', label: 'Team', text: true, format: (row) => '<b>' + escape(row.name) + '</b>'},
      {key: 'record', label: 'Record', sort: (row) => row.share, format: (row) => row.played ? C.record(row) : '—'}, {key: 'average', label: 'Average', format: (row) => C.one(row.average)}, {key: 'margin', label: 'Margin', format: (row) => row.margin === null ? '—' : C.signed(row.margin)},
      {key: 'adds', label: 'Adds', title: 'Points this team adds to its alliance', format: (row) => C.one(row.adds)}, {key: 'best', label: 'Best', format: (row) => row.played ? String(row.best) : '—'},
    ], {id: 'scrimmage', sort: 'place', limit: MOST});
  }
  function draw() {
    button();
    if (!state.games.length) { play.innerHTML = ''; return; }
    const side = (game, at) => game.teams.slice(at * 2, at * 2 + 2).map((team) => '<span>' + escape(state.teams[team]) + '</span>').join('');
    const box = (game, match, at) => '<input type="number" min="0" max="999" inputmode="numeric" class="' + (at ? 'blue' : 'red') + '" data-score="' + match + '" data-side="' + at + '" value="' + (game.typed[at] ?? '') + '" aria-label="' + (at ? 'Blue' : 'Red') + ' score, match ' + (match + 1) + '">';
    play.innerHTML = '<section><div class="scrimmage-head"><h2>Matches</h2><button type="button" class="quiet-button" data-print>Print</button></div><ol class="scrimmage-games">' + state.games.map((game, match) => '<li><b>' + (match + 1) + (state.start ? '<small>' + escape(time(match)) + '</small>' : '') + '</b><span class="side red">' + side(game, 0) + '</span><span class="scores">' + box(game, match, 0) + '<i>–</i>' + box(game, match, 1) + '</span><span class="side blue">' + side(game, 1) + '</span></li>').join('') + '</ol></section><section><h2>Standings</h2><div class="scrimmage-table"></div></section>';
    table();
  }
  body.onsubmit = (event) => {
    event.preventDefault();
    const names = namesOf(state.names);
    if (names.length < 4) return;
    if (!sure && state.games.some((game) => game.typed.some((score) => score !== null))) { sure = true; button(); make.querySelector('button').focus(); return; }
    sure = false;
    state.teams = names;
    state.games = schedule(names.length, Number(state.each), Date.now() % 1e9).map((teams) => ({teams, typed: [null, null]}));
    S.forget('scrimmage');
    save(); draw();
  };
  body.oninput = (event) => {
    const field = event.target;
    if (field.matches('[data-names]')) { state.names = field.value; sure = false; save(); button(); }
    else if (field.matches('[data-score]')) { const score = field.value.trim() === '' ? null : Number(field.value); state.games[field.dataset.score].typed[field.dataset.side] = Number.isInteger(score) && score >= 0 && score < 1000 ? score : null; save(); button(); table(); }
  };
  body.onchange = (event) => {
    const field = event.target;
    if (field.matches('[data-each]')) { state.each = Number(field.value); sure = false; }
    else if (field.matches('[data-gap]')) state.gap = Number(field.value);
    else if (field.matches('[data-start]')) state.start = field.value;
    else return;
    save();
    if (field.matches('[data-each]')) button(); else draw();
  };
  // Enter goes on to the next score.
  body.onkeydown = (event) => {
    if (event.key !== 'Enter' || !event.target.matches('[data-score]')) return;
    event.preventDefault();
    const all = [...body.querySelectorAll('[data-score]')], next = all[all.indexOf(event.target) + 1];
    if (next) { next.focus(); next.select(); } else event.target.blur();
  };
  body.onclick = (event) => {
    if (!event.target.closest('[data-print]')) return;
    document.querySelector('.match-sheets')?.remove();
    const sheet = document.createElement('div');
    sheet.className = 'match-sheets scrimmage-print';
    sheet.innerHTML = '<table><thead><tr><th>Match</th><th colspan="2">Red</th><th>Score</th><th colspan="2">Blue</th></tr></thead><tbody>' + state.games.map((game, match) => '<tr><td><b>' + (match + 1) + '</b> ' + escape(time(match)) + '</td>' + game.teams.map((team, seat) => (seat === 2 ? '<td class="blank">' + (game.typed[0] ?? '') + ' – ' + (game.typed[1] ?? '') + '</td>' : '') + '<td>' + escape(state.teams[team]) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
    document.body.append(sheet);
    document.documentElement.classList.add('print-sheets');
    addEventListener('afterprint', () => { document.documentElement.classList.remove('print-sheets'); sheet.remove(); }, {once: true});
    print();
  };
  draw();
}
return {open, schedule, standings, adds, namesOf, load};
})();
