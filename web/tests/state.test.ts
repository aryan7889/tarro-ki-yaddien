import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { createMockEngine } from '../src/engine/mockEngine.ts';
import { formatDuration } from '../src/state/format.ts';
import { reducer, type Action } from '../src/state/reducer.ts';
import type { ConversationState } from '../src/state/types.ts';

const base: ConversationState = {
  title: 't', status: 'ready', muted: false, assistant: 'idle', activeSpeakerId: null,
  live: null, segments: [], media: [], problem: null,
  participants: [{ id: 'a', name: 'A', connected: false, portrait: 0 }],
};
const run = (state: ConversationState, ...actions: Action[]) => actions.reduce(reducer, state);
const partial: Action = {
  type: 'engine',
  event: { type: 'partial', utterance: { id: 's1', speakerId: 'a', startMs: 5, stable: 'hello there', tentative: 'fiend' } },
};

test('session moves only through valid transitions', () => {
  assert.equal(run(base, { type: 'session/pause' }).status, 'ready');
  assert.equal(run(base, { type: 'session/end' }).status, 'ready');
  const live = run(base, { type: 'session/start' });
  assert.equal(live.assistant, 'listening');
  assert.equal(run(live, { type: 'session/pause' }, { type: 'session/resume' }).status, 'live');
  assert.equal(run(live, { type: 'session/end' }, { type: 'session/resume' }).status, 'ended');
});

test('pausing, muting and ending keep half-recognised words', () => {
  for (const type of ['session/pause', 'mic/toggle', 'session/end'] as const) {
    const s = run(base, { type: 'session/start' }, partial, { type });
    assert.equal(s.live, null);
    assert.equal(s.segments[0]?.text, 'hello there fiend');
    assert.equal(s.activeSpeakerId, null);
  }
});

test('a final replaces its live line, and late results after pause are ignored', () => {
  const final: Action = { type: 'engine', event: { type: 'final', segment: { id: 's1', speakerId: 'a', startMs: 5, text: 'Hello there friend.' } } };
  const s = run(base, { type: 'session/start' }, partial, final);
  assert.equal(s.live, null);
  assert.equal(s.segments.length, 1);
  assert.equal(run(base, { type: 'session/start' }, { type: 'session/pause' }, final).segments.length, 0);
});

test('correcting a line keeps the first recognised text and ignores blanks', () => {
  const s = run(base, { type: 'session/start' }, partial, { type: 'session/pause' },
    { type: 'segment/edit', id: 's1', text: '  ' },
    { type: 'segment/edit', id: 's1', text: 'Hello friend' },
    { type: 'segment/edit', id: 's1', text: 'Hello, friend' });
  assert.equal(s.segments[0]?.text, 'Hello, friend');
  assert.equal(s.segments[0]?.originalText, 'hello there fiend');
});

test('an engine problem pauses, keeps the words, and clears on resume', () => {
  const s = run(base, { type: 'session/start' }, partial, { type: 'engine', event: { type: 'problem', message: 'No mic' } });
  assert.deepEqual([s.status, s.problem, s.segments.length], ['paused', 'No mic', 1]);
  assert.equal(run(s, { type: 'session/resume' }).problem, null);
});

test('presence works before the recording starts', () => {
  const s = run(base, { type: 'engine', event: { type: 'presence', participantId: 'a', connected: true } });
  assert.equal(s.participants[0]?.connected, true);
});

test('durations', () => {
  assert.equal(formatDuration(65_000), '01:05');
  assert.equal(formatDuration(3_665_000), '1:01:05');
  assert.equal(formatDuration(-1), '00:00');
});

test('mock engine revises words, stops when paused, and does not repeat a cut-off line', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const engine = createMockEngine([
    { id: '1', speakerId: 'a', text: 'We love Munnar a whole lot.', misheard: { word: 'Munnar', as: 'manner' } },
    { id: '2', speakerId: 'a', text: 'Second line here.' },
  ], () => 0);
  let s = base;
  const seen: string[] = [];
  engine.subscribe((event) => {
    if (event.type === 'partial') seen.push(`${event.utterance.stable}|${event.utterance.tentative}`);
    s = reducer(s, { type: 'engine', event });
  });
  s = reducer(s, { type: 'session/start' });
  engine.start();
  for (let i = 0; i < 20; i++) mock.timers.tick(100);
  assert.ok(seen.some((x) => x.includes('manner')));
  engine.pause();
  s = reducer(s, { type: 'session/pause' });
  const count = seen.length;
  for (let i = 0; i < 50; i++) mock.timers.tick(100);
  assert.equal(seen.length, count);
  assert.equal(engine.getLevel(), 0);
  engine.resume();
  s = reducer(s, { type: 'session/resume' });
  for (let i = 0; i < 100; i++) mock.timers.tick(100);
  assert.deepEqual(s.segments.map((x) => x.id), ['1', '2']);
  mock.timers.reset();
});
