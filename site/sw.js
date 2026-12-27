// Keeps the site usable where the Wi-Fi is not. Pages and results come from the network first, so
// nobody online ever sees an old copy; what this browser opened before is only used when the
// network fails. Scripts and styles whose link names their contents are kept and used at once. ScoutVision, Vision UI and the app page are left alone.
const PAGES = 'solar-pages-1', DATA = 'solar-data-1', FILES = 'solar-files-1';
const LIMITS = {[PAGES]: 80, [DATA]: 90, [FILES]: 120};
const API = /^\/api\/(seasons|openskill|ratings|trends|team-stats|matches|form|odds|progress|streams|parts|awards|events|event|team|skills)$/;
const APART = /^\/(scoutvision|vision-ui|app|data|api|licenses)(\/|$)/;

async function keep(name, key, response) {
  const cache = await caches.open(name);
  await cache.put(key, response);
  const keys = await cache.keys();
  for (const old of keys.slice(0, Math.max(0, keys.length - LIMITS[name]))) await cache.delete(old);
}

// The code in a link is made from the file's contents (scripts/stamp.mjs). A server that still answers with
// the file from before a publish gives a different code, and that answer is not kept.
const codeOf = (url) => /^\?v=([0-9a-f]{10})$/.exec(url.search)?.[1];
async function keepFile(key, code, response) {
  const text = (await response.clone().text()).replace(/\r/g, ''), sum = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('2' + text)));
  if (![...sum].map((byte) => byte.toString(16).padStart(2, '0')).join('').startsWith(code)) return false;
  const cache = await caches.open(FILES), path = key.split('?')[0];
  await cache.put(key, response);
  // One version of each file is enough.
  for (const old of await cache.keys()) { const url = new URL(old.url || old, self.location.origin); if (url.pathname === path && url.pathname + url.search !== key) await cache.delete(old); }
  return true;
}
async function file(event, key, code) {
  const saved = await caches.open(FILES).then((cache) => cache.match(key)).catch(() => undefined);
  if (saved) return saved;
  try {
    const response = await fetch(event.request);
    if (response.ok && !response.redirected && response.type === 'basic') { const copy = response.clone(); event.waitUntil(keepFile(key, code, copy).catch(() => {})); }
    return response;
  } catch (error) {
    const other = await caches.open(PAGES).then((cache) => cache.match(key)).catch(() => undefined);
    if (!other) throw error;
    return other;
  }
}

// The front page also draws every team and event, so it is saved once, with the files it uses.
async function saveShell() {
  const page = await fetch('/', {cache: 'no-cache'});
  if (!page.ok || page.redirected) return;
  const files = [...(await page.clone().text()).matchAll(/(?:src|href)="(\/[^"/][^"]*\.(?:js|css|svg|woff2)(?:\?[^"]*)?)"/g)].map((match) => match[1]);
  await keep(PAGES, '/', page);
  await Promise.all([...new Set([...files, '/manrope.woff2'])].map(async (file) => {
    const code = codeOf(new URL(file, self.location.origin)), response = await fetch(file).catch(() => null);
    if (response?.ok && !(code && await keepFile(file, code, response.clone()).catch(() => false))) await keep(PAGES, file, response);
  }));
}

self.addEventListener('install', (event) => {
  event.waitUntil(saveShell().catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(names.filter((name) => name.startsWith('solar-') && !(name in LIMITS)).map((name) => caches.delete(name)))).then(() => self.clients.claim()));
});

async function page(event, key) {
  const fresh = fetch(event.request).then((response) => {
    if (response.ok && !response.redirected && response.type === 'basic') event.waitUntil(keep(PAGES, key, response.clone()).catch(() => {}));
    return response;
  });
  const saved = await caches.open(PAGES).then((cache) => cache.match(key)).catch(() => undefined);
  if (!saved) return fresh;
  // A connection that is there but does not answer counts as none.
  let timer;
  const slow = new Promise((resolve) => { timer = setTimeout(resolve, 8000); });
  try { return await Promise.race([fresh, slow]) || saved.clone(); }
  catch { return saved.clone(); }
  finally { clearTimeout(timer); fresh.catch(() => {}); }
}

async function data(event) {
  const key = event.request.url;
  try {
    const response = await fetch(event.request);
    if (response.ok) {
      const copy = response.clone();
      event.waitUntil((async () => {
        // An answer that is still filling in never replaces a finished one.
        const text = await copy.text();
        if (!/"(?:partial|updating)":\s*true/.test(text)) await keep(DATA, key, new Response(text, {headers: {'Content-Type': 'application/json; charset=utf-8'}}));
      })().catch(() => {}));
    }
    return response;
  } catch (error) {
    const saved = await caches.open(DATA).then((cache) => cache.match(key)).catch(() => undefined);
    if (!saved) throw error;
    // The page already knows this header: it says that the results are saved ones.
    return new Response(saved.body, {headers: {'Content-Type': 'application/json; charset=utf-8', 'X-Solar-Saved-Results': '1'}});
  }
}

self.addEventListener('fetch', (event) => {
  const {request} = event, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (API.test(url.pathname)) { event.respondWith(data(event)); return; }
  if (APART.test(url.pathname)) return;
  const code = ['script', 'style'].includes(request.destination) && codeOf(url);
  if (code) event.respondWith(file(event, url.pathname + url.search, code));
  else if (request.mode === 'navigate') event.respondWith(page(event, /^\/(team|event)\//.test(url.pathname) ? '/' : url.pathname));
  else if (['script', 'style', 'font', 'image', 'manifest'].includes(request.destination)) event.respondWith(page(event, url.pathname + url.search));
});

// Match alerts on phones are shown from here; a tap goes back to the page that asked for them.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const wanted = event.notification.data?.url;
  event.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then((pages) => {
    const open = pages.find((client) => client.url === wanted) || pages.find((client) => wanted && new URL(client.url).pathname === new URL(wanted).pathname);
    return open ? open.focus() : wanted ? self.clients.openWindow(wanted) : null;
  }));
});
