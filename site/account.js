// Your dashboard (/#account, and the front page once you are signed in): the next event played out in
// advance, what changed since the last one, where your team stands, what is worth working on, your goals
// and the teams you follow. The team is saved on the account, or in this browser without one (profile.js).
(() => {
  const root = document.getElementById('accountView');
  if (!root) return;
  const S = globalThis.solarStats, C = globalThis.solarScouting, T = globalThis.solarTools, L = globalThis.solarLists, M = globalThis.solarMatchday, A = globalThis.solarAsk;
  const {tile, block, one, whole, signed} = C;
  const DAY = 864e5, count = (value) => Number(value || 0).toLocaleString('en-US');
  const TABS = [['overview', 'Overview'], ['stats', 'Stats'], ['events', 'Events'], ['people', 'Partners & opponents'], ['following', 'Following']];
  let request = 0, tab = 'overview', unwire;
  // The sign-in the dashboard was last drawn for, so repeated notices don't redraw it.
  let drawnFor, drawnAt = 0, showing;
  const signature = (session) => JSON.stringify([session?.user.id || '', session ? session.user.user_metadata?.team : globalThis.solarProfile?.team || '']);
  const waiting = (rows = 3) => '<div class="account-skeleton" role="status" aria-label="Loading">' + '<span class="sk"></span>'.repeat(rows) + '</div>';
  const saved = () => globalThis.solarProfile?.session?.user.user_metadata || {};

  // The newest season that has started, as the rest of the site picks it.
  function currentSeason(seasons) {
    const year = new Date().getFullYear(), startYear = (item) => Number(item.name?.match(/20\d{2}/)?.[0]) || 0;
    const found = seasons.filter((item) => startYear(item) <= year).sort((a, b) => startYear(b) - startYear(a) || b.id - a.id)[0];
    if (!found) throw new Error('No seasons available.');
    return found.id;
  }

  // Whether live results say more than Solar's own files did.
  const newer = (live, shown) => { const done = (profile) => (profile.matches || []).filter((match) => match.completed).length; return !live.partial && Boolean(live.team) && done(live) !== done(shown); };
  async function render(team, latest) {
    const id = ++request, current = () => id === request && !root.hidden;
    if (!root.querySelector('.my-page')) root.innerHTML = '<div class="account-head"><h1 id="accountTitle">' + escape(team) + '</h1></div>' + waiting(6);
    const {seasons, ...others} = await api('seasons'), season = others[document.getElementById('season').dataset.league]?.[0]?.id ?? currentSeason(seasons);
    // Live results can take seconds: the page starts from Solar's own files then.
    const asked = latest ? Promise.resolve(latest) : api('team', {seasonId: season, number: team});
    const quick = latest ? asked : new Promise((done) => setTimeout(done, 500)).then(() => savedTeam(team, season)).catch(() => null).then((found) => found ? {...found, early: true} : asked);
    const [profile, board, extras, progress, trends] = await Promise.all([Promise.race([asked, quick]), C.seasonBoard(season), C.seasonTeams(season), C.seasonProgress(season), C.seasonFile('trends', season)]);
    if (id !== request) return;
    C.markChances(profile.matches || [], season);
    const matches = profile.matches || [], top = new Set([...(board || [])].filter(([, row]) => row.rank <= 100).map(([number]) => number));
    const mine = {team, season, board, extras, progress, trends, matches, info: profile.team || {number: team}, events: profile.events || [], row: board?.get(team), extra: extras?.get(team),
      own: S.teamSeason(matches, team, {ratings: C.ratingsOf(board || new Map()), top}), details: new Map()};
    mine.early = profile.early === true;
    mine.full = asked.then((live) => live.team || mine.info, () => mine.info);
    if (mine.early) asked.then((live) => { if (current() && newer(live, profile)) render(team, live).catch(() => {}); }, () => {});
    mine.upcoming = L.nextEvents(season, team);
    mine.calendar = recentApi('events', {seasonId: season}, 10).catch(() => []);
    mine.history = api('team', {seasonId: season, number: team, history: 1}, {quick: true}).catch(() => null);
    // A season still loading on the server is asked for again.
    if (profile.partial) setTimeout(() => { if (current()) render(team).catch(() => {}); }, 8000);
    root.innerHTML = '<div class="my-page"><div class="account-head"><div><h1 id="accountTitle">' + escape(team) + ' <span>' + escape(mine.info.teamName || mine.row?.teamName || '') + '</span></h1><p class="account-sub">' +
      escape([mine.info.organization, locationText(mine.info.location)].filter(Boolean).join(' · ')) + '</p></div><div class="account-actions"><button type="button" class="quiet-button" data-change-team>Change team</button><a class="quiet-button" href="' + teamPath(team, season) + '">Team page</a></div></div>' +
      '<div class="detail-toolbar"><div class="detail-tabs" role="group" aria-label="Your dashboard"><span class="nav-indicator" aria-hidden="true"></span>' + TABS.map(([key, name]) => '<button type="button" data-my-tab="' + key + '" aria-pressed="' + (key === tab) + '">' + name + '</button>').join('') + '</div></div><div class="stats-page" id="myPanel"></div></div>';
    const bar = root.querySelector('.detail-tabs'), panel = root.querySelector('#myPanel');
    unwire?.();
    const indicator = wireSlidingIndicator(bar, 'button', '[aria-pressed="true"]', false);
    unwire = indicator.disconnect;
    const open = () => {
      panel.innerHTML = '';
      const still = () => current() && panel.isConnected;
      ({overview, stats, events, people, following})[tab](panel, mine, still);
      panel.classList.remove('event-section-enter'); void panel.offsetWidth; panel.classList.add('event-section-enter');
    };
    bar.onclick = (click) => {
      const button = click.target.closest('[data-my-tab]');
      if (!button || button.dataset.myTab === tab) return;
      tab = button.dataset.myTab;
      bar.querySelectorAll('button').forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
      indicator.sync();
      open();
    };
    root.querySelector('[data-change-team]').onclick = () => pickTeam(() => { drawnFor = undefined; show(); });
    open();
  }

  // A part that fills itself in once its data is here. One slow answer never holds up the others.
  function part(panel, still, load, rows) {
    const holder = document.createElement('div');
    holder.className = 'my-part';
    holder.innerHTML = waiting(rows);
    panel.append(holder);
    Promise.resolve().then(load).then((html) => {
      if (!still() || !holder.isConnected) return;
      if (!html) { holder.remove(); return; }
      holder.innerHTML = html;
      if (!calm.matches) holder.animate([{opacity: 0, transform: 'translateY(10px)'}, {opacity: 1, transform: 'none'}], {duration: 360, easing: 'cubic-bezier(.2,.7,.2,1)'});
    }).catch(() => { if (holder.isConnected) holder.innerHTML = '<p class="status">This part could not load. It will try again next time you open it.</p>'; });
    return holder;
  }

  // ---- Overview ----
  function overview(panel, mine, still) {
    part(panel, still, () => nextEvent(mine), 5);
    part(panel, still, () => sinceLast(mine), 2);
    if (mine.early || mine.events.some((event) => Date.parse(event.start) > Date.now())) part(panel, still, () => laterEvents(mine), 4);
    const now = document.createElement('div');
    now.innerHTML = tiles(mine);
    panel.append(now);
    if (mine.own.matches) part(panel, still, () => lastEvent(mine), 4);
    if (mine.own.matches) part(panel, still, () => onVideo(mine), 3);
    part(panel, still, () => standing(mine), 6);
    part(panel, still, () => globalThis.solarAwards.ownPath(mine), 3);
    if (mine.row) {
      const work = document.createElement('div');
      work.innerHTML = workOn(mine);
      panel.append(work);
    }
    if (mine.own.matches) { const kept = document.createElement('div'); kept.innerHTML = remembered(mine); panel.append(kept); }
    part(panel, still, () => close(mine), 5);
    part(panel, still, () => analyses(mine), 1);
  }

  const rosterOf = (sku) => recentApi('event', {sku, roster: 1}, 30).then((rows) => Array.isArray(rows) ? rows : [], () => []);
  async function sinceLast({team, season, board, upcoming}) {
    const [first] = (await upcoming) || [], teams = first ? (await rosterOf(first.sku)).map((entry) => entry.number) : [];
    return globalThis.solarSince.block({season, board, teams: [team, ...(globalThis.solarProfile?.favorites?.teams || []).filter((number) => number !== team)], next: first ? {sku: first.sku, name: first.name, teams} : null});
  }
  const isOn = (event) => { const left = L.daysAway(event); return left === 'On now'; };
  const eventLine = (event) => [dateRange(event), locationText({city: event.location?.city, region: event.location?.region || event.location?.country})].filter(Boolean).join(' · ');
  // The next event: the match about to start when it is on, or the whole event played out in advance.
  async function nextEvent(mine) {
    const {team, season, board} = mine, planned = await mine.upcoming;
    const list = planned || [];
    if (!list.length) return block('Next event', '', '<p class="status">' + (planned ? 'No event planned yet.' : 'Events could not load.') + '</p>');
    const [first] = list, heading = (note) => '<section class="my-next"><div><h2>' + eventLink(first.sku, first.name, season) + '</h2><p>' + escape(eventLine(first)) + '</p></div><p class="my-days"><b>' + L.whenSaid(first) + '</b>' + (note ? '<span>' + note + '</span>' : '') + '</p></section>';
    let body = '';
    if (isOn(first)) {
      const data = await recentApi('event', {sku: first.sku}, 1).catch(() => null), found = data?.matches || [];
      await C.seasonChances(season);
      C.markChances(found, season);
      const own = M.teamMatches(found, team, board), next = own.length ? M.nextMatch(own) : null, row = data?.standings?.find((entry) => entry.team.number === team), left = own.filter((entry) => !entry.done).length;
      const names = (numbers) => numbers.map((number) => teamLink(number, season)).join(' ');
      body = heading(row?.rank > 0 ? '#' + row.rank + ' of ' + data.standings.length + ', ' + C.record(row) : '') +
        (next ? '<div class="stats stat-tiles">' + tile('Next match', next.match.name, '', M.until(next.time)) + (next.chance === null ? '' : tile('Chance to win', percent(next.chance))) + '<span><small>With</small><b>' + (names(next.partners) || '—') + '</b></span>' + '<span><small>Against</small><b>' + (names(next.rivals) || '—') + '</b></span>' + tile('Still to play', left) + '</div>' : own.length ? '<p class="stat-read">All matches played.</p>' : '');
      if (own.length) body += '<p class="my-links"><a class="more-link" href="/event/' + encodeURIComponent(first.sku) + '?season=' + season + '#myteam">Your day at this event</a> <a class="more-link" href="/event/' + encodeURIComponent(first.sku) + '?season=' + season + '#watch">Watch</a></p>';
    }
    if (!body || !/stat-tiles|stat-read/.test(body)) {
      const roster = await rosterOf(first.sku), numbers = roster.map((entry) => entry.number), rows = M.outlook(first, numbers, board);
      const known = numbers.map((number) => ({number, adds: mine.extras?.get(number)?.adds})).filter((entry) => Number.isFinite(entry.adds)).sort((a, b) => b.adds - a.adds), place = known.findIndex((entry) => entry.number === team) + 1;
      const average = rows ? M.expectedAverage(first, numbers, board) : null, strong = numbers.filter((number) => board?.get(number)?.rank <= 100).length;
      body = heading(numbers.length ? count(numbers.length) + ' teams' : '') + (rows?.has(team) ? M.ownOutlook(first, rows, board, team, mine.matches, 'What to expect') :
        '<p class="stat-read">' + (numbers.length ? numbers.includes(team) ? 'Not enough results for a prediction.' : escape(team) + ' is not on the list of teams yet.' : 'The teams have not been posted yet.') + '</p>') +
        (known.length > 3 ? '<div class="stats stat-tiles">' + (place ? tile('Your strength here', '#' + place, 'By how many points each team adds to a score', 'of ' + known.length) : '') + tile('Top 100 teams', strong, 'Teams in the season’s top 100 by Solar score') +
          (Number.isFinite(average) ? tile('Expected score', Math.round(average), 'Average alliance score') : '') + (mine.extra ? tile('You add', one(mine.extra.adds), 'Points you are likely to add to your alliance’s next score') : '') + '</div>' : '') +
        '<p class="my-links"><a class="more-link" href="/event/' + encodeURIComponent(first.sku) + '?season=' + season + '#stats">Full preview</a></p>';
    }
    return body;
  }
  // The events after that one. Their lists of teams can take a while, so they never hold up the next event.
  async function laterEvents(mine) {
    const {team, season, board} = mine, later = ((await mine.upcoming) || []).slice(1);
    if (!later.length) return '';
    const rows = await Promise.all(later.slice(0, 6).map(async (event) => {
      const numbers = (await rosterOf(event.sku)).map((entry) => entry.number), own = (await M.outlookSoon(event, numbers, board))?.get(team);
      return {event, teams: numbers.length, own, top: numbers.filter((number) => board?.get(number)?.rank <= 100).length};
    }));
    return block('After that', '', S.table(rows, [
      {key: 'date', label: 'Event', text: true, low: true, className: 'stat-event', sort: (row) => Date.parse(row.event.start), format: (row) => eventLink(row.event.sku, row.event.name, season) + '<small>' + escape(eventLine(row.event)) + '</small>'},
      {key: 'teams', label: 'Teams', format: (row) => row.teams ? count(row.teams) : '—'}, {key: 'top', label: 'Top 100', title: 'Teams in the season’s top 100', format: (row) => row.teams ? String(row.top) : '—'},
      {key: 'seed', label: 'Likely seed', low: true, sort: (row) => row.own?.mid ?? null, format: (row) => row.own ? M.span(row.own) : '—'},
      {key: 'picked', label: 'Playoffs', sort: (row) => row.own?.picked ?? null, format: (row) => row.own ? M.likely(row.own.picked) : '—'},
      {key: 'title', label: 'Wins it', sort: (row) => row.own?.title ?? null, format: (row) => row.own ? '<b>' + M.likely(row.own.title) + '</b>' : '—'},
    ], {id: 'my-next', sort: 'date'}));
  }

  function tiles({row, extra, own, progress, team}) {
    if (!row && !own.matches) return '<p class="status">Your numbers appear after the first scored match this season.</p>';
    const gain = progress?.gain(team);
    return '<div class="stats stat-tiles">' + (row ? tile('Solar rank', '#' + count(row.rank), 'Among every team this season') : '') + tile('Record', C.record(own), '', own.matches ? percent(own.wins / own.matches) + ' won' : '') +
      (extra ? tile('You add', one(extra.adds), 'Points you are likely to add to your alliance’s next score. New matches count most', Number.isFinite(gain) && Math.abs(gain) >= .05 ? signed(gain) + ' in 4 weeks' : '') : '') + tile('Average score', one(own.average), 'Average alliance score, playoffs included') + tile('High score', whole(own.high)) +
      (extra && extra.recentWins + extra.recentLosses ? tile('Last ' + (extra.recentWins + extra.recentLosses), extra.recentWins + '–' + extra.recentLosses) : '') +
      (own.expected !== null ? tile('Wins vs predicted', signed(own.actual - own.expected), 'Won ' + own.actual + ' of ' + own.forecast + ' predicted matches. The predictions expected ' + one(own.expected)) : '') +
      (extra ? tile('Tournaments won', extra.titles) : '') + (row?.combinedScore > 0 ? tile('Skills', row.combinedScore, 'Best driver run plus best autonomous run') : '') + '</div>';
  }

  const detailOf = (mine, event) => { if (!mine.details.has(event.id)) mine.details.set(event.id, C.teamEventDetail({number: mine.team}, event, [...new Set(mine.matches.filter((match) => match.event?.id === event.id).map((match) => match.division?.id).filter((id) => id !== undefined))]).catch(() => ({}))); return mine.details.get(event.id); };
  // What the last event changed.
  async function lastEvent(mine) {
    const {team, season, own, progress} = mine, last = own.games.at(-1)?.match.event, event = mine.events.find((entry) => entry.id === last?.id);
    if (!event) return '';
    const games = own.games.filter((game) => game.match.event?.id === event.id), here = S.teamSeason(games.map((game) => game.match), team), found = await detailOf(mine, event);
    const steps = (progress?.path(team) || []).filter((step) => !step.now), step = steps.findIndex((entry) => entry.id === event.id), change = step > 0 ? steps[step].adds - steps[step - 1].adds : null;
    const finish = S.alliances(S.played(mine.matches.filter((match) => match.event?.id === event.id))).find((entry) => entry.teams.includes(team)), luck = here.expected === null ? null : here.actual - here.expected;
    const surprise = [...games].filter((game) => game.chance !== null && game.result === 'W').sort((a, b) => a.chance - b.chance)[0];
    return '<section class="stat-block"><h2>Since ' + eventLink(event.sku, event.name, season) + '</h2><p class="stat-note">' + escape(eventLine(event)) + '</p><div class="stats stat-tiles">' +
      (found.standing?.rank > 0 ? tile('Finished qualifications', '#' + found.standing.rank, '', 'of ' + found.teams) : '') + tile('Record there', C.record(here)) + (finish ? tile('Playoffs', finish.champion ? 'Champions' : escape(finish.finish)) : '') +
      (change !== null ? tile('Points you add', signed(change), 'How much this event changed the points you are likely to add', 'now ' + one(steps[step].adds)) : '') +
      tile('Average score', one(here.average)) + tile('Best score', whole(here.high)) +
      (luck !== null ? tile('Wins vs predicted', signed(luck), 'The predictions expected ' + one(here.expected) + ' wins') : '') + (found.skills ? tile('Skills there', found.skills.score, '', found.skills.driver + ' + ' + found.skills.programming) : '') + '</div>' +
      (found.awards?.length ? '<p class="stat-read"><b>Awards:</b> ' + found.awards.map(escape).join(', ') + '</p>' : '') + (surprise && surprise.chance < .5 ? '<p class="stat-read">Best win: ' + escape(surprise.match.name) + ', with a ' + percent(surprise.chance) + ' chance before it.</p>' : '') + '</section>';
  }

  // Your own matches that can be watched, newest event first.
  async function onVideo(mine) {
    const {team, season} = mine, events = [...new Map(mine.own.games.map((game) => [game.match.event?.id, game.match.event])).values()].filter(Boolean).reverse().map((event) => mine.events.find((entry) => entry.id === event.id)).filter((event) => event?.sku).slice(0, 5), found = [];
    await solarWatch.load(season);
    for (const event of events) {
      const matches = mine.matches.filter((match) => match.event?.id === event.id && match.completed), divisions = [...new Set(matches.map((match) => match.division?.id).filter(Boolean))];
      const places = Object.assign({}, ...await Promise.all((divisions.length ? divisions : ['']).map((division) => withStreamMarks(api('event', {sku: event.sku, ...(division && {division}), streams: 1}, {quick: true}).catch(() => ({})), event.sku, matches, season))));
      const own = matches.filter((match) => places[match.id]).map((match) => ({...match, replay: places[match.id]}));
      if (own.length) found.push({event, own});
    }
    if (!found.length) return '';
    const line = (match) => { const own = match.alliances.find((side) => side.teams.some((entry) => entry.number === team)), rival = match.alliances.find((side) => side !== own); return '<li>' + replayButton(match) + '<b>' + escape(shortMatch(match)) + '</b><span>' + escape(own.score) + '–' + escape(rival?.score ?? '') + '</span><small>' + (own.score > rival?.score ? 'Won' : own.score < rival?.score ? 'Lost' : 'Tied') + ' with ' + escape(own.teams.map((entry) => entry.number).filter((number) => number !== team).join(', ')) + '</small></li>'; };
    return block('Match videos', '', found.map(({event, own}, index) => '<details class="my-videos"' + (index ? '' : ' open') + '><summary><b>' + escape(shortEvent(event.name)) + '</b><span>' + own.length + (own.length === 1 ? ' match' : ' matches') + '</span></summary><ol>' + own.map(line).join('') + '</ol></details>').join(''));
  }

  // Your place in the world and at home, and the teams just above and below you.
  // A team's record: your own from the matches on this page, which can be newer than the ranking.
  const recordOf = (mine, entry) => entry.number === mine.team && mine.own.matches ? mine.own : entry.row?.skill ? {wins: entry.row.skill.wins, losses: entry.row.skill.losses, ties: entry.row.skill.draws} : null;
  async function standing(mine) {
    const {team, row, board, season, extras, info} = mine;
    if (!row?.rank) return '';
    const home = row.eventRegion || row.region || info.location?.region || info.location?.country, kind = row.eventRegion ? 'eventRegion' : row.region ? 'region' : 'country';
    const all = [...board.values()].filter((entry) => entry.rank > 0).sort((a, b) => a.rank - b.rank), local = home ? all.filter((entry) => entry[kind] === home) : [], country = all.filter((entry) => row.country && entry.country === row.country);
    const list = local.length > 4 ? local : all, at = list.indexOf(row), from = Math.max(0, Math.min(at - 3, list.length - 7)), near = list.slice(from, from + 7).map((entry) => ({number: entry.teamNumber, row: entry, extra: extras?.get(entry.teamNumber), place: list.indexOf(entry) + 1}));
    const grade = (await mine.full).grade === 'Middle School' ? 'Middle School' : 'High School', skills = await recentApi('skills', {seasonId: season, gradeLevel: grade}, 10).catch(() => []);
    const score = skills.find((entry) => entry.teamNumber === team)?.combinedScore, rankAt = (points) => 1 + skills.filter((entry) => entry.combinedScore > points).length, now = score ? rankAt(score) : 0;
    const goal = [1, 3, 5, 10, 25, 50, 100, 250, 500, 1000].filter((mark) => mark < now).at(-1), needed = goal ? skills.map((entry) => entry.combinedScore).sort((a, b) => b - a)[goal - 1] - score + 1 : 0;
    const above = near.find((entry) => entry.place === at), gap = above ? above.row.score - row.score : 0;
    return block('Rank', '', '<div class="stats stat-tiles">' + tile('World', '#' + count(row.rank), 'Solar rank', 'of ' + count(all.length)) + (country.length > 4 && country.length < all.length ? tile(escape(row.country), '#' + count(country.indexOf(row) + 1), '', 'of ' + count(country.length)) : '') + (local.length > 4 ? tile(escape(home), '#' + count(local.indexOf(row) + 1), '', 'of ' + count(local.length)) : '') +
      (now ? tile('Skills, ' + grade.toLowerCase(), '#' + count(now), 'World Skills rank', 'of ' + count(skills.length)) : '') + '</div>' +
      '<p class="stat-read">' + [above ? '<b>' + teamLink(above.number, season) + '</b> is ' + one(Math.max(.1, gap)) + ' ahead of you.' : '', now && needed > 0 ? '<b>' + needed + ' more Skills ' + (needed === 1 ? 'point' : 'points') + '</b> would put you in the top ' + count(goal) + ' of the world.' : ''].filter(Boolean).join(' ') + '</p>' +
      S.table(near, [{key: 'place', label: list === all ? 'World' : escape(home), low: true, format: (entry) => '#' + count(entry.place)}, {...C.teamColumn(season), format: (entry) => teamLink(entry.number, season) + '<small>' + escape(entry.row.teamName || '') + '</small>'},
        {key: 'score', label: 'Solar score', sort: (entry) => entry.row.score, format: (entry) => one(entry.row.score)}, {key: 'record', label: 'Record', sort: (entry) => { const own = recordOf(mine, entry); return own ? own.wins - own.losses : null; }, format: (entry) => { const own = recordOf(mine, entry); return own ? C.record(own) : '—'; }},
        {key: 'average', label: 'Avg', title: 'Average alliance score', sort: (entry) => entry.row.averagePoints ?? null, format: (entry) => one(entry.row.averagePoints)}, {key: 'adds', label: 'Adds', title: 'Points it is likely to add to its alliance’s next score', sort: (entry) => entry.extra?.adds ?? null, format: (entry) => one(entry.extra?.adds)},
        {key: 'skills', label: 'Skills', sort: (entry) => entry.row.combinedScore || null, format: (entry) => entry.row.combinedScore > 0 ? whole(entry.row.combinedScore) : '—'}],
      {id: 'my-ladder', sort: 'place', rowAttributes: (entry) => entry.number === team ? 'class="own"' : ''}));
  }

  // Each part of the game, weakest first, with the next step up and what it takes.
  function workOn({team, board, extras, season}) {
    const parts = C.ratedParts(team, board, extras, season).filter((entry) => !['Schedule', 'Overall'].includes(entry.label)).sort((a, b) => a.share - b.share);
    if (parts.length < 3) return '';
    const best = parts.at(-1);
    return block('Weakest areas', 'Yellow is you.', '<div class="work-list">' + parts.map((entry) => {
      const next = [[.5, 'top half'], [.75, 'top 25%'], [.9, 'top 10%'], [.95, 'top 5%'], [.99, 'top 1%']].find(([share]) => share > entry.share + .005), at = next ? S.quantile(entry.field, next[0]) : null;
      return '<div data-tip="' + escape(entry.note) + '"><span>' + entry.label + '<small>' + C.place(entry.share) + '</small></span>' + S.plots.strip(entry.raw, entry.field) + '<b>' + entry.text + '</b><p>' + (next ? 'The ' + next[1] + ' starts at <b>' + entry.say(at) + '</b>' : 'Among the very best') + '</p></div>';
    }).join('') + '</div><p class="stat-note">Best part: ' + best.label.toLowerCase() + ', #' + count(best.rank) + ' of ' + count(best.field.length) + '.</p>');
  }

  // Wins against the odds, and the ones that got away.
  function remembered({own, season}) {
    const told = own.games.filter((game) => game.chance !== null), won = told.filter((game) => game.result === 'W' && game.chance < .5).sort((a, b) => a.chance - b.chance).slice(0, 4), lost = told.filter((game) => game.result === 'L' && game.chance > .5).sort((a, b) => b.chance - a.chance).slice(0, 4);
    const list = (title, games) => games.length ? '<section class="stat-block"><h2>' + title + '</h2><ul class="match-lines">' + games.map((game) => C.matchLine(game, season, percent(game.chance) + ' chance')).join('') + '</ul></section>' : '';
    return won.length + lost.length ? '<div class="stat-pair">' + list('Biggest upsets', won) + list('Upset losses', lost) + '</div>' : '';
  }

  // Events near home that you have not signed up for.
  async function close({season, team, board, ...mine}) {
    const [calendar, planned, info] = await Promise.all([mine.calendar, mine.upcoming, mine.full]), going = new Set((planned || []).map((event) => event.sku));
    const events = A.nearby(calendar, info.location, {grade: info.grade}).filter((event) => !going.has(event.sku) && Date.parse(event.start) > Date.now()).slice(0, 8);
    if (!events.length) return '';
    // Who has signed up so far, and how it would go if this team did too.
    const rows = await Promise.all(events.map(async (event) => {
      const numbers = (await Promise.race([rosterOf(event.sku), new Promise((done) => setTimeout(done, 7000, []))])).map((entry) => entry.number), own = numbers.length ? M.outlook({...event, seasonId: Number(season)}, [...new Set([...numbers, team])], board)?.get(team) : null;
      return {event, teams: numbers.length, own, top: numbers.filter((number) => board?.get(number)?.rank <= 100).length};
    }));
    return block('Events near you', 'Next 10 weeks. Your chances if you sign up, against the teams signed up so far', S.table(rows, [
      {key: 'event', label: 'Event', text: true, className: 'stat-event', sort: (row) => row.event.name, format: (row) => eventLink(row.event.sku, row.event.name, season) + '<small>' + escape([S.eventLevel(row.event.name) === 'Tournament' ? '' : S.eventLevel(row.event.name), locationText({city: row.event.location?.city, region: row.event.location?.region})].filter(Boolean).join(' · ')) + '</small>'},
      {key: 'date', label: 'Date', sort: (row) => Date.parse(row.event.start), format: (row) => escape(dateRange(row.event).replace(/, \d{4}$/, ''))}, {key: 'away', label: 'Away', sort: (row) => row.event.miles, format: (row) => escape(row.event.away)},
      {key: 'teams', label: 'Teams', format: (row) => row.teams ? count(row.teams) : '—'}, {key: 'top', label: 'Top 100', title: 'Teams in the season’s top 100', format: (row) => row.teams ? String(row.top) : '—'},
      {key: 'seed', label: 'Likely seed', sort: (row) => row.own?.mid ?? null, format: (row) => row.own ? M.span(row.own) : '—'}, {key: 'picked', label: 'Playoffs', sort: (row) => row.own?.picked ?? null, format: (row) => row.own ? M.likely(row.own.picked) : '—'},
      {key: 'title', label: 'Wins it', sort: (row) => row.own?.title ?? null, format: (row) => row.own ? '<b>' + M.likely(row.own.title) + '</b>' : '—'},
    ], {id: 'near-' + season + team, sort: 'date'}));
  }
  async function analyses({team}) {
    const response = await fetch('/api/scoutvision/matches?team=' + encodeURIComponent(team), {signal: AbortSignal.timeout(15000)}).catch(() => null), rows = response?.ok ? (await response.json()).matches || [] : [];
    return rows.length ? block('Your matches in ScoutVision', '', '<ol class="team-list events">' + rows.slice(0, 8).map((row) => '<li><span><a href="/scoutvision/replay/?match=' + encodeURIComponent(row.id) + '">' + escape(row.r) + '</a></span><small>' + escape(row.ev) + '</small><b>' + escape(row.o ? row.o.join('–') : '') + '</b></li>').join('') + '</ol>') : '';
  }

  // ---- The other tabs: the same numbers as the team page ----
  function stats(panel, mine, still) {
    const shared = {team: {...mine.info, number: mine.team}, season: mine.season, matches: mine.matches, board: mine.board, teams: mine.extras, progress: mine.progress};
    panel.innerHTML = C.teamStats(shared);
    Promise.all([mine.history, mine.awp ||= api('team', {seasonId: mine.season, number: mine.team, awp: 1}, {quick: true}).catch(() => null)]).then(([history, awp]) => { if (still() && tab === 'stats' && (history || awp)) panel.innerHTML = C.teamStats({...shared, history, awp}); });
  }
  function events(panel, mine, still) {
    const found = new Map(), shared = {team: {...mine.info, number: mine.team}, season: mine.season, matches: mine.matches, events: mine.events, details: found};
    let history, drawing;
    const draw = () => { if (still() && tab === 'events') panel.innerHTML = C.teamEvents({...shared, history}); };
    const soon = () => { clearTimeout(drawing); drawing = setTimeout(draw, 30); };
    draw();
    mine.history.then((data) => { history = data; soon(); });
    const waiting = mine.events.filter((event) => event.sku && mine.matches.some((match) => match.event?.id === event.id)).reverse();
    const next = async () => { for (let event = waiting.shift(); event && still(); event = waiting.shift()) { found.set(event.id, await detailOf(mine, event)); soon(); } };
    next(); next(); next();
  }
  function people(panel, mine) {
    panel.innerHTML = C.teamPeople({team: {number: mine.team}, season: mine.season, matches: mine.matches, board: mine.board});
  }

  // ---- The teams and events marked with a star, next to your own team ----
  function following(panel, mine, still) {
    const {team, season, board, extras, progress, own} = mine, favorites = globalThis.solarProfile?.favorites || {teams: [], events: []}, others = favorites.teams.filter((number) => number !== team);
    if (!others.length && !favorites.events.length) { panel.innerHTML = '<p class="status">Nothing followed yet. Press ☆ Favorite on a team or event.</p>'; return; }
    const met = new Map(own.rivalList.map((row) => [row.number, row])), rows = [team, ...others].map((number) => ({number, row: board?.get(number), extra: extras?.get(number), met: met.get(number)}));
    const star = (number) => number === team ? '' : '<button type="button" class="favorite-button small" data-favorite-team="' + escape(number) + '" aria-label="Stop following ' + escape(number) + '">★</button> ';
    const lines = [team, ...others.slice(0, 3)].map((number, index) => ({number, tone: ['sun', 'main', 'quiet', 'dotted'][index], steps: progress?.path(number) || []})).filter((line) => line.steps.length > 1);
    panel.innerHTML = (others.length ? block('Teams you follow', '', S.table(rows, [
      {key: 'rank', label: 'Solar rank', low: true, sort: (entry) => entry.row?.rank ?? null, format: (entry) => entry.row?.rank ? '#' + count(entry.row.rank) : '—'},
      {...C.teamColumn(season), format: (entry) => teamLink(entry.number, season) + star(entry.number) + '<small>' + escape(entry.row?.teamName || '') + '</small>'},
      {key: 'record', label: 'Record', sort: (entry) => { const own = recordOf(mine, entry); return own ? own.wins - own.losses : null; }, format: (entry) => { const own = recordOf(mine, entry); return own ? C.record(own) : '—'; }},
      {key: 'last', label: 'Last 10', sort: (entry) => entry.extra ? entry.extra.recentWins - entry.extra.recentLosses : null, format: (entry) => entry.extra && entry.extra.recentWins + entry.extra.recentLosses ? entry.extra.recentWins + '–' + entry.extra.recentLosses : '—'},
      {key: 'average', label: 'Avg', title: 'Average alliance score', sort: (entry) => entry.row?.averagePoints ?? null, format: (entry) => one(entry.row?.averagePoints)}, {key: 'adds', label: 'Adds', title: 'Points it is likely to add to its alliance’s next score', sort: (entry) => entry.extra?.adds ?? null, format: (entry) => one(entry.extra?.adds)},
      {key: 'gain', label: '4 weeks', title: 'How that changed in four weeks', sort: (entry) => entry.extra?.gain ?? null, format: (entry) => signed(entry.extra?.gain)}, {key: 'skills', label: 'Skills', sort: (entry) => entry.row?.combinedScore || null, format: (entry) => entry.row?.combinedScore > 0 ? whole(entry.row.combinedScore) : '—'},
      {key: 'met', label: 'Against you', title: 'Your record when they were on the other side', sort: (entry) => entry.met?.matches ?? null, format: (entry) => entry.met ? C.record(entry.met) : '—'},
      {key: 'chance', label: 'You win', title: 'Your chance against them if both had an equally good partner', sort: (entry) => duel(board, team, entry.number), format: (entry) => { const chance = duel(board, team, entry.number); return chance === null ? '—' : percent(chance); }},
    ], {id: 'my-following', sort: 'rank', rowAttributes: (entry) => entry.number === team ? 'class="own"' : ''})) : '') +
      (lines.length > 1 ? block('Points added by event', '', S.plots.addedTimeline(lines, C.monthDay, () => '')) : '');
    globalThis.solarProfile?.syncFavorites();
    if (others.length) part(panel, still, async () => {
      const [found, awards, calendar] = await Promise.all([globalThis.solarResearch.games(season), globalThis.solarAwards.season(season).catch(() => null), mine.calendar]), names = new Map(calendar.map((event) => [event.sku, event.name]));
      const list = [team, ...others].map((number) => ({number, ...globalThis.solarResearch.lastEvent(found, number)})).filter((entry) => entry.sku).map((entry) => ({...entry, awards: (awards?.wins || []).filter((win) => win.sku === entry.sku && win.teams.includes(entry.number) && !['champion', 'finalist', 'semifinalist'].includes(win.kind)).map((win) => win.title)}));
      return list.length ? block('Latest events', '', S.table(list, [
        {key: 'at', label: 'Date', text: true, format: (entry) => C.monthDay(entry.at)}, {...C.teamColumn(season), format: (entry) => teamLink(entry.number, season) + '<small>' + escape(board?.get(entry.number)?.teamName || '') + '</small>'},
        {key: 'record', label: 'Record', sort: (entry) => entry.wins - entry.losses, format: (entry) => C.record(entry)}, {key: 'finish', label: 'Finish', text: true, sort: (entry) => ['Champion', 'Finalist', 'Final', 'Semifinals', 'Quarterfinals'].indexOf(entry.finish) + 1 || 9, format: (entry) => entry.finish || '—'},
        {key: 'event', label: 'Event', text: true, className: 'stat-event', sort: (entry) => names.get(entry.sku) || entry.sku, format: (entry) => eventLink(entry.sku, shortEvent(names.get(entry.sku) || entry.sku), season)},
        ...(list.some((entry) => entry.awards.length) ? [{key: 'awards', label: 'Awards', text: true, sort: (entry) => -entry.awards.length, format: (entry) => escape(entry.awards.join(', ')) || '—'}] : []),
      ], {id: 'my-latest', sort: 'at', down: true, rowAttributes: (entry) => entry.number === team ? 'class="own"' : ''})) : '';
    });
    if (others.length) part(panel, still, async () => {
      const plans = [];
      for (const number of others.slice(0, 10)) { const next = (await L.nextEvents(season, number))?.[0]; if (next) plans.push({number, next}); if (!still()) return ''; }
      const going = new Set(((await mine.upcoming) || []).map((event) => event.sku));
      return plans.length ? block('Next events', '', '<ol class="team-list">' + plans.sort((a, b) => Date.parse(a.next.start) - Date.parse(b.next.start)).map(({number, next}) => '<li>' + teamLink(number, season) + '<small>' + eventLink(next.sku, next.name, season) + (going.has(next.sku) ? ' · you are there too' : '') + '</small><b>' + L.whenSaid(next) + '</b></li>').join('') + '</ol>') : '';
    });
    if (favorites.events.length) part(panel, still, async () => {
      const calendar = new Map((await mine.calendar).map((event) => [event.sku, event]));
      return block('Events you follow', '', '<ol class="team-list events">' + favorites.events.map((entry) => ({...entry, ...calendar.get(entry.sku)})).sort((a, b) => Math.abs(Date.parse(a.start) - Date.now()) - Math.abs(Date.parse(b.start) - Date.now())).map((event) => '<li><span>' + eventLink(event.sku, event.name, season) + '</span><small>' + (event.start ? escape(eventLine(event)) : '') + '</small><b>' + (event.start ? L.whenSaid({seasonId: season, ...event}) : '') + '</b></li>').join('') + '</ol>');
    });
  }
  function duel(board, number, other) {
    const [a, b] = [S.teamOf(board, number), S.teamOf(board, other)], partner = {mean: 25, uncertainty: 25 / 3, value: 0, doubt: .05};
    return a && b && number !== other ? S.winChance([a, partner], [b, partner]) : null;
  }

  // ---- Choosing the team, and signing in ----
  let pickerBoard = null;
  async function pickTeam(cancel) {
    const id = ++request;
    drawnFor = undefined;
    root.innerHTML = '<div class="account-welcome my-pick"><h1 id="accountTitle">Pick your team</h1>' +
      '<form class="team-picker"><input type="search" placeholder="Team number or name" aria-label="Your team" autocomplete="off" spellcheck="false"></form><div class="search-results team-picks"></div><p class="account-muted" role="status"></p>' + (cancel ? '<button type="button" class="quiet-button" data-cancel>Cancel</button>' : '') + (globalThis.solarProfile?.session ? '' : '<button type="button" class="quiet-button" data-sign-in>Sign in</button>') + '</div>';
    const input = root.querySelector('input'), list = root.querySelector('.team-picks'), note = root.querySelector('[role=status]');
    const choose = async (number) => {
      note.textContent = 'Saving…';
      if (await globalThis.solarProfile?.saveTeam(number)) { note.textContent = ''; show(); } else note.textContent = 'That team could not be saved. Check the number, like 98601B, and try again.';
    };
    root.querySelector('form').onsubmit = (event) => { event.preventDefault(); const first = list.querySelector('[data-team]'); choose(first ? first.dataset.team : input.value); };
    list.onclick = (event) => { const row = event.target.closest('[data-team]'); if (row) choose(row.dataset.team); };
    root.querySelector('[data-cancel]')?.addEventListener('click', cancel);
    root.querySelector('[data-sign-in]')?.addEventListener('click', (event) => { event.stopPropagation(); globalThis.solarProfile?.open(true); });
    input.focus();
    const search = () => {
      const text = input.value.trim().toLowerCase();
      if (text.length < 2 || !pickerBoard) { list.replaceChildren(); return; }
      const fits = [...pickerBoard.values(), ...(pickerBoard.others?.values() || [])].filter((row) => [row.teamNumber, row.teamName, row.organization].join(' ').toLowerCase().includes(text)).sort((a, b) => b.teamNumber.toLowerCase().startsWith(text) - a.teamNumber.toLowerCase().startsWith(text) || (a.rank || 1e9) - (b.rank || 1e9)).slice(0, 7);
      const rows = fits.length ? fits : A.nearTeams(text, pickerBoard).map((number) => pickerBoard.get(number));
      list.innerHTML = rows.map((row) => '<button type="button" data-team="' + escape(row.teamNumber) + '"><strong>' + escape(row.teamNumber) + '</strong><span>' + escape([row.teamName, row.organization].filter(Boolean).join(' · ')) + '</span><small>' + (row.rank ? '#' + count(row.rank) : '') + '</small></button>').join('');
      note.textContent = fits.length || !rows.length ? '' : 'Did you mean one of these?';
    };
    input.oninput = search;
    try {
      if (!pickerBoard) { const season = currentSeason((await api('seasons')).seasons); await C.signedUp(season); pickerBoard = await C.seasonBoard(season); }
      if (id === request) search();
    } catch { if (id === request) note.textContent = 'Team search is not available right now. Type the full team number and press Enter.'; }
  }
  function signedOut(message) {
    request++;
    root.innerHTML = '<div class="account-welcome"><h1 id="accountTitle">My team</h1><p>' + escape(message) + '</p><button type="button" class="account-button">Sign in</button></div>';
    root.querySelector('.account-button').onclick = (event) => { event.stopPropagation(); globalThis.solarProfile?.open(true); };
  }
  function failed(message) {
    drawnFor = undefined;
    root.innerHTML = '<div class="account-welcome"><p class="status">' + escape(message) + '</p><button type="button" class="account-button">Try again</button></div>';
    root.querySelector('button').onclick = () => show();
  }

  // Calls made while one is connecting share it.
  function show() {
    root.hidden = false;
    return showing ||= draw().finally(() => { showing = undefined; });
  }
  async function draw() {
    const profile = globalThis.solarProfile;
    if (!profile) return failed('Your dashboard could not load.');
    if (profile.expected) { try { await profile.connect(); } catch (error) { drawnFor = undefined; signedOut(error.message); return; } }
    const session = profile.session;
    // Opening the page asks several times at once; draw it once.
    if (profile.team && signature(session) === drawnFor && Date.now() - drawnAt < 60000 && root.childElementCount) return;
    drawnFor = signature(session);
    drawnAt = Date.now();
    if (!session && !location.hash) {        // the remembered sign-in has expired: back to the front page
      try { localStorage.removeItem('solar-signed-in'); } catch {}
      dispatchEvent(new HashChangeEvent('hashchange'));
      return;
    }
    const {team} = profile;
    if (!team) return pickTeam();
    render(team).catch(() => failed('Your dashboard could not load.'));
  }
  globalThis.solarAccount = {show};
  // Token refreshes repeat the same sign-in: only a real change redraws, and never over the
  // picker of someone choosing their first team.
  globalThis.solarProfile?.onChange((session) => {
    if (root.hidden || showing || signature(session) === drawnFor) return;
    if (!globalThis.solarProfile.team && root.querySelector('.team-picker')) return;
    show();
  });
  if (location.hash === '#account') show();
})();
