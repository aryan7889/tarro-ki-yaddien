import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { createSpeechEngine, splitStable, type Recognition } from '../src/engine/speechEngine.ts';
import type { EngineEvent } from '../src/engine/types.ts';

class FakeRecognition implements Recognition {
  static all: FakeRecognition[] = [];
  lang = ''; continuous = false; interimResults = false; aborted = false;
  onresult: Recognition['onresult'] = null;
  onerror: Recognition['onerror'] = null;
  onend: Recognition['onend'] = null;
  constructor() { FakeRecognition.all.push(this); }
  start() {}
  abort() { this.aborted = true; }
  say(text: string, isFinal = false) {
    this.onresult?.({ resultIndex: 0, results: [{ isFinal, 0: { transcript: text } }] });
  }
}
const settle = () => new Promise<void>((r) => setImmediate(r));

function setup(openMic?: () => Promise<{ getLevel(): number; close(): void }>) {
  FakeRecognition.all = [];
  const mics = { open: 0 };
  const events: EngineEvent[] = [];
  const engine = createSpeechEngine({
    language: 'en-IN', speakerId: 'you', now: () => 0,
    createRecognition: () => new FakeRecognition(),
    openMic: openMic ?? (async () => { mics.open++; return { getLevel: () => 0.5, close: () => { mics.open--; } }; }),
  });
  engine.subscribe((e) => events.push(e));
  const finals = () => events.flatMap((e) => (e.type === 'final' ? [e.segment] : []));
  return { engine, events, mics, finals, last: () => FakeRecognition.all.at(-1)! };
}

test('words settle only once a second guess agrees', () => {
  assert.deepEqual(splitStable('', 'we love'), { stable: '', tentative: 'we love' });
  assert.deepEqual(splitStable('we love manner', 'we love Munnar hills'), { stable: 'we love', tentative: 'Munnar hills' });
  assert.deepEqual(splitStable('we love', 'we love'), { stable: 'we', tentative: 'love' });
});

test('interim then final keep one id', async () => {
  const { engine, events, finals, last } = setup();
  engine.start(); await settle();
  last().say('hello'); last().say('hello there', true);
  const partial = events.find((e) => e.type === 'partial');
  assert.equal(finals().length, 1);
  assert.equal(finals()[0]!.text, 'Hello there');
  assert.equal(partial?.type === 'partial' && partial.utterance.id, finals()[0]!.id);
});

test('pause and mute release the microphone, and stale results are dropped', async () => {
  const { engine, mics, finals, last } = setup();
  engine.start(); await settle();
  assert.equal(mics.open, 1);
  const old = last();
  engine.setMuted(true);
  assert.equal(mics.open, 0); assert.equal(engine.getLevel(), 0); assert.ok(old.aborted);
  old.say('late', true);
  assert.equal(finals().length, 0);
  engine.setMuted(false); await settle();
  assert.equal(mics.open, 1);
  engine.pause();
  assert.equal(mics.open, 0);
});

test('pausing before permission is answered still releases the microphone', async () => {
  const { engine, mics } = setup();
  engine.start(); engine.pause(); await settle();
  assert.equal(mics.open, 0);
  assert.equal(FakeRecognition.all.length, 0);
});

test('denied permission is reported in plain words', async () => {
  const { engine, events } = setup(async () => { throw Object.assign(new Error('x'), { name: 'NotAllowedError' }); });
  engine.start(); await settle();
  const problem = events.find((e) => e.type === 'problem');
  assert.match(problem?.type === 'problem' ? problem.message : '', /access is blocked/);
});

test('it restarts after the browser ends a session, but gives up if it cannot stay open', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const { engine, events, last } = setup();
  engine.start(); await settle();
  last().onend!(); mock.timers.tick(5000);
  assert.equal(FakeRecognition.all.length, 2);
  for (let i = 0; i < 8; i++) { last().onend?.(); mock.timers.tick(5000); }
  assert.equal(events.filter((e) => e.type === 'problem').length, 1);
  mock.timers.reset();
});

test('words left hanging settle after a silence', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const { engine, finals, last } = setup();
  engine.start(); await settle();
  last().say('left hanging'); mock.timers.tick(2000);
  last().say('left hanging here'); mock.timers.tick(2000);
  assert.equal(finals().length, 0);
  mock.timers.tick(1000);
  mock.timers.tick(200); // the fresh session opens just after
  assert.deepEqual(finals().map((f) => f.text), ['Left hanging here']);
  assert.equal(FakeRecognition.all.length, 2);
  mock.timers.reset();
});

test('changing speaker closes the line under the first person', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const { engine, finals, last } = setup();
  engine.start(); await settle();
  last().say('my turn');
  engine.setSpeaker!('meera'); mock.timers.tick(200);
  last().say('now me', true);
  assert.deepEqual(finals().map((f) => [f.speakerId, f.text]), [['you', 'My turn'], ['meera', 'Now me']]);
  mock.timers.reset();
});
