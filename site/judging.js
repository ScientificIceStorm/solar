// Tools: a team scores its own engineering notebook the way judges do and sees what to improve first (VEX and
// RECF), or ticks off what each award asks for (FTC). Kept on this device.
// The parts and points are those of VEX's rubric (version 2.0, 2026), the RECF's (v1.0, September 2026) and
// section 6 of the FTC manual (2026-2027), said in Solar's own words.
globalThis.solarJudging = (() => {
const RULES = {
  vex: {
    source: ['https://content.vexrobotics.com/kb/global-robotics/engineering-notebook-rubric-letter-v2.0.pdf', 'VEX’s rubric'],
    bands: [[1], [2], [3], [4]],
    parts: [
      ['Organization', [
        ['find', 'Finding things', 'No page numbers and no table of contents', 'Some order, but hard to find anything', 'Numbered pages and a table of contents, but it takes searching', 'Numbered pages in order, and the table of contents leads to the exact page'],
        ['who', 'Who wrote it', 'No team number, or nothing is signed', 'Team number, but few entries are signed', 'Team number, and most entries are signed', 'Team number, and every entry is signed by whoever wrote it'],
        ['season', 'All season long', 'No dates, or all written at once', 'Bunched up, with big parts of the season missing', 'Dated all season, with some gaps', 'Dated all season, written regularly'],
        ['sources', 'Outside sources', 'Others’ work without credit', 'A few sources, or only a list at the end', 'Most sources are named', 'Every borrowed idea names its source right where it is used'],
      ]],
      ['Define', [
        ['problem', 'The problem', 'No problem, rules or limits', 'A problem, without what the solution must do or its limits', 'The problem and its limits are listed but not explained', 'The problem is explained, with the rules and limits that shape the solution'],
        ['plan', 'Game strategy', 'No strategy', 'Strategy is mentioned without reasons', 'What you want to score and some reasons', 'What you want to score, why, and what you gave up for it'],
        ['ideas', 'Brainstorming', 'Nothing, or the answer was already picked', 'One or two ideas, not compared', 'Three or more ideas not compared, or one or two compared', 'Several different ideas, with enough detail to tell them apart'],
      ]],
      ['Develop', [
        ['versions', 'Prototypes', 'No prototypes', 'One build, without what came before', 'Two or more versions that connect', 'Three or more versions, each clearly leading to the next'],
        ['tests', 'How you tested', 'No tests, or only “we tried it”', 'Tests are mentioned, not what was measured', 'What was measured and how', 'What was measured, how and under which conditions, so anyone could repeat it'],
        ['data', 'Results', 'No results', 'How it went in general, without measurements', 'Numbers or observations, but not both', 'Numbers and observations you can decide with'],
        ['choices', 'Decisions', 'Changes without a reason', 'Decisions with little reason or evidence', 'Decisions with reasons and evidence, but not who made them', 'What you decided, how, who took part and the evidence for it'],
      ]],
      ['Optimize', [
        ['built', 'How it is built', 'What you built is not shown', 'Pictures without how or why it works', 'Sketches, photos or CAD with basic labels', 'Sketches, photos or CAD with labels that say how or why each part is there'],
        ['code', 'Code', 'No code', 'Code with hardly any explanation', 'The purpose of the code is explained', 'The purpose of the code is explained, and how it developed'],
        ['changes', 'Why things changed', 'Changes without tests', 'Tests and changes, not connected', 'Changes come from tests, but it is not always said', 'Every change points to the test result behind it'],
      ]],
      ['Reflect and repeat', [
        ['reflect', 'Looking back', 'Only what you did, not how it went', 'Only at the end, or in general', 'More than once in the season', 'All season, and it changes what you do next'],
        ['repeat', 'Going around again', 'Little sign of repeating the process', 'Some, in building, strategy or code', 'All season, in one or two of building, strategy and code', 'All season, in building, strategy and code'],
      ]],
    ],
  },
  recf: {
    source: ['https://kb.roboticseducation.org/hc/en-us/article_attachments/43196306092823', 'The RECF’s rubric'],
    bands: [[0, 1], [2, 3], [4, 5]],
    parts: [
      ['Design process', [
        ['goal', 'Problem and goals', 'Few or no details', 'Named, but short on detail or reasons', 'Every cycle starts with a detailed problem or goal, with its limits and why it matters'],
        ['ideas', 'Brainstorming', 'One idea or none, hardly explained, no sources', 'A few ideas with short explanations and sources', 'Several ideas, explained, with their sources'],
        ['select', 'Best solution', 'Hardly says why', 'Says why for some decisions', 'Says why for every important decision'],
        ['build', 'Building and programming', 'No detail', 'Steps are there, but not enough to follow', 'Every step, so a reader could build it again'],
        ['tests', 'Testing', 'No steps, or results from someone else', 'Main steps; method, results or conclusions incomplete', 'Every step explained, with your own results and what they mean'],
        ['repeat', 'Repeating the process', 'Not repeated, no setbacks shown', 'Not often repeated, or without setbacks and alternatives', 'Repeated many times, with setbacks and roads not taken'],
      ]],
      ['Format and content', [
        ['inquiry', 'Your own ideas', 'Hard to tell whose ideas they are', 'Some of the process is your own; most sources are named', 'Your own thinking all the way, and every source is named'],
        ['complete', 'Completeness', 'Big gaps, or not up to date', 'Lacks detail or has some gaps', 'The whole design in detail, up to the robot you brought'],
        ['original', 'Originality', 'Too much copied, or without sources', 'Mostly your own, in place and with sources', 'All your own; longer borrowed text sits in an appendix with source and date'],
        ['order', 'Organization', 'No table of contents, or far too much', 'A table of contents and some order, with extras nobody needs', 'A table of contents, easy to look things up, nothing extra'],
        ['record', 'Team and project', 'Few dates and names; progress is hard to follow', 'Most meetings, dates, names and limits are there', 'Every meeting with goals and decisions, dates and names, and limits of time and material'],
      ]],
    ],
  },
};
// [id, award, needs a portfolio, [[required, what it asks for]]]
const AWARDS = [
  ['folio', 'Portfolio', true, [[1, 'One cover page with the team number'], [1, 'No more than 15 pages after the cover'], [1, 'Letter or A4 pages'], [1, 'Under 15 MB if it is handed in as a file'], [1, 'Only what happened since January 1, 2026'], [1, 'Only first names and last initials'], [0, 'Letters of 10 pt or more, easy to read'], [0, 'Everything is on the page: judges open no links or videos'], [0, 'A credit line if AI helped'], [0, 'A second copy in the pit']]],
  ['interview', 'Interview', false, [[1, 'At least 2 students, or everyone on a smaller team'], [1, 'A copy of the portfolio with you'], [0, 'A talk of up to 5 minutes, which judges will not interrupt'], [0, 'The robot, or something else to show']]],
  ['inspire', 'Inspire', true, [[1, 'A strong contender for a robot award, a team award and Think'], [1, 'Positive and inclusive, and everyone contributes'], [1, 'Can tell judges what you did and learned']]],
  ['think', 'Think', true, [[1, 'One or more of: your engineering process, lessons you used, ideas compared, choices made with math'], [0, 'Easy to read and to look things up']]],
  ['connect', 'Connect', false, [[1, 'What the team wants to learn, and the steps toward it'], [0, 'Lasting contact with people who work in science or engineering'], [0, 'Work with engineers: mentoring, sharing, projects']]],
  ['reach', 'Reach', false, [[1, 'Your outreach goals, the strategy, and how they help FIRST grow'], [1, 'New teams, coaches, mentors or volunteers you brought in'], [0, 'You tell the public about FIRST'], [0, 'Outreach material you keep improving']]],
  ['sustain', 'Sustain', false, [[1, 'A plan for money, the season or the years ahead'], [1, 'How you measure and track that plan'], [0, 'Clear roles, and training for the next leaders'], [0, 'What could go wrong, and what you do about it']]],
  ['innovate', 'Innovate', false, [[1, 'Examples of the engineering behind the design'], [1, 'The robot or a mechanism is creative or unique'], [1, 'It is stable and works most of the time'], [0, 'How you lowered the risks']]],
  ['control', 'Control', true, [[1, 'The portfolio names each control part, the problem it solves and how it works'], [1, 'The robot reacts to the outside world to perform better'], [0, 'It works in most matches'], [0, 'You can say how reliable it is'], [0, 'What you learned while making it']]],
  ['design', 'Design', false, [[1, 'The robot is elegant, efficient or easy to maintain'], [1, 'The whole robot counts, not one part'], [0, 'Its looks and function stand out'], [0, 'The reasons behind the design are clear'], [0, 'It works consistently and fits your strategy']]],
];
const FTC_SOURCE = ['https://ftc-resources.firstinspires.org/ftc/game/manual-06', 'Section 6 of the manual'];
const keyOf = (league) => 'solar-judging:' + league;
const criteria = (league) => RULES[league].parts.flatMap(([part, list]) => list.map(([id, name, ...levels]) => ({id, name, part, levels})));
const most = (league) => RULES[league].bands.at(-1).at(-1);
function load(league) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(keyOf(league)) || 'null'); } catch {}
  const marks = {}, past = (Array.isArray(saved?.past) ? saved.past : []).filter((row) => Array.isArray(row) && Number.isFinite(row[0]) && Number.isFinite(row[1])).slice(-12);
  if (league === 'ftc') for (const [id, , , list] of AWARDS) list.forEach((_, at) => { if (saved?.marks?.[id + at] === 1) marks[id + at] = 1; });
  else for (const {id} of criteria(league)) { const value = saved?.marks?.[id]; if (Number.isInteger(value) && RULES[league].bands.flat().includes(value)) marks[id] = value; }
  return {marks, past};
}
const store = (league, state) => { try { if (Object.keys(state.marks).length || state.past.length) localStorage.setItem(keyOf(league), JSON.stringify(state)); else localStorage.removeItem(keyOf(league)); } catch {} };
const bandOf = (league, points) => RULES[league].bands.findIndex((band) => band.includes(points));
// Points so far, by part and in all, and the parts of the notebook with the most to gain: lowest first.
function tally(league, marks) {
  const list = criteria(league), done = list.filter(({id}) => id in marks), sum = (rows) => rows.reduce((total, {id}) => total + marks[id], 0);
  return {
    total: sum(done), of: list.length * most(league), done: done.length, all: list.length,
    parts: RULES[league].parts.map(([name, rows]) => { const own = done.filter((row) => row.part === name); return {name, points: sum(own), of: rows.length * most(league), done: own.length, all: rows.length}; }),
    next: done.filter(({id}) => bandOf(league, marks[id]) < RULES[league].bands.length - 1).sort((a, b) => marks[a.id] - marks[b.id]).slice(0, 3).map((row) => ({...row, points: marks[row.id], better: row.levels.at(-1)})),
  };
}
const day = (at) => new Date(at).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
const sourceLink = ([url, name]) => '<p class="judging-source"><a href="' + url + '" target="_blank" rel="noopener">' + name + ' ↗</a></p>';

