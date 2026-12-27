import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const code = readFileSync(new URL('../../site/profile.js', import.meta.url), 'utf8').replace(/await import\('[^']+'\)/, 'fakeAccounts');
// The page with a stand-in for the account service: `saved` is what the account already holds.
function open(stored, saved, signedIn = true) {
  const store = new Map(Object.entries(stored)), element = () => ({hidden: false, value: '', textContent: '', setAttribute() {}, contains: () => false, elements: {}});
  const user = {id: 'someone', email: '', user_metadata: {...saved}}, writes = [];
  const page = {
    URLSearchParams, AbortSignal, JSON, Promise, setTimeout, requestAnimationFrame: () => {}, MutationObserver: class { observe() {} }, HashChangeEvent: class {}, dispatchEvent() {},
    location: {origin: 'http://localhost', pathname: '/', hash: '#account', search: ''},
    localStorage: {getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)), removeItem: (key) => store.delete(key)},
    document: {getElementById: element, querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, documentElement: {}, body: {}},
    fetch: async () => ({ok: true, json: async () => ({url: '', key: ''})}),
    fakeAccounts: {createClient: () => ({auth: {onAuthStateChange() {}, getSession: async () => ({data: {session: signedIn ? {user} : null}}),
      updateUser: async ({data}) => { writes.push(data); Object.assign(user.user_metadata, data); return {data: {user}}; }}})},
  };
  page.window = page.globalThis = page;
  vm.createContext(page);
  vm.runInContext(code, page);
  return {page, store, writes, settle: async () => { await page.solarProfile.connect(); await new Promise((done) => setTimeout(done, 20)); }};
}

test('a team picked without an account stays in this browser', async () => {
  const {page, store, writes, settle} = open({}, {}, false);
  await settle();
  assert.equal(await page.solarProfile.saveTeam(' 1698z '), '1698Z');
  assert.equal(page.solarProfile.team, '1698Z');
  assert.equal(store.get('solar-picked-team'), '1698Z');
  assert.equal(await page.solarProfile.saveTeam('robots'), null);
  assert.equal(page.solarProfile.team, '1698Z');
  assert.equal(writes.length, 0);
});
test('signing in moves it to an account without a team', async () => {
  const {page, store, writes, settle} = open({'solar-picked-team': '1698Z'}, {});
  await settle();
  assert.equal(page.solarProfile.team, '1698Z');
  assert.deepEqual(writes.map((data) => data.team), ['1698Z']);
  assert.ok(!store.has('solar-picked-team'));
});
test('the team already on the account wins', async () => {
  const {page, store, writes, settle} = open({'solar-picked-team': '1698Z'}, {team: '98601Y'});
  await settle();
  assert.equal(page.solarProfile.team, '98601Y');
  assert.equal(writes.length, 0);
  assert.ok(!store.has('solar-picked-team'));
});
