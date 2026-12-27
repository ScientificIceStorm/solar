// Watch several events at once, at /#watch/wall: a screen each with its newest result and next match under it.
globalThis.solarWall = (() => {
const KEY = 'solar-wall', SIZES = [2, 4, 6], DAY = 864e5;
// Leagues run for months, so being within their dates says nothing about today.
const during = (event) => globalThis.solarWatch.during(event) && Date.parse(event.end || event.start) - Date.parse(event.start) < 5 * DAY;
const keyOf = (video) => video?.id || video?.twitch || video?.vimeo || '';
// The video to show for an event: the stream that runs, otherwise the newest one that plays here.
function pickVideo(videos, outside = new Set()) {
  const list = (videos || []).filter(keyOf);
  return list.findLast((video) => video.on && !outside.has(video.id)) || list.findLast((video) => !outside.has(video.id)) || list.at(-1) || null;
}
// Fills [size] screens: what was asked for, then events on now, then the newest ones.
function fill(asked, events, size) {
  const known = new Set(events.map((event) => event.sku)), chosen = [];
  for (const sku of [...asked, ...events.map((event) => event.sku)]) if (chosen.length < size && known.has(sku) && !chosen.includes(sku)) chosen.push(sku);
  return chosen;
}
const embed = (video) => video.twitch ? 'https://player.twitch.tv/?' + new URLSearchParams({channel: video.twitch, parent: location.hostname, muted: 'true', autoplay: 'true'}) :
  video.vimeo ? 'https://player.vimeo.com/video/' + encodeURIComponent(video.vimeo) + (video.hash ? '?h=' + encodeURIComponent(video.hash) : '') :
  'https://www.youtube.com/embed/' + encodeURIComponent(video.id) + '?' + new URLSearchParams({playsinline: 1, rel: 0, mute: 1, ...(video.on && {autoplay: 1})});
const screen = (video, outside) => !video ? '<p class="status">No video yet</p>' : video.id && outside.has(video.id) ?
  '<a class="watch-poster" target="_blank" rel="noopener" href="https://www.youtube.com/watch?v=' + encodeURIComponent(video.id) + '"><img alt="" src="https://i.ytimg.com/vi/' + encodeURIComponent(video.id) + '/hqdefault.jpg"><span><b>Watch on YouTube</b></span></a>' :
  '<iframe title="Event video" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; fullscreen; picture-in-picture; encrypted-media" allowfullscreen src="' + escape(embed(video)) + '"></iframe>';
let turn = 0, again;
async function open(root, season, events, args = []) {
  const mine = ++turn, W = globalThis.solarWatch, alive = () => mine === turn && root.isConnected && !document.getElementById('watchView').hidden;
  clearTimeout(again);
  let videos = await W.load(season), saved = {};
  if (mine !== turn) return;
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch {}
  const time = (event) => Date.parse(event.start), here = (event) => videos.get(event.sku).some((video) => keyOf(video) && !W.outside.has(video.id)), list = events.filter((event) => videos.get(event.sku)?.some(keyOf) && time(event) < Date.now() + DAY).sort((a, b) => during(b) - during(a) || here(b) - here(a) || time(b) - time(a)).slice(0, 80), known = new Map(events.map((event) => [event.sku, event]));
  if (list.length < 2) { root.innerHTML = '<p class="status">No videos for this season yet.</p>'; return; }
  for (const sku of args) if (known.has(sku) && videos.get(sku) && !list.some((event) => event.sku === sku)) list.push(known.get(sku));
  let size = args.length ? SIZES.find((most) => most >= args.length) || 6 : SIZES.includes(saved.size) ? saved.size : 4, chosen = fill(args, list, size);
  root.innerHTML = '<div class="toolbar wall-tools"><span class="picks" role="group" aria-label="Screens">' + SIZES.map((most) => '<button type="button" data-screens="' + most + '">' + most + ' screens</button>').join('') + '</span><span class="tool-actions"><button type="button" class="quiet-button" data-wall-share>Share</button>' + (root.requestFullscreen ? '<button type="button" class="quiet-button" data-wall-full>Full screen</button>' : '') + '<a class="quiet-button" href="/#watch">Every video</a></span></div><div class="wall"></div>';
  const wall = root.querySelector('.wall');
  const address = () => '/#watch/wall/' + chosen.map(encodeURIComponent).join('/');
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify({size})); } catch {} };
  const place = () => { history.replaceState(history.state, '', address()); routed = location.href; };
  const show = (tile, sku) => {
    const video = pickVideo(videos.get(sku), W.outside), key = keyOf(video);
    if (tile.dataset.sku === sku && tile.dataset.video === key) return;
    Object.assign(tile.dataset, {sku, video: key});
    tile.querySelector('.wall-screen').innerHTML = screen(video, W.outside);
    tile.querySelector('.wall-now').innerHTML = '';
  };
  function draw() {
    wall.dataset.size = size;
    root.querySelectorAll('[data-screens]').forEach((button) => button.setAttribute('aria-pressed', String(Number(button.dataset.screens) === size)));
    while (wall.childElementCount > chosen.length) wall.lastElementChild.remove();
    chosen.forEach((sku, at) => {
      let tile = wall.children[at];
      if (!tile) {
        tile = document.createElement('article');
        tile.innerHTML = '<div class="wall-screen"></div><div class="wall-bar"><select data-wall-event aria-label="Event on screen ' + (at + 1) + '">' + list.map((event) => '<option value="' + escape(event.sku) + '" data-note="' + (during(event) ? 'On now' : escape(dateRange(event).replace(/, \d{4}$/, ''))) + '"' + (event.sku === sku ? ' selected' : '') + '>' + escape(shortEvent(event.name)) + '</option>').join('') + '</select><div class="wall-now"></div></div>';
        wall.append(tile);
      }
      show(tile, sku);
    });
    place();
  }
  // Results come from the same place as on the front page, and are asked for again while events are on.
  async function look() {
    clearTimeout(again);
    if (!alive()) return;
    if (!document.hidden) await Promise.all([...wall.children].map(async (tile) => {
      const {sku} = tile.dataset, event = known.get(sku), on = event && during(event);
      if (!on && tile.querySelector('.wall-now').childElementCount) return;
      const data = await recentApi('event', {sku}, on ? .5 : 30).catch(() => null);
      await globalThis.solarLive.marked(data?.matches, season);
      if (alive() && tile.dataset.sku === sku && data?.matches) { const html = globalThis.solarLive.lines(data.matches, season); if (tile.said !== html) tile.querySelector('.wall-now').innerHTML = tile.said = html; }
    }));
    if (alive()) again = setTimeout(look, 45000);
  }
  // Streams that began after the season's list was made.
  async function newer() {
    const now = chosen.filter((sku) => during(known.get(sku))), found = await Promise.all(now.map((sku) => W.lookLive(known.get(sku)).catch(() => false)));
    if (!found.some(Boolean) || !alive()) return;
    videos = await W.load(season);
    if (alive()) { draw(); look(); }
  }
  root.onchange = (event) => {
    if (!event.target.matches('[data-wall-event]')) return;
    const tile = event.target.closest('article');
    chosen[[...wall.children].indexOf(tile)] = event.target.value;
    tile.said = '';
    show(tile, event.target.value);
    place(); look(); newer();
  };
  root.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.screens) { size = Number(button.dataset.screens); chosen = fill(chosen, list, size); store(); draw(); look(); newer(); }
    else if (button.dataset.wallShare !== undefined) shareLink(button, location.origin + address(), 'Watch on Solar');
    else if (button.dataset.wallFull !== undefined) wall.requestFullscreen?.().catch(() => {});
  };
  draw();
  look();
  newer();
}
return {open, pickVideo, fill};
})();
