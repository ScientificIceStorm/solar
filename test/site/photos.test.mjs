import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const page = {};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/photos.js', import.meta.url), 'utf8'), page);
const size = (...sides) => Array.from(page.solarPhotos.sizeOf(...sides));

test('a big picture is made smaller, a small one is left alone', () => {
  assert.deepEqual(size(4000, 3000), [1400, 1050]);
  assert.deepEqual(size(3024, 4032), [1050, 1400]);
  assert.deepEqual(size(800, 600), [800, 600]);
  assert.deepEqual(size(9000, 2), [1400, 1]);
});
