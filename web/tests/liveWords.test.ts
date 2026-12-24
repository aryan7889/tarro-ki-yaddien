import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLiveWords, type HeardWords, type LiveState } from '../src/engine/liveWords.ts';
import type { EngineEvent } from '../src/engine/types.ts';

function setup() {
  const sent: { state: LiveState; bytes: number }[] = [], events: EngineEvent[] = [], available: boolean[] = [];
  let clock = 0;
  let answer: () => Promise<{ events: HeardWords[]; available: boolean }> = async () => ({ events: [], available: true });
  const words = createLiveWords({
    speakerId: 'me', emit: (e) => events.push(e), elapsed: () => clock, onAvailable: (a) => available.push(a),
    send: (state, sound) => { sent.push({ state, bytes: sound.length }); return answer(); },
  }, () => clock);
  return { words, sent, events, available, at: (ms: number) => { clock = ms; }, reply: (a: typeof answer) => { answer = a; } };
}
const heard = (id: string, text: string, final = false) => async () => ({ events: [{ id, text, final }], available: true });

test('words settle and keep the time they began', async () => {
  const s = setup();
  s.words.on(); s.at(500);
  s.reply(heard('1', 'the trane')); s.words.hear(new ArrayBuffer(3200)); await s.words.tick();
  s.at(900);
  s.reply(heard('1', 'the train stopped')); s.words.hear(new ArrayBuffer(3200)); await s.words.tick();
  s.reply(heard('1', 'The train stopped.', true)); s.words.hear(new ArrayBuffer(3200)); await s.words.tick();
  const partials = s.events.flatMap((e) => (e.type === 'partial' ? [e.utterance] : []));
  assert.equal(partials[1]!.stable, 'the');
  assert.equal(partials[1]!.tentative, 'train stopped');
  const final = s.events.find((e) => e.type === 'final');
  assert.deepEqual(final?.type === 'final' && final.segment, { id: '1', speakerId: 'me', startMs: 500, text: 'The train stopped.' });
});

test('one request at a time, and nothing is sent twice', async () => {
  const s = setup();
  let release = () => {};
  s.reply(() => new Promise((r) => { release = () => r({ events: [], available: true }); }));
  s.words.on();
  s.words.hear(new ArrayBuffer(100)); const first = s.words.tick();
  s.words.hear(new ArrayBuffer(200)); await s.words.tick();
  assert.deepEqual(s.sent.map((x) => x.bytes), [100]);
  release(); await first;
  s.reply(async () => ({ events: [], available: true })); await s.words.tick();
  assert.deepEqual(s.sent.map((x) => x.bytes), [100, 200]);
});

test('sound is ignored while paused, and late words do not come back', async () => {
  const s = setup();
  let release = () => {};
  s.reply(() => new Promise((r) => { release = () => r({ events: [{ id: '1', text: 'late', final: false }], available: true }); }));
  s.words.on(); s.words.hear(new ArrayBuffer(100)); const tick = s.words.tick();
  s.reply(async () => ({ events: [], available: true }));
  s.words.pause();
  s.words.hear(new ArrayBuffer(100));
  release(); await tick;
  assert.equal(s.events.length, 0);
  assert.deepEqual(s.sent.map((x) => x.state), ['on', 'paused']);
  s.at(10_000); await s.words.tick();
  assert.deepEqual(s.sent.at(-1), { state: 'paused', bytes: 0 }, 'the others still see someone recording');
});

test('a slow connection drops old sound, and a lost one is reported', async () => {
  const s = setup();
  s.words.on();
  for (let i = 0; i < 100; i++) s.words.hear(new ArrayBuffer(3200));
  s.reply(async () => { throw new Error('offline'); });
  await s.words.tick();
  assert.equal(s.sent[0]!.bytes, 160_000);
  assert.deepEqual(s.available, [false]);
});
