// Reads the agenda an organizer typed on the event page, and says what it has happening right now.
// Every organizer writes it their own way, so anything that cannot be read for sure is left out and the
// site falls back to which day of the event it is.
globalThis.solarAgenda = (() => {
const MIN = 6e4, DAY = 864e5;
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'], MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// Where the event is, as a time zone. States with two zones are split by longitude.
const US = {Eastern: 'Connecticut|Delaware|District of Columbia|Florida|Georgia|Indiana|Kentucky|Maine|Maryland|Massachusetts|Michigan|New Hampshire|New Jersey|New York|North Carolina|Ohio|Pennsylvania|Rhode Island|South Carolina|Vermont|Virginia|West Virginia',
  Central: 'Alabama|Arkansas|Illinois|Iowa|Kansas|Louisiana|Minnesota|Mississippi|Missouri|Nebraska|North Dakota|Oklahoma|South Dakota|Tennessee|Texas|Wisconsin',
  Mountain: 'Colorado|Idaho|Montana|New Mexico|Utah|Wyoming', Pacific: 'California|Nevada|Oregon|Washington'};
const ZONES = {Eastern: 'America/New_York', Central: 'America/Chicago', Mountain: 'America/Denver', Pacific: 'America/Los_Angeles'};
const REGIONS = {Arizona: 'America/Phoenix', Alaska: 'America/Anchorage', Hawaii: 'Pacific/Honolulu', 'Puerto Rico': 'America/Puerto_Rico',
  'British Columbia': 'America/Vancouver', Alberta: 'America/Edmonton', Saskatchewan: 'America/Regina', Manitoba: 'America/Winnipeg', Ontario: 'America/Toronto', Quebec: 'America/Toronto', 'Québec': 'America/Toronto', 'New Brunswick': 'America/Halifax', 'Nova Scotia': 'America/Halifax', 'Prince Edward Island': 'America/Halifax', 'Newfoundland and Labrador': 'America/St_Johns',
  'New South Wales': 'Australia/Sydney', 'Australian Capital Territory': 'Australia/Sydney', Victoria: 'Australia/Melbourne', Tasmania: 'Australia/Hobart', Queensland: 'Australia/Brisbane', 'South Australia': 'Australia/Adelaide', 'Northern Territory': 'Australia/Darwin', 'Western Australia': 'Australia/Perth',
  'Baja California': 'America/Tijuana', 'Baja California Sur': 'America/Mazatlan', Sonora: 'America/Hermosillo', Sinaloa: 'America/Mazatlan', 'Quintana Roo': 'America/Cancun'};
for (const [zone, names] of Object.entries(US)) for (const name of names.split('|')) REGIONS[name] = ZONES[zone];
const SPLIT = {Florida: [-85.1, 'Central'], Tennessee: [-85.3, 'Eastern', 1], Kentucky: [-86.2, 'Central'], Indiana: [-86.9, 'Central'], Texas: [-104.9, 'Mountain'], Idaho: [-200, 'Pacific'], Kansas: [-101.5, 'Mountain'], Nebraska: [-101.2, 'Mountain'], 'South Dakota': [-101, 'Mountain'], 'North Dakota': [-102, 'Mountain'], Michigan: [-200, 'Central']};
const COUNTRIES = {China: 'Asia/Shanghai', 'Hong Kong': 'Asia/Hong_Kong', Macau: 'Asia/Macau', Macao: 'Asia/Macau', Taiwan: 'Asia/Taipei', Japan: 'Asia/Tokyo', 'South Korea': 'Asia/Seoul', 'Korea, Republic of': 'Asia/Seoul', Singapore: 'Asia/Singapore', Malaysia: 'Asia/Kuala_Lumpur', Thailand: 'Asia/Bangkok', Vietnam: 'Asia/Ho_Chi_Minh', Philippines: 'Asia/Manila', India: 'Asia/Kolkata', Uzbekistan: 'Asia/Tashkent',
  'United Kingdom': 'Europe/London', Ireland: 'Europe/Dublin', Portugal: 'Europe/Lisbon', Spain: 'Europe/Madrid', Andorra: 'Europe/Andorra', France: 'Europe/Paris', Belgium: 'Europe/Brussels', Netherlands: 'Europe/Amsterdam', Luxembourg: 'Europe/Luxembourg', Germany: 'Europe/Berlin', Switzerland: 'Europe/Zurich', Italy: 'Europe/Rome', 'Czech Republic': 'Europe/Prague', Hungary: 'Europe/Budapest', Romania: 'Europe/Bucharest', Moldova: 'Europe/Chisinau', Greece: 'Europe/Athens', Cyprus: 'Asia/Nicosia', Finland: 'Europe/Helsinki', Lithuania: 'Europe/Vilnius', Ukraine: 'Europe/Kiev', 'Türkiye': 'Europe/Istanbul', Turkey: 'Europe/Istanbul', Israel: 'Asia/Jerusalem',
  Kuwait: 'Asia/Kuwait', 'Saudi Arabia': 'Asia/Riyadh', 'United Arab Emirates': 'Asia/Dubai', Morocco: 'Africa/Casablanca', Tunisia: 'Africa/Tunis', Libya: 'Africa/Tripoli', Senegal: 'Africa/Dakar', Uganda: 'Africa/Kampala', Ethiopia: 'Africa/Addis_Ababa', 'South Africa': 'Africa/Johannesburg', Egypt: 'Africa/Cairo',
  'New Zealand': 'Pacific/Auckland', Mexico: 'America/Mexico_City', Colombia: 'America/Bogota', Panama: 'America/Panama', Paraguay: 'America/Asuncion', Brazil: 'America/Sao_Paulo', Argentina: 'America/Argentina/Buenos_Aires', Chile: 'America/Santiago', 'El Salvador': 'America/El_Salvador', Jamaica: 'America/Jamaica', 'Dominican Republic': 'America/Santo_Domingo', 'Puerto Rico': 'America/Puerto_Rico'};
function zoneOf(place) {
  const region = String(place?.region || '').trim(), country = String(place?.country || '').trim(), east = place?.longitude;
  if (country === 'United States') {
    const split = SPLIT[region];
    // Knoxville and Chattanooga are Eastern while the rest of Tennessee is Central, so it reads the other way round.
    if (split && Number.isFinite(east) && (split[2] ? east > split[0] : east < split[0])) return ZONES[split[1]];
    // Northern Idaho keeps Pacific time, and Michigan's western edge Central.
    if (region === 'Idaho' && place?.latitude > 45.5) return ZONES.Pacific;
    if (region === 'Michigan' && east < -87.6 && place?.latitude < 46.8) return ZONES.Central;
    return REGIONS[region] || null;
  }
  return ['Canada', 'Australia', 'Mexico'].includes(country) && REGIONS[region] || COUNTRIES[country] || (country ? null : REGIONS[region]) || null;
}
// The moment a clock in [zone] shows [minutes] after midnight on [day] (that date's midnight in UTC).
function moment(day, minutes, zone) {
  const wall = day + minutes * MIN;
  const shown = (at) => { const part = Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric'}).formatToParts(at).map(({type, value}) => [type, Number(value)])); return Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute); };
  const first = wall - (shown(wall) - wall);
  return first - (shown(first) - wall);
}

// What a line is about, most telling first. Main ones take turns; the others go on beside them.
const KINDS = [
  ['awards', 'Awards', /award|closing cerem|closing remarks|颁奖|頒獎|premiaci/i, 1],
  ['alliance', 'Alliance selection', /alliance (selection|pick|draft)|selection of alliances|联队选|聯隊選|联盟选|selecci[oó]n de alianza/i, 1],
  ['elims', 'Eliminations', /\belims?\b|elimination|playoff|play-off|quarter.?final|semi.?final|knock.?out|round of (16|32|64)|bracket|淘汰赛|淘汰賽|eliminatori/i, 1],
  ['finals', 'Finals', /\bfinals?\b(?! (award|cerem|inspect|check|day))|决赛|決賽/i, 1],
  ['practice matches', 'Practice matches', /practice (match|round)|练习赛|練習賽/i, 1],
  ['quals', 'Qualifiers', /\bquals?\b|qualif(ication|ying|ier)|资格赛|資格賽|排位赛|排位賽|clasificatori/i, 1],
  ['lunch', 'Lunch', /\blunch|午餐|午膳|almuerzo/i, 1], ['dinner', 'Dinner', /\bdinner|晚餐/i, 1], ['break', 'Break', /\bbreak\b(?!fast)/i, 1],
  ['ceremony', 'Opening ceremony', /opening|procession|inaugura|senior (walk|recognition)|开幕|開幕/i, 1],
  ['meeting', 'Drivers meeting', /(driver|event|team|captain|coach|leader|player)\S*( leader)? (meeting|briefing)|选手会议|選手會議/i, 1],
  ['check-in', 'Check-in', /check.?in\b|registration|reporting|sign.?in\b|签到|报到|報到|登記|登记|registro/i],
  ['inspection', 'Inspection', /inspect?ion|检录|验机|驗機|inspecci/i],
  ['skills', 'Skills', /\bskills?\b|技能/i],
  ['practice', 'Practice', /pract\w* ?field|\bpractice\b/i],
  ['judging', 'Judging', /judg|interview|评审|評審/i],
  ['doors', 'Doors open', /\bdoors?\b|\bvenue\b|\bpits?\b|^\W*open\W*$|开门|休館/i],
];
const ENDS = /\b(ends?|ended|close[sd]?|finish(es|ed)?|concludes?|stops?|pauses?)\b|休館/i, STARTS = /\b(opens?|begins?|starts?|resumes?|continues?)\b/i, OVER = /pack.?up|clean.?up|tear.?down|end of (day|event)|day (ends|over)|休館/i;
const kindsIn = (text) => KINDS.filter(([, , pattern]) => pattern.test(text));
// The things a line starts and the things it ends: "Practice Matches End and Qualification Match Start".
function meaning(text) {
  const plain = text.replace(/\([^)]*\)/g, ' '), use = kindsIn(plain).length ? plain : text;
  if (/volunteer|referee/i.test(use) && !/team/i.test(use)) return null;
  if (OVER.test(use) && !kindsIn(use).some(([, , , main]) => main)) return {starts: [], ends: ['all']};
  const starts = [], ends = [];
  for (const group of use.split(/[/|;]| [-–—] /)) {
    const parts = group.split(/\band\b|&|,|\+/i);
    parts.forEach((part, i) => {
      // "Skills and Practice Fields Close" closes both.
      const stop = ENDS.test(part) || !STARTS.test(part) && parts.slice(i + 1).some((later) => ENDS.test(later)) && !parts.slice(i + 1).some((later) => STARTS.test(later));
      for (const kind of kindsIn(part)) (stop ? ends : starts).push(kind[0] === 'doors' && stop ? 'all' : kind[0]);
      if (stop && !kindsIn(part).length && parts.length === 1) ends.push('all');
    });
  }
  return {starts: [...new Set(starts)], ends: [...new Set(ends)]};
}

const CLOCK = '(\\d{1,2})(?:[:.h](\\d{2})?)?\\s*([ap]\\.?\\s?m\\b\\.?)?', DASH = '\\s*(?:-|–|—|−|~|to|until|\\bà\\b)+\\s*';
const LEAD = new RegExp('^[\\s\\-–—•*·~@]*(?:from\\s+)?' + CLOCK + '(?:' + DASH + '(?:' + CLOCK + '|\\?+))?(?=$|[^\\d/])', 'i'), TAIL = new RegExp('^(.{3,70}?)[\\s:(\\-–—@]+(?:at\\s+|from\\s+)?(' + CLOCK + '(?:' + DASH + CLOCK + ')?)\\)?\\.?$', 'i');
const clock = (hour, minute, half) => hour === undefined || Number(hour) > 24 || Number(minute || 0) > 59 ? null : {hour: Number(hour), minute: Number(minute || 0), half: half ? half[0].toLowerCase() : '', sure: minute !== undefined || !!half};
function leading(line) {
  const found = LEAD.exec(line);
  if (!found) return null;
  const from = clock(found[1], found[2], found[3]), to = clock(found[4], found[5], found[6]);
  // A bare number is only a time beside a real one: "8 - 9:15", not "8 matches".
  if (!from || !from.sure && !to?.sure) return null;
  return {from, to, rest: line.slice(found[0].length).replace(/^\s*(?:[ECMP][SD]?T\b)?[\s\-–—:|•.,]+/, '').trim()};
}
const minutesOf = ({hour, minute, half}) => (half ? hour % 12 + (half === 'p' ? 12 : 0) : hour) * 60 + minute;
// Fills in the am and pm that organizers leave out: a day runs forward, and nothing starts before 7 am.
function settle({from, to}, before, whole) {
  if (whole) return [minutesOf(from), to && minutesOf(to)];
  let start;
  if (from.half) {
    start = minutesOf(from);
    // "12:00 AM" for lunch.
    if (from.hour === 12 && from.half === 'a' && before >= 360) start += 720;
  } else if (to?.half) {
    start = minutesOf({...from, half: to.half});
    if (start > minutesOf(to)) start = start >= 720 ? start - 720 : start + 720;
  } else {
    start = from.hour * 60 + from.minute + (from.hour < 7 ? 720 : 0);
    if (start < before - 90 && start + 720 < 1440) start += 720;
  }
  let end = null;
  if (to) { end = to.half ? minutesOf(to) : to.hour * 60 + to.minute; while (!to.half && end < start && end + 720 <= 1440) end += 720; if (end <= start) end = null; }
  return [start, end];
}

// The day a heading names, as its place in the event: null when it names none, -1 for a day outside it.
function heading(line, days) {
  if (line.length > 70) return null;
  const text = line.toLowerCase(), numbered = /\bday\s*(\d)\b/.exec(text) || /^\s*([1-7])\s*$/.exec(text);
  const month = new RegExp('\\b(' + MONTHS.join('|') + ')[a-z]*\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b').exec(text) || (([, day, name]) => name && [0, name, day])(new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(' + MONTHS.join('|') + ')').exec(text) || []);
  if (month) return days.findIndex((day) => new Date(day).getUTCMonth() === MONTHS.indexOf(month[1]) && new Date(day).getUTCDate() === Number(month[2]));
  const weekday = WEEKDAYS.findIndex((name) => new RegExp('\\b(' + name + '|' + name.slice(0, 3) + ')\\b').test(text));
  if (weekday >= 0) return days.findIndex((day) => new Date(day).getUTCDay() === weekday);
  if (numbered) return Number(numbered[1]) <= days.length ? Number(numbered[1]) - 1 : -1;
  return null;
}
const midnight = (value) => { const date = new Date(value); return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()); };
function daysOf(event) {
  const first = midnight(event.start), last = midnight(event.end || event.start), days = [];
  for (let day = first; day <= last && days.length < 7; day += DAY) days.push(day);
  return last - first < 7 * DAY ? days : [];
}

// The agenda as things with a start: [{day, from, to, text, starts, ends}], minutes after midnight there.
function read(text, days) {
  const lines = String(text || '').replace(/[\u2060\u200b\ufeff]/g, '').replace(/[\u00a0\u202f\t]/g, ' ').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const rows = [];
  let day = days.length === 1 ? 0 : null, open = null, named = false;
  const add = (time, words) => { open = null; if (day !== null && day >= 0) rows.push({day, time, text: words}); };
  for (let line of lines) {
    let time = leading(line);
    if (!time) {
      const at = heading(line, days);
      if (at !== null) {
        if (at !== day || days.length > 1) { day = days.length === 1 && at < 0 ? -1 : at; named = true; open = null; }
        // "Saturday 9:00 AM Check-in" is a heading and a line in one.
        line = line.replace(/^\s*[a-z]+day[,:\s]+/i, ''); time = leading(line);
        if (!time) continue;
      }
    }
    if (time) {
      if (open && !time.rest && !open.to) { open.to = time.from; continue; }
      if (!time.rest) { open = {from: time.from, to: time.to}; continue; }
      add(time, time.rest); continue;
    }
    const tail = TAIL.exec(line);
    if (tail && !open) { const late = leading(tail[2]); if (late) { add(late, tail[1]); continue; } }
    if (open) { if (/[\p{L}]/u.test(line)) add(open, line); continue; }
    // "5:00 Doors Open", and underneath what is open.
    const last = rows.at(-1);
    if (last && last.day === day && !last.more && line.length < 160 && meaning(last.text)?.starts.join() === 'doors') { last.more = line; }
  }
  if (days.length > 1 && !named) return [];
  const times = rows.flatMap(({time}) => [time.from, time.to].filter(Boolean)), whole = !times.some((time) => time.half) && times.some((time) => time.hour >= 13), last = {};
  const list = [];
  for (const row of rows) {
    const [from, to] = settle(row.time, last[row.day] ?? 0, whole), said = row.text.replace(/^\p{P}+\s*|\s+$/gu, '');
    let what = meaning(said);
    last[row.day] = from;
    if (!what) continue;
    if (row.more) what = {...what, starts: [...new Set([...what.starts, ...(meaning(row.more)?.starts || [])])]};
    const other = !what.starts.length && !what.ends.length && said.length <= 28 ? said : '';
    if (what.starts.length || what.ends.length || other) list.push({day: row.day, from, to, text: said, ...what, other});
  }
  return list.length > 2 ? list.sort((a, b) => a.day - b.day || a.from - b.from) : [];
}

const RANK = new Map(KINDS.map(([key], i) => [key, i])), NAME = new Map(KINDS.map(([key, name]) => [key, name])), MAIN = new Set(KINDS.filter(([, , , main]) => main).map(([key]) => key));
const best = (kinds) => [...kinds].sort((a, b) => RANK.get(a) - RANK.get(b))[0];
const nameOf = (item) => item.starts.length ? NAME.get(best(item.starts)) : item.other;
const LONGEST = {quals: 600, awards: 75, meeting: 45, ceremony: 90, lunch: 75, dinner: 90, break: 60, alliance: 60, finals: 150, elims: 270};
// How long everything lasts. A main thing goes on until the next main one; skills or judging do not stop it.
function spans(list) {
  const out = [];
  list.forEach((item, i) => {
    const later = list.slice(i + 1).filter((next) => next.day === item.day && next.from > item.from);
    for (const kind of item.starts.length ? item.starts : item.other ? ['other'] : []) {
      const main = MAIN.has(kind), end = item.to ?? later.find((next) => next.ends.includes('all') || next.ends.includes(kind) || next.starts.some((key) => MAIN.has(key)))?.from;
      out.push({item, kind, main, from: item.from, to: Math.min(end ?? 1440, item.to ?? item.from + (LONGEST[kind] || 360)), day: item.day});
    }
  });
  return out;
}
// What the agenda has at [now]: {now: name} while something is on, else {next, at}, or {over: true}.
// Null when it cannot be read.
function during(event, text, now = Date.now()) {
  const days = daysOf(event), zone = zoneOf(event.location);
  if (!days.length || !zone) return null;
  const list = read(text, days);
  if (!list.length) return null;
  const at = (item, minutes) => moment(days[item.day], minutes, zone);
  const on = spans(list).filter((span) => at(span, span.from) <= now && now < at(span, span.to));
  if (on.length) {
    // The main thing that began last; without one, the most telling of the rest.
    const main = on.filter((span) => span.main).sort((a, b) => b.from - a.from || RANK.get(a.kind) - RANK.get(b.kind))[0];
    const pick = main || on.sort((a, b) => (RANK.get(a.kind) ?? 99) - (RANK.get(b.kind) ?? 99))[0];
    return {now: NAME.get(pick.kind) || pick.item.other, until: at(pick, pick.to), text: pick.item.text};
  }
  const later = list.filter((item) => nameOf(item) && at(item, item.from) > now);
  if (later.length) {
    const today = list.filter((item) => at(item, item.from) <= now).at(-1)?.day, first = later[0];
    // Overnight the matches are what matters, not the doors.
    const pick = today !== undefined && first.day !== today ? later.find((item) => item.day === first.day && item.starts.some((key) => ['quals', 'elims', 'practice matches', 'finals'].includes(key))) || first : first;
    return {next: nameOf(pick), at: at(pick, pick.from), text: pick.text};
  }
  // Days the agenda says nothing about yet are not over.
  return list.at(-1).day === days.length - 1 ? {over: true} : null;
}

const time = (at) => new Date(at).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'});
const dayStart = (at) => { const date = new Date(at); return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime(); };
function words(state, now = Date.now()) {
  if (!state) return '';
  if (state.over) return 'Finished';
  if (state.now) return state.now;
  const days = Math.round((dayStart(state.at) - dayStart(now)) / DAY);
  return state.next + ' ' + (days <= 0 ? '' : days === 1 ? 'tomorrow ' : new Date(state.at).toLocaleDateString([], {weekday: 'short'}) + ' ') + time(state.at);
}
// The days of an agenda with what has a start: [{at, items: [{at, text, past, on}]}]. [] when it cannot be read.
function plan(event, text, now = Date.now()) {
  const days = daysOf(event), zone = zoneOf(event.location), list = days.length && zone ? read(text, days) : [];
  if (!list.length) return [];
  const items = list.filter((item) => item.starts.length || item.other).map((item) => ({day: item.day, at: moment(days[item.day], item.from, zone), text: item.text.replace(/\s*[-–:]\s*$/, '')}));
  // What began last on a day that is under way is what is on.
  const last = items.filter((item) => item.at <= now).at(-1), on = last && items.some((item) => item.day === last.day && item.at > now) ? last : null;
  return days.map((_, day) => items.filter((item) => item.day === day)).filter((own) => own.length).map((own) => ({at: own[0].at, items: own.map((item) => ({at: item.at, text: item.text, past: item.at <= now && item !== on, on: item === on}))}));
}
// The same as a page: what an event shows while it has no matches.
function schedule(event, text, now = Date.now()) {
  let days = [];
  try { days = plan(event, text, now); } catch (error) { console.warn(error); }
  return days.length ? '<section class="agenda"><h2>Schedule</h2><div>' + days.map((day) => '<section><h3>' + new Date(day.at).toLocaleDateString('en-US', {weekday: 'long', month: 'short', day: 'numeric'}) + '</h3><ol>' + day.items.map((item) => '<li class="' + (item.on ? 'on' : item.past ? 'past' : '') + '"><time>' + time(item.at) + '</time><span>' + escape(item.text) + '</span></li>').join('') + '</ol></section>').join('') + '</div>' +
    (new Date(now).getTimezoneOffset() === offsetAt(event, now) ? '' : '<p class="stat-note">In your time zone</p>') + '</section>' : '';
}
// Minutes behind UTC at the event, to compare with this device's.
function offsetAt(event, now) {
  const date = new Date(now), there = moment(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()), 0, zoneOf(event.location));
  return Math.round((there - Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())) / MIN);
}
// Which day of the event it is, for when there is no agenda to go by.
function dayOf(event, now = new Date()) {
  const first = midnight(event.start), total = Math.round((midnight(event.end || event.start) - first) / DAY) + 1, day = Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - first) / DAY) + 1;
  return total > 1 && total < 8 ? 'Day ' + Math.min(total, Math.max(1, day)) + ' of ' + total : 'Today';
}

