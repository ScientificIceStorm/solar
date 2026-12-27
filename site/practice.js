// Tools: a log of practice runs. Shows how the scores move, how the drivers compare and, for Skills, where
// the best two runs would rank. Kept on this device, one log for each league.
globalThis.solarPractice = (() => {
const S = globalThis.solarStats, C = globalThis.solarScouting, P = globalThis.solarStats.plots || globalThis.solarPlots;
const KEY = 'solar-practice:', MOST = 3000, clean = (text) => String(text || '').replace(/\s+/g, ' ').trim().slice(0, 24);
function load(league) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY + league) || 'null'); } catch {}
  return (Array.isArray(saved) ? saved : []).filter((run) => Number.isFinite(run?.at) && Number.isInteger(run.score) && run.score >= 0 && run.score < 1000).slice(-MOST).map((run) => ({at: run.at, auto: run.auto === true, score: run.score, who: clean(run.who)}));
}
const save = (league, runs) => { try { localStorage.setItem(KEY + league, JSON.stringify(runs)); } catch {} };
// The average of each run and the four before it.
const smooth = (runs, wide = 5) => runs.map((_, at) => S.mean(runs.slice(Math.max(0, at - wide + 1), at + 1).map((run) => run.score)));
function sums(runs) {
  const scores = runs.map((run) => run.score), last = scores.slice(-10), before = scores.slice(-20, -10);
  return {runs: scores.length, best: scores.length ? Math.max(...scores) : null, average: scores.length ? S.mean(scores) : null, last: last.length ? S.mean(last) : null, change: before.length === 10 ? S.mean(last) - S.mean(before) : null, spread: scores.length > 1 ? S.deviation(scores) : null};
}
const view = {auto: false, who: ''};
function open(body, season) {
  const league = isFtc(season) ? 'ftc' : isRecf(season) ? 'recf' : 'vex', runs = load(league), word = autoWord(season);
  let ranks = null, gone = null;
  const people = () => [...new Set(runs.map((run) => run.who).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const when = (at) => new Date(at).toLocaleDateString('en-US', {month: 'short', day: 'numeric'});
  body.innerHTML = '<div class="practice"><form class="practice-add"><span class="picks" role="group" aria-label="Kind of run"><button type="button" data-kind="driver">Driver</button><button type="button" data-kind="auto">' + escape(word) + '</button></span>' +
    '<input type="number" name="score" min="0" max="999" inputmode="numeric" placeholder="Score" aria-label="Score" required><input type="text" name="who" maxlength="24" placeholder="Who drove" aria-label="Who drove" list="practicePeople" autocomplete="off"><datalist id="practicePeople"></datalist><button class="solid-button">Add run</button></form><div class="practice-out"></div></div>';
  const form = body.querySelector('form'), out = body.querySelector('.practice-out');
  function draw() {
    body.querySelectorAll('[data-kind]').forEach((button) => button.setAttribute('aria-pressed', String((button.dataset.kind === 'auto') === view.auto)));
    form.who.hidden = view.auto;
    body.querySelector('datalist').innerHTML = people().map((name) => '<option value="' + escape(name) + '">').join('');
    const names = view.auto ? [] : people();
    if (!names.includes(view.who)) view.who = '';
    const own = runs.filter((run) => run.auto === view.auto && (!view.who || run.who === view.who)).sort((a, b) => a.at - b.at), all = sums(own);
    const top = (auto) => Math.max(0, ...runs.filter((run) => run.auto === auto).map((run) => run.score)), both = top(false) + top(true);
    const rank = ranks?.length && top(false) && top(true) ? 1 + ranks.filter((score) => score > both).length : null;
    const undo = gone ? '<p class="practice-undo" role="status">Run removed. <button type="button" class="quiet-button" data-back>Undo</button></p>' : '';
    if (!own.length) { out.innerHTML = undo + '<p class="status">' + (view.auto ? 'No ' + escape(word.toLowerCase()) + ' runs yet.' : 'No driver runs yet.') + '</p>'; return; }
    const line = smooth(own), high = P.axisEnd(Math.max(...own.map((run) => run.score), 10), 5);
    out.innerHTML = undo + '<div class="stats stat-tiles">' + C.tile('Runs', String(all.runs)) + C.tile('Best', String(all.best)) + C.tile('Average', C.one(all.average)) + (all.runs > 10 ? C.tile('Last 10', C.one(all.last), '', all.change === null ? '' : C.signed(all.change) + ' on the 10 before') : '') +
      (all.spread === null ? '' : C.tile('Spread', '±' + C.one(all.spread), 'How far a run usually lands from the average')) + (rank ? C.tile('Best two runs', String(both), 'Best driver run plus best autonomous run', '#' + rank.toLocaleString('en-US') + ' in the world') : '') + '</div>' +
      (names.length > 1 ? '<span class="picks practice-who" role="group" aria-label="Driver"><button type="button" data-who="" aria-pressed="' + !view.who + '">Everyone</button>' + names.map((name) => '<button type="button" data-who="' + escape(name) + '" aria-pressed="' + (name === view.who) + '">' + escape(name) + '</button>').join('') + '</span>' : '') +
      (own.length > 2 ? C.block('Every run', '', P.figure({height: 300, label: 'Practice scores in order', x: {min: 0, max: own.length + 1, title: 'Runs in order', whole: true}, y: {min: 0, max: high, unit: 'points'}, key: [['dot', 'One run'], ['stroke sun', 'Average of the last 5']],
        layers: [{type: 'line', tone: 'sun', points: line.map((value, at) => [at + 1, value])}, {type: 'dots', size: 3.2, data: own.map((run, at) => ({x: at + 1, y: run.score, tip: when(run.at) + (run.who ? ', ' + run.who : '') + '\n' + run.score + ' points'}))}]})) : '') +
      '<div class="practice-lists">' + (names.length > 1 && !view.who ? C.block('Drivers', '', S.table(names.map((name) => ({name, ...sums(own.filter((run) => run.who === name))})), [
        {key: 'name', label: 'Driver', text: true, format: (row) => '<b>' + escape(row.name) + '</b>'}, {key: 'runs', label: 'Runs', format: (row) => String(row.runs)}, {key: 'average', label: 'Average', format: (row) => C.one(row.average)}, {key: 'last', label: 'Last 10', format: (row) => C.one(row.last)}, {key: 'best', label: 'Best', format: (row) => String(row.best)},
        {key: 'spread', label: 'Spread', low: true, format: (row) => row.spread === null ? '—' : '±' + C.one(row.spread)}], {id: 'practice-drivers', sort: 'average', down: true})) : '') +
      C.block('Runs', '', S.table(own, [{key: 'at', label: 'Date', text: true, file: (run) => new Date(run.at).toISOString().slice(0, 10), format: (run) => when(run.at)}, ...(names.length ? [{key: 'who', label: 'Driver', text: true, format: (run) => escape(run.who) || '—'}] : []), {key: 'score', label: 'Score', format: (run) => String(run.score)},
        {key: 'drop', label: '', sort: (run) => run.at, format: (run) => '<button type="button" class="round-button small" data-drop-run="' + runs.indexOf(run) + '" aria-label="Remove the run of ' + run.score + ' points">−</button>'}], {id: 'practice-runs', sort: 'at', down: true, limit: 15})) + '</div>';
  }
  form.onsubmit = (event) => {
    event.preventDefault();
    const score = Number(form.score.value);
    if (form.score.value.trim() === '' || !Number.isInteger(score) || score < 0 || score > 999) return;
    runs.push({at: Date.now(), auto: view.auto, score, who: view.auto ? '' : clean(form.who.value)});
    gone = null;
    save(league, runs);
    form.score.value = '';
    form.score.focus();
    draw();
  };
  body.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.kind) { view.auto = button.dataset.kind === 'auto'; gone = null; S.forget('practice-runs'); draw(); }
    else if ('who' in button.dataset) { view.who = button.dataset.who; S.forget('practice-runs'); draw(); }
    else if (button.dataset.dropRun) { const at = Number(button.dataset.dropRun); gone = {at, run: runs[at]}; runs.splice(at, 1); save(league, runs); draw(); }
    else if (button.matches('[data-back]') && gone) { runs.splice(gone.at, 0, gone.run); gone = null; save(league, runs); draw(); }
  };
  S.forget('practice-runs');
  draw();
  if (league !== 'ftc') recentApi('skills', {seasonId: season, gradeLevel: 'High School'}, 30).then((rows) => { ranks = (Array.isArray(rows) ? rows : []).map((row) => row.combinedScore).filter((score) => score > 0); if (body.isConnected && runs.length) draw(); }, () => {});
}
return {open, load, save, sums, smooth};
})();
