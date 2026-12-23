import { test } from 'node:test';
import assert from 'node:assert/strict';
import { choosePosition } from './mobilePosition.ts';

const anchor = { left: 329, size: 49, bottom: 741, limit: 328, rightSide: true };
test('unchanged over a clear margin above navigation', () => {
  assert.deepEqual(
    choosePosition(anchor, [
      { top: 754, bottom: 812, left: 8, right: 382 },
      { top: 700, bottom: 723, left: 16, right: 300 },
    ]),
    { lift: 0, compact: false },
  );
});
test('clear both the departure disclosure and preceding favorite control', () => {
  const controls = [
    { left: 29, right: 361, top: 631, bottom: 677 },
    { left: 16, right: 374, top: 700, bottom: 768 },
  ];
  assert.deepEqual(choosePosition(anchor, controls), { lift: 116, compact: false });
});
test('use a smaller edge placement when only the final column of times blocks the default position', () => {
  assert.deepEqual(choosePosition(anchor, [{ left: 288, right: 339, top: 342, bottom: 755 }]), {
    lift: 0,
    compact: true,
  });
});
test('map sheet stays clear without moving to the other side', () => {
  const map = { ...anchor, left: 14, rightSide: false };
  assert.deepEqual(choosePosition(map, [{ top: 521, bottom: 753, left: 12, right: 378 }]), {
    lift: 226,
    compact: false,
  });
  assert.equal(choosePosition(map, [{ top: 200, bottom: 753, left: 12, right: 378 }]), null);
});