function notebook(body, league) {
  const {bands, parts, source} = RULES[league], state = load(league), reopened = new Set();
  const row = ({id, name, levels}) => {
    const points = state.marks[id], chosen = id in state.marks && !reopened.has(id), band = chosen ? bandOf(league, points) : -1;
    if (chosen) return '<li class="judging-row done" data-row="' + id + '"><h3>' + name + '</h3><p>' + levels[band] + (band < bands.length - 1 ? '<small>Full points: ' + levels.at(-1) + '</small>' : '') + '</p><button type="button" class="judging-mark" data-change="' + id + '" aria-label="' + escape(name) + ': ' + points + ' points. Change">' + points + '</button></li>';
    return '<li class="judging-row" data-row="' + id + '"><h3>' + name + '</h3><div class="judging-levels">' + bands.map((values, at) => values.length === 1
      ? '<button type="button" data-mark="' + id + '" data-points="' + values[0] + '" aria-pressed="' + (points === values[0]) + '"><b>' + values[0] + '</b>' + levels[at] + '</button>'
      : '<div><span>' + values.map((value) => '<button type="button" data-mark="' + id + '" data-points="' + value + '" aria-pressed="' + (points === value) + '">' + value + '</button>').join('') + '</span>' + levels[at] + '</div>').join('') + '</div></li>';
  };
  const summary = () => {
    const now = tally(league, state.marks), last = state.past.at(-1);
    return '<p class="judging-total"><b>' + now.total + '</b><span>of ' + now.of + (now.done < now.all ? '<br>' + (now.all - now.done) + ' to go' : last ? '<br>' + (now.total - last[1] >= 0 ? '+' : '−') + Math.abs(now.total - last[1]) + ' since ' + day(last[0]) : '') + '</span></p>' +
      '<ul class="judging-parts">' + now.parts.map((part) => '<li><span>' + part.name + '</span><i style="--share:' + (part.points / part.of).toFixed(3) + '"></i><b>' + (part.done ? part.points : '–') + '<small>/' + part.of + '</small></b></li>').join('') + '</ul>' +
      (now.next.length && now.done >= 4 ? '<h2>Improve first</h2><ol class="judging-next">' + now.next.map((item) => '<li><b>' + item.name + '</b>' + item.better + '</li>').join('') + '</ol>' : '') +
      (state.past.length ? '<h2>Before</h2><p class="judging-past">' + state.past.map(([at, points]) => '<span>' + day(at) + ' <b>' + points + '</b></span>').join('') + '</p>' : '') +
      (now.done ? '<p class="tool-actions">' + (now.done === now.all ? '<button type="button" class="quiet-button" data-again>Check again</button>' : '') + '<button type="button" class="quiet-button" data-clear>Clear</button></p>' : '');
  };
  body.innerHTML = '<div class="judging"><aside aria-live="polite">' + summary() + '</aside><div class="judging-list">' + parts.map(([name, list]) => '<section><h2>' + name + '</h2><ul>' + list.map(([id, title, ...levels]) => row({id, name: title, levels})).join('') + '</ul></section>').join('') + sourceLink(source) + '</div></div>';
  const byId = new Map(criteria(league).map((item) => [item.id, item])), side = body.querySelector('aside');
  const redraw = (id) => {
    const holder = document.createElement('template');
    holder.innerHTML = row(byId.get(id));
    const fresh = holder.content.firstChild, old = body.querySelector('[data-row="' + id + '"]');
    fresh.classList.add('judging-in');
    old.replaceWith(fresh);
    fresh.querySelector('button').focus({preventScroll: true});
    side.innerHTML = summary();
  };
  body.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.mark) { state.marks[button.dataset.mark] = Number(button.dataset.points); reopened.delete(button.dataset.mark); store(league, state); redraw(button.dataset.mark); }
    else if (button.dataset.change) { reopened.add(button.dataset.change); redraw(button.dataset.change); }
    else if ('again' in button.dataset || 'clear' in button.dataset) {
      // "Check again" keeps the finished score to compare with.
      if ('again' in button.dataset) state.past = [...state.past, [Date.now(), tally(league, state.marks).total]].slice(-12);
      else if (!confirm('Clear this check?')) return;
      state.marks = {};
      store(league, state);
      notebook(body, league);
    }
  };
}

