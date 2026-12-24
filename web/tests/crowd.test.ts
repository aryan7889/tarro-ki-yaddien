import assert from 'node:assert/strict';
import { test } from 'node:test';
import { along, below, CLIP, growth, handAt, MOVES, RISE } from '../src/landing/crowd/choreography.ts';

const near = (a: readonly number[], b: readonly number[], what: string) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]!) < 1, `${what}: ${a} is not ${b}`));

test('heads and hands pass through the points measured in the clip', () => {
  for (const m of MOVES) {
    [0, 1.45, CLIP].forEach((t, i) => near(along(m.face, t), m.face[i]!, `${m.id} face at ${t}s`));
    for (const arm of m.arms) { near(handAt(arm, m.face, 0), arm.hand[0], `${m.id} first hand`); near(handAt(arm, m.face, CLIP), arm.hand[2], `${m.id} last hand`); }
  }
});
test('the group only ever grows, to 1.187 times its first size', () => {
  let last = 0;
  for (let t = 0; t <= CLIP + 1; t += 0.05) { assert.ok(growth(t) >= last - 1e-9); last = growth(t); }
  assert.ok(Math.abs(last - 1.187) < 1e-6);
});
test('everyone starts below the screen and has arrived when the clip starts moving', () => {
  MOVES.forEach((m, i) => { assert.ok(m.face[0][1] + below(i, m.depth, 0) > 1080); assert.ok(below(i, m.depth, RISE + 0.15) < 1); });
});
