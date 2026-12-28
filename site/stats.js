// The numbers and tables behind the Stats pages. Everything here is worked out from official
// results; nothing touches the page except `wire`, so the tests can load this file by itself.
(() => {
const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

// ---- Numbers ----
const sum = (values) => values.reduce((total, value) => total + value, 0);
const mean = (values) => values.length ? sum(values) / values.length : null;
// The value a share of the way through the list, between neighbours when it falls between them.
// Lists from inOrder are sorted already and are not sorted again.
const inOrder = (values) => Float64Array.from(values).sort();
function quantile(values, share) {
  if (!values.length) return null;
  const sorted = values instanceof Float64Array ? values : inOrder(values);
  const at = share * (sorted.length - 1), low = Math.floor(at);
  return low === at ? sorted[low] : sorted[low] + (sorted[low + 1] - sorted[low]) * (at - low);
}
const median = (values) => quantile(values, .5);
// How far scores usually land from the average (sample standard deviation).
function deviation(values) {
  if (values.length < 2) return null;
  const middle = mean(values);
  return Math.sqrt(sum(values.map((value) => (value - middle) ** 2)) / (values.length - 1));
}
function histogram(values, step) {
  const counts = [];
  for (const value of values) {
    const bin = Math.floor(value / step);
    while (counts.length <= bin) counts.push(0);
    counts[bin]++;
  }
  return counts;
}

// ---- Matches ----
const side = (match, color) => match.alliances?.find((entry) => entry.color?.toLowerCase() === color);
const ELIMINATIONS = ['round128', 'round64', 'round32', 'round16', 'quarterfinals', 'semifinals', 'finals'];
const isElimination = (match) => ELIMINATIONS.includes(match.round);
// The side that won, or null. In playoffs an alliance that is disqualified whole loses, whatever the score.
const isOut = (own) => own.teams.length > 0 && own.teams.every((team) => own.disqualifiedTeamIds?.includes(team.id));
function winnerOf(match) {
  const red = side(match, 'red'), blue = side(match, 'blue');
  if (!match.completed || !red || !blue) return null;
  if (isElimination(match) && isOut(red) !== isOut(blue)) return isOut(red) ? blue : red;
  return red.score > blue.score ? red : blue.score > red.score ? blue : null;
}
// One plain record per scored match, oldest first. A 0–0 result is an unplayed match in this data.
function played(matches) {
  return (matches || []).flatMap((match) => {
    const red = side(match, 'red'), blue = side(match, 'blue');
    if (!match.completed || !red || !blue || !(red.score >= 0) || !(blue.score >= 0) ||
        (!red.score && !blue.score) || !(match.round === 'qualification' || isElimination(match))) return [];
    const chance = redChance(match), winner = winnerOf(match);
    const known = chance !== null && chance !== .5 && winner;
    return [{match, red, blue, high: Math.max(red.score, blue.score), low: Math.min(red.score, blue.score),
      margin: Math.abs(red.score - blue.score), winner,
      redChance: chance,
      favorite: chance === null ? null : Math.max(chance, 1 - chance),
      favoriteWon: known ? (chance > .5) === (winner === red) : null}];
  }).sort((a, b) => timeOf(a.match) - timeOf(b.match) ||
    ELIMINATIONS.indexOf(a.match.round) - ELIMINATIONS.indexOf(b.match.round) ||
    (a.match.instance ?? 0) - (b.match.instance ?? 0) || (a.match.matchNumber ?? 0) - (b.match.matchNumber ?? 0));
}
const timeOf = (match) => Date.parse(match.started || match.scheduled || match.after) || 0;

function summary(games) {
  const scores = games.flatMap((game) => [game.red.score, game.blue.score]);
  const forecast = games.filter((game) => game.favoriteWon !== null);
  const top = games.reduce((best, game) => !best || game.high > best.high ? game : best, null);
  return {
    matches: games.length, average: mean(scores), median: median(scores), high: top?.high ?? null, highGame: top,
    margin: mean(games.map((game) => game.margin)), close: games.filter((game) => game.margin <= 10).length,
    blowouts: games.filter((game) => game.margin >= 100).length,
    red: games.filter((game) => game.winner === game.red).length,
    blue: games.filter((game) => game.winner === game.blue).length,
    ties: games.filter((game) => !game.winner).length,
    forecast: forecast.length, favorites: forecast.filter((game) => game.favoriteWon).length,
    winning: games.filter((game) => game.winner).map((game) => game.high),
    losing: games.filter((game) => game.winner).map((game) => game.low),
  };
}

// The lowest score that won at least [share] of the time, counting every alliance that scored at
// least that much. Null when there are too few results to say.
function winningScore(winning, losing, share, step = 5) {
  if (winning.length < 15) return null;
  const top = Math.max(...winning);
  for (let score = 0; score <= top; score += step) {
    const won = winning.filter((value) => value >= score).length;
    const lost = losing.filter((value) => value >= score).length;
    if (won + lost < 10) return null;
    if (won / (won + lost) >= share) return score;
  }
  return null;
}

// ---- Teams at one event ----
// VEX's public results leave out who was disqualified, but the official standings show it: a
// disqualified team gets 0 of its alliance's points for that qualification, no win, and if its
// alliance did not lose, the other side's teams get the win. So each team's missing points
// say which of its matches they were, and everyone's official wins settle the choices that remain.
// Returns match id → Set of team ids, or an empty Map unless the result explains the standings.
function disqualifications(matches, standings) {
  const games = (matches || []).filter((match) => match.round === 'qualification' && match.completed).sort((a, b) => a.matchNumber - b.matchNumber)
    .map((match) => ({id: match.id, sides: [side(match, 'red'), side(match, 'blue')]})).filter(({sides}) => sides.every((own) => own?.score >= 0));
  const own = new Map();
  for (const game of games) game.sides.forEach((entry, index) => entry.teams.forEach((team) => {
    if (!own.has(team.id)) own.set(team.id, []);
    own.get(team.id).push({game, index, score: entry.score});
  }));
  const chosen = new Map(), options = new Map(), official = new Map();
  for (const row of standings || []) {
    let list = own.get(row.team.id) || [];
    // The schedule's last match is often filled up with teams for whom it does not count.
    if (list.length === row.wins + row.losses + row.ties + 1 && list.at(-1).game === games.at(-1)) {
      list = list.slice(0, -1);
      own.set(row.team.id, list);
    }
    // Any other extra match cannot be told apart from the ones that count.
    if (!Number.isFinite(row.totalPoints) || !list.length || list.length !== row.wins + row.losses + row.ties) continue;
    official.set(row.team.id, row.wins);
    const missing = sum(list.map((entry) => entry.score)) - row.totalPoints;
    if (missing <= 0) continue;
    const scoring = list.filter((entry) => entry.score > 0), found = [];
    const pick = (from, left, taken) => {
      if (!left) { found.push(taken); return; }
      if (taken.length >= 5) return;
      for (let index = from; index < scoring.length; index++) if (scoring[index].score <= left) pick(index + 1, left - scoring[index].score, [...taken, scoring[index].game.id]);
    };
    pick(0, missing, []);
    // The official high score leaves disqualified matches out too, which rules most combinations out.
    const fits = Number.isFinite(row.highScore) ? found.filter((ids) =>
      Math.max(0, ...list.filter((entry) => !ids.includes(entry.game.id)).map((entry) => entry.score)) === row.highScore) : found;
    if (!fits.length) continue;
    options.set(row.team.id, fits.sort((a, b) => a.length - b.length));
    chosen.set(row.team.id, new Set(fits[0]));
  }
  const out = (team, game) => chosen.get(team)?.has(game) || false;
  const wins = (team) => own.get(team).filter(({game, index, score}) => {
    if (out(team, game.id)) return false;
    const other = game.sides[1 - index];
    return score > other.score || other.teams.some((rival) => out(rival.id, game.id));
  }).length;
  if (!chosen.size) return new Map();
  const rivals = (team) => new Set([team, ...own.get(team).flatMap(({game, index}) => game.sides[1 - index].teams.map((rival) => rival.id))]);
  const errors = (team) => sum([...rivals(team)].filter((name) => official.has(name)).map((name) => Math.abs(wins(name) - official.get(name))));
  const unsure = new Set();
  for (let round = 0; round < 6; round++) {
    let changed = false;
    unsure.clear();
    for (const [team, list] of options) {
      if (list.length < 2) continue;
      const before = [...chosen.get(team)].join();
      const costs = list.map((choice) => { chosen.set(team, new Set(choice)); return errors(team); });
      const least = Math.min(...costs), best = list.filter((_, index) => costs[index] === least);
      if (best.length > 1) unsure.add(team);
      chosen.set(team, new Set(best[0]));
      if (best[0].join() !== before) changed = true;
    }
    if (!changed) break;
  }
  const explained = [...official].filter(([team, count]) => wins(team) === count).length;
  if (explained < .95 * official.size) return new Map();
  const result = new Map();
  for (const [team, list] of chosen) {
    if (unsure.has(team) || wins(team) !== official.get(team)) continue;
    for (const id of list) result.set(id, (result.get(id) || new Set()).add(team));
  }
  return result;
}

// Win Points beyond 2 per win and 1 per tie can only be Autonomous Win Points. The Ranking Points of the
// RECF and FTC have extras of their own, so their seasons have none.
function autoWinPoints(row, league = false, season = 0) {
  if (season > 700000) return null;
  if (Number.isInteger(row.awp) && row.awp >= 0) return row.awp;
  const count = row.wins + row.losses + row.ties;
  const extra = row.wp - 2 * row.wins - row.ties;
  return !league && [row.wins, row.losses, row.ties, row.wp].every((value) => value >= 0) && count > 0 &&
    extra >= 0 && extra <= count ? extra : null;
}
// Override pays 12 Autonomous Points for winning the autonomous period and 6 for a tie (Push Back: 10 and 5), so the
// share of points on offer is the share of autonomous periods won.
const AUTO_POINTS = {204: 12, 197: 10};
function autoShare(points, matches, season) {
  const most = AUTO_POINTS[season];
  return most && matches > 0 && Number.isFinite(points) && points >= 0 && points <= most * matches ? points / (most * matches) : null;
}

// One row per team that played, from its own matches plus its official standing. [ratings] is a
// Map of team number to rating, used for how strong its opponents and partners were.
function teamLines(games, standings = [], ratings = new Map(), {season, league = false} = {}) {
  const lines = new Map();
  const official = new Map(standings.map((row) => [row.team.number, row]));
  const line = (team) => {
    if (!lines.has(team.number)) {
      lines.set(team.number, {id: team.id, number: team.number, scores: [], conceded: [], gap: [], opponents: [], partners: [], dqs: 0,
        wins: 0, losses: 0, ties: 0, elimWins: 0, elimLosses: 0, expected: 0, forecast: 0, forecastWins: 0});
    }
    return lines.get(team.number);
  };
  for (const game of games) {
    for (const [own, other, chance] of [[game.red, game.blue, game.redChance],
      [game.blue, game.red, game.redChance === null ? null : 1 - game.redChance]]) {
      for (const team of own.teams) {
        const row = line(team);
        const won = game.winner === own, lost = game.winner === other;
        if (isElimination(game.match)) {
          if (won) row.elimWins++;
          if (lost) row.elimLosses++;
          continue;
        }
        if (own.disqualifiedTeamIds?.includes(team.id)) row.dqs++; else row.scores.push(own.score);
        row.gap.push(own.score - other.score);
        row.conceded.push(other.score);
        if (won) row.wins++; else if (lost) row.losses++; else row.ties++;
        for (const rival of other.teams) if (ratings.has(rival.number)) row.opponents.push(ratings.get(rival.number));
        for (const mate of own.teams) {
          if (mate.number !== team.number && ratings.has(mate.number)) row.partners.push(ratings.get(mate.number));
        }
        if (chance !== null && game.winner) {
          row.expected += chance;
          row.forecast++;
          if (won) row.forecastWins++;
        }
      }
    }
  }
  return [...lines.values()].filter((row) => row.conceded.length).map((row) => {
    const standing = official.get(row.number);
    const matches = standing ? standing.wins + standing.losses + standing.ties : row.conceded.length;
    return {
      id: row.id, number: row.number, rank: standing?.rank > 0 ? standing.rank : null, matches: row.conceded.length, dqs: row.dqs,
      wins: standing?.wins >= 0 ? standing.wins : row.wins, losses: standing?.losses >= 0 ? standing.losses : row.losses,
      ties: standing?.ties >= 0 ? standing.ties : row.ties,
      // The official average and high count a disqualified match as 0; the rest leave such matches out.
      average: finite(standing?.averagePoints) ?? mean(row.scores), median: median(row.scores),
      high: standing?.highScore >= 0 ? standing.highScore : row.scores.length ? Math.max(...row.scores) : null, low: row.scores.length ? Math.min(...row.scores) : null,
      spread: deviation(row.scores), conceded: mean(row.conceded), margin: mean(row.gap),
      opponents: mean(row.opponents), partners: mean(row.partners),
      expected: row.forecast ? row.expected : null, luck: row.forecast ? row.forecastWins - row.expected : null,
      elimWins: row.elimWins, elimLosses: row.elimLosses,
      opr: finite(standing?.opr), dpr: finite(standing?.dpr), ccwm: finite(standing?.ccwm),
      ap: standing?.ap >= 0 ? standing.ap : null,
      autos: standing ? autoShare(standing.ap, matches, season) : null,
      awp: standing ? autoWinPoints(standing, league, season) : null,
    };
  });
}
const finite = (value) => Number.isFinite(value) ? value : null;

// Playoff alliances in seed order. The higher-ranked partner picked, so seeds follow its rank. When a robot sits a
// match out, or another stands in for it, the alliance stays the same one.
function alliances(games, standings = []) {
  const rank = new Map(standings.filter((row) => row.rank > 0).map((row) => [row.team.number, row.rank]));
  const found = [], order = (list) => [...list].sort((a, b) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity));
  for (const game of games.filter(({match}) => isElimination(match))) {
    const stage = ELIMINATIONS.indexOf(game.match.round);
    for (const own of [game.red, game.blue]) {
      const teams = own.teams.map((team) => team.number), shared = (row) => teams.filter((number) => row.played.has(number)).length;
      if (!teams.length) continue;
      // A stand-in from an alliance that is out counts for the one it helps.
      let row = found.reduce((best, one) => shared(one) && (!best || shared(one) - shared(best) || best.losses - one.losses) > 0 ? one : best, null);
      if (!row) found.push(row = {played: new Map(), size: 0, wins: 0, losses: 0, scores: [], stage: -1, rounds: new Map()});
      for (const number of teams) row.played.set(number, (row.played.get(number) || 0) + 1);
      row.size = Math.max(row.size, teams.length);
      row.scores.push(own.score);
      if (game.winner === own) row.wins++; else if (game.winner) row.losses++;
      row.stage = Math.max(row.stage, stage);
      // FTC numbers its playoffs instead of naming the rounds.
      row.playoffs ||= /^Playoff/.test(game.match.name || '');
      const record = row.rounds.get(stage) || [0, 0];
      if (game.winner) record[game.winner === own ? 0 : 1]++;
      row.rounds.set(stage, record);
    }
  }
  // Its teams are the ones that played the most of its matches.
  for (const row of found) row.teams = order([...row.played].sort((a, b) => b[1] - a[1]).slice(0, row.size).map(([number]) => number));
  const last = Math.max(-1, ...found.map((row) => row.stage));
  const finals = ELIMINATIONS.length - 1;
  // In double elimination an alliance is out after its second loss, whoever won more of the finals.
  const doubled = found.some((row) => row.playoffs), left = found.filter((row) => row.stage === finals && row.losses < 2).length;
  return found.sort((a, b) => (rank.get(a.teams[0]) ?? Infinity) - (rank.get(b.teams[0]) ?? Infinity))
    .map((row, index) => {
      const [won, lost] = !doubled || row.stage !== finals ? row.rounds.get(row.stage) || [0, 0] : left !== 1 ? [0, 0] : row.losses < 2 ? [1, 0] : [0, 1];
      return {seed: rank.has(row.teams[0]) ? index + 1 : null, teams: row.teams, ranks: row.teams.map((team) => rank.get(team) ?? null),
        wins: row.wins, losses: row.losses, average: mean(row.scores), high: Math.max(...row.scores),
        champion: last === finals && row.stage === finals && won > lost, stage: row.stage,
        finish: row.stage === finals ? won > lost ? 'Champions' : won < lost ? 'Finalists' : 'Finals' :
          {semifinals: row.playoffs ? 'Playoffs' : 'Semifinals', quarterfinals: 'Quarterfinals', round16: 'Round of 16', round32: 'Round of 32',
            round64: 'Round of 64', round128: 'Round of 128'}[ELIMINATIONS[row.stage]]};
    });
}

// ---- One team's season ----
// FTC's teams are numbered from here in Solar's data.
const FTC_TEAMS = 2e10;
function teamSeason(matches, number, {ratings = new Map(), top = new Set()} = {}) {
  const games = played(matches).map((game) => {
    const own = game.red.teams.some((team) => team.number === number) ? game.red :
      game.blue.teams.some((team) => team.number === number) ? game.blue : null;
    if (!own) return null;
    const other = own === game.red ? game.blue : game.red;
    const chance = game.redChance === null ? null : own === game.red ? game.redChance : 1 - game.redChance;
    // In FTC the score decides the match for every team; a disqualified one only earns no ranking points.
    const scored = own.teams.some((team) => team.id >= FTC_TEAMS);
    // A disqualified team loses the match for itself, whatever the score says.
    const dq = Boolean(own.disqualifiedTeamIds?.includes(own.teams.find((team) => team.number === number)?.id));
    // In qualifications an alliance with a disqualified team that did not lose gives its opponents the win.
    const given = !scored && game.match.round === 'qualification' && game.winner !== own && other.disqualifiedTeamIds?.length > 0;
    return {...game, own, other, chance, dq, given, result: dq && !scored ? 'L' : given ? 'W' : game.winner === own ? 'W' : game.winner ? 'L' : 'T',
      partners: own.teams.map((team) => team.number).filter((name) => name !== number), rivals: other.teams.map((team) => team.number)};
  }).filter(Boolean);
  const record = (list) => ({wins: list.filter((game) => game.result === 'W').length,
    losses: list.filter((game) => game.result === 'L').length, ties: list.filter((game) => game.result === 'T').length,
    matches: list.length, average: mean(list.map((game) => game.own.score)), conceded: mean(list.map((game) => game.other.score))});
  let streak = 0, best = 0, run = 0;
  for (const game of games) {
    run = game.result === 'W' ? run + 1 : 0;
    best = Math.max(best, run);
  }
  for (let index = games.length - 1; index >= 0 && games[index].result === games.at(-1).result; index--) streak++;
  const scores = games.map((game) => game.own.score);
  const forecast = games.filter((game) => game.chance !== null && game.result !== 'T' && !game.dq && !game.given);
  const rated = (names) => names.filter((name) => ratings.has(name)).map((name) => ratings.get(name));
  const people = (pick) => {
    const found = new Map();
    for (const game of games) for (const name of pick(game)) found.set(name, [...(found.get(name) || []), game]);
    return [...found].map(([name, list]) => ({number: name, rating: ratings.get(name) ?? null, ...record(list)}));
  };
  return {
    games, ...record(games), median: median(scores), high: scores.length ? Math.max(...scores) : null,
    low: scores.length ? Math.min(...scores) : null, spread: deviation(scores),
    quals: record(games.filter((game) => game.match.round === 'qualification')),
    elims: record(games.filter((game) => isElimination(game.match))),
    red: record(games.filter((game) => game.own === game.red)), blue: record(games.filter((game) => game.own === game.blue)),
    close: record(games.filter((game) => game.margin <= 10)), big: record(games.filter((game) => game.margin >= 50)),
    top: record(games.filter((game) => game.rivals.some((name) => top.has(name)))),
    recent: record(games.slice(-10)), fresh: record(games.filter((game, at) => at < 3 || games[at - 3].match.event?.id !== game.match.event?.id)), after: record(games.filter((game, at) => games[at - 1]?.result === 'L' && games[at - 1].match.event?.id === game.match.event?.id)), bestStreak: best, streak: games.length ? {result: games.at(-1).result, length: streak} : null,
    favored: record(games.filter((game) => game.chance > .5)), underdog: record(games.filter((game) => game.chance !== null && game.chance < .5)),
    expected: forecast.length ? sum(forecast.map((game) => game.chance)) : null,
    actual: forecast.filter((game) => game.result === 'W').length, forecast: forecast.length,
    opponents: mean(games.flatMap((game) => rated(game.rivals))), partners: mean(games.flatMap((game) => rated(game.partners))),
    partnerList: people((game) => game.partners), rivalList: people((game) => game.rivals),
  };
}

// Chance that the first alliance beats the second. Teams come from teamOf, or are {mean, uncertainty}.
// The same formula as SolarMatchAnalysis._openSkillForecast, then made honest.
const BETA = 25 / 6;
// Raw ratings are too sure of themselves: favorites given 95% won only 85% of the time. These two
// numbers were fitted on the season's matches up to Nov 14, 2026 and checked on the 15,800 after
// it, where every step from 50% to 90% then came true within about 2 points. Only older seasons,
// which have no file of chances, still use this. The top is 90.5%, because any robot can break.
const honest = (z) => .095 + .81 * normal(.88 * z);

// ---- How much each team adds to a score ----
// The same steps as SolarForm in bin/solar_trends.dart, which has learned from every match of the
// season; this carries on with matches played since. Everything is a share of the season's usual
// alliance score. Each team has a value and how unsure it still is, and results move the unsure
// teams most. Fitted on the 14,729 matches before Nov 14, 2026. On the 18,150 after it the favorite
// won 72% of the time (62% with OpenSkill), and every step from 50% to 90% came true within 3 points.
// [strong] and [mixed] weigh in each team's strength over the whole season (bin/solar_strength.dart),
// which knows how good its opponents turned out to be. Set on Oct 10 to Nov 20; in the month after,
// matches between teams of different areas went to the favorite 74% of the time instead of 71%.
const FORM = {start: -.21, unsure: .1, aging: .14 / 30, noise: .35, base: .75, limit: 1.3, steep: 3.06, most: .95, strong: .904, mixed: 2.064, unknown: -.25};
const HOUR = 36e5, DAY = 864e5;
function openForm(file) {
  return {usual: file.usual, teams: new Map(Object.entries(file.teams).map(([number, [value, doubt, hour, strength]]) => [number, {value: value / 1000, doubt: doubt / 1000, at: hour * HOUR, ...(Number.isFinite(strength) ? {strength: strength / 1000} : {}), ...(file.sure > 0 ? {sure: file.sure} : {})}]))};
}
// Match id → red's chance before it, or null when nobody could tell.
function openOdds(file) {
  const odds = new Map();
  for (let at = 0, id = 0; at < file.red.length; at += 2) { id += file.red[at]; odds.set(id, file.red[at + 1] / 100 || null); }
  return odds;
}
// A team at a moment: less sure again after a break, because robots change between events.
function formOf(teams, number, now) {
  const team = teams.get(number);
  if (!team) return {value: FORM.start, doubt: FORM.unsure, at: now, fresh: true};
  const days = (now - team.at) / DAY;
  return {value: team.value, doubt: days > 1 ? Math.min(FORM.unsure, team.doubt + FORM.aging * Math.min(days, 60)) : team.doubt, at: now, ...(team.strength === undefined ? {} : {strength: team.strength}), ...(team.sure ? {sure: team.sure} : {})};
}
// What a team is worth in a match, on the scale of [value]: that and its season-long strength together.
const powerOf = (team) => Number.isFinite(team.strength) || team.fresh ? (FORM.mixed * team.value + FORM.strong * (team.strength ?? FORM.unknown)) / FORM.steep : team.value;
const totalOf = (side, key) => sum(side.map((team) => team[key]));
const hasForm = (side) => side.length > 0 && side.every((team) => Number.isFinite(team?.value) && Number.isFinite(team?.doubt));
function formChance(own, other) {
  const lead = (totalOf(own, 'value') - totalOf(other, 'value')) / Math.sqrt(1 + totalOf(own, 'doubt') + totalOf(other, 'doubt'));
  // Older season files have no strengths; a team new to the season gets a typical newcomer's.
  const known = [...own, ...other].some((team) => Number.isFinite(team.strength));
  const strength = (side) => sum(side.map((team) => team.strength ?? (team.fresh ? FORM.unknown : 0)));
  // In some competitions the same lead decides more matches (SolarForm.sure).
  const sure = [...own, ...other].find((team) => team.sure)?.sure ?? 1;
  const odds = known ? FORM.mixed * sure * lead + FORM.strong * (strength(own) - strength(other)) : FORM.steep * sure * lead;
  return Math.max(1 - FORM.most, Math.min(FORM.most, 1 / (1 + Math.exp(-odds))));
}
// Gives every match its chance: from the season's file when it was already counted there, otherwise
// worked out here, finished matches first so the ones still to play know about them.
function setChances(matches, known) {
  if (!known) { for (const match of matches || []) delete match.redChance; return; }
  const teams = new Map(), now = Date.now(), numbers = (entry) => entry.teams.map((team) => String(team.number).toUpperCase());
  const at = (match) => Date.parse(match.started || match.scheduled || match.after || '') || now;
  const rows = (matches || []).flatMap((match) => {
    const red = side(match, 'red'), blue = side(match, 'blue');
    match.redChance = null;
    if (red?.teams?.length !== 2 || blue?.teams?.length !== 2 || !(match.round === 'qualification' || isElimination(match))) return [];
    const done = Boolean(match.completed && red.score >= 0 && blue.score >= 0 && (red.score || blue.score));
    if (done && known.odds.has(Number(match.id))) { match.redChance = known.odds.get(Number(match.id)); return []; }
    return [{match, red, blue, done, at: at(match)}];
  }).sort((a, b) => b.done - a.done || a.at - b.at || a.match.id - b.match.id);
  const find = (number, time) => formOf(teams.has(number) ? teams : known.form.teams, number, time);
  for (const {match, red, blue, done, at: time} of rows) {
    const [own, other] = [red, blue].map((entry) => numbers(entry).map((number) => find(number, time)));
    if (![...own, ...other].every((team) => team.fresh)) match.redChance = formChance(own, other);
    if (!done) continue;
    for (const [entry, form] of [[red, own], [blue, other]]) {
      const miss = Math.max(-FORM.limit, Math.min(FORM.limit, entry.score / known.form.usual - FORM.base - totalOf(form, 'value'))), spread = totalOf(form, 'doubt') + FORM.noise;
      numbers(entry).forEach((number, index) => { const {value, doubt, strength, sure} = form[index], share = doubt / spread; teams.set(number, {...(strength === undefined ? {} : {strength}), ...(sure ? {sure} : {}), value: value + share * miss, doubt: doubt * (1 - share), at: time}); });
    }
  }
}
// One team's share of that, in points.
const addedPoints = (value, usual) => Math.max(0, usual * ((.29 + .81 * FORM.base) / 2 + .81 * value));
const pointsAdded = (form, number) => {
  const team = form?.teams.get(String(number).toUpperCase());
  return team && form.usual > 0 ? addedPoints(team.value, form.usual) : null;
};
// What teams added after each of their events. An average team adds half of the usual score.
function openProgress(file) {
  const last = Math.max(...file.days.map(([day]) => day)) * DAY;
  const path = (number) => {
    const list = file.teams[String(number).toUpperCase()] || [], out = [];
    for (let at = 0; at < list.length; at += 3) {
      const [day, usual] = file.days[list[at + 1]], value = list[at + 2] / 1000;
      out.push({id: file.events[list[at]], at: day * DAY, value, adds: addedPoints(value, usual), average: usual / 2});
    }
    return out;
  };
  // How many more points a team adds now than [days] before the newest match. Null for teams that did
  // not play in that time, or had fewer than two events before it.
  const gain = (number, usual, days = 28) => {
    const steps = path(number), before = steps.filter((step) => step.at <= last - days * DAY);
    return before.length > 1 && before.length < steps.length ? addedPoints(steps.at(-1).value, usual) - before.at(-1).adds : null;
  };
  return {last, path, gain};
}
// What two teams are likely to score together.
function expectedScore(own, usual) {
  return own.length === 2 && hasForm(own) && usual > 0 ? Math.max(0, usual * (.29 + .81 * (FORM.base + totalOf(own, 'value')))) : null;
}
// A team's numbers for the odds, from the season's ratings (with [board].form when it is there).
function teamOf(board, number) {
  const skill = board?.get(number)?.skill;
  if (!Number.isFinite(skill?.mean) || !Number.isFinite(skill?.uncertainty)) return null;
  const form = board.form ? formOf(board.form.teams, String(number).toUpperCase(), Date.now()) : null;
  return {mean: skill.mean, uncertainty: skill.uncertainty, rating: skill.rating ?? 0, ...(form ? {value: form.value, doubt: form.doubt, ...(form.strength === undefined ? {} : {strength: form.strength})} : {})};
}

// Red's chance before a match, null when nobody could tell. Seasons without a file of chances use
// the forecast sent with the match.
function redChance(match) {
  if (match.redChance !== undefined) return match.redChance;
  const raw = match.forecast?.red;
  if (!Number.isFinite(raw)) return null;
  if (raw === .5) return .5;
  let low = -6, high = 6;
  for (let step = 0; step < 30; step++) { const middle = (low + high) / 2; if (normal(middle) < raw) low = middle; else high = middle; }
  return honest((low + high) / 2);
}
function winChance(first, second) {
  if (first.length === second.length && hasForm(first) && hasForm(second)) return formChance(first, second);
  const all = [...first, ...second];
  const scale = Math.sqrt(sum(all.map((team) => team.uncertainty ** 2)) + 2 * BETA * BETA);
  const z = (sum(first.map((team) => team.mean)) - sum(second.map((team) => team.mean))) / scale;
  return honest(z);
}
function normal(x) {
  const t = 1 / (1 + .2316419 * Math.abs(x));
  const tail = Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI) * t *
    (.319381530 + t * (-.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x < 0 ? tail : 1 - tail;
}

// Share of the list this value beats, 0–1, with equal values counted half.
function percentile(value, values) {
  if (!Number.isFinite(value) || !values.length) return null;
  let below = 0, equal = 0;
  for (const other of values) if (other < value) below++; else if (other === value) equal++;
  return (below + equal / 2) / values.length;
}

// What kind of event it is, read from its name as VEX writes it.
function eventLevel(name) {
  const text = String(name || '').toLowerCase();
  if (/world championship/.test(text) && !/qualif/.test(text)) return 'Worlds';
  if (/signature/.test(text)) return 'Signature';
  if (/championships?\b|锦标赛|总决赛/.test(text)) return 'Championship';
  if (/skills[- ]only/.test(text)) return 'Skills only';
  if (/\bleague\b/.test(text)) return 'League';
  if (/\bscrimmage\b/.test(text)) return 'Scrimmage';
  return 'Tournament';
}
function eventGrade(name) {
  const text = String(name || '');
  const middle = /\bMS\b|middle|初中|小学/i.test(text), high = /\bHS\b|high school|高中/i.test(text);
  return /blended/i.test(text) || middle === high ? 'Blended' : middle ? 'Middle School' : 'High School';
}

// ---- Sortable tables ----
// columns: [{key, label, title, low (smaller is better), format(row), className, text}]; the page
// calls `table(...)` for the markup and `wire` keeps the headings working.
const sorted = (rows, column, down) => [...rows].sort((a, b) => {
  const [x, y] = [a, b].map((row) => column.sort ? column.sort(row) : row[column.key]);
  const missing = (value) => value === null || value === undefined || Number.isNaN(value);
  if (missing(x) || missing(y)) return missing(x) - missing(y);
  const order = typeof x === 'string' ? x.localeCompare(y, undefined, {numeric: true}) : x - y;
  return down ? -order : order;
});
const tables = new Map();
let tableCount = 0;
// Not every season posts autonomous points; a column of nothing but dashes is left out.
const AUTO_COLUMNS = ['auto', 'autos', 'awp', 'skills', 'combinedScore'];
function table(rows, cols, {sort, down, limit = 0, rowAttributes = () => '', id} = {}) {
  const key = id || 'stat-table-' + (++tableCount % 200);
  const saved = id && tables.get(id);
  cols = cols.filter((entry) => !AUTO_COLUMNS.includes(entry.key) || rows.some((row, index) => entry.format(row, index) !== '—'));
  tables.set(key, {rows, cols, sort: saved?.sort ?? sort ?? cols[0].key, down: saved?.down ?? down ?? false,
    limit: saved?.limit ?? limit, step: limit, rowAttributes});
  return '<div class="stat-table" data-stat-table="' + escape(key) + '">' + tableBody(key) + '</div>';
}
function tableBody(key) {
  const {rows, cols, sort, down, limit, rowAttributes} = tables.get(key);
  const column = cols.find((entry) => entry.key === sort) || cols[0];
  const ordered = sorted(rows, column, down);
  const visible = limit ? ordered.slice(0, limit) : ordered;
  return '<div class="table-wrap"><table><thead><tr>' + cols.map((entry) => '<th scope="col" class="' + (entry.text ? '' : 'numeric ') +
    (entry.className || '') + '"' + (entry.key === column.key ? ' aria-sort="' + (down ? 'descending' : 'ascending') + '"' : '') +
    '>' + (!entry.label ? '' : '<button type="button" class="sort-button" data-sort="' + escape(entry.key) + '"' + (entry.title ? ' title="' + escape(entry.title) + '"' : '') + '>' +
    entry.label + '</button>') + '</th>').join('') + '</tr></thead><tbody>' + visible.map((row, index) => '<tr ' + rowAttributes(row) + '>' +
      cols.map((entry) => '<td data-label="' + escape(String(entry.label).replace(/<[^>]*>/g, '')) + '" class="' + (entry.text ? '' : 'numeric ') +
        (entry.className || '') + (entry.key === column.key ? ' sorted' : '') + '">' + entry.format(row, index) + '</td>').join('') + '</tr>').join('') +
    '</tbody></table></div>' + (visible.length < ordered.length || ordered.length > 7 ? '<div class="table-foot">' + (visible.length < ordered.length ? '<button type="button" class="show-more" data-more>Show more <span>' +
      visible.length + ' of ' + ordered.length.toLocaleString('en-US') + '</span></button>' : '') + (ordered.length > 7 ? '<button type="button" class="quiet-button" data-download title="Every row of this table, for Excel or Google Sheets">Download table</button>' : '') + '</div>' : '');
}

// ---- Tables as a file ----
const plain = (html) => { const holder = document.createElement('template'); holder.innerHTML = html; return holder.content; };
const tidyText = (text) => { const value = String(text ?? '').replace(/\s+/g, ' ').trim(); return value === '—' ? '' : value; };
// A team's cell holds its number with the name in small print below: two columns in a file.
function sheet(rows, cols) {
  const names = cols.map((entry) => entry.key === 'rank' ? 'Rank' : tidyText(plain(entry.label).textContent) || entry.key);
  const cells = rows.map((row, index) => cols.map((entry) => {
    if (entry.file) return [tidyText(entry.file(row)), ''];
    const holder = plain(entry.format(row, index)), small = [...holder.querySelectorAll('small')].map((part) => { part.remove(); return tidyText(part.textContent); });
    return [tidyText(holder.textContent), small.join(' ')];
  }));
  const extra = cols.map((_, at) => cells.some((row) => row[at][1]));
  return [names.flatMap((name, at) => extra[at] ? [name, name === 'Team' ? 'Name' : name + ' details'] : [name]),
    ...cells.map((row) => row.flatMap((pair, at) => extra[at] ? pair : [pair[0]]))];
}
// Text that starts like a formula is kept as text, so opening the file can never run anything.
// Spreadsheets only read “-” as a minus sign.
const csvCell = (written) => {
  const value = written.replace(/^−(?=[\d.])/, '-');
  const text = /^[=@\t\r]/.test(value) || /^[+-]/.test(value) && !/^[+-][\d.]+%?$/.test(value) ? "'" + value : value;
  return /[",\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
};
const csv = (lines) => lines.map((line) => line.map((value) => csvCell(String(value ?? ''))).join(',')).join('\r\n') + '\r\n';
// The first character tells Excel the file is UTF-8, so accents and dashes come out right.
const download = (name, lines) => saveFile(name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) + '.csv', '\ufeff' + csv(lines), 'text/csv;charset=utf-8');
function saveFile(name, text, type) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], {type}));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

