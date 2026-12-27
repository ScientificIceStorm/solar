// Tools: score a field at a glance. Sets up the end of a match; you say who is ahead, or both scores.
// The answer comes from the same rules as the match calculator.
globalThis.solarQuickScore = (() => {
const G = globalThis.solarScoring, C = globalThis.solarScouting, S = globalThis.solarStats;
const SIDES = ['red', 'blue'], TITLE = {red: 'Red', blue: 'Blue', tie: 'Tied'}, KEY = 'solar-quick:';
const roll = (random, most) => Math.floor(random() * (most + 1)), pick = (random, list) => list[roll(random, list.length - 1)], times = (count, make) => Array.from({length: count}, make);
const GAMES = {
  vex: {
    make(random) {
      const field = G.emptyField();
      field.goals = G.GOALS.map(({kind}) => times(pick(random, [0, 1, 2, 2, 3, 3, 4]), () => pick(random, kind === 'red' ? ['r', 'r', 'r', 'y'] : kind === 'blue' ? ['b', 'b', 'b', 'y'] : ['r', 'b', 'y', 'y'])).join(''));
      for (const wall of Object.keys(field.toggles)) field.toggles[wall] = pick(random, ['red', 'blue', 'red', 'blue', null]);
      field.parked = {red: roll(random, 2), blue: roll(random, 2)};
      field.bonus = pick(random, ['red', 'blue', 'red', 'blue', 'tie']);
      return field;
    },
    totals: (field) => { const {red, blue} = G.vexMatch(field); return {red: red.total, blue: blue.total}; },
    picture: (field) => solarToolbox.pictures.vex(field, 4),
    facts: (field) => [['Autonomous', field.bonus === 'red' ? 'Won' : field.bonus === 'tie' ? 'Tied' : '', field.bonus === 'blue' ? 'Won' : field.bonus === 'tie' ? 'Tied' : '']],
    rows(field) { const {red, blue} = G.vexMatch(field); return [['Red and blue halves', '5 each', red.pins * 5, blue.pins * 5], ['Yellow halves', '10 each', red.yellow * 10, blue.yellow * 10], ['Midfield', '8 a robot', red.parked * 8, blue.parked * 8], ['Autonomous', '12', red.bonus, blue.bonus]]; },
  },
  recf: {
    make(random) {
      const field = G.emptyPinnacle();
      field.goals = G.PEAKS.map(({kind}) => { const cups = pick(random, [0, 1, 2, 2, 3, 3, 4]), own = kind === 'red' || kind === 'blue', top = own ? pick(random, [kind[0], kind[0], kind[0], 'y']) : pick(random, ['r', 'b', 'r', 'b', 'y']); return {cups, top, foe: own && cups > 0 && random() < .25}; });
      field.rollers = field.rollers.map(() => pick(random, ['red', 'blue', 'red', 'blue', null]));
      field.parked = field.parked.map(() => random() < .4);
      field.floor = {red: pick(random, [0, 0, 2, 3, 4]), blue: pick(random, [0, 0, 2, 3, 4])};
      return field;
    },
    totals: (field) => { const {red, blue} = G.pinnacle(field); return {red: red.total, blue: blue.total}; },
    picture: (field) => solarToolbox.pictures.recf(field, 6),
    facts: (field) => [['Cups in floor stacks', field.floor.red, field.floor.blue]],
    rows(field) { const {red, blue} = G.pinnacle(field); return [['Own goals', '3 a cup, doubled for a super stack', red.own, blue.own], ['Neutral goals', '7 a cup', red.neutral, blue.neutral], ['Center goal', '10 a cup', red.center, blue.center], ['Floor', '1 a cup', red.floor, blue.floor], ['Rollers', '6 each', red.rollers, blue.rollers], ['Parked', '21 each', red.parked, blue.parked]]; },
  },
  ftc: {
    make(random) {
      const field = G.emptyHive();
      for (const side of SIDES) Object.assign(field[side], {tips: roll(random, 6), cells: roll(random, 8), garden: roll(random, 6), park: roll(random, 2), minors: pick(random, [0, 0, 0, 1]), autoTips: roll(random, 2), leave: roll(random, 2)});
      field.flowers = field.flowers.map(() => times(pick(random, [0, 1, 2, 3, 4, 5]), () => pick(random, ['r', 'b', 'y', 'y'])).join(''));
      return field;
    },
    totals: (field) => { const {red, blue} = G.biobuzz(field); return {red: red.total, blue: blue.total}; },
    picture: (field) => solarToolbox.pictures.ftc(field, '', false),
    facts: (field) => { const {red, blue} = G.biobuzz(field), own = (key) => [field.red[key], field.blue[key]], fouls = own('minors'); return [['Autonomous points', red.auto, blue.auto], ['Hive tips after it', ...own('tips')], ['Left in the hive', ...own('cells')], ['Garden', ...own('garden')], ...(fouls[0] + fouls[1] ? [['Minor fouls made', ...fouls]] : [])]; },
    rows(field) { const {red, blue} = G.biobuzz(field), own = (key, each) => [field.red[key] * each, field.blue[key] * each]; return [['Autonomous', '', red.auto, blue.auto], ['Hive tips', '20 each', ...own('tips', 20)], ['Left in the hive', '2 each', ...own('cells', 2)], ['Flowers', '2 a ball, 5 for the lowest nectar', red.flower + red.bottom, blue.flower + blue.bottom], ['Garden', '1 each', ...own('garden', 1)], ['Parked', '5 each', ...own('park', 5)], ['Fouls by the other side', '', red.penalty, blue.penalty]]; },
  },
};
const winner = ({red, blue}) => red === blue ? 'tie' : red > blue ? 'red' : 'blue';
// A field with something on it for both sides. When the question is who is ahead, a close one.
function round(league, mode, random = Math.random) {
  const game = GAMES[league];
  let field;
  for (let attempt = 0; attempt < 60; attempt++) {
    field = game.make(random);
    const {red, blue} = game.totals(field);
    if (red > 0 && blue > 0 && (mode !== 'lead' || Math.abs(red - blue) <= 30)) break;
  }
  return field;
}
const right = (league, mode, field, answer) => { const totals = GAMES[league].totals(field); return mode === 'lead' ? answer === winner(totals) : answer.red === totals.red && answer.blue === totals.blue; };
const blank = () => ({asked: 0, right: 0, run: 0, best: 0, times: []});
function load(league, mode) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY + league + ':' + mode) || 'null'); } catch {}
  const whole = (value) => Number.isInteger(value) && value >= 0 ? value : 0;
  return saved && typeof saved === 'object' ? {asked: whole(saved.asked), right: Math.min(whole(saved.right), whole(saved.asked)), run: whole(saved.run), best: whole(saved.best), times: (Array.isArray(saved.times) ? saved.times : []).filter((value) => Number.isFinite(value) && value > 0).slice(-20)} : blank();
}
// [seconds] count only for right answers, and not when the page was left open.
function note(record, good, seconds) {
  const run = good ? record.run + 1 : 0;
  return {asked: record.asked + 1, right: record.right + (good ? 1 : 0), run, best: Math.max(record.best, run), times: good && seconds < 300 ? [...record.times, Math.round(seconds * 10) / 10].slice(-20) : record.times};
}
let chosen = 'lead';
function open(body, league) {
  const game = GAMES[league];
  let mode = chosen, record = load(league, mode), field, since, done = null;
  const ask = () => { field = round(league, mode); since = performance.now(); done = null; draw(); };
  const store = () => { try { localStorage.setItem(KEY + league + ':' + mode, JSON.stringify(record)); } catch {} };
  const tiles = () => '<div class="stats stat-tiles">' + C.tile('Right', record.right + ' of ' + record.asked) + C.tile('In a row', String(record.run)) + C.tile('Best run', String(record.best)) + C.tile('Usual time', record.times.length ? S.median(record.times).toFixed(1) + ' s' : '—', 'Middle of your last 20 right answers') + '</div>';
  function draw() {
    const {red, blue} = game.totals(field), facts = game.facts(field);
    body.innerHTML = '<div class="tool-bar"><span class="picks" role="group" aria-label="What to answer"><button type="button" data-ask="lead" aria-pressed="' + (mode === 'lead') + '">Who is ahead</button><button type="button" data-ask="score" aria-pressed="' + (mode === 'score') + '">Both scores</button></span><span class="tool-actions"><button type="button" class="quiet-button" data-fresh' + (record.asked ? '' : ' disabled') + '>Start over</button></span></div>' +
      '<div class="tool-play quick-score">' + game.picture(field).replace(/<button[^]*?<\/button>|<i class="goal-ring"[^]*?<\/i>/g, '') + '<div class="tool-column">' +
      (done ? '<p class="tool-score"><b class="red">' + red + '</b><i>–</i><b class="blue">' + blue + '</b></p><p class="quick-said ' + (done.good ? 'good' : 'bad') + '" role="status"><b>' + (done.good ? 'Right' : 'Not quite') + '</b> ' + (done.good ? done.seconds.toFixed(1) + ' s' : 'You said ' + (mode === 'lead' ? TITLE[done.answer].toLowerCase() : done.answer.red + '–' + done.answer.blue)) + '</p>' +
        '<table class="breakdown"><tbody>' + game.rows(field).map(([name, each, one, two]) => '<tr><td class="red"><b>' + one + '</b></td><th scope="row">' + name + (each ? '<small>' + each + '</small>' : '') + '</th><td class="blue"><b>' + two + '</b></td></tr>').join('') + '</tbody></table><button type="button" class="solid-button" data-next>Next field</button>' :
        '<h2>' + (mode === 'lead' ? 'Who is ahead?' : 'What is the score?') + '</h2>' + '<table class="breakdown quick-facts"><tbody>' + facts.map(([name, one, two]) => '<tr><td class="red"><b>' + one + '</b></td><th scope="row">' + name + '</th><td class="blue"><b>' + two + '</b></td></tr>').join('') + '</tbody></table>' +
        (mode === 'lead' ? '<div class="quick-answers"><button type="button" class="red" data-say="red">Red</button><button type="button" data-say="tie">Tied</button><button type="button" class="blue" data-say="blue">Blue</button></div>' :
          '<form class="quick-form" autocomplete="off">' + SIDES.map((side) => '<label class="' + side + '"><span>' + TITLE[side] + '</span><input type="number" name="' + side + '" min="0" max="999" inputmode="numeric" required></label>').join('') + '<button class="solid-button">Check</button></form>')) +
      '</div></div>' + (record.asked ? tiles() : '');
  }
  function answer(value) {
    if (done) return;
    const seconds = (performance.now() - since) / 1000, good = right(league, mode, field, value);
    done = {answer: value, good, seconds};
    record = note(record, good, seconds);
    store();
    draw();
    body.querySelector('[data-next]').focus({preventScroll: true});
  }
  body.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.say) answer(button.dataset.say);
    else if (button.matches('[data-next]')) { ask(); body.querySelector('[data-say],.quick-form input')?.focus({preventScroll: true}); }
    else if (button.dataset.ask) { if (mode === button.dataset.ask) return; mode = chosen = button.dataset.ask; record = load(league, mode); ask(); }
    else if (button.matches('[data-fresh]')) { record = blank(); store(); ask(); }
  };
  body.onsubmit = (event) => { event.preventDefault(); const form = new FormData(event.target); answer({red: Number(form.get('red')), blue: Number(form.get('blue'))}); };
  ask();
}
return {open, round, right, note, load, GAMES};
})();
