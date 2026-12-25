import assert from 'node:assert/strict';
import test from 'node:test';
import { fullness, momentsPages, roomOf, type Moment } from '../src/scrapbook/moments.ts';

const moment = (i: number, voices: number, letters: number): Moment => ({
  id: `m${i}`, different: i % 3 === 1, not_told: i % 2 ? ['x', 'y'] : [],
  points: Array.from({ length: voices }, (_, v) => ({ id: `m${i}v${v}`, member_id: `p${v}`, text: 'x'.repeat(letters), clip_url: '' })),
});

test('every moment and every voice is in the shared book exactly once, in order', () => {
  for (const n of [1, 2, 7, 20]) for (const voices of [1, 2, 4, 13]) for (const letters of [15, 60, 160]) for (const wide of [true, false]) for (const height of [0, 560]) {
    const room = roomOf(wide, height);
    const moments = Array.from({ length: n }, (_, i) => moment(i, voices, letters)), pages = momentsPages(moments, wide, room);
    const slips = pages.flatMap((p) => [...p.left, ...p.right]);
    assert.deepEqual(slips.flatMap((s) => s.points.map((p) => p.id)), moments.flatMap((m) => m.points.map((p) => p.id)));
    assert.equal(slips.filter((s) => s.not_told.length).length, moments.filter((m) => m.not_told.length).length);
    for (const p of pages) for (const half of [p.left, p.right]) assert.ok(half.length <= 1 || fullness(half, room) <= 1, 'too full');
    for (const p of pages) assert.ok(p.left.length && (wide || !p.right.length));
  }
});
