import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const kept = new Map(), page = {localStorage: {getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: (key) => kept.delete(key)}};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/interview.js', import.meta.url), 'utf8'), page);
const I = page.solarInterview;

test('every question has a topic and is asked once before any comes back', () => {
  const topics = new Set(I.TOPICS.map(([key]) => key)), texts = I.QUESTIONS.map(([, question]) => question);
  assert.ok(I.QUESTIONS.every(([topic, question]) => topics.has(topic) && /[.?]$/.test(question)));
  assert.equal(new Set(texts).size, texts.length);
  const list = I.fitting('vex', ''), asked = new Set();
  assert.ok(list.length < I.fitting('ftc', '').length);
  let last;
  for (let at = 0; at < list.length; at++) { [, last] = I.next(list, asked, [], last, at); assert.ok(!asked.has(last)); asked.add(last); }
  assert.notEqual(I.next(list, asked, [], last, list.length)[1], last);
});
test('a question that went badly comes back every fourth turn, and new ones in between', () => {
  const list = I.fitting('vex', 'robot'), [a, b, c] = list.map(([, question]) => question);
  assert.equal(I.next(list, new Set([a, b, c]), [a], c, 3)[1], a);
  assert.notEqual(I.next(list, new Set([a, b, c]), [a], a, 4)[1], a);
  assert.notEqual(I.next(list, new Set([a, b, c]), [a], a, 3)[1], a);
  assert.equal(I.next(list, new Set([a, b]), [], b, 3, () => 0)[1], c);
});
test('the saved list keeps only questions that still exist', () => {
  kept.set('solar-interview', JSON.stringify({again: ['Gone?', I.QUESTIONS[0][1]]}));
  assert.deepEqual([...I.load().again], [I.QUESTIONS[0][1]]);
  I.save([]);
  assert.equal(kept.size, 0);
});