// Text for an event that is on. It starts as the day and fills itself in once the agenda is here.
const events = new Map(), known = new Map();
// The same as plain words, from what is already known.
const said = (event) => known.get(event.sku) || dayOf(event);
let soon = 0, again = 0;
function mark(event) {
  events.set(event.sku, event);
  if (!soon) soon = setTimeout(fill, 0);
  return '<span data-agenda="' + escape(event.sku) + '">' + escape(said(event)) + '</span>';
}
async function fill() {
  soon = 0; clearTimeout(again);
  const slots = [...document.querySelectorAll('[data-agenda]')];
  if (!slots.length) return;
  again = setTimeout(fill, 60000);
  for (const sku of new Set(slots.map((slot) => slot.dataset.agenda))) {
    const event = events.get(sku);
    if (!event || isFtc(event.seasonId)) continue;
    const page = await recentApi('event', {sku, information: 1}, 60).catch(() => null), text = page?.sections?.find(({title}) => title === 'Agenda')?.text;
    let state = null;
    try { state = text ? during(event, text) : null; } catch (error) { console.warn(error); }
    if (state) known.set(sku, words(state));
    if (state) for (const slot of document.querySelectorAll('[data-agenda="' + CSS.escape(sku) + '"]')) {
      const said = words(state);
      if (slot.textContent !== said) slot.textContent = said;
      slot.title = state.over ? '' : state.now ? 'On the agenda until ' + time(state.until) + ': ' + state.text : 'On the agenda: ' + state.text;
    }
  }
}
return {read, during, plan, schedule, words, dayOf, daysOf, zoneOf, moment, mark, said};
})();
