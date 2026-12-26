// Watching events: the Watch tab of an event page (its livestreams and recordings, with every match one
// click away) and the row of videos on the Events page. What there is to watch comes from the season's
// streams file (scripts/find-streams.mjs). Some owners only let a video play on YouTube itself; those
// open there at the right second, and Solar says so before anything is clicked.
globalThis.solarWatch = (() => {
  const S = globalThis.solarStats, DAY = 864e5, VIDEO = /^[\w-]{11}$/;
  const clock = (seconds) => { const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds % 60)]; return (parts[0] ? parts[0] + ':' + String(parts[1]).padStart(2, '0') : parts[1]) + ':' + String(parts[2]).padStart(2, '0'); };
  // Videos known not to play here, from the streams file or because the player just said so.
  const outside = new Set(), asked = new Map();
  const load = async (season) => {
    const file = await globalThis.solarScouting.seasonFile('streams', season).catch(() => null);
    const videos = new Map(Object.entries(file?.events || {}).map(([sku, list]) => [sku, list.filter((video) => !video.gone)]).filter(([, list]) => list.length));
    for (const list of videos.values()) for (const video of list) if (video.id && video.plays === false) outside.add(video.id);
    return videos;
  };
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
  // What a recording is called in its row of buttons: the part that tells it from the others.
  function nameOf(video, index, all) {
    if (video.name) return video.name;
    if (video.twitch) return 'Twitch';
    const title = String(video.title || ''), day = /\bday\s*-?\s*0*(\d)\b/i.exec(title)?.[1], division = /\b(?:division|div\.?)\s*-?\s*([\w']+)|([\w']+)\s+division\b/i.exec(title), meet = /\b(?:meet|session|part|finals?)\s*#?\s*(\d)\b/i.exec(title);
    const words = [day && 'Day ' + day, meet && !day && meet[0].replace(/^\w/, (letter) => letter.toUpperCase()), division && ((division[1] && /^\d+$/.test(division[1])) ? 'Division ' + division[1] : (division[1] || division[2]) && !/^(vex|v5|school|high|middle|the|and)$/i.test(division[1] || division[2]) ? (division[1] || division[2]) + ' division' : '')].filter(Boolean).join(', ');
    const name = words || (all.length > 1 ? 'Video ' + (index + 1) : 'Full event');
    return name;
  }

  // ---- The Watch tab ----
  function open(holder, state) {
    if (!holder.watch) { holder.watch = build(holder); holder.className = 'watch'; }
    holder.watch.update(state);
  }
  function build(holder) {
    holder.innerHTML = '<div class="watch-main"><div class="watch-screen"></div><div class="watch-picks" role="group" aria-label="Videos"></div><p class="watch-about"></p></div><aside class="watch-side"><div class="search-field"><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg><input type="search" placeholder="Team or match" aria-label="Find a match by team or name" autocomplete="off"></div><div class="watch-list"></div></aside>';
    const [screen, picks, about, side, list, input] = ['.watch-screen', '.watch-picks', '.watch-about', '.watch-side', '.watch-list', 'input'].map((name) => holder.querySelector(name));
    let state, now = null, player, timer, playing = '', drawnList = '', drawnPicks = '', turn = 0;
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
        onReady: ({target}) => { if (mine === turn) player = {seek: (seconds) => { target.seekTo(seconds, true); target.playVideo(); }, time: () => target.getCurrentTime()}; },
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
      about.dataset.note = gone ? 'This video was taken down.' : code && ![101, 150].includes(code) ? 'This video did not play here, so it opens on YouTube.' : 'The owner of this video only lets it play on YouTube. Every match on the right opens there at the right second.';
      describe();
    }
    function describe() {
      const video = now?.video;
      about.innerHTML = (video?.title ? '<b>' + escape(video.title) + '</b>' : '') + (video?.by ? '<span>' + escape(video.by) + '</span>' : '') + (about.dataset.note ? '<span>' + escape(about.dataset.note) + '</span>' : '') +
        (video?.twitch ? '<a href="https://www.twitch.tv/' + escape(video.twitch) + '" target="_blank" rel="noopener">Twitch ↗</a>' : now && !video?.vimeo ? '<a href="' + escape(youtubeUrl(now.key, now.at)) + '" target="_blank" rel="noopener">YouTube ↗</a>' : '') + (state.links || []).map((link) => '<a href="' + escape(link.href) + '" target="_blank" rel="noopener noreferrer">' + escape(link.name) + ' ↗</a>').join('');
    }
    // Matches of this division that have a place in a video, in the order they were played.
    const rows = () => state.matches.map((match) => ({match, place: placeOf(match.replay)})).filter(({match}) => match.completed || match.replay);
    function draw() {
      const all = videos(), html = all.length > 1 ? all.map((video, index) => { const key = video.id || video.vimeo || video.twitch; return '<button type="button" data-video="' + escape(key) + '" title="' + escape(video.title || '') + '" aria-pressed="' + (key === now?.key) + '">' + escape(nameOf(video, index, all)) + (outside.has(key) ? ' ↗' : '') + '</button>'; }).join('') : '';
      if (html !== drawnPicks) picks.innerHTML = drawnPicks = html;
      const wanted = input.value.trim().toUpperCase(), found = rows(), own = globalThis.solarProfile?.team;
      const shown = found.filter(({match}) => !wanted || shortMatch(match).toUpperCase().startsWith(wanted) || String(match.name || '').toUpperCase().includes(wanted) || match.alliances.some((side) => side.teams.some((team) => team.number.toUpperCase().startsWith(wanted))));
      const side = (match, color) => (match.alliances.find((entry) => entry.color === color)?.teams || []).map((team) => '<i' + (team.number === own ? ' class="mine"' : '') + '>' + escape(team.number) + '</i>').join(' ');
      const points = (match, color) => match.alliances.find((entry) => entry.color === color)?.score;
      const next = shown.map(({match, place}) => '<button type="button" data-match="' + escape(match.id) + '"' + (place ? '' : ' disabled title="Not found in a video yet"') + '><b>' + escape(shortMatch(match)) + '</b><span class="red">' + side(match, 'red') + '</span><strong>' + (match.completed ? shown0(points(match, 'red')) + '–' + shown0(points(match, 'blue')) : '') + '</strong><span class="blue">' + side(match, 'blue') + '</span></button>').join('') ||
        '<p class="status">' + (wanted && found.length ? 'No match like that here.' : state.loading ? 'Finding the matches…' : 'Matches show up here once they are played.') + '</p>';
      if (next !== drawnList) { const top = list.scrollTop; list.innerHTML = drawnList = next; list.scrollTop = top; playing = ''; }
      holder.classList.toggle('no-matches', !found.length && !state.loading);
      mark();
      describe();
    }
    const shown0 = (value) => Number.isFinite(value) ? value : '—';
    // The match on screen right now is marked in the list.
    async function mark() {
      let at = now?.at || 0;
      try { const time = await player?.time(); if (time > 0) at = time; } catch {}
      if (!holder.isConnected) { clearInterval(timer); return; }
      const on = rows().filter(({place}) => place && place.id === now?.key && place.at <= at + 1).sort((a, b) => b.place.at - a.place.at)[0], id = on && at - on.place.at < 1200 ? String(on.match.id) : '';
      if (id === playing) return;
      playing = id;
      list.querySelectorAll('[aria-current]').forEach((row) => row.removeAttribute('aria-current'));
      const row = id && [...list.children].find((entry) => entry.dataset.match === id);
      if (!row) return;
      row.setAttribute('aria-current', 'true');
      if (!list.matches(':hover')) list.scrollTo({top: row.offsetTop - list.offsetTop - list.clientHeight / 3, behavior: calm.matches ? 'instant' : 'smooth'});
    }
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
        about.innerHTML = state.loading ? '<span>Looking for videos…</span>' : '<b>No livestream found for this event' + (state.over ? '' : ' yet') + '</b><span>' + (state.over ? 'Not every event is filmed.' : 'If the organizer posts one, it plays here.') + '</span>' + (state.links || []).map((link) => '<a href="' + escape(link.href) + '" target="_blank" rel="noopener noreferrer">' + escape(link.name) + ' ↗</a>').join('') +
          '<a href="https://www.youtube.com/results?search_query=' + encodeURIComponent(state.event.name.replace(/:.*$/, '') + ' vex livestream') + '" target="_blank" rel="noopener">Search YouTube ↗</a>';
        return;
      }
      holder.classList.remove('nothing');
      if (!now) {
        // The day that is on now, otherwise the first video that plays here.
        const here = state.all.filter((video) => !outside.has(video.id)), first = near(state.event) ? here.at(-1) || state.all.at(-1) : here.find((video) => video.id && state.matches.some((match) => placeOf(match.replay)?.id === video.id)) || here[0] || state.all[0];
        play(first.id || first.vimeo || first.twitch);
      } else draw();
    }};
  }

  // ---- The row on the Events page: what is on now, then the newest recordings ----
  function row(events, videos, season) {
    const known = events.filter((event) => videos.get(event.sku)?.some((video) => video.id)), time = (event) => Date.parse(event.start), latest = (event) => Math.min(Date.now(), Math.max(time(event), Date.parse(event.end) < Date.now() ? Date.parse(event.end) : 0, ...videos.get(event.sku).map((video) => Date.parse(video.at) || 0)));
    const live = known.filter(near).sort((a, b) => time(a) - time(b)), past = known.filter((event) => !near(event) && time(event) < Date.now() && videos.get(event.sku).some((video) => video.id && !outside.has(video.id))).sort((a, b) => latest(b) - latest(a));
    const list = [...live, ...past].slice(0, 14);
    if (list.length < 3) return '';
    return '<section class="watch-row" aria-label="Events to watch"><div class="section-heading"><h2>Watch</h2><span>' + known.filter((event) => time(event) < Date.now()).length + ' events with video</span></div><div class="watch-cards">' + list.map((event) => {
      const mine = videos.get(event.sku), video = mine.find((entry) => entry.id && !outside.has(entry.id)) || mine.find((entry) => entry.id), timed = mine.reduce((sum, entry) => sum + (entry.matches || entry.timed || 0), 0);
      return '<a href="/event/' + encodeURIComponent(event.sku) + '?season=' + encodeURIComponent(season) + '#watch" data-title="' + escape(event.name) + '"><span class="watch-thumb"><img loading="lazy" alt="" src="https://i.ytimg.com/vi/' + encodeURIComponent(video.id) + '/mqdefault.jpg">' + (near(event) ? '<em>On now</em>' : '') + '</span><b>' + escape(shortEvent(event.name)) + '</b><small>' + escape([dateRange(event).replace(/, \d{4}$/, ''), timed ? timed + ' matches' : mine.length > 1 ? mine.length + ' videos' : ''].filter(Boolean).join(' · ')) + '</small></a>';
    }).join('') + '</div></section>';
  }
  return {CHECK, load, open, row, plays, placeOf, openOutside, outside, nameOf, youtubeUrl};
})();
