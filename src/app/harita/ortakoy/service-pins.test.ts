import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detailZoom, groupPins, movingPinZoom, pinZoom, pinLocation, projectPins } from './service-pins.ts';
import type { Point } from './engine-types.ts';

const points: Point[] = Array.from({ length: 64 }, (_, i) => [29.4 - i * 0.006, 40.8 + i * 0.004]);

test('a long return clusters once before the overview and restores the zoom on interruption', () => {
  let current = detailZoom;
  const changes: number[] = [];
  for (const zoom of [15, 14, 12.5, 11.5, 10, 9, 8]) {
    const level = movingPinZoom(current, zoom, true);
    if (level !== current) changes.push(level);
    current = level;
  }
  assert.deepEqual(changes, [12]);
  assert.equal(movingPinZoom(current, 8.5, false), 8.5);
  assert.equal(movingPinZoom(current, 13.5, false), 13.5);
  assert.equal(movingPinZoom(8.5, detailZoom, true), 8.5);
  assert.equal(movingPinZoom(8.5, detailZoom, false), detailZoom);
});

test('the overview preserves every call, both termini and the chosen platform', () => {
  const fixed = [0, 26, 63];
  const groups = groupPins(points, pinZoom(8.42), 34, fixed);
  assert.ok(groups.length < 15);
  assert.deepEqual(groups.flatMap(g => g.members).sort((a, b) => a - b), points.map((_, i) => i));
  for (const i of fixed) assert.deepEqual(groups.find(g => g.members.includes(i))?.members, [i]);
  assert.deepEqual(groups, groupPins(points, pinZoom(8.05), 34, fixed));
  assert.equal(groupPins(points, detailZoom, 34, fixed).length, points.length);
});

test('at street zoom stop indices stay in route order as the selection changes', () => {
  const route = [...points, points[0]];
  const singles = groupPins(route, detailZoom, 34, [-1]);
  assert.deepEqual(singles.map(g => g.members), route.map((_, i) => [i]));
  for (const selected of [0, 6, 33, route.length - 1]) {
    assert.deepEqual(groupPins(route, detailZoom, 34, [0, selected, route.length - 1]), singles);
    assert.equal(singles[selected].point, route[selected]);
  }
});

test('coincident vehicles expand and the active one stays selectable', () => {
  const same = Array<Point>(14).fill([29.1, 41]);
  const groups = groupPins(same, 9, 52, [4]);
  assert.deepEqual(groups.map(g => g.members.length), [13, 1]);
  assert.equal(groups[0].expandTo, detailZoom);
  assert.equal(groupPins(same, groups[0].expandTo, 52, []).length, 14);
  assert.deepEqual(groupPins([], 8, 34, []), []);
});

test('each tap increases zoom and eventually separates near neighbours', () => {
  let zoom = 8;
  for (let tap = 0; tap < 5; tap++) {
    const cluster = groupPins(points, zoom, 52, []).find(g => g.members.length > 1);
    if (!cluster) return;
    assert.ok(cluster.expandTo > zoom);
    zoom = pinZoom(cluster.expandTo);
  }
  assert.fail('zoom did not separate the group');
});

test('service pins stay aligned with the Mercator viewport through pitch and resize', () => {
  const middle = pinLocation([0, 0]);
  const east = pinLocation([90, 0]);
  const north = pinLocation([0, 66.51326044311186]);
  const pins = [middle, east, north];
  const transform = [2, 0, 0, 0, 0, -2, 0, -1, 0, 0, 1, 0, -1, 1, 0, 1.5];
  projectPins(pins, transform, 400, 800);
  assert.equal(middle.x, 200);
  assert.equal(middle.y, 400);
  assert.equal(east.x, 300);
  assert.ok(Math.abs(north.y - 240) < 0.00001);
  projectPins(pins, transform, 800, 400);
  assert.equal(east.x, 600);
  assert.equal(east.y, 200);
  transform[15] = 0.5;
  projectPins(pins, transform, 800, 400);
  assert.equal(middle.x, -Infinity);
  assert.equal(middle.y, -Infinity);
});
