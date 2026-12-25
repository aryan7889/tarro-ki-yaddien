import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chosenAfter } from '../src/state/wall.ts';

test('the first look starts in the middle', () => {
  assert.equal(chosenAfter([], [], null), null);
  assert.equal(chosenAfter([], ['a'], null), 'a');
  assert.equal(chosenAfter([], ['a', 'b', 'c'], null), 'b');
});

test('new photos do not move anyone away', () => {
  assert.equal(chosenAfter(['a', 'b'], ['a', 'b', 'c', 'd'], 'a'), 'a');
});

test('when the chosen photo is removed, its neighbour takes over', () => {
  assert.equal(chosenAfter(['a', 'b', 'c'], ['a', 'c', 'd'], 'b'), 'c');
  assert.equal(chosenAfter(['a', 'b', 'c'], ['a', 'b'], 'c'), 'b');
  assert.equal(chosenAfter(['a'], [], 'a'), null);
  assert.equal(chosenAfter(['a'], ['z'], 'a'), 'z');
});
