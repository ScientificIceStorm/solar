// Statistical plots, drawn as SVG at the width they have on the page so that lines and labels stay
// sharp and every mark sits exactly on its axes. `draw` is pure; the tests call it directly.
(() => {
const S = globalThis.solarStats;
const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const plain = (value) => (Math.round(value * 10) / 10).toLocaleString('en-US');

// Round tick steps of 1, 2, 2.5 or 5 times a power of ten, about [count] of them.
function ticks(min, max, count) {
  const rough = (max - min) / Math.max(1, count), unit = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((size) => size * unit).find((size) => size >= rough * .999);
  const list = [];
  for (let at = Math.ceil(min / step - 1e-9) * step; at <= max + step * 1e-6; at += step) list.push(Math.round(at * 1e6) / 1e6 || 0);
  return {step, list};
}
// The end of an axis: the first tick at or beyond the largest value.
function axisEnd(value, count = 4) {
  if (!(value > 0)) return 1;
  const {step} = ticks(0, value, count);
  return Math.ceil(value / step - 1e-9) * step;
}

// The range a true share plausibly lies in after [won] of [all] (Wilson, 95%).
function interval(won, all) {
  if (!all) return [0, 1];
  const z = 1.96, share = won / all, scale = 1 + z * z / all;
  const middle = (share + z * z / (2 * all)) / scale;
  const reach = z * Math.sqrt(share * (1 - share) / all + z * z / (4 * all * all)) / scale;
  return [Math.max(0, middle - reach), Math.min(1, middle + reach)];
}

// spec: {label, height, x: {min, max, title, ticks: [[at, label]], format}, y: {min, max, title, format}, layers}
function draw(spec, width) {
  const {x: across, y: up, layers} = spec, height = spec.height || 250;
  // Each number sits on its own gridline at the left edge; the top one carries the unit.
  const yTicks = up.ticks || ticks(up.min, up.max, height > 180 ? 5 : 3).list.map((at) => [at, (up.format || plain)(at)]);
  const left = 10 + 6.8 * Math.max(...yTicks.map(([, text]) => String(text).length));
  const marked = layers.some((layer) => layer.type === 'rule' && layer.x !== undefined && layer.label);
  const right = 4, top = marked || spec.zones ? 36 : 22, bottom = across.title ? 44 : 26;
  const wide = Math.max(60, width - left - right), tall = height - top - bottom;
  const X = (value) => left + wide * (value - across.min) / (across.max - across.min || 1);
  const Y = (value) => top + tall * (1 - (value - up.min) / (up.max - up.min || 1));
  const f = (value) => value.toFixed(1);
  const xTicks = across.ticks || ticks(across.min, across.max, Math.max(2, Math.floor(wide / 70))).list.map((at) => [at, (across.format || plain)(at)]);
  const out = [];
  yTicks.forEach(([at, text], index) => {
    if (Y(at) < top + tall - 1) out.push('<line class="grid" x1="0" x2="' + f(left + wide) + '" y1="' + f(Y(at)) + '" y2="' + f(Y(at)) + '"/>');
    out.push('<text class="tick" x="0" y="' + f(Y(at) - 5) + '">' + escape(text) + (index === yTicks.length - 1 && up.unit ? ' ' + escape(up.unit) : '') + '</text>');
  });
  for (const zone of spec.zones || []) {
    if (zone.shade) out.push('<rect class="zone" x="' + f(X(zone.from)) + '" y="' + f(top) + '" width="' + f(X(zone.to) - X(zone.from)) + '" height="' + f(tall) + '"/>');
    if (zone.line) out.push('<line class="divide" x1="' + f(X(zone.from)) + '" x2="' + f(X(zone.from)) + '" y1="' + f(top - 28) + '" y2="' + f(top + tall) + '"/>');
    const room = X(zone.to) - X(zone.from) - 8, name = String(zone.label || '');
    const fits = Math.floor(room / 6.4);
    if (fits >= 4 || name.length <= fits) out.push('<text class="tick" x="' + f(X(zone.from) + (zone.line ? 7 : 0)) + '" y="' + f(top - 22) + '">' +
      escape(name.length > fits ? name.slice(0, fits - 1).trimEnd() + '…' : name) + '</text>');
  }
  const hits = [];
  for (const layer of layers) {
    const tone = layer.tone || 'main';
    if (layer.type === 'bars') {
      for (const bar of layer.data) {
        if (!bar.to && !bar.tip) continue;
        const from = X(bar.x0) + .5, size = Math.max(.6, X(bar.x1) - X(bar.x0) - 1), base = Y(bar.from || 0), y = Y(bar.to);
        if (base > y) out.push('<rect class="' + (bar.tone || tone) + '" x="' + f(from) + '" y="' + f(y) + '" width="' + f(size) + '" height="' + f(base - y) + '"/>');
        if (bar.tip) hits.push('<rect class="hit" x="' + f(X(bar.x0)) + '" y="' + f(top) + '" width="' + f(X(bar.x1) - X(bar.x0)) + '" height="' + f(tall) + '" data-tip="' + escape(bar.tip) + '"/>');
      }
    } else if (layer.type === 'band') {
      const edge = [...layer.points.map(([x, , high]) => f(X(x)) + ' ' + f(Y(high))), ...[...layer.points].reverse().map(([x, low]) => f(X(x)) + ' ' + f(Y(low)))];
      out.push('<path class="band" d="M' + edge.join('L') + 'Z"/>');
    } else if (layer.type === 'line') {
      out.push('<path class="stroke ' + tone + '" d="M' + layer.points.map(([x, y]) => f(X(x)) + ' ' + f(Y(y))).join('L') + '"/>');
    } else if (layer.type === 'stems') {
      for (const stem of layer.data) out.push('<line class="stem ' + (stem.tone || tone) + '" x1="' + f(X(stem.x)) + '" x2="' + f(X(stem.x)) + '" y1="' + f(Y(stem.low)) + '" y2="' + f(Y(stem.high)) + '"/>');
    } else if (layer.type === 'errors') {
      for (const bar of layer.data) out.push('<path class="error" d="M' + f(X(bar.x)) + ' ' + f(Y(bar.low)) + 'V' + f(Y(bar.high)) +
        'M' + f(X(bar.x) - 3) + ' ' + f(Y(bar.low)) + 'h6M' + f(X(bar.x) - 3) + ' ' + f(Y(bar.high)) + 'h6"/>');
    } else if (layer.type === 'dots') {
      for (const dot of layer.data) {
        out.push('<circle class="' + (dot.hollow ? 'hollow ' : '') + (dot.tone || tone) + '" cx="' + f(X(dot.x)) + '" cy="' + f(Y(dot.y)) + '" r="' + (layer.size || 3) + '"/>');
        if (dot.tip) hits.push('<circle class="hit" cx="' + f(X(dot.x)) + '" cy="' + f(Y(dot.y)) + '" r="' + Math.max(7, (layer.size || 3) + 3) + '" data-tip="' + escape(dot.tip) + '"/>');
      }
    } else if (layer.type === 'boxes') {
      // Whiskers 10–90%, box 25–75%, line at the median.
      const size = Math.max(3, Math.min(22, wide / layer.data.length * .55));
      for (const box of layer.data) {
        const x = X(box.x), [low, first, middle, third, high] = box.at.map(Y);
        out.push('<path class="error" d="M' + f(x) + ' ' + f(low) + 'V' + f(first) + 'M' + f(x) + ' ' + f(third) + 'V' + f(high) + 'M' + f(x - 3) + ' ' + f(low) + 'h6M' + f(x - 3) + ' ' + f(high) + 'h6"/>' +
          '<rect class="box" x="' + f(x - size / 2) + '" y="' + f(third) + '" width="' + f(size) + '" height="' + f(Math.max(1, first - third)) + '"/>' +
          '<line class="median" x1="' + f(x - size / 2) + '" x2="' + f(x + size / 2) + '" y1="' + f(middle) + '" y2="' + f(middle) + '"/>');
        if (box.tip) hits.push('<rect class="hit" x="' + f(x - wide / layer.data.length / 2) + '" y="' + f(top) + '" width="' + f(wide / layer.data.length) + '" height="' + f(tall) + '" data-tip="' + escape(box.tip) + '"/>');
      }
    }
  }
  // Marked values. Two that sit close together get their labels on opposite sides.
  const marks = layers.filter((layer) => layer.type === 'rule');
  const upright = marks.filter((mark) => mark.x !== undefined).sort((a, b) => a.x - b.x);
  upright.forEach((mark, index) => {
    const x = X(mark.x), length = 6.3 * String(mark.label || '').length;
    const flip = upright.length > 1 ? index === 0 && x - length > left : x + length > left + wide;
    out.push('<line class="rule ' + (mark.tone || '') + '" x1="' + f(x) + '" x2="' + f(x) + '" y1="' + f(top - 14) + '" y2="' + f(top + tall) + '"/>' + (mark.label ? '<text class="mark ' + (mark.tone || '') + '" x="' +
      f(x + (flip ? -5 : 5)) + '" y="' + f(top - 10 - (!flip && index > 0 && x - X(upright[index - 1].x) < length && !(index === 1 && X(upright[0].x) - length > left) ? 13 : 0)) + '" text-anchor="' + (flip ? 'end' : 'start') + '">' + escape(mark.label) + '</text>' : ''));
  });
  for (const mark of marks.filter((entry) => entry.y !== undefined)) {
    out.push('<line class="rule ' + (mark.tone || '') + '" x1="' + f(left) + '" x2="' + f(left + wide) + '" y1="' + f(Y(mark.y)) + '" y2="' + f(Y(mark.y)) + '"/>' +
      (mark.label ? '<text class="mark halo ' + (mark.tone || '') + '" x="' + f(left + wide) + '" y="' + f(Y(mark.y) - 5) + '" text-anchor="end">' + escape(mark.label) + '</text>' : ''));
  }
  out.push('<line class="axis" x1="0" x2="' + f(left + wide) + '" y1="' + f(top + tall) + '" y2="' + f(top + tall) + '"/>');
  let last = -Infinity;
  for (const [at, text] of xTicks) {
    const x = X(at), half = 3.3 * String(text).length;
    if (x < left - 1 || x > left + wide + 1) continue;
    out.push('<line class="axis" x1="' + f(x) + '" x2="' + f(x) + '" y1="' + f(top + tall) + '" y2="' + f(top + tall + 5) + '"/>');
    if (x - half < last + 6) continue;
    const anchor = x + half > width ? 'end' : 'middle';
    out.push('<text class="tick" x="' + f(anchor === 'end' ? width - 1 : x) + '" y="' + f(top + tall + 18) + '" text-anchor="' + anchor + '">' + escape(text) + '</text>');
    last = x + half;
  }
  if (across.title) out.push('<text class="title" x="' + f(left) + '" y="' + f(height - 5) + '">' + escape(across.title) + '</text>');
  return '<svg width="' + Math.round(width) + '" height="' + height + '" viewBox="0 0 ' + Math.round(width) + ' ' + height + '" role="img" aria-label="' + escape(spec.label) + '">' +
    out.join('') + hits.join('') + '</svg>';
}

// ---- On the page ----
const specs = new Map();
let made = 0;
function figure(spec) {
  const id = 'plot-' + (++made);
  specs.set(id, spec);
  if (specs.size > 120 && globalThis.document) for (const key of specs.keys()) if (specs.size > 60 && !document.querySelector('[data-plot="' + key + '"]') && key !== id) specs.delete(key);
  return '<figure class="plot" data-plot="' + id + '">' + (spec.key?.length ? '<div class="plot-key">' + spec.key.map(([kind, text]) =>
    '<span><i class="' + kind + '" aria-hidden="true"></i>' + escape(text) + '</span>').join('') + '</div>' : '') +
    '<div class="plot-canvas" style="height:' + (spec.height || 250) + 'px"></div>' + (spec.note ? '<figcaption>' + escape(spec.note) + '</figcaption>' : '') + '</figure>';
}
if (globalThis.document && globalThis.ResizeObserver) {
  const sizes = new ResizeObserver((entries) => {
    for (const {target, contentRect} of entries) {
      const spec = specs.get(target.parentElement?.dataset.plot), width = Math.floor(contentRect.width);
      if (!spec || width < 40 || target.dataset.width === String(width)) continue;
      target.dataset.width = width;
      target.innerHTML = draw(spec, width);
    }
  });
  const watch = (root) => root.querySelectorAll?.('.plot-canvas:not([data-watched])').forEach((canvas) => { canvas.dataset.watched = ''; sizes.observe(canvas); });
  new MutationObserver((changes) => {
    for (const change of changes) {
      change.addedNodes.forEach(watch);
      change.removedNodes.forEach((node) => node.querySelectorAll?.('.plot-canvas[data-watched]').forEach((canvas) => sizes.unobserve(canvas)));
    }
  }).observe(document.documentElement, {childList: true, subtree: true});
}

// ---- The plots Solar uses ----
// [winning] and [losing] are counts per [step] points; [mean], [median] and [deviation] describe all scores.
function scoreDistribution(winning, losing, step, {mean, median, deviation, height, everyone = 'alliance scores'} = {}) {
  const size = Math.max(winning.length, losing.length), total = S.sum(winning) + S.sum(losing);
  const at = (index) => [winning[index] || 0, losing[index] || 0];
  const bins = Array.from({length: size}, (_, index) => index);
  const top = axisEnd(Math.max(...bins.map((index) => S.sum(at(index)))), 5);
  const tipFor = (index) => {
    const [won, lost] = at(index), all = won + lost;
    return index * step + '–' + ((index + 1) * step - 1) + ' points\n' + all.toLocaleString('en-US') + ' of ' + total.toLocaleString('en-US') + ' alliances (' + (100 * all / total).toFixed(1) + '%)' +
      (all ? '\n' + won.toLocaleString('en-US') + ' won, ' + lost.toLocaleString('en-US') + ' lost' : '');
  };
  return figure({height, label: 'Distribution of alliance scores, split into winners and losers',
    x: {min: 0, max: size * step, title: 'Alliance score'}, y: {min: 0, max: top, unit: 'alliances'},
    key: [['fill main', 'Won'], ['fill quiet', 'Lost']],
    layers: [
      {type: 'bars', data: bins.map((index) => ({x0: index * step, x1: (index + 1) * step, from: 0, to: at(index)[0], tone: 'main'}))},
      {type: 'bars', data: bins.map((index) => ({x0: index * step, x1: (index + 1) * step, from: at(index)[0], to: S.sum(at(index)), tone: 'quiet', tip: tipFor(index)}))},
      ...(Number.isFinite(median) ? [{type: 'rule', x: median, label: 'Middle ' + plain(median)}] : []),
    ],
    note: [total.toLocaleString('en-US') + ' ' + everyone + ', ' + step + ' points per bar', Number.isFinite(mean) ? 'average ' + plain(mean) : '',
      Number.isFinite(deviation) ? 'usual distance from average ' + plain(deviation) : ''].filter(Boolean).join(' · ')});
}

// How often an alliance with a given score won, with the range the true rate plausibly lies in.
function winCurve(winning, losing, step, {width = 10, least = 5, height} = {}) {
  const group = Math.max(1, Math.round(width / step)), size = Math.ceil(Math.max(winning.length, losing.length) / group);
  const points = [];
  for (let index = 0; index < size; index++) {
    const won = S.sum(winning.slice(index * group, (index + 1) * group)), all = won + S.sum(losing.slice(index * group, (index + 1) * group));
    if (all < least) continue;
    const [low, high] = interval(won, all), from = index * group * step;
    points.push({x: from + group * step / 2, y: won / all, low, high, tip: from + '–' + (from + group * step - 1) + ' points\nWon ' + won.toLocaleString('en-US') + ' of ' + all.toLocaleString('en-US') +
      ' (' + Math.round(100 * won / all) + '%)\n95% range ' + Math.round(100 * low) + '–' + Math.round(100 * high) + '%'});
  }
  if (points.length < 3) return '';
  // Where the line first crosses 50% for good.
  let even = null;
  for (let index = points.length - 1; index > 0; index--) {
    const [a, b] = [points[index - 1], points[index]];
    if (b.y < .5) break;
    if (a.y < .5) { even = a.x + (b.x - a.x) * (.5 - a.y) / (b.y - a.y); break; }
  }
  return figure({height, label: 'Share of matches won at each alliance score', x: {min: 0, max: Math.max(...points.map((point) => point.x)) + group * step / 2, title: 'Alliance score'},
    y: {min: 0, max: 1, ticks: [0, .25, .5, .75, 1].map((at) => [at, 100 * at + '%'])},
    layers: [{type: 'band', points: points.map((point) => [point.x, point.low, point.high])}, {type: 'rule', y: .5, tone: 'faint'}, ...(even ? [{type: 'rule', x: even, label: 'Even odds at ' + Math.round(even)}] : []),
      {type: 'line', points: points.map((point) => [point.x, point.y])}, {type: 'dots', size: 2.6, data: points}],
    note: 'Shaded: 95% confidence range. Groups with fewer than ' + least + ' scores are left out.'});
}

// Every alliance score in the order it was played, with a running average of qualifications.
function scoreTimeline(games, name) {
  const quals = games.filter((game) => game.match.round === 'qualification').length;
  const reach = Math.max(4, Math.round(quals / 14));
  const running = games.slice(0, quals).map((_, index) => {
    const near = games.slice(Math.max(0, index - reach), Math.min(quals, index + reach + 1));
    return [index + 1, S.mean(near.flatMap((game) => [game.red.score, game.blue.score]))];
  });
  const dots = games.flatMap((game, index) => [game.red, game.blue].map((own) => {
    const other = own === game.red ? game.blue : game.red;
    return {x: index + 1, y: own.score, hollow: game.winner !== own, tone: game.winner === own ? 'main' : 'quiet',
      tip: name(game.match) + ' · ' + (own === game.red ? 'red' : 'blue') + '\n' + own.teams.map((team) => team.number).join(', ') + '\n' + own.score + '–' + other.score + (game.winner === own ? ' won' : game.winner ? ' lost' : ' tied')};
  }));
  // Losing marks go underneath, so a winner is never hidden.
  dots.sort((a, b) => (a.tone === 'main') - (b.tone === 'main'));
  return figure({height: 290, label: 'Every alliance score in match order', x: {min: 0, max: games.length + 1, title: 'Matches in the order played'},
    y: {min: 0, max: axisEnd(Math.max(...games.map((game) => game.high)), 5), unit: 'points'},
    key: [['dot main', 'Won'], ['dot hollow quiet', 'Lost'], ...(quals >= 12 ? [['stroke sun', 'Average of the ' + (2 * reach + 1) + ' matches around it']] : [])],
    zones: quals && quals < games.length ? [{from: .5, to: quals + .5, label: 'Qualifications'}, {from: quals + .5, to: games.length + 1, label: 'Playoffs', line: true}] : undefined,
    layers: [{type: 'dots', size: games.length > 140 ? 2.4 : 3, data: dots}, ...(quals >= 12 ? [{type: 'line', tone: 'sun', points: running}] : [])],
    note: games.length + ' matches, ' + 2 * games.length + ' alliance scores'});
}

// One team's season: its alliance's score, joined to the opponents' score in the same match.
function teamTimeline(games, name, eventName) {
  const zones = [];
  games.forEach((game, index) => {
    if (!index || game.match.event?.id !== games[index - 1].match.event?.id) zones.push({from: index + .5, to: index + 1.5, label: eventName(game.match), line: index > 0});
    else zones.at(-1).to = index + 1.5;
  });
  const average = S.mean(games.map((game) => game.own.score));
  return figure({height: 300, label: 'This team’s alliance score and its opponents’ score in every match', x: {min: .5, max: games.length + .5, title: 'Matches in the order played'},
    y: {min: 0, max: axisEnd(Math.max(...games.map((game) => game.high)), 5), unit: 'points'}, zones,
    key: [['dot main', 'Won'], ['dot quiet', 'Lost or tied'], ['dash', 'Opponents'], ['dashed-key', 'Average ' + plain(average)]],
    layers: [
      {type: 'stems', data: games.map((game, index) => ({x: index + 1, low: Math.min(game.own.score, game.other.score), high: Math.max(game.own.score, game.other.score), tone: game.result === 'W' ? 'main' : 'quiet'}))},
      {type: 'dots', size: 2, data: games.map((game, index) => ({x: index + 1, y: game.other.score, hollow: true, tone: 'faint'}))},
      {type: 'dots', size: games.length > 70 ? 3 : 3.8, data: games.map((game, index) => ({x: index + 1, y: game.own.score, tone: game.result === 'W' ? 'main' : 'quiet',
        tip: ({W: 'Won ', L: 'Lost ', T: 'Tied '})[game.result] + game.own.score + '–' + game.other.score + ' · ' + name(game.match) + '\nwith ' + (game.partners.join(', ') || 'no partner') + '\nagainst ' + game.rivals.join(', ') +
          (game.chance === null ? '' : '\nPredicted chance ' + Math.round(100 * game.chance) + '%')}))},
      {type: 'rule', y: average, tone: 'dash'},
    ],
    note: games.length + ' matches. Each line runs from the opponents’ score to this team’s.'});
}

// Skill estimate after each event, spaced by date, with the 95% range around it.
function ratingTimeline(entries, monthDay, eventName) {
  const points = entries.map((entry) => ({...entry, at: Date.parse(entry.date)})).filter((entry) => Number.isFinite(entry.at));
  const first = points[0].at, last = points.at(-1).at, pad = Math.max(864e5, (last - first) * .03);
  const low = Math.min(...points.map((entry) => entry.mean - 2 * entry.uncertainty), ...points.map((entry) => entry.rating)), high = Math.max(...points.map((entry) => entry.mean + 2 * entry.uncertainty));
  const {step} = ticks(low, high, 5);
  return figure({height: 300, label: 'Skill estimate after each event with its 95% range', x: {min: first - pad, max: last + pad, ticks: points.map((entry) => [entry.at, monthDay(entry.date)])},
    y: {min: Math.floor(low / step) * step, max: Math.ceil(high / step) * step, unit: 'skill'},
    key: [['stroke sun', 'Best estimate'], ['fill band', '95% range'], ['stroke', 'OpenSkill, the cautious figure']],
    layers: [
      {type: 'band', points: points.map((entry) => [entry.at, entry.mean - 1.96 * entry.uncertainty, entry.mean + 1.96 * entry.uncertainty])},
      {type: 'line', points: points.map((entry) => [entry.at, entry.rating])}, {type: 'dots', size: 2.2, data: points.map((entry) => ({x: entry.at, y: entry.rating}))},
      {type: 'line', tone: 'sun', points: points.map((entry) => [entry.at, entry.mean])},
      {type: 'dots', size: 3.6, tone: 'sun', data: points.map((entry) => ({x: entry.at, y: entry.mean, tip: eventName(entry) + '\nEstimate ' + plain(entry.mean) + ' ± ' + plain(1.96 * entry.uncertainty) + '\nOpenSkill ' + plain(entry.rating) +
        (entry.rank ? ', #' + entry.rank.toLocaleString('en-US') + ' of ' + entry.rated.toLocaleString('en-US') : '') + '\n' + entry.wins + '–' + entry.losses + (entry.draws ? '–' + entry.draws : '') + ' so far'}))},
    ],
    note: 'The range narrows as a team plays more. OpenSkill is the estimate minus three times its uncertainty.'});
}

// Points one to four teams add after each of their events: [{number, steps, tone}], with an average
// team as the dashed line.
function addedTimeline(lines, monthDay, eventName) {
  const all = lines.flatMap((line) => line.steps), first = Math.min(...all.map((step) => step.at)), last = Math.max(...all.map((step) => step.at)), pad = Math.max(864e5, (last - first) * .03);
  const single = lines.length === 1, months = [];
  for (const date = new Date(first - pad); date <= last + pad; date.setUTCDate(date.getUTCDate() + 1)) if (date.getUTCDate() === 1) months.push([date.getTime(), date.toLocaleDateString('en-US', {month: 'short', timeZone: 'UTC'})]);
  const averages = [...new Map(all.map((step) => [step.at, step.average]))].sort((a, b) => a[0] - b[0]);
  const place = (step) => { const gap = step.adds - step.average; return Math.abs(gap) < .05 ? 'Same as an average team' : plain(Math.abs(gap)) + (gap > 0 ? ' more' : ' less') + ' than an average team'; };
  return figure({height: 300, label: 'Points ' + lines.map((line) => line.number).join(', ') + ' added after each event, next to an average team',
    x: {min: first - pad, max: last + pad, ...(months.length > 1 ? {ticks: months} : {format: (at) => monthDay(at)})}, y: {min: 0, max: axisEnd(Math.max(...all.map((step) => Math.max(step.adds, step.average))), 5), unit: 'points'},
    key: [...lines.map((line) => ['stroke ' + (line.tone === 'main' ? '' : line.tone === 'dotted' ? 'dotted-key' : line.tone), line.number]), ['average-key', 'Average team']],
    layers: [{type: 'line', tone: 'average', points: averages}, ...lines.flatMap((line) => [{type: 'line', tone: line.tone, points: line.steps.map((step) => [step.at, step.adds])},
      {type: 'dots', size: single ? 3.6 : 3.2, tone: line.tone === 'dotted' ? 'quiet' : line.tone, data: line.steps.map((step) => ({x: step.at, y: step.adds, tip: (single ? '' : line.number + ' ') + (step.now ? single ? 'Now' : 'now' : (single ? '' : 'after ') + (eventName(step.id) || 'an event') + ', ' + monthDay(step.at)) + '\nAdds ' + plain(step.adds) + ' points\n' + place(step)}))}])]});
}

// Box plots: [{label, tip, at: [10%, 25%, 50%, 75%, 90%]}], evenly spaced in the order given.
function boxes(rows, {label, title, note, every = 1}) {
  return figure({height: 280, label, x: {min: -.5, max: rows.length - .5, ticks: rows.map((row, index) => [index, index % every ? '' : row.label]).filter(([, text]) => text), title},
    y: {min: 0, max: axisEnd(Math.max(...rows.map((row) => row.at[4])), 5), unit: 'points'},
    layers: [{type: 'boxes', data: rows.map((row, index) => ({x: index, at: row.at, tip: row.tip}))}], note});
}

// Where one value falls among everyone's: a small histogram with the value marked on it.
function strip(value, values, {low = false} = {}) {
  const from = S.quantile(values, .005), to = S.quantile(values, .995);
  if (!(to > from)) return '';
  const count = 44, bins = Array(count).fill(0), place = (item) => Math.max(0, Math.min(count - 1, Math.floor(count * (item - from) / (to - from))));
  for (const item of values) bins[place(item)]++;
  const top = Math.max(...bins), at = Math.max(0, Math.min(100, 100 * (value - from) / (to - from))), middle = 100 * (S.median(values) - from) / (to - from);
  const X = (share) => low ? 100 - share : share;
  return '<svg class="strip" viewBox="0 0 100 26" preserveAspectRatio="none" aria-hidden="true">' + bins.map((amount, index) => amount ? '<rect x="' + (low ? 100 - 100 * (index + 1) / count : 100 * index / count).toFixed(2) +
    '" y="' + (26 - 24 * amount / top).toFixed(2) + '" width="' + (100 / count - .25).toFixed(2) + '" height="' + (24 * amount / top).toFixed(2) + '"/>' : '').join('') +
    '<line class="middle" x1="' + X(middle).toFixed(2) + '" x2="' + X(middle).toFixed(2) + '" y1="0" y2="26"/><line class="own" x1="' + X(at).toFixed(2) + '" x2="' + X(at).toFixed(2) + '" y1="0" y2="26"/></svg>';
}

Object.assign(S, {plots: {draw, figure, ticks, axisEnd, interval, plain, scoreDistribution, winCurve, scoreTimeline, teamTimeline, ratingTimeline, addedTimeline, boxes, strip}});
})();
