import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dragPosition, readPosition } from './mobilePosition.ts';

const origin = { x: 329, y: 692 };
const travel = { x: 341, y: 771 };

test('a tap with minor finger jitter does not move the assistant', () => {
  assert.equal(dragPosition(origin, { x: 3, y: -4 }, travel, false), null);
  assert.notEqual(dragPosition(origin, { x: 0, y: 0 }, travel, true), null);
});
test('the launcher follows the exact displacement and does not snap to a side', () => {
  const pos = dragPosition(origin, { x: -213, y: -372 }, travel, false);
  assert.deepEqual(pos, { x: 116 / 341, y: 320 / 771 });
  assert.deepEqual(readPosition(JSON.stringify(pos)), pos);
});
test('dragging outside the viewport produces bounded relative coordinates', () => {
  assert.deepEqual(dragPosition(origin, { x: -900, y: 1000 }, travel, false), { x: 0, y: 1 });
  assert.deepEqual(dragPosition(origin, { x: 450, y: -850 }, travel, false), { x: 1, y: 0 });
});
test('missing or corrupt storage falls back to bottom right', () => {
  for (const value of [null, '', 'null', '{', '{}', '{"x":"0","y":1}', '{"x":-1,"y":0}', '{"x":0,"y":1.3}'])
    assert.equal(readPosition(value), null);
  assert.deepEqual(readPosition('{"x":0,"y":1}'), { x: 0, y: 1 });
});
