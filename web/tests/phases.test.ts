import assert from 'node:assert/strict';
import { test } from 'node:test';
import { derivePhases, scaleFor } from '../src/pixel/phases.ts';

const tape = (status: 'off' | 'recording' | 'saving' | 'ready' | 'empty' | 'failed', saved = 0, total = 0) => ({ status, saved, total });
const states = (f: Parameters<typeof derivePhases>[0]) => derivePhases(f).map((p) => p.state).join(' ');

test('phases follow the recording', () => {
  assert.equal(states({ status: 'ready', people: 1, tape: tape('off') }), 'active upcoming upcoming off off upcoming');
  assert.equal(states({ status: 'live', people: 1, tape: tape('recording') }), 'done active upcoming off off upcoming');
  assert.equal(states({ status: 'paused', people: 1, tape: tape('recording') }), 'done active upcoming off off upcoming');
  assert.equal(states({ status: 'ended', people: 1, tape: tape('saving', 1, 2) }), 'done done active off off upcoming');
  assert.equal(states({ status: 'ended', people: 1, tape: tape('ready') }), 'done done done off off upcoming');
  assert.equal(states({ status: 'ended', people: 1, tape: tape('failed') }), 'done done failed off off upcoming');
});
test('only counted work has progress', () => {
  const at = (s: ReturnType<typeof tape>) => derivePhases({ status: 'ended', people: 2, tape: s }).map((p) => p.progress);
  assert.deepEqual(at(tape('saving', 1, 4)), [undefined, undefined, 0.25, undefined, undefined, undefined]);
  assert.ok(at(tape('ready')).every((p) => p === undefined));
});
test('completed waits for every step, and AI steps can report in', () => {
  const done = { state: 'done', note: 'Done' } as const;
  assert.equal(states({ status: 'ended', people: 1, tape: tape('ready'), understanding: done }), 'done done done done off upcoming');
  assert.equal(states({ status: 'ended', people: 1, tape: tape('ready'), understanding: done, postcards: done }), 'done done done done done done');
});
test('the live scale always leaves room', () => {
  for (const ms of [0, 59_999, 60_000, 599_999, 3_600_000, 90_000_000]) assert.ok(scaleFor(ms) > ms);
});
