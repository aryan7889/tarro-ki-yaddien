import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSaathi, type Mood } from '../src/engine/saathi.ts';

const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(' ');
const settle = () => new Promise((r) => setTimeout(r));

function start(answer: (said: string) => Promise<string | null> = () => Promise.resolve('What did you see?')) {
  let time = 0;
  const seen: [Mood, string | null][] = [], asked: string[] = [];
  const saathi = createSaathi({ ask: (said) => { asked.push(said); return answer(said); }, show: (...s) => seen.push(s) }, () => time);
  const run = (ms: number, said: string, level = 0, on = true) => { for (const end = time + ms; time < end; time += 250) saathi.tick(on, level, said); };
  return { run, seen, asked, saathi };
}

test('Saathi asks once after a few quiet seconds, and only when something was told', async () => {
  const s = start();
  s.run(10_000, words(5));
  assert.equal(s.asked.length, 0);
  s.run(3000, words(12));
  assert.equal(s.asked.length, 0);
  s.run(3000, words(12));
  await settle();
  assert.deepEqual(s.seen, [['processing', null], ['speaking', 'What did you see?']]);
  s.run(60_000, words(12));
  assert.equal(s.asked.length, 1);
});

test('Saathi never talks over someone', async () => {
  const s = start();
  s.run(20_000, words(20), 0.5);
  s.run(20_000, words(20), 0, false);
  assert.equal(s.asked.length, 0);
  s.run(5000, words(20));
  s.run(250, words(20), 0.5);  // they go on before the question is there
  await settle();
  assert.deepEqual(s.seen.at(-1), ['listening', null]);
});

test('a question stays while they begin to answer, then goes', async () => {
  const s = start();
  s.run(5000, words(12));
  await settle();
  s.run(250, words(14), 0.5);
  assert.deepEqual(s.seen.at(-1), ['listening', 'What did you see?']);
  s.run(250, words(17), 0.5);
  assert.deepEqual(s.seen.at(-1), ['listening', null]);
  s.run(5000, words(25));
  await settle();
  assert.equal(s.asked.length, 2);
});

test('no answer means no question', async () => {
  for (const answer of [() => Promise.resolve(null), () => Promise.reject(new Error('offline'))]) {
    const s = start(answer);
    s.run(5000, words(12));
    await settle();
    assert.deepEqual(s.seen.at(-1), ['listening', null]);
  }
});
