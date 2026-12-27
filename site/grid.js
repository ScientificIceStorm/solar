// Tools, Research: a group of teams on both sides of a table, and how each pair did this season, against each
// other or as partners. From the season's matches (matches/<season>.json).
globalThis.solarGrid = (() => {
const C = globalThis.solarScouting, S = globalThis.solarStats;
// 'A|B' → A's wins, losses and ties with B on the other side, or on its own.
function tally(list, numbers, together = false) {
  const here = new Set(numbers), found = new Map();
  const add = (one, two, result) => { const key = one + '|' + two; if (!found.has(key)) found.set(key, {wins: 0, losses: 0, ties: 0}); found.get(key)[result]++; };
  for (const {red, blue, scores} of list) {
    const reds = red.filter((number) => here.has(number)), blues = blue.filter((number) => here.has(number));
    if (reds.length + blues.length < 2) continue;
    const [first, second] = scores[0] === scores[1] ? ['ties', 'ties'] : scores[0] > scores[1] ? ['wins', 'losses'] : ['losses', 'wins'];
    if (together) { for (const [side, result] of [[reds, first], [blues, second]]) for (const one of side) for (const two of side) if (one !== two) add(one, two, result); }
    else for (const one of reds) for (const two of blues) { add(one, two, first); add(two, one, second); }
  }
  return found;
}
const share = ({wins, losses, ties}) => (wins + ties / 2) / (wins + losses + ties);
// How dark a square is, 0 to 1: a 6–0 says more than a 1–0.
const weight = ({wins, losses, ties}) => Math.abs((wins + ties / 2 + 1) / (wins + losses + ties + 2) - .5) * 2;
// Each team's record over its whole row. As partners a match with two of them would count twice, so there
// it is left out by the page.
function whole(found, number, numbers) {
  const all = {wins: 0, losses: 0, ties: 0};
  for (const other of numbers) { const cell = found.get(number + '|' + other); if (cell) for (const key in all) all[key] += cell[key]; }
  return all;
}

const SIZES = [8, 12, 16, 20], chosen = {season: 0, region: null, size: 12, side: 'against', extra: []};
const homeOf = (row) => row.eventRegion || row.region || row.country || '';
function open(body, season) {
  const T = globalThis.solarTools;
  if (chosen.season !== season) Object.assign(chosen, {season, region: null, extra: []});
  body.innerHTML = '<div class="research"><div class="explore-tools pair-tools"></div><div class="research-found">' + skeletonTable(['', '', '', '', '', ''], 8) + '</div></div>';
  const [tools, out] = ['.explore-tools', '.research-found'].map((name) => body.querySelector(name));
  let found, board, regions = [];
  const pick = (key, label, entries, value) => '<div class="explore-pick"><small>' + label + '</small><select data-grid="' + key + '" aria-label="' + label + '">' + entries.map(([id, name]) => '<option value="' + escape(id) + '"' + (String(id) === String(value) ? ' selected' : '') + '>' + escape(name) + '</option>').join('') + '</select></div>';
  const numbers = () => {
    const ranked = [...board.values()].filter((row) => row.rank > 0 && (!chosen.region || homeOf(row) === chosen.region)).sort((a, b) => a.rank - b.rank).slice(0, chosen.size).map((row) => row.teamNumber);
    return [...new Set([...ranked, ...chosen.extra])];
  };
  function controls() {
    tools.innerHTML = pick('region', 'Region', [['', 'Everywhere'], ...regions.map((name) => [name, name])], chosen.region) + pick('size', 'Teams', SIZES.map((size) => [size, 'Top ' + size]), chosen.size) +
      '<div class="explore-pick"><small>Matches</small><span class="picks" role="group" aria-label="Matches">' + [['against', 'Against each other'], ['together', 'As partners']].map(([key, name]) => '<button type="button" data-side="' + key + '" aria-pressed="' + (key === chosen.side) + '">' + name + '</button>').join('') + '</span></div>' +
      '<div class="named-field"><small>Add a team</small>' + T.field('extra', '', board, 'Add a team') + '</div>';
    T.wireFields(tools, board, (slot, value) => { if (value && board.has(value) && !numbers().includes(value)) chosen.extra = [...chosen.extra, value].slice(-8); document.activeElement?.blur(); controls(); show(); });
  }
  function show() {
    const teams = numbers(), together = chosen.side === 'together', pairs = tally(found.list, teams, together), own = globalThis.solarProfile?.team;
    if (teams.length < 2 || !pairs.size) { out.innerHTML = '<p class="status">' + (together ? 'None of these teams have played together.' : 'None of these teams have met yet.') + '</p>'; return; }
    const cell = (one, two) => {
      if (one === two) return '<td class="self"></td>';
      const row = pairs.get(one + '|' + two);
      if (!row) return '<td></td>';
      const value = share(row), words = C.record(row), link = '/#tools/matches/' + encodeURIComponent(one) + '/' + (together ? encodeURIComponent(two) : '-/' + encodeURIComponent(two));
      return '<td class="' + (value > .5 && weight(row) >= .55 ? 'up strong' : value > .5 && weight(row) >= .45 ? 'up middle' : value > .5 ? 'up' : value < .5 ? 'down' : 'even') + '" style="--much:' + weight(row).toFixed(2) + '"><a href="' + link + '" aria-label="' + escape(one + (together ? ' with ' : ' against ') + two + ': ' + words) + '">' + words + '</a></td>';
    };
    out.innerHTML = '<div class="grid-wrap"><table class="team-grid"><thead><tr><th></th>' + teams.map((number) => '<th scope="col"><span>' + escape(number) + '</span></th>').join('') + (together ? '' : '<th scope="col" class="all">All</th>') + '</tr></thead><tbody>' + teams.map((number) => {
      const all = whole(pairs, number, teams), extra = chosen.extra.includes(number);
      return '<tr' + (number === own ? ' class="own"' : '') + '><th scope="row">' + teamLink(number, season) + '<small>#' + board.get(number).rank.toLocaleString('en-US') + '</small>' + (extra ? '<button type="button" data-drop="' + escape(number) + '" aria-label="Take out ' + escape(number) + '">×</button>' : '') + '</th>' + teams.map((other) => cell(number, other)).join('') + (together ? '' : '<td class="all">' + (all.wins + all.losses + all.ties ? C.record(all) : '') + '</td>') + '</tr>';
    }).join('') + '</tbody></table></div><p class="stat-note">' + (together ? 'Each square is the record of the two teams as partners.' : 'Read across: the record of the team on the left.') + '</p>';
  }
  Promise.all([globalThis.solarResearch.games(season), C.seasonBoard(season)]).then(([games, ranks]) => {
    if (!body.isConnected || body.dataset.tool !== 'grid') return;
    [found, board] = [games, ranks];
    if (!found?.list.length || !board?.size) { out.innerHTML = '<p class="status">Every match is available from the 2026–2027 season on.</p>'; return; }
    const sizes = new Map();
    for (const row of board.values()) if (row.rank > 0 && homeOf(row)) sizes.set(homeOf(row), (sizes.get(homeOf(row)) || 0) + 1);
    regions = [...sizes].filter(([, teams]) => teams >= 4).map(([name]) => name).sort((a, b) => a.localeCompare(b));
    // Your own region first, where the teams meet the most.
    const mine = board.get(globalThis.solarProfile?.team);
    if (chosen.region === null) chosen.region = mine && regions.includes(homeOf(mine)) ? homeOf(mine) : [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    controls();
    show();
  });
  body.onchange = (event) => { const key = event.target.dataset.grid; if (!key) return; chosen[key] = key === 'size' ? Number(event.target.value) : event.target.value; show(); };
  body.onclick = (event) => {
    const side = event.target.closest('[data-side]'), drop = event.target.closest('[data-drop]');
    if (side) { chosen.side = side.dataset.side; controls(); show(); }
    else if (drop) { chosen.extra = chosen.extra.filter((number) => number !== drop.dataset.drop); show(); }
  };
}
return {open, tally, whole, share, weight};
})();
