// Tools: judging interview practice. One question at a time with a clock; questions that went badly come
// back sooner and stay on a list. Kept on this device.
globalThis.solarInterview = (() => {
const KEY = 'solar-interview';
const TOPICS = [['robot', 'Robot'], ['code', 'Programming'], ['game', 'Strategy'], ['book', 'Notebook'], ['team', 'Team']];
// [topic, question, league it is only for]
const QUESTIONS = [
  ['robot', 'Walk us through your robot, from the drivetrain up.'],
  ['robot', 'What part of this robot are you proudest of, and why?'],
  ['robot', 'Which other designs did you consider, and how did you choose between them?'],
  ['robot', 'What broke at your last event? What did you change so that it does not happen again?'],
  ['robot', 'How did you choose your gear ratio?'],
  ['robot', 'How do you know that your intake is reliable? What did you measure?'],
  ['robot', 'What would you build differently if you started over tomorrow?'],
  ['robot', 'Show us something you built, tested and then threw away.'],
  ['robot', 'Where did you save weight or space, and what did it cost you?'],
  ['robot', 'How do you check that the robot is ready before every match?'],
  ['robot', 'Which part of the robot was your own idea, and which was inspired by someone else?'],
  ['code', 'What does your robot do in autonomous, and how did you build that up?'],
  ['code', 'How does the robot know where it is on the field?'],
  ['code', 'Which sensors do you use, and what would stop working without each one?'],
  ['code', 'Tell us about a bug that took long to find. How did you find it?'],
  ['code', 'How do you tune the robot’s movements, and how do you know that they are good enough?'],
  ['code', 'What does the code do to make driving easier?'],
  ['code', 'How do you keep track of versions of your code?'],
  ['code', 'How often does your autonomous work, out of ten runs? How do you know?'],
  ['code', 'If your main programmer were ill, who could fix the code, and how?'],
  ['game', 'What was the first thing you decided after seeing this year’s game?'],
  ['game', 'What do you do in the last 30 seconds of a match, and why?'],
  ['game', 'How do you plan a match with a partner you have never met?'],
  ['game', 'How do you decide whom to pick for the playoffs?'],
  ['game', 'What kind of opponent gives you the most trouble, and how do you play against it?'],
  ['game', 'Tell us about a match you lost. What did you learn from it?'],
  ['game', 'How has your strategy changed since the start of the season?'],
  ['game', 'What do you write down when you scout other teams, and how do you use it?'],
  ['book', 'Show us a page where a test changed your mind.'],
  ['book', 'How do you decide what goes in the notebook, and who writes it?'],
  ['book', 'Take us through one full design cycle, from the problem to the result.'],
  ['book', 'How do you compare ideas before you build one?'],
  ['book', 'What could another team learn from your notebook?'],
  ['book', 'Show us how you planned your time, and what happened when you fell behind.'],
  ['team', 'What does each of you do on the team, and how did you decide that?'],
  ['team', 'Tell us about a time you disagreed. How did you settle it?'],
  ['team', 'How do you teach new members?'],
  ['team', 'What did you learn this season that has nothing to do with robots?'],
  ['team', 'What did your mentors help with, and what did you do yourselves?'],
  ['team', 'How have you helped another team, or how has one helped you?'],
  ['team', 'What is the hardest thing you did as a team this season?'],
  ['team', 'What are your goals for the rest of the season?'],
  ['team', 'If you had one more month, what would you work on?'],
  ['team', 'Who have you reached outside your team, and how do you know that it made a difference?', 'ftc'],
  ['team', 'How will the team keep going when the oldest members leave?', 'ftc'],
  ['team', 'How do you pay for the season, and where does most of the money go?', 'ftc'],
];
const clock = (seconds) => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds) % 60).padStart(2, '0');
function load() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch {}
  const known = new Set(QUESTIONS.map(([, question]) => question));
  return {again: (Array.isArray(saved?.again) ? saved.again : []).filter((question) => known.has(question))};
}
const save = (again) => { try { if (again.length) localStorage.setItem(KEY, JSON.stringify({again})); else localStorage.removeItem(KEY); } catch {} };
const fitting = (league, topic) => QUESTIONS.filter(([own, , only]) => (!topic || own === topic) && (!only || only === league));
// The question for [turn], counted from 0: one not asked yet; every fourth time one to practice again.
function next(list, asked, again, last, turn, random = Math.random) {
  const fresh = list.filter(([, question]) => !asked.has(question)), back = list.filter(([, question]) => again.includes(question) && question !== last);
  const from = back.length && (!fresh.length || turn % 4 === 3) ? back : fresh.length ? fresh : list.filter(([, question]) => question !== last);
  return from[Math.floor(random() * from.length)] || list[0];
}
const view = {topic: ''};
function open(body, season) {
  const league = isFtc(season) ? 'ftc' : isRecf(season) ? 'recf' : 'vex', asked = new Set(), times = [];
  let {again} = load(), now = null, since = 0, turn = 0, timer;
  body.innerHTML = '<div class="interview"><span class="picks" role="group" aria-label="Topic">' + [['', 'Everything'], ...TOPICS].map(([key, label]) => '<button type="button" data-topic="' + key + '">' + label + '</button>').join('') + '</span><section class="interview-card"></section><div class="interview-again"></div></div>';
  const card = body.querySelector('.interview-card'), rest = body.querySelector('.interview-again'), word = (key) => TOPICS.find(([topic]) => topic === key)[1];
  const list = () => {
    rest.innerHTML = again.length ? '<h2>To practice again</h2><ul>' + again.map((question, at) => '<li><span>' + escape(question) + '</span><button type="button" class="round-button small" data-drop="' + at + '" aria-label="Take off the list">−</button></li>').join('') + '</ul>' : '';
  };
  const tick = () => { const at = card.querySelector('output'); if (!at?.isConnected) { clearInterval(timer); return; } at.textContent = clock((Date.now() - since) / 1000); };
  function ask(animate = true) {
    clearInterval(timer);
    now = next(fitting(league, view.topic), asked, again, now?.[1], turn++);
    asked.add(now[1]);
    since = Date.now();
    const average = times.length ? times.reduce((sum, time) => sum + time, 0) / times.length : null;
    card.innerHTML = '<header><span>' + word(now[0]) + '</span><output aria-label="Time">0:00</output></header><p' + (animate ? ' class="interview-in"' : '') + '>' + escape(now[1]) + '</p><footer><button type="button" class="solid-button" data-next>Next question</button><button type="button" class="quiet-button" data-again>Practice it again</button>' +
      (average === null ? '' : '<small>' + times.length + (times.length === 1 ? ' answer' : ' answers') + ', ' + clock(average) + ' on average</small>') + '</footer>';
    timer = setInterval(tick, 250);
  }
  const mark = () => body.querySelectorAll('[data-topic]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.topic === view.topic)));
  const answered = () => { const time = (Date.now() - since) / 1000; if (time >= 5 && time < 900) times.push(time); };
  body.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if ('topic' in button.dataset) { view.topic = button.dataset.topic; mark(); ask(); }
    else if ('next' in button.dataset) { answered(); again = again.filter((question) => question !== now[1]); save(again); list(); ask(); }
    else if ('again' in button.dataset) { answered(); if (!again.includes(now[1])) again.push(now[1]); save(again); list(); ask(); }
    else if (button.dataset.drop) { again.splice(Number(button.dataset.drop), 1); save(again); list(); }
  };
  mark(); list(); ask(false);
}
return {open, load, save, next, fitting, QUESTIONS, TOPICS, clock};
})();
