import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Coordinate } from './contracts.ts';
import { reviewedNetwork } from './reviewed-network.ts';
import { decisionIndex } from './walk-decisions.ts';

const from: Coordinate = [41, 29], to: Coordinate = [41, 29.002];
const choices = ['stroller', 'wheelchair'] as const;
const clear = { status: 'approved', street: 'Kestirme', coordinate: [41, 29.001], sidewalk: 'present', ramp: 'present' };
const obstacle = { ...clear, ramp: 'absent' };

function fixture(masks = [0, 0, 0, 0, 0, 0], delta = 0.0005) {
  const xy = [41, 29, 41, 29.0004, 41, 29.0016, 41, 29.002, 41 + delta, 29.0004, 41 + delta, 29.0016]
    .map(x => Math.round(1e6 * x));
  const edges = [0, 1, 0, 0, 0, 1, 2, 0, 0, 0, 2, 3, 0, 0, 0, 1, 4, 1, 0, 0, 4, 5, 1, 0, 0, 5, 2, 1, 0, 0];
  return reviewedNetwork({ xy, edges, names: ['Kestirme', 'Yan yol'], reviewMasks: masks },
    { bbox: [40, 28, 42, 30], features: [] }, () => 0);
}

test('only approved decisions may affect the route, and private fields never enter the router', () => {
  assert.equal(decisionIndex({ one: { ...obstacle, status: 'rejected' }, two: { ...obstacle, status: 'pending' } }), undefined);
  assert.throws(() => decisionIndex({ one: { ...obstacle, coordinate: [] } }));
  assert.throws(() => decisionIndex({ one: { ...obstacle, status: 'invalid' } }));
  const index = decisionIndex({ one: { ...clear, note: 'private', id: 'private', updatedAt: 'yesterday' } });
  const [path] = fixture()(from, to, 'stroller', false, false, index);
  assert.deepEqual(path.mobility.approvedPoints, [
    { coordinate: clear.coordinate, street: clear.street, sidewalk: 'present', ramp: 'present' },
  ]);
});

test('confirmed barriers take priority in either direction and profile, only on the reported segment', () => {
  const find = fixture();
  for (const profile of choices) {
    const direct = find(from, to, profile)[0].meters;
    for (const bad of [obstacle, { ...clear, ramp: 'damaged' }, { ...clear, sidewalk: 'interrupted' },
      { ...clear, sidewalk: 'absent' }]) {
      const conflict = decisionIndex({ a: bad, b: clear });
      for (const [a, b] of [[from, to], [to, from]]) {
        const [path] = find(a, b, profile, false, false, conflict);
        assert.ok(path.meters > direct && path.coordinates.some(([y]) => y > 41));
        assert.equal(path.mobility.approvedPoints, undefined);
      }
      assert.ok(find([41, 29.0006], [41, 29.00085], profile, false, false, conflict)[0].meters < 30);
    }
    const nearby = decisionIndex({ a: { ...obstacle, street: 'Yan yol' }, b: { ...obstacle, coordinate: [41.00001, 29.001] } });
    assert.equal(find(from, to, profile, false, false, nearby)[0].meters, direct);
    const both = decisionIndex({ a: obstacle, b: { ...obstacle, street: 'Yan yol', coordinate: [41.0005, 29.001] } });
    assert.deepEqual(find(from, to, profile, true, false, both), []);
    assert.deepEqual(fixture([3, 3, 3, 3, 3, 3])(from, to, profile, true, true, both), []);
  }
});

test('a point may favour a similar alternative without clearing missing evidence or shortening travel time', () => {
  const index = decisionIndex({ a: { ...clear, street: 'Yan yol', coordinate: [41.00002, 29.001] } });
  for (const profile of choices) {
    const find = fixture([3, 0, 0, 0, 0, 0], 0.00002);
    assert.deepEqual(find(from, to, profile, true, false, index), []);
    const [base] = find(from, to, profile, true, true);
    const [preferred] = find(from, to, profile, true, true, index);
    assert.ok(preferred.meters > base.meters && preferred.seconds > base.seconds);
    assert.equal(preferred.mobility.approvedPoints?.length, 1);
    assert.deepEqual(preferred.mobility.sidewalkGaps, base.mobility.sidewalkGaps);
    assert.deepEqual(preferred.mobility.turns, []);
    assert.equal(preferred.mobility.verified, undefined);
    const unknown = fixture([0, 3, 0, 3, 3, 3]);
    assert.deepEqual(unknown(from, to, profile, false, false, decisionIndex({ a: clear })), []);
  }
});
