import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const site = new URL('../../site/', import.meta.url), read = (name) => readFileSync(new URL(name, site), 'utf8');

function worker(network) {
  const stores = new Map(), handlers = {};
  const caches = {
    keys: async () => [...stores.keys()], delete: async (name) => stores.delete(name),
    open: async (name) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {put: async (key, response) => { store.delete(key); store.set(key, response); }, match: async (key) => store.get(key)?.clone(), keys: async () => [...store.keys()], delete: async (key) => store.delete(key)};
    },
  };
  const self = {addEventListener: (name, handler) => { handlers[name] = handler; }, location: {origin: 'https://solar.test'}, clients: {claim: async () => {}}, skipWaiting: async () => {}};
  vm.runInNewContext(read('sw.js'), {self, caches, fetch: network, URL, Response, setTimeout, clearTimeout, Promise, TextEncoder, crypto});
  const ask = async (path, extra = {}) => {
    const waits = [];
    let answer;
    handlers.fetch({request: {method: 'GET', url: 'https://solar.test' + path, mode: 'cors', destination: '', ...extra}, waitUntil: (work) => waits.push(work), respondWith: (response) => { answer = response; }});
    const response = await answer;
    await Promise.all(waits);
    return response;
  };
  return {ask, stores};
}

test('results open again without a connection and say that they are saved', async () => {
  let online = true, body = '{"matches":[1]}';
  const {ask} = worker(async () => { if (!online) throw new TypeError('offline'); return new Response(body); });
  await ask('/api/event?sku=A');
  // An unfinished answer must not replace the finished one.
  body = '{"partial":true}';
  await ask('/api/event?sku=A');
  online = false;
  const saved = await ask('/api/event?sku=A');
  assert.equal(await saved.text(), '{"matches":[1]}');
  assert.equal(saved.headers.get('X-Solar-Saved-Results'), '1');
  await assert.rejects(ask('/api/event?sku=B'));
});

test('sign-in, uploads and the other tools never go through the offline copy', async () => {
  const {ask} = worker(async () => new Response('x'));
  for (const path of ['/api/profile-config', '/api/newsletter', '/scoutvision/import/', '/vision-ui/', '/app/']) assert.equal(await ask(path, {mode: 'navigate'}), undefined, path);
  assert.equal(await ask('/api/event?sku=A', {method: 'POST'}), undefined);
});

test('the home screen files exist', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  for (const icon of manifest.icons) assert.ok(existsSync(new URL('.' + icon.src, site)), icon.src);
});

test('the season files the research tools use are kept as well', async () => {
  let online = true;
  const {ask} = worker(async () => { if (!online) throw new TypeError('offline'); return new Response('{}'); });
  for (const file of ['matches', 'progress', 'form', 'odds', 'team-stats']) await ask('/api/' + file + '?seasonId=204');
  online = false;
  for (const file of ['matches', 'progress', 'form', 'odds', 'team-stats']) assert.equal((await ask('/api/' + file + '?seasonId=204')).status, 200, file);
});

test('a file whose link names its contents is asked for once, and an old answer is not kept', async () => {
  const code = (text) => createHash('sha256').update('2' + text.replace(/\r/g, '')).digest('hex').slice(0, 10), basic = (text) => Object.defineProperties(new Response(text), {type: {value: 'basic'}, clone: {value: () => basic(text)}});
  let body = 'old', asked = 0;
  const {ask, stores} = worker(async () => { asked++; return basic(body); }), as = {destination: 'script'}, link = '/app.js?v=' + code('new\n');
  assert.equal(await (await ask(link, as)).text(), 'old');
  body = 'new\r\n';
  assert.equal(await (await ask(link, as)).text(), 'new\r\n');
  assert.equal(await (await ask(link, as)).text(), 'new\r\n');
  assert.equal(asked, 2);
  body = 'newer';
  await ask('/app.js?v=' + code('newer'), as);
  assert.deepEqual([...stores.get('solar-files-1').keys()], ['/app.js?v=' + code('newer')]);
});
