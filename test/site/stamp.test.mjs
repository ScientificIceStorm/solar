import assert from 'node:assert/strict';
import test from 'node:test';
import {pages, readSite, stamp} from '../../scripts/stamp-site.mjs';

test('a changed style file gets a new link', () => {
  const page = '<link href="/a.css?v=16"><script src="/b.js" defer></script><script src="https://x.com/c.js"></script>';
  const one = stamp(page, () => 'one');
  assert.match(one, /\/a\.css\?v=[0-9a-f]{10}"/);
  assert.match(one, /\/b\.js\?v=[0-9a-f]{10}"/);
  assert.match(one, /"https:\/\/x\.com\/c\.js"/);
  assert.notEqual(stamp(page, () => 'two'), one);
  assert.equal(stamp(one, () => 'one'), one);
  assert.equal(stamp(page, () => null), page);
});

test('every page links to the current styles and scripts (if not: npm run stamp)', () => {
  assert.deepEqual(pages().filter(({text}) => stamp(text, readSite) !== text).map(({name}) => name), []);
});
