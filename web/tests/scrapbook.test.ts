import assert from 'node:assert/strict';
import test from 'node:test';
import { notesPages, roomFor, type BookPoint, type Section, type Sorted } from '../src/scrapbook/pages.ts';

const points = (n: number, letters = 40): BookPoint[] => Array.from({ length: n }, (_, i) => ({ ref: `p${i + 1}`, text: 'x'.repeat(letters), clip_url: `/${i}` }));
const sort = (...pages: Section[]): Sorted => Object.fromEntries(pages.map((page, i) => [`p${i + 1}`, { page, drawings: [] }]));
const refs = (pages: ReturnType<typeof notesPages>) => pages.flatMap((p) => [...p.left, ...p.right].map((x) => x.ref));

test('every point is in the book exactly once, for any story and any screen', () => {
  for (let n = 1; n <= 40; n++) for (const letters of [10, 70, 130]) for (const wide of [true, false]) {
    const pages = notesPages(points(n, letters), null, wide);
    assert.deepEqual(refs(pages), points(n).map((p) => p.ref));
    for (const p of pages) assert.ok(p.right.length && p.left.length <= 2 && p.right.length <= (wide ? 4 : 2), `${n} ${letters} ${wide}`);
  }
});

test('pages follow the sorting, and a page without content does not exist', () => {
  const pages = notesPages(points(4), sort('thoughts', 'memories', 'memories', 'remember'), true);
  assert.deepEqual(pages.map((p) => p.title), ['Important memories', 'My thoughts', 'Worth remembering']);
  assert.deepEqual(refs(pages), ['p2', 'p3', 'p1', 'p4']);
});

test('a point that was not sorted is still shown', () => {
  const pages = notesPages(points(3), sort('shared'), true);
  assert.deepEqual(pages.map((p) => [p.title, p.left.length + p.right.length]), [['What I shared', 1], ['My story', 2]]);
});

test('wide letters get more room, other letters the same as before', () => {
  assert.equal(roomFor('The train stopped'), 17);
  assert.equal(roomFor('ट्रेन रुकी'), 'ट्रेन रुकी'.length);
  assert.ok(roomFor('ട്രെയിൻ നിന്നു') > 'ട്രെയിൻ നിന്നു'.length * 1.3);
});
