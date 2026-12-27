import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../../site/_worker.js';

async function ask(path, files) {
  const before = globalThis.fetch, asked = [];
  globalThis.fetch = async (url) => { asked.push(String(url)); return new Response('', {status: 404}); };
  const ASSETS = {fetch: async (url) => { const found = files[new URL(url).pathname]; return found ? Response.json(found) : new Response('<!doctype html>', {headers: {'Content-Type': 'text/html'}}); }};
  try { return {response: await worker.fetch(new Request('https://solar.test' + path), {ASSETS}, {waitUntil() {}}), asked}; } finally { globalThis.fetch = before; }
}
test('a finished season is answered from its own files', async () => {
  const {response, asked} = await ask('/api/openskill?seasonId=197&gradeLevel=All', {'/data/openskill/197/all.json': {rows: [1]}});
  assert.deepEqual(await response.json(), {rows: [1]});
  assert.deepEqual(asked, []);
  assert.match(response.headers.get('Cache-Control'), /max-age=3600/);
});
test('without the file it is asked for as before', async () => {
  const {asked} = await ask('/api/openskill?seasonId=197&gradeLevel=All', {});
  assert.ok(asked.length > 0);
});