// Sorting moves each row to its new place instead of swapping the table in one blink. Rows are told
// apart by their first link or button.
const rowName = (row) => row.querySelector('a, td button')?.textContent || row.cells[0]?.textContent;
const rowPlaces = (holder) => new Map([...holder.querySelectorAll('tbody tr')].slice(0, 80).map((row) => [rowName(row), row.getBoundingClientRect().top]));
function glideRows(holder, before) {
  if (!holder.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const rows = [...holder.querySelectorAll('tbody tr')].slice(0, 80).map((row) => [row, row.getBoundingClientRect().top]);
  for (const [row, top] of rows) {
    if (top > innerHeight) break;
    const from = before.get(rowName(row));
    if (from === undefined) row.animate([{opacity: 0}, {opacity: 1}], {duration: 260});
    else if (Math.abs(from - top) > 1) row.animate([{transform: 'translateY(' + Math.max(-600, Math.min(600, from - top)) + 'px)'}, {transform: 'none'}], {duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)'});
  }
}

// Headings that sort, "Show more", and the small dark label for whatever the pointer is on in a plot.
function wire(document) {
  document.addEventListener('click', (event) => {
    const button = event.target.closest?.('[data-stat-table] [data-sort], [data-stat-table] [data-more], [data-stat-table] [data-download]');
    if (!button) return;
    const holder = button.closest('[data-stat-table]');
    const state = tables.get(holder.dataset.statTable);
    if (!state) return;
    event.stopPropagation();
    if ('download' in button.dataset) {
      const {rows, cols, sort, down} = state, heading = holder.closest('.stat-block, dialog')?.querySelector('h2, h3, header strong')?.textContent ||
        document.querySelector('.detail-tabs [aria-pressed="true"]')?.textContent || '';
      const page = [...document.querySelectorAll('h1')].find((title) => title.offsetParent)?.textContent || 'solarscout';
      return download(page + ' ' + heading, sheet(sorted(rows, cols.find((entry) => entry.key === sort) || cols[0], down), cols));
    }
    if (button.dataset.sort) {
      const column = state.cols.find((entry) => entry.key === button.dataset.sort);
      // A new column starts with its best value on top; clicking again flips it.
      state.down = state.sort === column.key ? !state.down : !(column.low || column.text);
      state.sort = column.key;
    } else state.limit += Math.max(state.step, 50);
    const scroller = holder.querySelector('.table-wrap'), left = scroller.scrollLeft, before = rowPlaces(holder);
    holder.innerHTML = tableBody(holder.dataset.statTable);
    glideRows(holder, before);
    holder.querySelector('.table-wrap').scrollLeft = left;
    if (button.dataset.sort) holder.querySelector('[data-sort="' + button.dataset.sort + '"]')?.focus({preventScroll: true});
  }, true);
  const label = Object.assign(document.createElement('div'), {className: 'chart-tip'});
  label.setAttribute('role', 'status');
  document.body.append(label);
  let shown = null, ring = null, leaving;
  const hide = () => {
    clearTimeout(leaving);
    shown = null;
    label.classList.remove('shown');
    ring?.classList.remove('shown');
  };
  const show = (target) => {
    clearTimeout(leaving);
    if (target === shown && target.isConnected) return;
    const still = !label.classList.contains('shown');
    shown = target;
    label.textContent = target.dataset.tip;
    const box = target.getBoundingClientRect(), width = document.documentElement.clientWidth, own = {width: label.offsetWidth, height: label.offsetHeight};
    const above = Math.max(box.top, 0) - own.height - 8;
    // It appears in place, then glides from point to point.
    if (still) label.style.transition = 'opacity .14s';
    label.style.transform = 'translate(' + Math.round(Math.max(8, Math.min(width - own.width - 8, box.left + box.width / 2 - own.width / 2))) + 'px,' + Math.round(above > 70 ? above : Math.min(box.bottom + 8, innerHeight - own.height - 8)) + 'px)';
    if (still) { void label.offsetWidth; label.style.transition = ''; }
    label.classList.add('shown');
    // One ring per plot moves between its points.
    const svg = target.matches('circle.hit') ? target.ownerSVGElement : null;
    if (ring && ring.ownerSVGElement !== svg) { ring.remove(); ring = null; }
    if (!svg) return;
    if (!ring) {
      ring = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      ring.setAttribute('class', 'ring');
      svg.append(ring);
    }
    if (!ring.classList.contains('shown')) ring.style.transition = 'opacity .14s';
    ring.setAttribute('r', target.getAttribute('r'));
    ring.style.transform = 'translate(' + target.getAttribute('cx') + 'px,' + target.getAttribute('cy') + 'px)';
    void ring.getBoundingClientRect();
    ring.style.transition = '';
    ring.classList.add('shown');
  };
  // In a plot with points, the closest one answers, so nothing blinks on the way between two.
  const points = new WeakMap();
  const nearest = (event) => {
    const svg = event.target.closest?.('.plot svg');
    if (!svg) return null;
    if (!points.has(svg)) points.set(svg, [...svg.querySelectorAll('circle.hit')].map((node) => [Number(node.getAttribute('cx')), Number(node.getAttribute('cy')), node]));
    const box = svg.getBoundingClientRect(), x = event.clientX - box.left, y = event.clientY - box.top;
    let best = null, far = event.pointerType === 'mouse' ? 90 : 60;
    for (const [cx, cy, node] of points.get(svg)) {
      // A point has to be clearly closer than the current one to take over.
      const away = Math.hypot(cx - x, cy - y) + (node === shown ? -3 : 0);
      if (away < far) { far = away; best = node; }
    }
    return best;
  };
  const follow = (event) => {
    const target = event.target.closest?.('[data-tip]:not(circle)') || nearest(event);
    if (target) show(target);
    else if (shown && event.type !== 'pointerdown') { clearTimeout(leaving); leaving = setTimeout(hide, 90); }
    else hide();
  };
  document.addEventListener('pointermove', follow, {passive: true});
  document.addEventListener('pointerdown', follow, {passive: true});
  document.addEventListener('pointerover', (event) => { if (shown) follow(event); }, {passive: true});
  document.documentElement.addEventListener('pointerleave', hide);
  document.addEventListener('focusin', (event) => { const target = event.target.closest?.('[data-tip]'); if (target) show(target); });
  addEventListener('scroll', hide, {passive: true, capture: true});
}

// "Dec 27". One writer for all of them: making a new one for each date is what takes the time.
const shortDays = new Intl.DateTimeFormat('en-US', {month: 'short', day: 'numeric', timeZone: 'UTC'});
const shortDay = (value) => { const date = new Date(value); return Number.isNaN(date.valueOf()) ? '' : shortDays.format(date); };
globalThis.solarStats = {shortDay, winnerOf, sum, mean, median, inOrder, quantile, deviation, histogram, played, summary, winningScore, disqualifications, autoWinPoints,
  autoShare, teamLines, alliances, teamSeason, winChance, redChance, teamOf, powerOf, openForm, formOf, openOdds, setChances, pointsAdded, openProgress, expectedScore, percentile, eventLevel, eventGrade, isElimination, side,
  table, forget: (id) => tables.delete(id), wire, rowPlaces, glideRows, csv, sheet, download, saveFile};
if (globalThis.document) wire(document);
})();
