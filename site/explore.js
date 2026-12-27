// Insights, Explore tab: any number against any other for every team, with the teams that stand out from
// the pattern. All of it is drawn from the season's team rows and the rankings that are already loaded.
globalThis.solarExplore = (() => {
  const S = globalThis.solarStats, P = S.plots, C = globalThis.solarScouting, {one, whole, block} = C;
  const signed = (value) => (value > 0 ? '+' : value < 0 ? '−' : '') + one(Math.abs(value)), percentText = (value) => Math.round(100 * value) + '%';
  // [name on the page, note, how to read it, how to write it]. [row]: rankings; [extra]: season rows.
  const NUMBERS = {
    adds: ['Points it adds', 'Points it is likely to add to its alliance’s next score', ({extra}) => extra?.adds, one],
    average: ['Average score', 'Average alliance score', ({row}) => row.averagePoints, one],
    against: ['Average against', 'Average score of its opponents', ({row}) => row.averageConceded, one],
    high: ['High score', 'Best alliance score', ({extra}) => extra?.high, whole],
    spread: ['Score spread', 'How far scores usually land from the average. Lower is steadier', ({extra}) => extra?.spread, one],
    wins: ['Win rate', 'Share of matches won, with at least 8 played', ({row}) => row.skill?.matches >= 8 ? (row.skill.wins + (row.skill.draws || 0) / 2) / row.skill.matches : null, percentText],
    solar: ['Solar score', 'How often it would beat the season’s middle team, out of 100', ({row}) => row.score, one],
    skill: ['OpenSkill', 'Strength worked out from who beat whom', ({row}) => row.skill?.rating, one],
    skills: ['Skills', 'Best driver run plus best autonomous run', ({row}) => row.combinedScore || null, whole],
    driver: ['Driver Skills', 'Driver part of its best Skills score', ({row}) => row.combinedScore ? row.driverScore : null, whole],
    auto: ['Autonomous Skills', 'Autonomous part of its best Skills score', ({row}) => row.combinedScore ? row.programmingScore : null, whole],
    opponents: ['Opponents', 'Average OpenSkill of the teams it faced', ({extra}) => extra?.opponents, one],
    partners: ['Partners', 'Average OpenSkill of its partners', ({extra}) => extra?.partners, one],
    luck: ['Wins vs predicted', 'Wins beyond what the predictions expected', ({extra}) => Number.isFinite(extra?.forecast) && extra.expected >= 3 ? extra.forecast - extra.expected : null, signed],
    gain: ['Improvement', 'Points it adds now, next to its first events', ({extra}) => extra?.gain, signed],
    played: ['Matches played', 'Scored matches this season', ({row}) => row.skill?.matches, whole],
  };
  const PRESETS = [['Skills and winning', 'skills', 'wins'], ['Driving and match points', 'driver', 'adds'], ['Autonomous and match points', 'auto', 'adds'], ['Consistency', 'average', 'spread'], ['Schedule strength', 'opponents', 'wins'], ['Matches played', 'played', 'adds']];
  // FTC has no Skills.
  const offered = (key, season) => !isFtc(season) || !['skills', 'driver', 'auto'].includes(key);
  const choice = {x: 'skills', y: 'adds', region: '', top: '1000', find: ''};
  const count = (value) => value.toLocaleString('en-US');
  // Straight line through the points and how closely they follow it (−1 to 1).
  function fit(points) {
    const mx = S.mean(points.map((point) => point.x)), my = S.mean(points.map((point) => point.y)), xx = S.sum(points.map((point) => (point.x - mx) ** 2)), yy = S.sum(points.map((point) => (point.y - my) ** 2)), xy = S.sum(points.map((point) => (point.x - mx) * (point.y - my)));
    if (!xx || !yy) return null;
    return {slope: xy / xx, at: (x) => my + xy / xx * (x - mx), r: xy / Math.sqrt(xx * yy), off: Math.sqrt(Math.max(0, yy - xy * xy / xx) / Math.max(1, points.length - 2))};
  }
  // How closely every other number goes together with [key], among the same teams, closest first.
  function related(state, key) {
    const teams = chosen(state), [, , wanted] = NUMBERS[key], out = [];
    for (const [other, [name, note, read]] of Object.entries(NUMBERS)) {
      if (other === key || !offered(other, state.season)) continue;
      const pairs = teams.map((team) => ({x: read(team), y: wanted(team)})).filter(({x, y}) => Number.isFinite(x) && Number.isFinite(y)), line = pairs.length >= 20 && fit(pairs);
      if (line) out.push({key: other, name, note, r: line.r, teams: pairs.length});
    }
    return out.sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
  }
  const chosen = (state) => {
    const limit = Number(choice.top) || Infinity;
    return [...state.board].filter(([, row]) => row.rank > 0 && row.rank <= limit && (!choice.region || row.eventRegion === choice.region)).map(([number, row]) => ({row, extra: state.teams?.get(number)}));
  };
  function points(state) {
    const [, , readX] = NUMBERS[choice.x], [, , readY] = NUMBERS[choice.y], limit = Number(choice.top) || Infinity, out = [];
    for (const [number, row] of state.board) {
      if (!(row.rank > 0) || row.rank > limit || choice.region && row.eventRegion !== choice.region) continue;
      const extra = state.teams?.get(number), team = {row, extra}, x = readX(team), y = readY(team);
      if (Number.isFinite(x) && Number.isFinite(y)) out.push({number, name: row.teamName, rank: row.rank, x, y});
    }
    return out;
  }
  // An axis that covers the data without letting one odd team squeeze everyone else.
  const span = (values) => { const low = Math.min(...values), high = Math.max(...values), pad = (high - low) * .04 || 1; const step = P.ticks(low, high, 9).step; return {min: low >= 0 && low < (high - low) * .35 ? 0 : step * Math.floor((low - pad) / step), max: step * Math.ceil((high + pad * .2) / step)}; };
  const axis = (format) => format === percentText ? percentText : P.plain;
  function drawing(state) {
    const all = points(state), [nameX, , , formatX] = NUMBERS[choice.x], [nameY, , , formatY] = NUMBERS[choice.y], season = state.season;
    if (all.length < 8) {
      const gone = [choice.x, choice.y].filter((key) => ![...state.board].some(([number, row]) => Number.isFinite(NUMBERS[key][2]({row, extra: state.teams?.get(number)}))));
      return '<p class="status">' + (gone.length ? 'This season has no numbers for ' + gone.map((key) => escape(NUMBERS[key][0])).join(' or ') + '. Choose something else, or a newer season.' : 'Not enough teams have both numbers.') + '</p>';
    }
    const line = fit(all), x = span(all.map((point) => point.x)), y = span(all.map((point) => point.y)), own = globalThis.solarProfile?.team, wanted = choice.find.trim().toUpperCase(), found = wanted ? all.filter((point) => point.number.startsWith(wanted)) : [];
    const special = new Set([own, ...found.slice(0, 12).map((point) => point.number)].filter(Boolean)), tip = (point) => point.number + (point.name ? ' · ' + point.name : '') + '\n' + nameX + ' ' + formatX(point.x) + '\n' + nameY + ' ' + formatY(point.y) + '\nSolar rank #' + count(point.rank);
    const dot = (point, tone, size) => ({x: point.x, y: point.y, size, tone, tip: tip(point)}), edge = line && [x.min, x.max].map((at) => [at, line.at(at)]).map(([at, value]) => value < y.min ? [at + (y.min - value) / line.slope, y.min] : value > y.max ? [at + (y.max - value) / line.slope, y.max] : [at, value]);
    const plot = P.figure({height: 440, label: nameY + ' against ' + nameX, x: {...x, title: nameX, format: axis(formatX)}, y: {...y, unit: nameY.toLowerCase(), format: axis(formatY)},
      layers: [{type: 'dots', size: 2.2, data: all.filter((point) => !special.has(point.number)).map((point) => dot(point, 'main', all.length > 600 ? 2 : 2.8))}, ...(line && choice.x !== choice.y ? [{type: 'line', tone: 'dotted', points: edge}] : []),
        ...(special.size ? [{type: 'dots', size: 5, data: all.filter((point) => special.has(point.number)).map((point) => dot(point, 'sun', 5.5))}] : [])],
      key: [['dot', 'One team'], ...(line ? [['stroke dotted-key', 'Trend']] : []), ...(special.size && all.some((point) => special.has(point.number)) ? [['dot sun', found.length ? found.length > 1 ? 'Teams you searched' : found[0].number : own]] : [])], note: count(all.length) + ' teams.'});
    const gaps = line ? all.map((point) => ({...point, gap: point.y - line.at(point.x)})).sort((a, b) => b.gap - a.gap) : [];
    const list = (rows) => '<ol class="team-list">' + rows.map((point) => '<li>' + teamLink(point.number, season) + '<small>' + escape(nameX + ' ' + formatX(point.x)) + '</small><b>' + formatY(point.y) + '</b></li>').join('') + '</ol>';
    const others = related(state, choice.y);
    return '<p class="stat-read">' + (choice.x === choice.y ? 'Choose two different numbers.' : 'Correlation <b>' + (line?.r || 0).toFixed(2) + '</b>') + '</p>' + plot +
      (others.length ? block('What goes with ' + nameY.charAt(0).toLowerCase() + nameY.slice(1), 'Correlation: 1 is perfectly together, 0 not at all, minus is opposite.', '<ul class="goes-with">' + others.map((row) => '<li><button type="button" data-across="' + row.key + '" aria-pressed="' + (row.key === choice.x) + '" title="' + escape(row.note) + '"><span>' + escape(row.name) + '</span><i><u' + (row.r < 0 ? ' class="against"' : '') + ' style="width:' + (100 * Math.abs(row.r)).toFixed(1) + '%"></u></i><b>' + (row.r < 0 ? '−' : '') + Math.abs(row.r).toFixed(2) + '</b></button></li>').join('') + '</ul>') : '') +
      (line && gaps.length > 20 && choice.x !== choice.y ? '<div class="insight-columns">' + block('Furthest above the line', '', list(gaps.slice(0, 8))) + block('Furthest below the line', '', list(gaps.slice(-8).reverse())) + '</div>' : '');
  }
  function open(body, state) {
    if (!state.board || state.teams === undefined) { body.innerHTML = state.board === null ? '<p class="status">' + (isNewestSeason(state.season) || isFtc(state.season) || isRecf(state.season) ? 'The rankings could not load. Reload to try again.' : 'Solar has no rankings this old. Choose a newer season.') + '</p>' : skeletonTable(['', '', '', ''], 8); return; }
    for (const [key, usual] of [['x', 'average'], ['y', 'adds']]) if (!offered(choice[key], state.season)) choice[key] = usual;
    const pick = (key, label) => '<label class="explore-pick"><small>' + label + '</small><select data-explore="' + key + '">' + Object.entries(NUMBERS).filter(([value]) => offered(value, state.season)).map(([value, [name]]) => '<option value="' + value + '"' + (choice[key] === value ? ' selected' : '') + '>' + escape(name) + '</option>').join('') + '</select></label>';
    const regions = [...new Set([...state.board.values()].filter((row) => row.rank > 0).map((row) => row.eventRegion).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    body.innerHTML = '<div class="explore-presets" role="group" aria-label="Ideas">' + PRESETS.filter(([, x, y]) => offered(x, state.season) && offered(y, state.season)).map(([name, x, y]) => '<button type="button" data-preset="' + x + ' ' + y + '" aria-pressed="' + (choice.x === x && choice.y === y) + '">' + name + '</button>').join('') + '</div>' +
      '<div class="toolbar explore-tools">' + pick('x', 'Across') + pick('y', 'Up') + '<label class="explore-pick"><small>Region</small><select data-explore="region"><option value="">Everywhere</option>' + regions.map((name) => '<option' + (name === choice.region ? ' selected' : '') + '>' + escape(name) + '</option>').join('') + '</select></label>' +
      '<label class="explore-pick"><small>Teams</small><select data-explore="top">' + [['100', 'Top 100'], ['500', 'Top 500'], ['1000', 'Top 1,000'], ['2500', 'Top 2,500']].map(([value, name]) => '<option value="' + value + '"' + (choice.top === value ? ' selected' : '') + '>' + name + '</option>').join('') + '</select></label>' +
      '<label class="explore-pick"><small>Find a team</small><input type="search" data-explore="find" placeholder="1698Z" autocomplete="off" value="' + escape(choice.find) + '"></label></div><div class="explore-body"></div>';
    const holder = body.querySelector('.explore-body'), draw = () => { holder.innerHTML = drawing(state); body.querySelectorAll('[data-preset]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.preset === choice.x + ' ' + choice.y))); };
    body.querySelectorAll('[data-explore]').forEach((field) => { field.addEventListener(field.tagName === 'SELECT' ? 'change' : 'input', () => { choice[field.dataset.explore] = field.value; clearTimeout(open.timer); open.timer = setTimeout(draw, field.tagName === 'SELECT' ? 0 : 180); }); });
    body.querySelector('.explore-presets').onclick = (click) => { const button = click.target.closest('[data-preset]'); if (!button) return; [choice.x, choice.y] = button.dataset.preset.split(' '); for (const key of ['x', 'y']) { const field = body.querySelector('[data-explore=' + key + ']'); field.value = choice[key]; field.dispatchEvent(new Event('change')); } };
    holder.onclick = (click) => {
      const button = click.target.closest('[data-across]');
      if (!button) return;
      const field = body.querySelector('[data-explore=x]'), {across} = button.dataset;
      field.value = choice.x = across; field.dispatchEvent(new Event('change', {bubbles: true}));
      clearTimeout(open.timer); draw();
      holder.querySelector('[data-across="' + across + '"]')?.focus({preventScroll: true});
    };
    draw();
  }

  // Teams whose season looks the most like one team's: the same distances the strips on its page show,
  // each measured in how far teams usually are apart.
  const ALIKE = ['adds', 'average', 'spread', 'wins', 'driver', 'auto', 'against'];
  function alike(number, board, teams, limit = 6) {
    const read = (key, team) => { const value = NUMBERS[key][2](team); return Number.isFinite(value) ? value : null; }, mine = board?.get(number) && {row: board.get(number), extra: teams?.get(number)};
    if (!mine) return [];
    const everyone = [...board].filter(([, row]) => row.rank > 0 && row.skill?.matches >= 8).map(([name, row]) => ({number: name, row, extra: teams?.get(name)}));
    const used = ALIKE.filter((key) => read(key, mine) !== null).map((key) => ({key, mine: read(key, mine), size: S.deviation(everyone.map((team) => read(key, team)).filter((value) => value !== null)) || 1}));
    if (used.length < 4 || everyone.length < 30) return [];
    return everyone.filter((team) => team.number !== number).map((team) => { const gaps = used.map(({key, mine: value, size}) => { const other = read(key, team); return other === null ? null : ((other - value) / size) ** 2; }); return gaps.includes(null) ? null : {...team, gap: Math.sqrt(S.mean(gaps))}; }).filter(Boolean).sort((a, b) => a.gap - b.gap).slice(0, limit);
  }
  return {open, alike, fit, related, NUMBERS};
})();
