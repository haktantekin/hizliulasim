import { test } from 'node:test';
import assert from 'node:assert/strict';
import { geometryBudget, recentGeometry } from './line-reuse.ts';

test('a returned street belongs to the scene, never to both the cache and the scene', () => {
  const released: string[] = [];
  const cache = recentGeometry<string>(value => released.push(value));
  cache.put('street', 'buffer', geometryBudget);
  assert.equal(cache.take('street'), 'buffer');
  assert.equal(cache.has('street'), false);
  cache.clear();
  assert.deepEqual(released, []);
  cache.put('street', 'buffer', geometryBudget);
  cache.clear();
  cache.clear();
  assert.deepEqual(released, ['buffer']);
});

test('packed buildings and recycled streets share one byte limit, including replacement', () => {
  const released: string[] = [];
  const cache = recentGeometry<string>(value => released.push(value), 10);
  cache.put('road', 'old', 7);
  cache.put('block', 'roof', 3);
  cache.put('road', 'fresh', 5);
  assert.deepEqual(released, ['old']);
  cache.put('other', 'new', 5);
  assert.deepEqual(released, ['old', 'roof']);
  cache.put('bad', 'too big', 11);
  assert.equal(cache.has('bad'), false);
  assert.equal(cache.take('road'), 'fresh');
  cache.clear();
  assert.deepEqual(released, ['old', 'roof', 'too big', 'new']);
});

test('even tiny street buffers have a fixed object limit', () => {
  const released: number[] = [];
  const cache = recentGeometry<number>(value => released.push(value));
  for (let i = 0; i < 25; i++) cache.put(String(i), i, 1);
  assert.equal(released.length, 7);
  assert.equal(cache.take('0'), undefined);
  cache.clear();
  assert.equal(new Set(released).size, 25);
});
