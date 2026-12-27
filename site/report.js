// What teams take away: an event on paper for the engineering notebook, and a match result as a picture.
globalThis.solarReport = (() => {
const S = globalThis.solarStats;
const one = (value) => Number.isFinite(value) ? (Math.round(value * 10) / 10).toFixed(1) : '—', record = (row) => row.wins + '–' + row.losses + (row.ties ? '–' + row.ties : '');
const nth = (place) => place + (place % 100 > 10 && place % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][place % 10] || 'th');
const STAGES = {round128: 'Round of 128', round64: 'Round of 64', round32: 'Round of 32', round16: 'Round of 16', quarterfinals: 'Quarterfinals', semifinals: 'Semifinals', finals: 'Finals'};

// ---- The event on paper ----
// Own score and the opponents' in every match, joined by a line: what the notebook's graph shows.
function scoreGraph(done) {
  const width = 680, height = 170, left = 30, bottom = 22, most = Math.max(10, ...done.flatMap((game) => [game.own, game.other])), each = [10, 20, 25, 50, 100, 200, 250].find((step) => most / step <= 5) || 500, top = Math.ceil(most / each) * each;
  const x = (at) => left + (at + .5) * (width - left) / done.length, y = (score) => 8 + (height - bottom - 8) * (1 - score / top), average = S.mean(done.map((game) => game.own));
  const short = (name) => name.replace(/^Qualif\w*\s*#?/i, 'Q').replace(/^Q(\d)/, 'Q$1').replace(/^(?:Playoff)\s*#?/i, 'P').replace(/^Finals?\s*#?/i, 'F').replace(/^Semifinals?\s*#?/i, 'SF').replace(/^Quarterfinals?\s*#?/i, 'QF').replace(/^(R\d+)\s+/, '$1·').replace(/[\s#]+/g, '');
  return '<svg class="report-graph" viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="Score in every match">' +
    Array.from({length: top / each + 1}, (_, at) => '<line x1="' + left + '" x2="' + width + '" y1="' + y(at * each) + '" y2="' + y(at * each) + '" stroke="' + (at ? '#ddd' : '#000') + '"/><text x="' + (left - 6) + '" y="' + (y(at * each) + 3) + '" text-anchor="end">' + at * each + '</text>').join('') +
    '<line x1="' + left + '" x2="' + width + '" y1="' + y(average) + '" y2="' + y(average) + '" stroke="#000" stroke-dasharray="4 3"/>' +
    done.map((game, at) => '<line x1="' + x(at) + '" x2="' + x(at) + '" y1="' + y(game.own) + '" y2="' + y(game.other) + '" stroke="#999"/><circle cx="' + x(at) + '" cy="' + y(game.other) + '" r="2.6" fill="#fff" stroke="#777"/><circle cx="' + x(at) + '" cy="' + y(game.own) + '" r="4" fill="' + (game.own > game.other ? '#000' : '#bbb') + '"/>' +
      (done.length <= 24 || !(at % 2) ? '<text x="' + x(at) + '" y="' + (height - 6) + '" text-anchor="middle">' + escape(short(game.match.name)) + '</text>' : '')).join('') + '</svg>' +
    '<p class="report-key">Black: won. Gray: lost or tied. Hollow: opponents. Dashed: average ' + one(average) + '.</p>';
}
// How far a team came: its place among the playoff alliances.
function playoffText(matches, standings, team) {
  const games = S.played(matches).filter(({match}) => S.isElimination(match));
  if (!games.length) return '';
  const side = S.alliances(games, standings).find((row) => row.teams.includes(team));
  if (!side) return 'Not in the playoffs';
  const stage = Object.keys(STAGES)[side.stage] || '';
  return (side.champion ? 'Champion' : STAGES[games.filter((game) => [game.red, game.blue].some((own) => own.teams.some((member) => member.number === team))).at(-1)?.match.round] || STAGES[stage] || 'Playoffs') + (side.seed ? ', alliance ' + side.seed : '');
}
function eventFacts({event, matches, standings, skills, awards}, own, team) {
  const done = own.filter((game) => game.done), row = standings.find((entry) => entry.team.number === team), ranked = standings.filter((entry) => entry.rank > 0).length, scores = done.map((game) => game.own);
  const everyone = S.played(matches).flatMap((game) => [game.red.score, game.blue.score]), runs = (skills || []).filter((run) => run.team?.number === team), best = (type) => Math.max(0, ...runs.filter((run) => run.type === type).map((run) => run.score));
  const won = (awards || []).filter((award) => (award.recipients || []).includes(team)).map((award) => award.title.replace(/\s*\((?:[A-Z0-9]+\/)*[A-Z0-9]+\)\s*$/, '')), oprs = standings.map((entry) => entry.opr).filter(Number.isFinite), playoffs = playoffText(matches, standings, team);
  return [row?.rank > 0 && ['Qualification rank', nth(row.rank) + ' of ' + ranked], row && ['Record', record(row)], playoffs && ['Playoffs', playoffs], scores.length && ['Average score', one(S.mean(scores)) + ' (event ' + one(S.mean(everyone)) + ')'], scores.length && ['Best score', String(Math.max(...scores))],
    Number.isFinite(row?.opr) && ['OPR', one(row.opr) + ' (' + nth(1 + oprs.filter((value) => value > row.opr).length) + ')'], runs.length && [isRecf(event.seasonId) ? 'Solo' : 'Skills', best('driver') + best('programming') + ' (driver ' + best('driver') + ', autonomous ' + best('programming') + ')'], won.length && ['Awards', won.join(', ')]].filter(Boolean);
}
// The matches still to play, one to a line, to paste in a team's chat. [left]: teamMatches still open.
function scheduleText(event, left, team, link) {
  const days = new Set(left.filter((entry) => entry.time).map((entry) => new Date(entry.time).toDateString())).size;
  const at = (time) => time ? new Date(time).toLocaleString([], {...(days > 1 ? {weekday: 'short'} : {}), hour: 'numeric', minute: '2-digit'}) : '';
  return [team + ' at ' + shortEvent(event.name), ...left.map((entry) => [entry.match.name, at(entry.time), entry.color + (entry.partners.length ? ' with ' + entry.partners.join(' ') : ''), 'against ' + entry.rivals.join(' '), entry.chance === null ? '' : Math.round(entry.chance * 100) + '% to win'].filter(Boolean).join(', ')), link].join('\n');
}
// The same as a short text for a chat: one line for each fact.
function eventText(data, own, team, link) {
  const name = data.board?.get(team)?.teamName, done = own.filter((game) => game.done), mates = [...new Set(done.filter((game) => S.isElimination(game.match)).flatMap((game) => game.partners))];
  return [team + (name ? ' ' + name : '') + ' at ' + shortEvent(data.event.name) + ', ' + dateRange(data.event), ...eventFacts(data, own, team).filter(([label]) => label !== 'OPR').map(([label, value]) => label === 'Playoffs' && mates.length ? 'Playoffs: ' + value + ', with ' + mates.join(' and ') : label + ': ' + value), link].filter(Boolean).join('\n');
}
function eventHtml(data, own, team) {
  const {event, board} = data, done = own.filter((game) => game.done), scores = done.map((game) => game.own), name = (number) => board?.get(number)?.teamName || '', facts = eventFacts(data, own, team);
  const teams = (list) => list.map((number) => '<b>' + escape(number) + '</b>' + (name(number) ? ' ' + escape(name(number)) : '')).join('<br>') || '—', lines = (title, count) => '<section class="report-lines"><h2>' + title + '</h2>' + '<i></i>'.repeat(count) + '</section>';
  return '<header class="report-head"><div><h1>' + escape(team) + (name(team) ? ' <small>' + escape(name(team)) + '</small>' : '') + '</h1><p>' + escape(event.name) + '</p><p>' + escape([dateRange(event), locationText(event.location)].filter(Boolean).join(', ')) + '</p></div><p class="report-sign">Written by<i></i>Date<i></i></p></header>' +
    '<dl class="report-facts">' + facts.map(([label, value]) => '<div><dt>' + label + '</dt><dd>' + escape(value) + '</dd></div>').join('') + '</dl>' + (done.length > 1 ? scoreGraph(done) : '') +
    '<table class="report-matches"><thead><tr><th>Match</th><th>With</th><th>Against</th><th>Score</th><th></th><th>What happened</th></tr></thead><tbody>' + done.map((game) => '<tr><td>' + escape(game.match.name) + '<small class="' + game.color + '">' + (game.color === 'red' ? 'Red' : 'Blue') + '</small></td><td>' + teams(game.partners) + '</td><td>' + teams(game.rivals) + '</td><td><b>' + game.own + '</b>–' + game.other + '</td><td>' + (game.out ? 'DQ' : game.own > game.other ? 'Won' : game.own < game.other ? 'Lost' : 'Tied') +
      '</td><td class="sheet-note"></td></tr>').join('') + '</tbody></table>' + lines('What worked', 4) + lines('What to fix', 4) + lines('Before the next event', 4);
}
// ---- A team on one page ----
// What to know before playing with or against a team: its season, where it stands out, every event and
// the last matches, with room to write.
function teamHtml({team, season, matches, board, teams, rank}) {
  const own = S.teamSeason(matches, team.number, {}), row = board?.get(team.number), extra = teams?.get(team.number), C = globalThis.solarScouting, parts = C.ratedParts(team.number, board, teams, season), solo = isRecf(season) ? 'Solo' : 'Skills';
  const facts = [row?.rank && ['Solar rank', '#' + row.rank.toLocaleString('en-US')], ['Record', record(own)], ['Average score', one(own.average) + ' (allows ' + one(own.conceded) + ')'], ['Highest score', String(own.high)], ['Usual spread', '±' + one(own.spread)], own.matches > 10 && ['Last 10', record(own.recent)],
    own.elims.matches && ['Playoffs', record(own.elims)], Number.isFinite(row?.opr) && ['OPR / DPR', one(row.opr) + ' / ' + one(row.dpr)], Number.isFinite(extra?.autoPoints) && [autoWord(season) + ' won', C.autoText(extra.autoPoints, season)], row?.combinedScore > 0 && [solo, row.combinedScore + ' (driver ' + row.driverScore + ', ' + autoWord(season).toLowerCase() + ' ' + row.programmingScore + ')']].filter(Boolean);
  const byEvent = new Map();
  for (const game of own.games) byEvent.set(game.match.event?.id, [...(byEvent.get(game.match.event?.id) || []), game]);
  const events = [...byEvent.values()].reverse().map((games) => ({name: shortEvent(games[0].match.event?.name || ''), at: games.at(-1).match.started || games.at(-1).match.scheduled, ...['W', 'L', 'T'].reduce((sum, result) => ({...sum, [result]: games.filter((game) => game.result === result).length}), {}), average: S.mean(games.map((game) => game.own.score)), high: Math.max(...games.map((game) => game.own.score)), last: games.at(-1).match}));
  const recent = own.games.slice(-24).map((game) => ({match: {...game.match, name: shortMatch(game.match)}, own: game.own.score, other: game.other.score, result: game.result, partners: game.partners, rivals: game.rivals}));
  const strips = [...parts].sort((a, b) => b.share - a.share), notes = (globalThis.solarScout?.eventsWith(team.number) || []).filter((entry) => isFtc(entry.season) === isFtc(season) && isRecf(entry.season) === isRecf(season)).sort((a, b) => b.last - a.last).flatMap((entry) => entry.row.notes).slice(0, 6);
  return '<header class="report-head"><div><h1>' + escape(team.number) + (team.teamName ? ' <small>' + escape(team.teamName) + '</small>' : '') + '</h1><p>' + escape([team.organization, locationText(team.location)].filter(Boolean).join(', ')) + '</p></div><p>' + new Date().toLocaleDateString('en-US', {month: 'long', day: 'numeric', year: 'numeric'}) + '</p></header>' +
    '<dl class="report-facts">' + facts.map(([label, value]) => '<div><dt>' + escape(label) + '</dt><dd>' + escape(value) + '</dd></div>').join('') + '</dl>' +
    (strips.length ? '<h2>Compared with every team</h2><div class="report-strips">' + strips.map((part) => '<div><span>' + escape(part.label) + '</span><i><b style="left:' + (100 * part.share).toFixed(1) + '%"></b></i><span>' + escape(part.text) + '</span><small>#' + part.rank.toLocaleString('en-US') + '</small></div>').join('') + '</div>' : '') +
    (recent.length > 1 ? '<h2>' + (own.matches > 24 ? 'Last 24 matches' : 'Every match') + '</h2>' + scoreGraph(recent) : '') +
    '<h2>Events</h2><table class="report-matches"><thead><tr><th>Event</th><th>Record</th><th>Average</th><th>High</th><th>Last match</th></tr></thead><tbody>' + events.slice(0, 8).map((event) => '<tr><td>' + escape(event.name) + '</td><td>' + event.W + '–' + event.L + (event.T ? '–' + event.T : '') + '</td><td>' + one(event.average) + '</td><td>' + event.high + '</td><td>' + escape(shortMatch(event.last)) + '</td></tr>').join('') + '</tbody></table>' +
    (notes.length ? '<h2>Your notes</h2><ul class="report-notes">' + notes.map((note) => '<li>' + escape(note) + '</li>').join('') + '</ul>' : '') + '<section class="report-lines"><h2>Notes</h2>' + '<i></i>'.repeat(notes.length ? 3 : 5) + '</section>';
}
function onPaper(html, name) {
  document.querySelector('.match-sheets')?.remove();
  const paper = document.createElement('div');
  paper.className = 'match-sheets event-report' + name;
  paper.innerHTML = html;
  document.body.append(paper);
  document.documentElement.classList.add('print-sheets');
  addEventListener('afterprint', () => { document.documentElement.classList.remove('print-sheets'); paper.remove(); }, {once: true});
  globalThis.print();
}
const print = (data, own, team) => onPaper(eventHtml(data, own, team), ''), printTeam = (data) => onPaper(teamHtml(data), ' team-sheet');

// ---- A match as a picture ----
const INK = '#111827', MUTED = '#656c79', RED = '#c8364a', BLUE = '#2f5fd8', LINE = '#e6e8ed';
// A white sheet of paper and the two ways to write on it.
async function sheet(width, height) {
  const canvas = document.createElement('canvas'), paint = canvas.getContext('2d');
  canvas.width = width; canvas.height = height;
  await Promise.all([500, 600, 700].map((weight) => document.fonts.load(weight + ' 40px Manrope'))).catch(() => {});
  const font = (size, weight = 500) => { paint.font = weight + ' ' + size + 'px Manrope, sans-serif'; };
  const text = (value, x, y, {align = 'left', color = INK, most} = {}) => {
    paint.textAlign = align; paint.fillStyle = color;
    let shown = String(value);
    while (most && shown.length > 4 && paint.measureText(shown).width > most) shown = shown.replace(/…$/, '').slice(0, -1).trimEnd() + '…';
    paint.fillText(shown, x, y);
  };
  paint.fillStyle = '#fff'; paint.fillRect(0, 0, width, height);
  const sign = () => { font(26, 600); text('solar', 64, height - 34); const wide = paint.measureText('solar').width; text('.', 64 + wide, height - 34, {color: '#e8b021'}); font(20); text('skyloft.tech', width - 64, height - 34, {align: 'right', color: MUTED}); };
  return {canvas, paint, font, text, sign};
}
async function picture(match, event, rows, board) {
  const width = 1200, extra = (rows || []).slice(0, 7), most = Math.max(S.side(match, 'red').teams.length, S.side(match, 'blue').teams.length), height = 420 + most * 80 + (extra.length ? 20 + extra.length * 52 : 0) + 50, red = S.side(match, 'red'), blue = S.side(match, 'blue'), {canvas, paint, font, text, sign} = await sheet(width, height);
  font(44, 600); text(match.name || 'Match', 64, 100);
  const when = Date.parse(match.started || match.scheduled || event?.start || '');
  font(26); text([event && shortEvent(event.name), Number.isFinite(when) && new Date(when).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'})].filter(Boolean).join(', '), 64, 142, {color: MUTED, most: width - 128});
  const side = (own, other, x, align, color) => {
    const lost = own.score < other.score;
    font(168, 600); text(own.score, x, 330, {align, color: lost ? '#aab0bb' : color});
    own.teams.forEach((team, at) => {
      font(36, 600); text(team.number, x, 410 + at * 80, {align, color});
      font(20); text(board?.get(team.number)?.teamName || '', x, 438 + at * 80, {align, color: MUTED, most: 480});
    });
  };
  side(red, blue, 64, 'left', RED); side(blue, red, width - 64, 'right', BLUE);
  if (extra.length) {
    let y = 410 + most * 80 + 24;
    for (const {name, each, sides} of extra) {
      paint.fillStyle = LINE; paint.fillRect(64, y - 36, width - 128, 2);
      font(24); text(extra.filter((row) => row.name === name).length > 1 && each ? name + ', ' + each : name, width / 2, y, {align: 'center', color: MUTED});
      font(26, 600); text(sides[0].points ?? '?', 64, y, {color: RED}); text(sides[1].points ?? '?', width - 64, y, {align: 'right', color: BLUE});
      y += 52;
    }
  }
  sign();
  return canvas;
}
// A team's season on a card: its rank, its record, where it stands and how its matches went.
async function teamPicture({team, season, matches, board, teams}) {
  const width = 1200, height = 1200, right = width - 64, own = S.teamSeason(matches, team.number, {}), row = board?.get(team.number), C = globalThis.solarScouting, parts = [...C.ratedParts(team.number, board, teams, season)].sort((a, b) => b.share - a.share).slice(0, 5), games = own.games.slice(-40), {canvas, paint, font, text, sign} = await sheet(width, height);
  font(128, 600); text(team.number, 58, 166);
  font(32); text(team.teamName || '', 64, 218, {most: 760});
  font(24); text(locationText(team.location) || '', 64, 256, {color: MUTED, most: 760});
  if (row?.rank) { font(84, 600); text('#' + row.rank.toLocaleString('en-US'), right, 150, {align: 'right'}); font(24); text('Solar rank', right, 190, {align: 'right', color: MUTED}); }
  const facts = [[record(own), 'Record'], [one(own.average), 'Average score'], [String(own.high), 'Highest score'], [row?.combinedScore > 0 ? String(row.combinedScore) : own.elims.matches ? record(own.elims) : String(own.bestStreak), row?.combinedScore > 0 ? isRecf(season) ? 'Solo' : 'Skills' : own.elims.matches ? 'Playoffs' : 'Best streak']], step = (right - 64) / facts.length;
  facts.forEach(([value, label], at) => { font(50, 600); text(value, 64 + at * step, 368, {most: step - 20}); font(22); text(label, 64 + at * step, 404, {color: MUTED}); });
  parts.forEach((part, at) => {
    const y = 492 + at * 56, from = 380, to = 940;
    font(26); text(part.label, 64, y, {most: 300});
    paint.fillStyle = LINE; paint.beginPath(); paint.roundRect(from, y - 14, to - from, 10, 5); paint.fill();
    paint.fillStyle = INK; paint.beginPath(); paint.roundRect(from, y - 14, Math.max(10, (to - from) * part.share), 10, 5); paint.fill();
    font(26, 600); text('#' + part.rank.toLocaleString('en-US'), right, y, {align: 'right'});
  });
  // One bar for each match: its score, dark when it was won.
  const top = 492 + parts.length * 56 + 50, bottom = 1090, most = Math.max(1, ...games.map((game) => game.own.score)), each = (right - 64) / games.length, bar = Math.min(each * .72, 40);
  font(22); text(own.matches > 40 ? 'Last 40 matches' : 'Every match', 64, top - 18, {color: MUTED});
  paint.fillStyle = INK; paint.fillRect(right - 200, top - 33, 16, 16); text('Won', right - 176, top - 18, {color: MUTED});
  paint.fillStyle = '#c3c8d1'; paint.fillRect(right - 110, top - 33, 16, 16); text('Not won', right - 84, top - 18, {color: MUTED});
  games.forEach((game, at) => { const tall = Math.max(3, (bottom - top - 10) * game.own.score / most); paint.fillStyle = game.result === 'W' ? INK : '#c3c8d1'; paint.beginPath(); paint.roundRect(64 + at * each + (each - bar) / 2, bottom - tall, bar, tall, [Math.min(5, bar / 3), Math.min(5, bar / 3), 0, 0]); paint.fill(); });
  sign();
  return canvas;
}
const saveMatch = async (match, event, rows, board) => savePicture(await picture(match, event, rows, board), match.name || 'match'), saveTeam = async (data) => savePicture(await teamPicture(data), data.team.number + ' season');
async function savePicture(canvas, title) {
  const blob = await new Promise((done) => canvas.toBlob(done, 'image/png')), name = title.replace(/\W+/g, '-').toLowerCase() + '.png', file = new File([blob], name, {type: 'image/png'});
  // A phone offers its own share sheet, a computer gets the file.
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({files: [file]})) { await navigator.share({files: [file]}).catch(() => {}); return; }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob); link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 4000);
}
return {eventHtml, scheduleText, eventText, teamHtml, playoffText, print, printTeam, picture, teamPicture, saveMatch, saveTeam};
})();
