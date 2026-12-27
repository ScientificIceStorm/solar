// Tools, Research, Numbers: what each number on the site says, what is usual, what is good, and where one
// team stands among the others.
globalThis.solarNumbers = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting, LEAST = 5;
const count = (value) => Number(value || 0).toLocaleString('en-US'), tidy = (value) => String(value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
const homeOf = (row) => row?.eventRegion || row?.region || '';
// Groups of numbers, in the words of STATS in research.js, with the ones only the rankings have.
const MORE = {
  score: ['Solar score', 'How strong a team is overall, up to 100', ({row}) => row.score, C.one],
  opr: ['OPR', 'Points a team adds to its alliance, worked out from every score', ({row}) => row.opr, C.one],
  dpr: ['DPR', 'Points the other alliance gets against it, worked out the same way. Lower is better', ({row}) => row.dpr, C.one, true],
  ccwm: ['CCWM', 'OPR minus DPR: how much it moves the margin', ({row}) => Number.isFinite(row.opr) && Number.isFinite(row.dpr) ? row.opr - row.dpr : null, C.signed],
};
const GROUPS = [['Overall', ['score', 'skill', 'wins']], ['Scoring', ['adds', 'opr', 'average', 'high', 'steady']], ['Against it', ['dpr', 'ccwm', 'defense']], ['On its own', ['auto', 'skills']], ['Under pressure', ['top', 'close', 'playoffs', 'opponents']], ['Lately', ['form', 'gain']]];
// What a team needs to be in the better half, quarter, tenth and hundredth, and the numbers in order.
function marks(teams, readIt, low, season) {
  const sorted = teams.map((team) => readIt(team, season)).filter(Number.isFinite).sort((a, b) => low ? a - b : b - a), at = (share) => sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)];
  return sorted.length < 20 ? null : {sorted, half: at(.5), quarter: at(.25), tenth: at(.1), hundredth: at(.01)};
}
// The share of the others a value is ahead of; ties count half.
function ahead(sorted, value, low) {
  let worse = 0, same = 0;
  for (const other of sorted) if (other === value) same++; else if (low ? other > value : other < value) worse++;
  return sorted.length > 1 ? (worse + Math.max(0, same - 1) / 2) / (sorted.length - 1) : null;
}
const view = {team: null, region: ''};
async function open(body, season, args = []) {
  const T = globalThis.solarTools, all = {...globalThis.solarResearch.STATS, ...MORE};
  if (args.length) view.team = tidy(args[0]);
  view.team ??= globalThis.solarProfile?.team || '';
  body.innerHTML = '<div class="research"><div class="explore-tools"></div><div class="research-found numbers">' + skeletonTable(['', '', '', '', '', ''], 10) + '</div></div>';
  const [board, extras] = await Promise.all([C.seasonBoard(season), C.seasonTeams(season)]);
  if (!body.isConnected) return;
  const tools = body.querySelector('.explore-tools'), out = body.querySelector('.research-found');
  if (!board?.size) { out.innerHTML = '<p class="status">No results for this season yet.</p>'; return; }
  const homes = new Map();
  for (const row of board.values()) { const home = homeOf(row); if (home) homes.set(home, (homes.get(home) || 0) + 1); }
  const regions = [...homes].filter(([, size]) => size >= 25).map(([name]) => name).sort((a, b) => a.localeCompare(b));
  if (!regions.includes(view.region)) view.region = '';
  const skipped = isFtc(season) ? ['auto', 'skills'] : isVex(season) ? [] : ['auto'];
  function controls() {
    tools.innerHTML = '<div class="named-field"><small>Team</small>' + T.field('team', view.team, board, 'Team') + '</div><div class="explore-pick"><small>Next to</small><select data-region aria-label="Next to">' + ['', ...regions].map((name) => '<option value="' + escape(name) + '"' + (name === view.region ? ' selected' : '') + '>' + (escape(name) || 'Every team') + '</option>').join('') + '</select></div>';
    T.wireFields(tools, board, (slot, value) => { view.team = value; document.activeElement?.blur(); history.replaceState(history.state, '', '/#tools/numbers' + (value ? '/' + encodeURIComponent(value) : '')); routed = location.href; controls(); show(); });
  }
  function show() {
    const field = [...board.values()].filter((row) => (row.skill?.matches || 0) >= LEAST && (!view.region || homeOf(row) === view.region)).map((row) => ({row, extra: extras?.get(row.teamNumber)}));
    const own = board.get(view.team), mine = own && {row: own, extra: extras?.get(view.team)};
    const head = '<thead><tr><th scope="col">' + count(field.length) + ' teams</th>' + (mine ? '<th scope="col" class="numeric">' + teamLink(view.team, season) + '</th><th scope="col">Better than</th>' : '') + '<th scope="col" class="numeric">Middle</th><th scope="col" class="numeric">Top 25%</th><th scope="col" class="numeric">Top 10%</th><th scope="col" class="numeric">Top 1%</th>' + '</tr></thead>';
    const lines = ([name, keys]) => {
      const rows = keys.filter((key) => !skipped.includes(key)).map((key) => {
        const [title, says, readIt, write, low] = all[key], found = marks(field, readIt, low, season);
        if (!found) return '';
        const value = mine ? readIt(mine, season) : null, share = Number.isFinite(value) ? ahead(found.sorted, value, low) : null, label = key === 'skills' && isRecf(season) ? 'Solo' : title;
        return '<tr><th scope="row"><b>' + label + '</b><small>' + says + '</small></th>' + (mine ? '<td class="numeric"><b>' + (Number.isFinite(value) ? write(value) : '—') + '</b></td><td class="number-share">' + (share === null ? '—' : '<i><u style="width:' + (100 * share).toFixed(1) + '%"></u></i>' + Math.min(99, Math.floor(100 * share)) + '%') + '</td>' : '') + [found.half, found.quarter, found.tenth, found.hundredth].map((mark) => '<td class="numeric">' + write(mark) + '</td>').join('') + '</tr>';
      }).join('');
      return rows && '<tbody><tr class="number-group"><th colspan="' + (mine ? 7 : 5) + '">' + name + '</th></tr>' + rows + '</tbody>';
    };
    const body = GROUPS.map(lines).join('');
    out.innerHTML = body ? '<div class="stat-table"><div class="table-wrap"><table class="number-table">' + head + body + '</table></div></div>' : '<p class="status">Not enough teams have played yet.</p>';
  }
  tools.onchange = (event) => { if (event.target.matches('[data-region]')) { view.region = event.target.value; show(); } };
  controls();
  show();
}
return {open, marks, ahead};
})();
