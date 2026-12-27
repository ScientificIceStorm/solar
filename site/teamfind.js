// Tools, Research, Team finder: the teams that pass every rule you set, like "wins at least 60%" and
// "skills at least 100". The rules are part of the address, so a search can be sent to someone.
globalThis.solarTeamFind = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting, KEY = 'solar-team-find:', MOST = 8;
const STATS = {rank: ['Solar rank', 'Place in the rankings. Lower is better', ({row}) => row.rank > 0 ? row.rank : null, (value) => '#' + Math.round(value).toLocaleString('en-US'), true], ...globalThis.solarResearch.STATS, played: ['Matches played', 'Scored matches this season', ({row}) => row.skill?.matches ?? null, C.whole]};
// Shares are typed as percent.
const SHARES = new Set(['wins', 'steady', 'auto', 'top', 'close', 'playoffs']), size = (key) => SHARES.has(key) ? 100 : 1;
const offered = (key, season) => (!isFtc(season) || key !== 'skills') && (isVex(season) || key !== 'auto');
const leagueOf = (season) => isRecf(season) ? 'recf' : isFtc(season) ? 'ftc' : 'vex', count = (value) => value.toLocaleString('en-US'), shown = (key, value) => Math.round(value * size(key) * 10) / 10;
// [name, rules]: a rule's share is how much of the season's teams are at or below its limit.
const IDEAS = [['Strong autonomous', [['auto', 'min', .9], ['adds', 'min', .5]]], ['Underrated', [['adds', 'min', .85], ['wins', 'max', .55]]], ['Steady scorers', [['average', 'min', .8], ['steady', 'max', .3]]], ['On the rise', [['gain', 'min', .9], ['form', 'min', .75]]], ['Hard to score on', [['defense', 'max', .1], ['opponents', 'min', .5]]], ['Wins the close ones', [['close', 'min', .8], ['adds', 'min', .7]]]];
const pack = (rules) => rules.filter((rule) => Number.isFinite(rule.value)).map((rule) => [rule.key, rule.side, rule.value].join('~')).join('_');
function unpack(text) {
  return String(text || '').split('_').map((part) => { const [key, side, value] = part.split('~'); return Object.hasOwn(STATS, key) && ['min', 'max'].includes(side) && value !== '' && Number.isFinite(Number(value)) ? {key, side, value: Number(value)} : null; }).filter(Boolean).slice(0, MOST);
}
// A number is compared as it is written on the page, so "at least 60%" takes a team shown at 60%.
function passes(team, rule, season) {
  if (!Number.isFinite(rule.value)) return true;
  const value = STATS[rule.key][2](team, season);
  if (!Number.isFinite(value)) return false;
  const seen = SHARES.has(rule.key) ? Math.round(value * 100) : shown(rule.key, value);
  return rule.side === 'min' ? seen >= rule.value : seen <= rule.value;
}
const find = (teams, rules, season) => teams.filter((team) => rules.every((rule) => passes(team, rule, season)));
function idea(rules, teams, season) {
  const field = teams.filter(({row}) => row.skill?.matches >= 8);
  return rules.map(([key, side, share]) => { const values = field.map((team) => STATS[key][2](team, season)).filter(Number.isFinite).sort((a, b) => a - b); return values.length ? {key, side, value: SHARES.has(key) || Math.abs(values.at(-1)) >= 100 ? Math.round(values[Math.floor(share * (values.length - 1))] * size(key)) : shown(key, values[Math.floor(share * (values.length - 1))])} : null; }).filter(Boolean);
}
const load = (league) => { try { const saved = JSON.parse(localStorage.getItem(KEY + league) || 'null'); return {rules: unpack(saved?.rules), region: String(saved?.region || ''), grade: String(saved?.grade || 'All')}; } catch { return {rules: [], region: '', grade: 'All'}; } };
function open(body, season, args = []) {
  const league = leagueOf(season), saved = load(league), given = unpack(args[0]), keys = Object.keys(STATS).filter((key) => offered(key, season));
  if (given.length) Object.assign(saved, {rules: given, region: String(args[1] || ''), grade: 'All'});
  saved.rules = saved.rules.filter((rule) => offered(rule.key, season));
  let board, teams = [], own = null, waiting;
  const id = 'team-find-' + league;
  body.innerHTML = '<div class="research team-find"><div class="explore-presets" role="group" aria-label="Ideas"></div><div class="find-rules"></div><div class="explore-tools"></div><div class="research-found"></div></div>';
  const [ideas, list, tools, out] = ['.explore-presets', '.find-rules', '.explore-tools', '.research-found'].map((name) => body.querySelector(name));
  const home = (row) => row.eventRegion || row.region || '', select = (name, label, entries, chosen) => '<div class="explore-pick"><small>' + label + '</small><select data-choose="' + name + '" aria-label="' + label + '">' + entries.map(([value, text]) => '<option value="' + escape(value) + '"' + (value === chosen ? ' selected' : '') + '>' + escape(text) + '</option>').join('') + '</select></div>';
  const field = () => teams.filter(({row}) => (!saved.region || home(row) === saved.region) && (!own || own.has(row.teamNumber)));
  function controls() {
    ideas.innerHTML = IDEAS.filter(([, rules]) => rules.every(([key]) => offered(key, season))).map(([name]) => '<button type="button" data-idea="' + escape(name) + '">' + name + '</button>').join('');
    list.innerHTML = saved.rules.map((rule, at) => '<div class="find-rule"><select data-rule="key" data-at="' + at + '" aria-label="Number">' + keys.map((key) => '<option value="' + key + '"' + (key === rule.key ? ' selected' : '') + '>' + STATS[key][0] + '</option>').join('') + '</select><select data-rule="side" data-at="' + at + '" aria-label="At least or at most"><option value="min"' + (rule.side === 'min' ? ' selected' : '') + '>at least</option><option value="max"' + (rule.side === 'max' ? ' selected' : '') + '>at most</option></select>' +
      '<label><input type="number" inputmode="decimal" step="any" data-rule="value" data-at="' + at + '" value="' + (Number.isFinite(rule.value) ? rule.value : '') + '" aria-label="' + STATS[rule.key][0] + '">' + (SHARES.has(rule.key) ? '<i>%</i>' : '') + '</label><span class="find-alone" data-alone="' + at + '"></span><button type="button" class="round-button small" data-drop="' + at + '" aria-label="Remove this rule">−</button></div>').join('') +
      '<div class="tool-actions">' + (saved.rules.length < MOST ? '<button type="button" class="quiet-button" data-add>Add a rule</button>' : '') + (saved.rules.length ? '<button type="button" class="quiet-button" data-clear>Clear</button><button type="button" class="quiet-button" data-send>Share</button>' : '') + '</div>';
    const regions = [...new Set(teams.map(({row}) => home(row)).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    tools.innerHTML = select('region', 'Region', [['', 'Everywhere'], ...regions.map((name) => [name, name])], saved.region) + (isVex(season) ? select('grade', 'Grade', [['All', 'Every grade'], ['High School', 'High school'], ['Middle School', 'Middle school'], ['College', 'College']], saved.grade) : '');
  }
  function show() {
    if (!board) { out.innerHTML = skeletonTable(['', '', '', '', ''], 10); return; }
    const all = field(), rules = saved.rules.filter((rule) => Number.isFinite(rule.value)), rows = find(all, rules, season), mine = globalThis.solarProfile?.team;
    saved.rules.forEach((rule, at) => { const place = list.querySelector('[data-alone="' + at + '"]'); if (place) place.textContent = Number.isFinite(rule.value) ? count(all.filter((team) => passes(team, rule, season)).length) + ' teams' : ''; });
    if (!all.length) { out.innerHTML = '<p class="status">No rankings for this season yet.</p>'; return; }
    const extra = [...new Set([...rules.map((rule) => rule.key), 'adds', 'average', 'wins'])].filter((key) => key !== 'rank');
    out.innerHTML = '<div class="find-count"><p><b>' + count(rows.length) + '</b> of ' + count(all.length) + ' teams</p>' + (rows.length > 1 && rows.length <= 60 ? '<a class="quiet-button" href="/#tools/teams/' + rows.map(({number}) => encodeURIComponent(number)).join('/') + '">Open as a team list</a>' : '') + '</div>' +
      (rows.length ? S.table(rows, [
        {key: 'rank', label: 'Rank', low: true, className: 'rank', sort: ({row}) => row.rank || null, format: ({row}) => row.rank > 0 ? count(row.rank) : '—'}, {...C.teamColumn(season), format: ({number, row}) => teamLink(number, season) + '<small>' + escape(row.teamName || '') + '</small>'},
        ...extra.map((key) => ({key, label: STATS[key][0], title: STATS[key][1], low: Boolean(STATS[key][4]), sort: (team) => STATS[key][2](team, season) ?? null, format: (team) => { const value = STATS[key][2](team, season); return Number.isFinite(value) ? STATS[key][3](value) : '—'; }})),
        {key: 'record', label: 'Record', sort: ({row}) => row.skill?.wins ?? null, format: ({row}) => row.skill ? C.record({wins: row.skill.wins, losses: row.skill.losses, ties: row.skill.draws || 0}) : '—'},
        {key: 'region', label: 'Region', text: true, className: 'stat-home', sort: ({row}) => home(row), format: ({row}) => escape(home(row) || '—')},
      ], {id, sort: 'rank', limit: 50, rowAttributes: ({number}) => number === mine ? 'class="own"' : ''}) : '<p class="status">No team passes every rule.</p>');
  }
  // Which teams are in one grade comes from that grade's own ranking.
  async function grade() {
    const wanted = saved.grade;
    own = null;
    if (!isVex(season) || wanted === 'All') return;
    const found = await recentApi('ratings', {seasonId: season, gradeLevel: wanted}, 30).catch(() => null), at = found?.columns?.indexOf('teamNumber');
    if (wanted === saved.grade && at >= 0) own = new Set(found.rows.map((row) => row[at]));
  }
  const press = (name) => ideas.querySelector('[data-idea="' + name + '"]')?.setAttribute('aria-pressed', 'true');
  const address = () => '/#tools/find' + (pack(saved.rules) ? '/' + pack(saved.rules) + (saved.region ? '/' + encodeURIComponent(saved.region) : '') : '');
  function changed() {
    try { localStorage.setItem(KEY + league, JSON.stringify({rules: pack(saved.rules), region: saved.region, grade: saved.grade})); } catch {}
    history.replaceState(history.state, '', address()); routed = location.href;
    S.forget(id); show();
  }
  body.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.idea) { saved.rules = idea(IDEAS.find(([name]) => name === button.dataset.idea)[1], teams, season); controls(); changed(); press(button.dataset.idea); }
    else if (button.matches('[data-add]')) { const key = keys.find((name) => name !== 'rank' && !saved.rules.some((rule) => rule.key === name)) || 'adds'; saved.rules.push({key, side: STATS[key][4] ? 'max' : 'min', value: null}); controls(); show(); list.querySelector('[data-rule=value][data-at="' + (saved.rules.length - 1) + '"]')?.focus(); }
    else if (button.dataset.drop) { saved.rules.splice(Number(button.dataset.drop), 1); controls(); changed(); }
    else if (button.matches('[data-clear]')) { saved.rules = []; controls(); changed(); }
    else if (button.matches('[data-send]')) shareLink(button, location.origin + address(), 'Teams that fit');
  };
  body.oninput = (event) => {
    if (event.target.dataset?.rule !== 'value') return;
    saved.rules[event.target.dataset.at].value = event.target.value === '' ? null : Number(event.target.value);
    ideas.querySelectorAll('[aria-pressed]').forEach((button) => button.removeAttribute('aria-pressed'));
    clearTimeout(waiting); waiting = setTimeout(() => { if (body.isConnected) changed(); }, 180);
  };
  body.onchange = (event) => {
    const {rule, at, choose} = event.target.dataset || {};
    if (rule === 'key') { const key = event.target.value; saved.rules[at] = {key, side: STATS[key][4] ? 'max' : 'min', value: null}; controls(); changed(); list.querySelector('[data-rule=value][data-at="' + at + '"]')?.focus(); }
    else if (rule === 'side') { saved.rules[at].side = event.target.value; changed(); }
    else if (choose === 'region') { saved.region = event.target.value; changed(); }
    else if (choose === 'grade') { saved.grade = event.target.value; grade().then(changed); }
  };
  S.forget(id);
  controls(); show();
  Promise.all([C.seasonBoard(season), C.seasonTeams(season), grade()]).then(([ranks, rows]) => {
    if (!body.isConnected) return;
    let first = false;
    board = ranks || new Map();
    teams = [...board].map(([number, row]) => ({number, row, extra: rows?.get(number)}));
    if (saved.region && !teams.some(({row}) => home(row) === saved.region)) saved.region = '';
    if (!saved.rules.length && !given.length) { saved.rules = idea(IDEAS.find(([name]) => name === 'Underrated')[1], teams, season); first = true; }
    controls(); show();
    if (first) press('Underrated');
  });
}
return {open, pack, unpack, passes, find, idea};
})();
