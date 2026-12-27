// Events as a month calendar: the filters of the Events page still apply, and a day opens its events.
globalThis.solarMonths = (() => {
const S = globalThis.solarStats, DAY = 864e5;
const LEVELS = ['Worlds', 'Signature', 'Championship', 'Tournament', 'League', 'Scrimmage', 'Skills only'];
const dayOf = (value) => { const time = Date.parse(value || ''); return Number.isFinite(time) ? Math.floor(time / DAY) : null; };
const today = () => { const now = new Date(); return Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY); };

// Every day of the season with its events, biggest first. A league that runs for months counts on its first day only.
function daysOf(events) {
  const days = new Map();
  for (const event of events) {
    const first = dayOf(event.start), last = Math.max(first ?? 0, dayOf(event.end) ?? first);
    if (first === null) continue;
    for (let day = first; day <= (last - first < 7 ? last : first); day++) { if (!days.has(day)) days.set(day, []); days.get(day).push(event); }
  }
  const level = (event) => (/cancell?ed/i.test(event.name) ? 10 : 0) + LEVELS.indexOf(S.eventLevel(event.name));
  for (const list of days.values()) list.sort((a, b) => level(a) - level(b) || a.name.localeCompare(b.name));
  return days;
}
// The weeks a month touches, Monday first, as day numbers.
function weeksOf(year, month) {
  const first = Date.UTC(year, month, 1) / DAY, count = new Date(Date.UTC(year, month + 1, 0)).getUTCDate(), before = (new Date(first * DAY).getUTCDay() + 6) % 7;
  return Array.from({length: Math.ceil((before + count) / 7)}, (_, week) => Array.from({length: 7}, (_, at) => first - before + 7 * week + at));
}
const monthOf = (day) => { const date = new Date(day * DAY); return {year: date.getUTCFullYear(), month: date.getUTCMonth()}; };

let shown = null, chosen = null;
function open(holder, events, {table, season, starred = []}) {
  const days = daysOf(events), known = [...days.keys()].sort((a, b) => a - b), now = today(), own = new Set(starred);
  if (!known.length) { holder.innerHTML = '<p class="status">No dated events match these filters.</p>'; return; }
  if (shown?.season !== season) { const start = known.find((day) => day >= now) ?? known.at(-1); shown = {...monthOf(start), season}; chosen = null; }
  const text = (day, options) => new Date(day * DAY).toLocaleDateString(undefined, {...options, timeZone: 'UTC'});
  const [low, high] = [known[0], known.at(-1)].map(monthOf), order = ({year, month}) => 12 * year + month;
  const draw = (way = '') => {
    const weeks = weeksOf(shown.year, shown.month), inMonth = (day) => monthOf(day).month === shown.month, first = Date.UTC(shown.year, shown.month, 1) / DAY;
    if (chosen !== null && order(monthOf(chosen)) !== order(shown)) chosen = null;
    const list = chosen === null ? [] : days.get(chosen) || [], total = new Set(weeks.flat().filter(inMonth).flatMap((day) => days.get(day) || [])).size;
    holder.innerHTML = '<section class="month-view"><header><h2>' + escape(text(first, {month: 'long', year: 'numeric'})) + '</h2><span>' + total.toLocaleString() + (total === 1 ? ' event' : ' events') + '</span>' +
      '<div><button type="button" class="quiet-button" data-month="now">Today</button><button type="button" class="month-step" data-month="-1" aria-label="Month before"' + (order(shown) <= order(low) ? ' disabled' : '') + '>←</button><button type="button" class="month-step" data-month="1" aria-label="Month after"' + (order(shown) >= order(high) ? ' disabled' : '') + '>→</button></div></header>' +
      '<div class="month-grid ' + way + '"><div class="month-names" aria-hidden="true">' + weeks[0].map((day) => '<span>' + escape(text(day, {weekday: 'short'})) + '</span>').join('') + '</div>' +
      weeks.map((week) => '<div class="month-week">' + week.map((day) => {
        const here = inMonth(day) ? days.get(day) || [] : [], top = here.slice(0, 3);
        const inside = '<b>' + new Date(day * DAY).getUTCDate() + '</b>' + (here.length ? '<em>' + here.length + '</em><span>' + top.map((event) => '<small class="' + (own.has(event.sku) ? 'own' : ['Worlds', 'Signature', 'Championship'].includes(S.eventLevel(event.name)) ? 'big' : '') + '">' + escape(shortEvent(event.name)) + '</small>').join('') + (here.length > 3 ? '<small class="rest">' + (here.length - 3) + ' more</small>' : '') + '</span>' : '');
        const marks = (day === now ? ' is-today' : '') + (inMonth(day) ? '' : ' outside') + (day === chosen ? ' chosen' : '') + (here.some((event) => own.has(event.sku)) ? ' has-own' : '');
        return here.length ? '<button type="button" class="month-day' + marks + '" data-day="' + day + '" aria-pressed="' + (day === chosen) + '" aria-label="' + escape(text(day, {weekday: 'long', month: 'long', day: 'numeric'}) + ', ' + here.length + (here.length === 1 ? ' event' : ' events')) + '" style="--busy:' + Math.min(1, Math.sqrt(here.length / 40)).toFixed(2) + '">' + inside + '</button>' : '<div class="month-day' + marks + '">' + inside + '</div>';
      }).join('') + '</div>').join('') + '</div>' +
      (list.length ? '<div class="month-list week-card" tabindex="-1"><div class="section-heading"><h3>' + escape(text(chosen, {weekday: 'long', month: 'long', day: 'numeric'})) + '</h3><span>' + list.length + (list.length === 1 ? ' event' : ' events') + '</span></div>' + table(list) + '</div>' : '') + '</section>';
  };
  draw();
  holder.onclick = (click) => {
    const step = click.target.closest('[data-month]'), day = click.target.closest('[data-day]');
    if (step) {
      if (step.dataset.month === 'now') shown = {...monthOf(Math.min(Math.max(now, known[0]), known.at(-1))), season};
      else { const next = new Date(Date.UTC(shown.year, shown.month + Number(step.dataset.month), 1)); shown = {year: next.getUTCFullYear(), month: next.getUTCMonth(), season}; }
      draw(step.dataset.month === '-1' ? 'from-left' : 'from-right');
      holder.querySelector('[data-month="' + step.dataset.month + '"]:not(:disabled)')?.focus({preventScroll: true});
      return;
    }
    if (!day) return;
    chosen = Number(day.dataset.day) === chosen ? null : Number(day.dataset.day);
    draw();
    holder.querySelector('[data-day="' + day.dataset.day + '"]')?.focus({preventScroll: true});
    if (chosen !== null) holder.querySelector('.month-list')?.scrollIntoView({block: 'nearest', behavior: 'smooth'});
    holder.dispatchEvent(new CustomEvent('drawn'));
  };
}
return {open, daysOf, weeksOf};
})();
