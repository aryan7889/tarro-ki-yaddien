import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chance, columnsFor, hang, linked, mixed, readerOf, type Kind, type Sized } from '../src/board/layout.ts';

const KINDS: Kind[] = ['missed', 'detail', 'gap', 'different', 'open'];
const notes = (n: number) => Array.from({ length: n }, (_, i) => ({
  id: i, important: i % 7 === 3, kind: KINDS[i % 5]!, text: 'x'.repeat(10 + (i * 37) % 120), points: [{ text: 'x'.repeat(30) }, { text: 'y'.repeat(50) }], between: null,
}) satisfies Sized & { id: number; important: boolean });

test('every note hangs exactly once, on any screen', () => {
  for (const n of [0, 1, 2, 5, 23]) for (const width of [320, 700, 1000, 1500]) {
    const columns = columnsFor(width, n), hung = hang(mixed(notes(n)), columns);
    assert.equal(hung.length, columns);
    assert.deepEqual(hung.flatMap((c) => c.notes).map((x) => x.id).sort((a, b) => a - b), notes(n).map((x) => x.id));
  }
  assert.equal(columnsFor(375, 9), 1);
});

test('important notes come first, and the columns stay even', () => {
  assert.ok(mixed(notes(20)).slice(0, 3).every((n) => n.important));
  const sizes = hang(mixed(notes(23)), 4).map((c) => c.notes.length);
  assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 3, String(sizes));
});

test('a note always hangs the same way, within its limits', () => {
  for (let i = 0; i < 200; i++) { const n = chance(`key${i}`, 2, -26, 26); assert.ok(n >= -26 && n <= 26); assert.equal(n, chance(`key${i}`, 2, -26, 26)); }
  assert.ok(new Set(Array.from({ length: 50 }, (_, i) => chance(`key${i}`, 2, -26, 26))).size > 15);
});

test('a thread joins only notes about the same words', () => {
  const note = (key: string, ...ids: string[]) => ({ key, points: ids.map((id) => ({ id })) });
  assert.deepEqual(linked([note('a', 'p1', 'p2'), note('b', 'p3'), note('c', 'p2')]), [['a', 'c']]);
});

test('two versions never become the same in translation', () => {
  const points = [{ text: 'at noon' }, { text: 'in the afternoon' }], same = () => 'X', apart = (t: string) => `ur ${t}`;
  assert.equal(readerOf({ kind: 'different', points }, same)('at noon'), 'at noon');
  assert.equal(readerOf({ kind: 'different', points }, apart)('at noon'), 'ur at noon');
  assert.equal(readerOf({ kind: 'missed', points }, same)('at noon'), 'X');
});
