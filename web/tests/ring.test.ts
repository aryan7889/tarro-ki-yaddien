import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nearestPlace, photoAt, placeAfterDrag, reachOf } from '../src/state/ring.ts';

test('the ring goes round in both directions', () => {
  assert.deepEqual([-1, 0, 4, 5, 12].map((p) => photoAt(p, 5)), [4, 0, 4, 0, 2]);
  assert.equal(photoAt(-3, 1), 0);
});

test('it takes the shortest turn', () => {
  assert.equal(nearestPlace(0, 4, 5), -1);
  assert.equal(nearestPlace(4, 0, 5), 5);
  assert.equal(nearestPlace(12, 2, 5), 12);
  assert.equal(nearestPlace(-7, 1, 2), -7);
  for (let n = 1; n < 9; n++) for (let i = 0; i < n; i++) assert.equal(photoAt(nearestPlace(17, i, n), n), i);
});

test('no photo is shown twice', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 40].map((n) => reachOf(n, 3)), [0, 1, 1, 1, 2, 2, 3, 3]);
  assert.equal(reachOf(40, 1), 1);
});

test('a flick turns one photo, a nudge turns none', () => {
  assert.equal(placeAfterDrag(3, -40, 300), 4);
  assert.equal(placeAfterDrag(3, 40, 300), 2);
  assert.equal(placeAfterDrag(3, 12, 300), 3);
  assert.equal(placeAfterDrag(3, -620, 300), 5);
});