function awards(body) {
  const state = load('ftc');
  const said = (id, list) => {
    const needed = list.map(([required], at) => [required, at]).filter(([required]) => required), have = needed.filter(([, at]) => state.marks[id + at]).length;
    return have === needed.length ? 'Ready' : have + ' of ' + needed.length;
  };
  body.innerHTML = '<div class="judging-awards">' + AWARDS.map(([id, name, folio, list]) => '<section data-award="' + id + '"><header><h2>' + name + '</h2><output>' + said(id, list) + '</output></header><ul>' +
    list.map(([required, text], at) => '<li><label><input type="checkbox" data-tick="' + id + at + '"' + (state.marks[id + at] ? ' checked' : '') + '><span>' + text + (required ? '' : ' <small>Helps</small>') + '</span></label></li>').join('') + '</ul>' + (folio && id !== 'folio' ? '<p>Needs a portfolio</p>' : '') + '</section>').join('') + '</div>' + sourceLink(FTC_SOURCE);
  body.onclick = null;
  body.onchange = (event) => {
    const key = event.target.dataset.tick;
    if (!key) return;
    if (event.target.checked) state.marks[key] = 1; else delete state.marks[key];
    store('ftc', state);
    const holder = event.target.closest('[data-award]'), [, , , list] = AWARDS.find(([id]) => id === holder.dataset.award);
    holder.querySelector('output').textContent = said(holder.dataset.award, list);
  };
}
const open = (body, league) => league === 'ftc' ? awards(body) : notebook(body, league);
return {open, RULES, AWARDS, criteria, tally, load, store};
})();
