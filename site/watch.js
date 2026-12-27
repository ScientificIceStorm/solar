// Watching events: the Watch tab of an event page (its livestreams and recordings, with every match one
// click away) and the row of videos on the Events page. What there is to watch comes from the season's
// streams file (scripts/find-streams.mjs). Some owners only let a video play on YouTube itself; those
// open there at the right second, and Solar says so before anything is clicked.
globalThis.solarWatch = (() => {
  const S = globalThis.solarStats, DAY = 864e5, VIDEO = /^[\w-]{11}$/;
  const clock = (seconds) => { const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds % 60)]; return (parts[0] ? parts[0] + ':' + String(parts[1]).padStart(2, '0') : parts[1]) + ':' + String(parts[2]).padStart(2, '0'); };
  // Videos known not to play here, from the streams file or because the player just said so.
  const outside = new Set(), asked = new Map();
  // ---- While an event is on ----
  // [arrived]: streams that began after the season's file was made, by event. [running]: the second-0
  // moment of a stream playing right now, which its player knows: it says how long the stream has run.
  const arrived = new Map(), running = new Map();
  const during = (event) => Date.parse(event.start) - DAY / 2 < Date.now() && Date.parse(event.end || event.start) + DAY > Date.now();
  // Another program's stream: by game, as many clubs film more than one.
  const others = {ftc: /\b(vex|v5rc|viqrc|vex\s?iq|frc|fll|first lego)\b/i, recf: /\b(ftc|frc|fll|vex\s?iq|viqrc|vex\s?go)\b/i};
  const elsewise = /\b((?:vex\s?)?iq|viqrc|viqc|vex\s?go|vex\s?123|level up|mix (?:&|and) match|ftc|frc|vex\s?u|vurc|push back|high stakes)\b/i;
  const school = (text) => { const ms = /\b(ms|middle school)\b/i.test(text), hs = /\b(hs|high school)\b/i.test(text); return ms === hs ? '' : ms ? 'ms' : 'hs'; };
  // Asks for new streams of an event that is on. True when there is something new.
  async function lookLive(event) {
    if (!during(event)) return false;
    const found = await api('live', {sku: event.sku, seasonId: event.seasonId}, {quick: true}).catch(() => null), list = arrived.get(event.sku) || [];
    let fresh = false;
    for (const video of found?.videos || []) {
      const start = Date.parse(video.start || '') / 1000, end = Date.parse(video.end || '') / 1000 || null;
      // A stream made for today: not another game or school level, and not from before the event.
      if ((isFtc(event.seasonId) ? others.ftc : isRecf(event.seasonId) ? others.recf : elsewise).test(video.title) || school(video.title) && school(event.name) && school(video.title) !== school(event.name)) continue;
      if (Math.max(Date.parse(video.at), (end || start || 0) * 1000) < Math.max(Date.parse(event.start) - (start ? .5 : 10) * DAY, Date.now() - 10 * DAY) || video.start === null) continue;
      const known = list.find((entry) => entry.id === video.id);
      if (known && Boolean(known.clock?.[2]) === Boolean(end) && Boolean(known.clock) === Boolean(start)) continue;
      const entry = {id: video.id, title: video.title, by: video.by, at: video.at, from: 'live', ...(start && {official: true, clock: [Math.round(start - 8), Math.round(start), end && Math.round(end)]}), ...(start && !end && {on: true})};
      if (known) Object.assign(known, {on: false}, entry); else list.push(entry);
      fresh = true;
    }
    if (fresh) arrived.set(event.sku, list);
    return fresh;
  }
  const load = async (season) => {
    const file = await globalThis.solarScouting.seasonFile('streams', season).catch(() => null);
    const videos = new Map(Object.entries(file?.events || {}).map(([sku, list]) => [sku, list.filter((video) => !video.gone)]).filter(([, list]) => list.length));
    for (const [sku, news] of arrived) { const list = videos.get(sku) || [], known = new Set(list.map((video) => video.id)); videos.set(sku, [...list, ...news.filter((video) => !known.has(video.id))]); }
    for (const list of videos.values()) for (const video of list) if (running.has(video.id) && !video.read) Object.assign(video, {clock: [running.get(video.id), running.get(video.id), null], official: true, gap: 0});
    for (const list of videos.values()) for (const video of list) if (video.id && video.plays === false) outside.add(video.id);
    return videos;
  };
  // ---- Where matches are in a video ----
  // A video's clock is the moment its second 0 was, by the official match clock (find-streams.mjs), so
  // a match is at its official start minus that. Overlay readings are exact; these start a little early.
  const EARLY = 10, saved = () => { try { return JSON.parse(localStorage.getItem('solar-line-ups') || '{}') || {}; } catch { return {}; } };
  const began = (match) => Date.parse(match.started || '') / 1000;
  const linedUp = (id) => { const zero = saved()[id]; return Number.isFinite(zero) ? zero : null; };
  // Someone watching said a match starts at [second] of a video: that places every other match in it.
  function lineUp(id, match, second) {
    const all = saved();
    if (match) all[id] = Math.round(began(match) - second); else delete all[id];
    try { localStorage.setItem('solar-line-ups', JSON.stringify(all)); } catch {}
  }
  // Seconds to come earlier because the stream dropped out: YouTube leaves the hole out of the video, so
  // what follows moves up. Where the hole was is not known. A short one is allowed for everywhere, which
  // opens some matches early but none late; after a long one, only places past the video's end move.
  function missing(video, at) {
    const gap = video.gap || 0;
    if (gap < -60) return gap;                       // the video began before the stream was said to
    if (gap <= HOLE) return Math.max(0, gap);
    return video.length && at > video.length - 60 ? gap : 0;
  }
  const HOLE = 150;
  function clockPlace(match, videos, only) {
    const time = began(match);
    if (!Number.isFinite(time)) return null;
    const fits = videos.filter((video) => {
      if (!video.id || only && video.id !== only) return false;
      if (linedUp(video.id) !== null) return time >= linedUp(video.id) - 60;
      const [zero, first, last] = video.clock || [];
      if (!Number.isFinite(zero) || video.divs?.length && match.division?.id && !video.divs.includes(match.division.id)) return false;
      return only || time >= Math.max(zero, first - 1800) && time <= (last ? last + (video.official ? 0 : 1800) : Date.now() / 1000);
    });
    // Lined up by hand counts first; two videos that both could show it say nothing.
    // Lined-up ones aside, one that covers all the others' time shows whatever they show.
    const covers = (video) => video.official && fits.every((other) => other.official && video.clock[1] <= other.clock[1] + 120 && (video.clock[2] || Infinity) >= (other.clock[2] || Infinity) - 120);
    const mine = fits.filter((video) => linedUp(video.id) !== null).sort((a, b) => linedUp(b.id) - linedUp(a.id))[0] || (fits.length === 1 ? fits[0] : fits.find(covers));
    if (!mine) return null;
    const at = time - (linedUp(mine.id) ?? mine.clock[0]) - (linedUp(mine.id) !== null ? 4 : EARLY);
    return {id: mine.id, at: Math.max(0, Math.round(linedUp(mine.id) !== null ? at : at - missing(mine, at)))};
  }
  const embed = ({id, at}) => 'https://www.youtube-nocookie.com/embed/' + id + '?start=' + at + '&autoplay=1';
  // Match id → replay address: [links] from the server with the clock's better time, and the matches it missed.
  function places(links, matches, videos, read = {}) {
    const out = {...links}, known = new Map((videos || []).filter((video) => video.id).map((video) => [video.id, video]));
    for (const match of matches || []) {
      if (read[match.id] && linedUp(read[match.id].video) === null) continue;
      const linked = placeOf(links[match.id] || ''), own = linked && !linked.vimeo ? known.get(linked.id) : null;
      const place = own?.clock || own && linedUp(own.id) !== null ? clockPlace(match, [own], own.id) : linked ? null : clockPlace(match, (videos || []).filter((video) => !video.read || linedUp(video.id) !== null));
      if (place) out[match.id] = embed(place);
    }
    // Short uploads that show one match from its beginning.
    for (const video of videos || []) if (video.match && video.id && !out[video.match] && (matches || []).some((match) => match.id === video.match)) out[video.match] = embed({id: video.id, at: 0});
    return out;
  }
  // How many matches of an event can be jumped to.
  const jumps = (videos) => (videos || []).reduce((sum, video) => sum + Math.max(video.placed || 0, video.matches || 0, video.timed || 0), 0);

  // YouTube's own answer to "may this play on another site?", asked once per video.
  function plays(id) {
    if (outside.has(id)) return Promise.resolve(false);
    if (!asked.has(id)) asked.set(id, fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id), {signal: AbortSignal.timeout(6000)})
      .then((answer) => { if ([401, 403].includes(answer.status)) outside.add(id); return ![401, 403].includes(answer.status); }, () => true));
    return asked.get(id);
  }
  const youtubeUrl = (id, seconds = 0) => 'https://www.youtube.com/watch?' + new URLSearchParams({v: id, ...(seconds > 0 && {t: Math.floor(seconds) + 's'})});
  const openOutside = (id, seconds) => window.open(youtubeUrl(id, seconds), '_blank', 'noopener');
  // {id, at, vimeo} of a match's replay address, or null.
  function placeOf(address) {
    let url;
    try { url = new URL(address); } catch { return null; }
    const id = url.pathname.split('/').pop();
    if (url.hostname === 'player.vimeo.com') return /^\d+$/.test(id) ? {id, vimeo: true, hash: url.searchParams.get('h') || '', at: Number(url.hash.match(/t=(\d+)/)?.[1]) || 0} : null;
    return VIDEO.test(id) ? {id, at: Number(url.searchParams.get('start')) || 0} : null;
  }
  const CHECK = 'YouTube is asking people on this internet connection to sign in first. Press Sign in on the video, or open it on YouTube.';
  const near = (event) => Date.parse(event.end || event.start) - Date.parse(event.start) < 6 * DAY && Date.parse(event.start) - DAY / 2 < Date.now() && Date.parse(event.end || event.start) + DAY > Date.now();
  // What is left of a title after the words every title of the event begins with: "Awards Ceremony".
  function ownPart(title, all) {
    const titles = all.map((video) => String(video.title || '').trim().split(/\s+/)), mine = title.trim().split(/\s+/);
    if (titles.length < 2 || titles.some((words) => words.length < 2)) return '';
    let same = 0;
    while (titles.every((words) => words[same] && words[same] === mine[same])) same++;
    const rest = mine.slice(same).join(' ').replace(/^[\s\-–—|:•]+|[\s\-–—|:•]+$/g, '');
    return same > 1 && rest.length > 2 && rest.length < 34 && /\p{L}{2}/u.test(rest) ? rest : '';
  }
  // What a recording is called in its row of buttons: the part that tells it from the others.
  function nameOf(video, index, all) {
    const name = baseName(video, index, all), before = all.slice(0, index).filter((other, at) => baseName(other, at, all) === name).length;
    return before ? name + ' (' + (before + 1) + ')' : name;
  }
  function baseName(video, index, all) {
    if (video.name) return video.name;
    if (video.twitch) return 'Twitch';
    const title = String(video.title || ''), day = /\bday\s*-?\s*0*(\d)\b/i.exec(title)?.[1], division = /\b(?:division|div\.?)\s*-?\s*([\w']+)|([\w']+)\s+division\b/i.exec(title), meet = /\b(?:meet|session|part|finals?)\s*#?\s*(\d)\b/i.exec(title);
    const words = [day && 'Day ' + day, meet && !day && meet[0].toLowerCase().replace(/\s*#\s*/, ' ').replace(/^\w/, (letter) => letter.toUpperCase()), division && ((division[1] && /^\d+$/.test(division[1])) ? 'Division ' + division[1] : (division[1] || division[2]) && !/^(vex|v5|school|high|middle|the|and)$/i.test(division[1] || division[2]) ? (division[1] || division[2]) + ' division' : '')].filter(Boolean).join(', ');
    const name = words || ownPart(title, all) || (all.length > 1 ? 'Video ' + (index + 1) : 'Full event');
    return name;
  }

  // ---- The Watch tab ----
  function open(holder, state) {
    if (!holder.watch) { holder.watch = build(holder); holder.className = 'watch'; }
    holder.watch.update(state);
  }
  function build(holder) {
    holder.innerHTML = '<div class="watch-main"><div class="watch-screen"></div><div class="watch-picks" role="group" aria-label="Videos"></div><p class="watch-about"></p><div class="line-up" hidden></div></div><aside class="watch-side"><div class="search-field"><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg><input type="search" placeholder="Team or match" aria-label="Find a match by team or name" autocomplete="off"></div><button type="button" class="watch-skip" role="switch" aria-checked="false" hidden><i aria-hidden="true"></i><span>Skip the waiting<small>Plays these matches back to back</small></span></button><div class="watch-list"></div></aside>';
    const [screen, picks, about, side, list, input, lining, skip] = ['.watch-screen', '.watch-picks', '.watch-about', '.watch-side', '.watch-list', 'input', '.line-up', '.watch-skip'].map((name) => holder.querySelector(name));
    let state, now = null, player, timer, playing = '', drawnList = '', drawnPicks = '', turn = 0, skipping = false, started = false, shownRows = [];
    const videos = () => state.all;
    const play = async (id, at = 0) => {
      const video = videos().find((entry) => entry.id === id || entry.vimeo === id || entry.twitch === id) || {id}, mine = ++turn;
      if (now?.key === id && player && at) { player.seek(at); return; }
      now = {key: id, video, at};
      delete about.dataset.note;
      player = undefined;
      draw();
      if (video.twitch) {
        screen.innerHTML = '<iframe title="Event video" allow="autoplay; fullscreen" allowfullscreen src="https://player.twitch.tv/?' + new URLSearchParams({channel: video.twitch, parent: location.hostname, autoplay: 'false'}) + '"></iframe>';
        return;
      }
      if (video.vimeo) {
        screen.innerHTML = '<iframe title="Event video" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen src="https://player.vimeo.com/video/' + encodeURIComponent(video.vimeo) + (video.hash ? '?h=' + encodeURIComponent(video.hash) : '') + '#t=' + at + 's"></iframe>';
        await loadReplayLibrary('vimeo').catch(() => {});
        if (mine !== turn || !window.Vimeo) return;
        const frame = new Vimeo.Player(screen.firstChild);
        player = {seek: (seconds) => { frame.setCurrentTime(seconds); frame.play(); }, time: () => frame.getCurrentTime()};
        return;
      }
      if (outside.has(id)) return elsewhere(id, at);
      screen.innerHTML = '<iframe title="Event video" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; fullscreen; picture-in-picture; encrypted-media" allowfullscreen src="https://www.youtube.com/embed/' + encodeURIComponent(id) + '?' +
        new URLSearchParams({enablejsapi: 1, origin: location.origin, playsinline: 1, rel: 0, ...(at && {start: at, autoplay: 1})}) + '"></iframe>';
      const frame = screen.firstChild;
      plays(id).then((yes) => { if (!yes && mine === turn) elsewhere(id, at); });
      await loadReplayLibrary('youtube').catch(() => {});
      if (mine !== turn || !frame.isConnected || !window.YT?.Player) return;
      frame.solarPlayer = new YT.Player(frame, {events: {
        onReady: ({target}) => { if (mine === turn) player = {seek: (seconds) => { target.seekTo(seconds, true); target.playVideo(); }, time: () => target.getCurrentTime(), length: () => target.getDuration(), live: () => target.getVideoData?.()?.isLive === true}; if (mine === turn) drawLine(); },
        onError: async ({data}) => {
          // The same error number means two things: the owner said no, or YouTube wants this visitor to
          // show they are not a bot. In the second case its sign-in button stays on screen.
          if (mine !== turn) return;
          if (![101, 150].includes(data)) return elsewhere(id, now.at, data);
          const allowed = await plays(id);
          if (mine !== turn) return;
          if (!allowed) return elsewhere(id, now.at, data);
          player = undefined;
          about.dataset.note = CHECK;
          describe();
        },
      }});
    };
    function elsewhere(id, at, code) {
      player = undefined;
      const gone = code === 100;
      screen.innerHTML = '<a class="watch-poster" target="_blank" rel="noopener" href="' + escape(youtubeUrl(id, at)) + '"><img alt="" src="https://i.ytimg.com/vi/' + encodeURIComponent(id) + '/hqdefault.jpg"><span><b>' + (gone ? 'Look on YouTube' : 'Watch on YouTube') + '</b>' + (at ? '<small>from ' + clock(at) + '</small>' : '') + '</span></a>';
      about.dataset.note = gone ? 'This video was taken down.' : code && ![101, 150].includes(code) ? 'This video opens on YouTube.' : 'This video only plays on YouTube.';
      describe();
    }
    function describe() {
      const video = now?.video;
      about.innerHTML = (edge ? '<button type="button" data-now><i></i><span>Live now</span></button>' : '') + (video?.title ? '<b>' + escape(video.title) + '</b>' : '') + (video?.by ? '<span>' + escape(video.by) + '</span>' : '') + (about.dataset.note ? '<span>' + escape(about.dataset.note) + '</span>' : '') +
        (video?.twitch ? '<a href="https://www.twitch.tv/' + escape(video.twitch) + '" target="_blank" rel="noopener">Twitch ↗</a>' : now && !video?.vimeo ? '<a href="' + escape(youtubeUrl(now.key, now.at)) + '" target="_blank" rel="noopener">YouTube ↗</a>' : '') + (state.links || []).map((link) => '<a href="' + escape(link.href) + '" target="_blank" rel="noopener noreferrer">' + escape(link.name) + ' ↗</a>').join('');
    }
    // A video whose matches are missing or off is lined up from one match: watch it start, press the button.
    let lineOpen = false, drawnLine = '';
    function drawLine() {
      const video = now?.video, timed = state.matches.filter((match) => Number.isFinite(began(match))).sort((a, b) => began(a) - began(b)), sure = state.matches.some((match) => state.read?.[match.id]?.video === now?.key), own = linedUp(now?.key), can = Boolean(player?.time) && !video?.twitch && !video?.vimeo && !state.team && !video?.match && timed.length > 1 && !sure, placed = state.matches.some((match) => placeOf(match.replay)?.id === now?.key);
      const html = !can ? '' : !lineOpen ? '<button type="button" data-line="open">' + (own !== null ? 'You lined this up. Do it again' : placed ? 'Matches start too early or late?' : 'Find every match in this video') + '</button>' + (own !== null ? '<button type="button" data-line="undo">Undo</button>' : '') :
        '<p><b>Watch one match begin.</b> Press the button when autonomous starts.</p><div><select aria-label="Match">' + timed.map((match) => '<option value="' + escape(match.id) + '">' + escape(shortMatch(match)) + '</option>').join('') + '</select><button type="button" class="line-go" data-line="now">It starts now</button><button type="button" data-line="close">Cancel</button></div>';
      if (html === drawnLine) return;
      lining.innerHTML = drawnLine = html;
      lining.hidden = !html;
    }
    lining.onclick = async (click) => {
      const act = click.target.closest('[data-line]')?.dataset.line;
      if (!act) return;
      if (act === 'now') {
        const match = state.matches.find((entry) => String(entry.id) === lining.querySelector('select').value), second = await player?.time();
        if (!match || !(second >= 0)) return;
        lineUp(now.key, match, second);
      }
      if (act === 'undo') lineUp(now.key);
      lineOpen = act === 'open';
      if (['now', 'undo'].includes(act)) state.relined?.();
      drawLine();
    };
    // Matches of this division that have a place in a video, in the order they were played.
    const rows = () => state.matches.map((match) => ({match, place: placeOf(match.replay)})).filter(({match}) => match.completed || match.replay);
    function draw() {
      const all = videos().filter((video) => !video.match), html = all.length > (videos().length > all.length ? 0 : 1) && !state.team ? all.map((video, index) => { const key = video.id || video.vimeo || video.twitch; return '<button type="button" data-video="' + escape(key) + '" title="' + escape(video.title || '') + '" aria-pressed="' + (key === now?.key) + '">' + escape(nameOf(video, index, all)) + (outside.has(key) ? ' ↗' : '') + '</button>'; }).join('') : '';
      if (html !== drawnPicks) picks.innerHTML = drawnPicks = html;
      const wanted = input.value.trim().toUpperCase(), found = rows(), own = state.team || globalThis.solarProfile?.team;
      const shown = found.filter(({match}) => !wanted || shortMatch(match).toUpperCase().startsWith(wanted) || String(match.name || '').toUpperCase().includes(wanted) || match.alliances.some((side) => side.teams.some((team) => team.number.toUpperCase().startsWith(wanted))));
      const side = (match, color) => (match.alliances.find((entry) => entry.color === color)?.teams || []).map((team) => '<i' + (team.number === own ? ' class="mine"' : '') + '>' + escape(team.number) + '</i>').join(' ');
      const points = (match, color) => match.alliances.find((entry) => entry.color === color)?.score;
      shownRows = shown.filter(({place}) => place && !outside.has(place.id));
      skip.hidden = shownRows.length < 2;
      let last;
      const heading = (match) => { if (!state.team || match.event?.id === last) return ''; last = match.event?.id; return '<h3>' + escape(shortEvent(match.event?.name || '')) + '</h3>'; };
      const next = shown.map(({match, place}) => heading(match) + '<button type="button" data-match="' + escape(match.id) + '"' + (place ? '' : ' disabled title="Not found in a video yet"') + '><b>' + escape(shortMatch(match)) + '</b><span class="red">' + side(match, 'red') + '</span><strong>' + (match.completed ? shown0(points(match, 'red')) + '–' + shown0(points(match, 'blue')) : '') + '</strong><span class="blue">' + side(match, 'blue') + '</span></button>').join('') ||
        '<p class="status">' + (wanted && found.length ? 'No match like that here.' : state.loading ? 'Finding the matches…' : 'No matches yet.') + '</p>';
      if (next !== drawnList) { const top = list.scrollTop; list.innerHTML = drawnList = next; list.scrollTop = top; playing = ''; }
      holder.classList.toggle('no-matches', !found.length && !state.loading);
      drawLine();
      mark();
      describe();
    }
    const shown0 = (value) => Number.isFinite(value) ? value : '—';
    // A running stream's length is how long it has been on, so now minus that is when it began: that
    // places every match of it, also the one that starts a minute from now.
    let edge = 0, grown = {key: '', from: 0, at: 0};
    function followLive() {
      const id = now?.key, length = player?.length?.() || 0;
      if (!length) { edge = 0; return; }
      if (grown.key !== id) grown = {key: id, from: length, at: Date.now()};
      const growing = Date.now() - grown.at > 5000 && length - grown.from > (Date.now() - grown.at) / 2000, was = edge;
      edge = player.live() || growing ? length : 0;
      if (Boolean(was) !== Boolean(edge)) describe();
      if (!edge || state.read && Object.values(state.read).some((mark) => mark.video === id)) return;
      // A start time YouTube itself gave is kept.
      if (now.video.official && !running.has(id)) return;
      const zero = Math.round(Date.now() / 1000 - length), known = running.get(id);
      if (Number.isFinite(known) && Math.abs(known - zero) < 25) return;
      running.set(id, zero);
      state.relined?.();
    }
    // The match on screen right now is marked in the list.
    async function mark() {
      let at = now?.at || 0;
      try { const time = await player?.time(); if (time > 0) { at = time; started = true; } } catch {}
      if (!holder.isConnected) { clearInterval(timer); return; }
      try { followLive(); } catch {}
      const behind = about.querySelector('[data-now]');
      if (behind) { const late = edge - at > 45; behind.classList.toggle('behind', late); behind.lastChild.textContent = late ? 'Back to live' : 'Live now'; behind.disabled = !late; }
      if (skipping && player && at) { const next = following(at); if (next) { play(next.place.id, next.place.at); return; } }
      const on = rows().filter(({place}) => place && place.id === now?.key && place.at <= at + 1).sort((a, b) => b.place.at - a.place.at)[0], id = on && at - on.place.at < 1200 ? String(on.match.id) : '';
      if (id === playing) return;
      playing = id;
      list.querySelectorAll('[aria-current]').forEach((row) => row.removeAttribute('aria-current'));
      const row = id && [...list.children].find((entry) => entry.dataset?.match === id);
      if (!row) return;
      row.setAttribute('aria-current', 'true');
      if (!list.matches(':hover')) list.scrollTo({top: row.offsetTop - list.offsetTop - list.clientHeight / 3, behavior: calm.matches ? 'instant' : 'smooth'});
    }
    // Back to back: two minutes and a bit after a match began, the next one in the list starts. Null while
    // a match is on, and after the last one.
    const LENGTH = 155;
    function following(at) {
      const index = shownRows.findLastIndex(({place}) => place.id === now?.key && place.at <= at + 2), on = shownRows[index];
      if (on && at < on.place.at + LENGTH) return null;
      const next = on ? shownRows[index + 1] : at ? shownRows.find(({place}) => place.id === now?.key) || shownRows[0] : shownRows[0];
      return next && (next.place.id !== now?.key || next.place.at > at + 3) ? next : null;
    }
    skip.onclick = () => {
      skipping = !skipping;
      skip.setAttribute('aria-checked', String(skipping));
      if (skipping) { const next = started || now?.at ? null : shownRows[0]; if (next) play(next.place.id, next.place.at); else mark(); }
    };
    picks.onclick = (click) => { const button = click.target.closest('[data-video]'); if (button && button.dataset.video !== now?.key) play(button.dataset.video); };
    list.onclick = (click) => {
      const id = click.target.closest('[data-match]')?.dataset.match, place = placeOf(state.matches.find((match) => String(match.id) === id)?.replay);
      if (!place) return;
      if (outside.has(place.id)) { openOutside(place.id, place.at); if (now?.key !== place.id) play(place.id, place.at); else { now.at = place.at; elsewhere(place.id, place.at); mark(); } return; }
      if (!videos().some((video) => (video.id || video.vimeo || video.twitch) === place.id)) state.all.push(place.vimeo ? {vimeo: place.id, hash: place.hash} : {id: place.id});
      if (now?.key === place.id) now.at = place.at;
      play(place.id, place.at);
      if (innerWidth < 900) screen.scrollIntoView({block: 'center', behavior: calm.matches ? 'instant' : 'smooth'});
    };
    about.onclick = (click) => { if (click.target.closest('[data-now]') && edge) player?.seek(edge); };
    input.oninput = draw;
    timer = setInterval(() => { if (!document.hidden) mark(); }, 1000);
    return {update(next) {
      const known = new Map((next.videos || []).map((video) => [video.id || video.vimeo || video.twitch, video]));
      // Videos the matches point to count too, even when the season's file has not caught up.
      for (const match of next.matches) { const place = placeOf(match.replay); if (place && !known.has(place.id)) known.set(place.id, place.vimeo ? {vimeo: place.id, hash: place.hash} : {id: place.id}); }
      for (const id of next.posted || []) if (!known.has(id)) known.set(id, {id});
      state = {...next, all: [...known.values()]};
      if (!state.all.length) {
        screen.innerHTML = '';
        holder.classList.add('nothing');
        picks.innerHTML = '';
        about.innerHTML = state.loading ? '<span>Looking for videos…</span>' : state.team ? '<b>No videos yet</b>' : '<b>No livestream found for this event' + (state.over ? '' : ' yet') + '</b>' + (state.links || []).map((link) => '<a href="' + escape(link.href) + '" target="_blank" rel="noopener noreferrer">' + escape(link.name) + ' ↗</a>').join('') +
          '<a href="https://www.youtube.com/results?search_query=' + encodeURIComponent(state.event.name.replace(/:.*$/, '') + ' vex livestream') + '" target="_blank" rel="noopener">Search YouTube ↗</a>';
        return;
      }
      holder.classList.remove('nothing');
      // A team's newest match with video comes first, also when a newer event answers later. Once somebody
      // has picked a match, or the video has moved, it stays.
      if (state.team) {
        const newest = rows().find(({place}) => place && !outside.has(place.id)) || rows().find(({place}) => place);
        if (newest && (!now || !now.at && now.key !== newest.place.id && !started)) { play(newest.place.id); return; }
      }
      // A stream that just began takes the place of an older video nobody has started.
      const on = state.all.findLast((video) => video.on && !outside.has(video.id));
      if (on && now && now.key !== on.id && !started && !now.at) { play(on.id); return; }
      if (!now) {
        // The day that is on now, otherwise the first video that plays here.
        const here = state.all.filter((video) => !outside.has(video.id)), first = on || !state.team && near(state.event) ? here.at(-1) || state.all.at(-1) : here.find((video) => video.id && state.matches.some((match) => placeOf(match.replay)?.id === video.id)) || here[0] || state.all[0];
        play(first.id || first.vimeo || first.twitch);
      } else draw();
    }};
  }

  const card = (event, mine, season) => {
    const video = mine.find((entry) => entry.id && !outside.has(entry.id)) || mine.find((entry) => entry.id), timed = jumps(mine), away = !video || outside.has(video.id);
    return '<a href="/event/' + encodeURIComponent(event.sku) + '?season=' + encodeURIComponent(season) + '#watch" data-title="' + escape(event.name) + '"><span class="watch-thumb">' + (video ? '<img loading="lazy" alt="" src="https://i.ytimg.com/vi/' + encodeURIComponent(video.id) + '/mqdefault.jpg">' : '') + (near(event) ? '<em>On now</em>' : '') + '</span><b>' + escape(shortEvent(event.name)) + '</b><small>' + escape([dateRange(event).replace(/, \d{4}$/, ''), timed ? timed + ' matches' : mine.length > 1 ? mine.length + ' videos' : '', away && video ? 'on YouTube' : ''].filter(Boolean).join(' · ')) + '</small></a>';
  };
  // ---- Every event with video, at /#watch ----
  const filter = {text: '', kind: '', order: 'new'};
  let shownCards = 40;
  async function all(root, season, events) {
    const videos = await load(season);
    if (!root.isConnected) return;
    const known = events.filter((event) => videos.get(event.sku)?.length && (Date.parse(event.start) < Date.now() || near(event)) && !(videos.get(event.sku).every((video) => !video.id && !video.twitch && !video.vimeo)));
    const matches = known.reduce((sum, event) => sum + jumps(videos.get(event.sku)), 0), clips = known.reduce((sum, event) => sum + videos.get(event.sku).length, 0), {tile} = globalThis.solarScouting, live = known.filter(near), count = (value) => value.toLocaleString();
    root.innerHTML = '<div class="stats stat-tiles">' + tile('Events with video', count(known.length)) + tile('Matches you can jump to', count(matches)) + tile('Videos', count(clips)) + tile('On now', live.length) + '</div>' +
      '<div class="toolbar watch-tools"><div class="search-field"><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg><input type="search" placeholder="Event, city, or state…" aria-label="Find an event with video" autocomplete="off" value="' + escape(filter.text) + '"></div>' +
      '<select data-watch="kind" aria-label="Which events">' + [['', 'All events'], ['jumps', 'With match jumps'], ['here', 'Plays on Solar'], ['big', 'Signature events'], ['hs', 'High school'], ['ms', 'Middle school']].map(([value, name]) => '<option value="' + value + '"' + (filter.kind === value ? ' selected' : '') + '>' + name + '</option>').join('') + '</select>' +
      '<select data-watch="order" aria-label="Order">' + [['new', 'Newest first'], ['old', 'Oldest first'], ['most', 'Most matches']].map(([value, name]) => '<option value="' + value + '"' + (filter.order === value ? ' selected' : '') + '>' + name + '</option>').join('') + '</select><span class="count"></span><a class="watch-status" href="/#watch/wall">Watch several</a><a class="watch-status" href="/streams">What is still being added</a></div><div class="watch-grid watch-cards"></div>';
    const grid = root.querySelector('.watch-grid'), said = root.querySelector('.count');
    const draw = () => {
      const text = filter.text.trim().toLowerCase(), time = (event) => Date.parse(event.start);
      const list = known.filter((event) => {
        const mine = videos.get(event.sku), school = /\b(ms|middle school)\b/i.test(event.name) ? 'ms' : /\b(hs|high school)\b/i.test(event.name) ? 'hs' : '';
        return (!text || [event.name, event.sku, locationText(event.location)].join(' ').toLowerCase().includes(text)) && (!filter.kind || (filter.kind === 'jumps' ? jumps(mine) > 0 : filter.kind === 'here' ? mine.some((video) => !outside.has(video.id)) : filter.kind === 'big' ? /signature/i.test(event.name) : school === filter.kind));
      }).sort((a, b) => near(b) - near(a) || (filter.order === 'most' ? jumps(videos.get(b.sku)) - jumps(videos.get(a.sku)) : filter.order === 'old' ? time(a) - time(b) : time(b) - time(a)));
      said.textContent = count(list.length) + (list.length === 1 ? ' event' : ' events');
      grid.innerHTML = list.slice(0, shownCards).map((event) => card(event, videos.get(event.sku), season)).join('') || '<p class="status">No events with video like that.</p>';
      if (list.length > shownCards) grid.insertAdjacentHTML('beforeend', '<button type="button" class="show-more" data-more>Show more <span>' + shownCards + ' of ' + count(list.length) + '</span></button>');
    };
    root.querySelector('input').oninput = (input) => { filter.text = input.target.value; shownCards = 40; draw(); };
    root.querySelectorAll('[data-watch]').forEach((select) => { select.onchange = () => { filter[select.dataset.watch] = select.value; shownCards = 40; draw(); }; });
    grid.onclick = (click) => { if (click.target.closest('[data-more]')) { shownCards += 40; draw(); } };
    draw();
  }

  // ---- The row on the Events page: what is on now, then the newest recordings ----
  function row(events, videos, season) {
    const known = events.filter((event) => videos.get(event.sku)?.some((video) => video.id)), time = (event) => Date.parse(event.start), latest = (event) => Math.min(Date.now(), Math.max(time(event), Date.parse(event.end) < Date.now() ? Date.parse(event.end) : 0, ...videos.get(event.sku).map((video) => Date.parse(video.at) || 0)));
    const live = known.filter(near).sort((a, b) => time(a) - time(b)), past = known.filter((event) => !near(event) && time(event) < Date.now() && videos.get(event.sku).some((video) => video.id && !outside.has(video.id))).sort((a, b) => latest(b) - latest(a));
    const list = [...live, ...past].slice(0, 14);
    if (list.length < 3) return '';
    return '<section class="watch-row" aria-label="Events to watch"><div class="section-heading"><h2>Watch</h2><a class="watch-more" href="/#watch">Watch more <span>' + known.filter((event) => time(event) < Date.now()).length + ' events</span></a></div><div class="watch-cards">' + list.map((event) => card(event, videos.get(event.sku), season)).join('') + '</div></section>';
  }
  return {CHECK, HOLE, during, lookLive, running,  missing, linedUp, lineUp, places, jumps, all, load, open, row, plays, placeOf, openOutside, outside, nameOf, youtubeUrl};
})();
