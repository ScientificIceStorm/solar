import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {TextEncoder, escape: String};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/qr.js', import.meta.url), 'utf8'), page);
const Q = page.solarCode, print = (text) => createHash('sha256').update(Q.squares(text).map((row) => row.map(Number).join('')).join('\n')).digest('hex').slice(0, 16);

// These patterns were read back with OpenCV's decoder when they were made.
test('codes are the ones a decoder has read', () => {
  assert.deepEqual([print('https://skyloft.tech'), print('https://skyloft.tech/event/RE-V5RC-26-4557?season=204#scout/' + 'aB3-'.repeat(160))], ['3f80d67e167fd11a', 'f37c7f18d375bebf']);
});
test('the smallest size that fits is used, up to the largest', () => {
  assert.deepEqual([17, 18, 271, 272, 2953].map((length) => Q.squares('a'.repeat(length)).length), [21, 25, 57, 61, 177]);
  assert.equal(Q.squares('a'.repeat(2954)), null);
  assert.equal(Q.squares('a'.repeat(400), 10), null);
  assert.equal(Q.svg('a'.repeat(400), 10), '');
});
test('the picture covers every dark square', () => {
  const grid = Q.squares('solar'), drawn = [...Q.svg('solar').matchAll(/M(\d+) (\d+)h(\d+)v1/g)].reduce((sum, [, , , wide]) => sum + Number(wide), 0);
  assert.equal(drawn, grid.flat().filter(Boolean).length);
});
