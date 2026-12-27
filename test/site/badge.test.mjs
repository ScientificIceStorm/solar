import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../../site/_worker.js';

const columns = ['teamNumber', 'teamName', 'rank', 'averagePoints', 'combinedScore', 'city', 'region', 'country'];
const file = JSON.stringify({columns, rows: [['1698Z', 'No <Way> & friends of robotics', 8, 105, 256, 'San Jose', 'California', 'United States', 25, 5, 10, 58, 12, 0], ['5A', '', null, 0, 0, '', '', '', 25, 5, 10, 0, 0, 0]]});
async function ask(path) {
  const before = globalThis.fetch;
  globalThis.fetch = async () => new Response(file, {headers: {'Content-Type': 'application/json'}});
  try { const response = await worker.fetch(new Request('https://solar.test' + path), {}, {waitUntil() {}}); return {response, text: await response.text()}; } finally { globalThis.fetch = before; }
}
test('the badge shows a team’s place and record, with its name made safe and short', async () => {
  const {response, text} = await ask('/api/badge/1698z.svg?season=204');
  assert.equal(response.headers.get('Content-Type'), 'image/svg+xml; charset=utf-8');
  for (const part of ['>1698Z<', '>#8<', '>58–12<', 'No &lt;Way&gt; &amp; friends of…', 'width="360"']) assert.ok(text.includes(part), part);
  assert.ok(!text.includes('<Way>'));
  assert.notEqual((await ask('/api/badge/1698Z.svg?season=204&theme=dark')).text, text);
});
test('a team without matches still gets a badge, nonsense does not', async () => {
  const {text} = await ask('/api/badge/5A.svg?season=204');
  assert.match(text, /width="176"/);
  assert.equal((await ask('/api/badge/%3Csvg%3E.svg?season=204')).response.status, 404);
});
