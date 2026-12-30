import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromGeojsonVt } from '@maplibre/vt-pbf';
import { anchor, approach, flight, footprint, geographic, lens, panFrame, routeBounds, visibleCell, world } from './line-camera.ts';
import { Batch, stride, tileMesh, treeMesh } from './line-mesh.ts';

const start = { x: 0.5814, y: 0.375, zoom: 16.7, pitch: 0.49, angle: 0 };
const end = { ...start, x: 0.5802, y: 0.3749 };
const near = (x: number, y: number) => assert.ok(Math.abs(x - y) < 1e-6, x + ' vs ' + y);

test('route culling respects padded corners at street, flight and overview zooms', () => {
  const bounds = routeBounds(lens(start, 411, 914));
  for (const [w, h] of [[411, 914], [914, 411]]) {
    for (const pitch of [0, 0.49, 0.84]) for (const angle of [-1.91, 0, 0.77, 2.8]) {
      for (const zoom of [8, 11.2, 13, 16.7, 19]) {
        const view = lens({ ...start, zoom, pitch, angle }, w, h);
        assert.equal(routeBounds(view, bounds), bounds);
        const points = view.corners(12);
        for (const [a, b] of view.corners(6)) {
          assert.ok(bounds.west <= a && bounds.east >= a && bounds.north <= b && bounds.south >= b);
        }
        const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
        assert.ok(Math.abs(bounds.west - Math.min(...xs)) < 1e-12);
        assert.ok(Math.abs(bounds.east - Math.max(...xs)) < 1e-12);
        assert.ok(Math.abs(bounds.north - Math.min(...ys)) < 1e-12);
        assert.ok(Math.abs(bounds.south - Math.max(...ys)) < 1e-12);
      }
    }
  }
});

test('street anchors and pan offsets round-trip through both axes at every pitch', () => {
  const point = world([29.261, 40.845]);
  const [lng, lat] = geographic(point);
  near(lng, 29.261);
  near(lat, 40.845);
  for (const pitch of [0, 0.49, 0.84])
    for (const angle of [0, 0.57, -1.03]) {
      const centered = anchor({ ...start, angle, pitch }, point, 384, 832, 0, -175);
      const view = lens(centered, 384, 832);
      const pos = view.project(...point);
      near(pos.x, 192);
      near(pos.y, 241);
      for (const [px, py] of [
        [0, 40],
        [-105, 0],
        [128, -277],
      ]) {
        const [u, v] = view.offset(px, py);
        const p = view.project(view.x + u, view.y + v);
        near(p.x, 192 + px);
        near(p.y, 416 + py);
      }
    }
});

test('distant hops reach the city backdrop and interruptions start at the current frame', () => {
  const hop = flight(start, end, 384);
  assert.deepEqual(hop(0), start);
  assert.deepEqual(hop(1), end);
  assert.ok(!footprint(lens(hop(0.5), 384, 832)).length);
  const at = hop(0.73);
  assert.deepEqual(flight(at, start, 384)(0), at);
  const near = flight(start, { ...start, x: start.x + 0.000001 }, 384);
  assert.equal(near(0.5).zoom, start.zoom);
});

test('only destination tiles cover a distant stop, the overview needs no street geometry', () => {
  const cells = footprint(lens(start, 384, 832));
  const target = footprint(lens(end, 384, 832));
  assert.ok(cells.some((c) => c.blocks && c.z === 16));
  assert.ok(cells.some((c) => !c.blocks && c.z === 15));
  assert.ok(target.every((cell) => !cells.some((c) => c.key === cell.key)));
  assert.equal(new Set(cells.map((c) => c.key)).size, cells.length);
  assert.equal(footprint(lens({ ...start, zoom: 10 }, 384, 832)).length, 0);
});

test('the same upload batch draws real wall heights, roof and tree crowns without retaining the previous tile', () => {
  const batch = new Batch();
  const tile = fromGeojsonVt({
    buildings: {
      features: [
        {
          id: 3,
          type: 3,
          tags: { kind: 'building', height: 13 },
          geometry: [
            [
              [10, 10],
              [90, 10],
              [90, 90],
              [10, 90],
              [10, 10],
            ],
          ],
        },
      ],
    },
  });
  const cell = footprint(lens(start, 384, 832)).find((c) => c.blocks)!;
  tileMesh(batch, cell, Uint8Array.from(tile).buffer, 410);
  assert.equal(batch.size, 30);
  const buffer = batch.view().buffer;
  const heights = new Int16Array(buffer);
  assert.equal(heights[4], 0);
  assert.equal(heights[4 + (2 * stride) / 2], 13 * 16);
  treeMesh(batch, [[0, 0, 15]]);
  assert.equal(batch.view().buffer, buffer);
  assert.ok(batch.size > 30);
  treeMesh(batch, []);
  assert.equal(batch.view().length, 0);
});

test('a slow street opens on the city map before finishing on the target roads', () => {
  const preview = { ...end, zoom: 10.8 };
  const step = approach(start, end, 384, preview);
  assert.deepEqual(step(0, false).view, start);
  assert.deepEqual(step(480, false), { view: preview, done: false, pause: true });
  assert.deepEqual(step(5100, true).view, preview);
  assert.deepEqual(step(5290, true), { view: end, done: true, pause: false });
});

test('cached stops and nearby hops do not wait for buildings', () => {
  const cached = approach(start, end, 384, { ...end, zoom: 10.8 });
  assert.deepEqual(cached(0, true).view, start);
  assert.equal(cached(480, true).done, true);
  const near = approach(start, end, 384);
  near(0, false);
  assert.equal(near(480, false).done, true);
  const early = approach(start, end, 384, { ...end, zoom: 10.8 });
  early(0, false);
  const partial = early(180, false);
  assert.deepEqual(early(180, true).view, partial.view);
  assert.equal(early(480, true).done, true);
});

test('reduced motion keeps the stop on the overview without flying over missing streets', () => {
  const preview = { ...end, zoom: 10.8 };
  const step = approach(start, end, 384, preview, true);
  assert.deepEqual(step(0, false), { view: preview, done: false, pause: true });
  assert.deepEqual(step(3000, true), { view: end, done: true, pause: false });
});

test('keep every visible cell on a tilted arrival but skip the previous neighbourhood', () => {
  for (const zoom of [11, 14.8, 16.7, 19]) {
    for (const angle of [0, 0.81, 2.31]) {
      const view = lens({ ...start, zoom, angle, pitch: 0.84 }, 411, 914);
      for (const cell of footprint(view)) {
        assert.ok(visibleCell(view, cell));
        assert.equal(visibleCell(view, { ...cell, x: cell.x + 32 }), false);
      }
    }
  }
});

test('a pan absorbs batched touch updates and ends at the precise finger position', () => {
  const origin = world([29.261, 40.845]);
  for (const angle of [0, 1.1]) {
    const view = lens({ ...start, angle, x: origin[0], y: origin[1] }, 411, 914);
    const to = anchor(view, origin, 411, 914, 75, -86);
    const first = panFrame(view, origin, 75, -86, true);
    assert.ok(first.pending);
    near(Math.hypot(to.x - first.x, to.y - first.y) * view.scale, 1.5);
    for (const startAt of [view, lens({ ...start, angle, ...first }, 411, 914)]) {
      const release = panFrame(startAt, origin, 75, -86, false);
      assert.deepEqual(release, { x: to.x, y: to.y, pending: false });
    }
    assert.equal(panFrame(view, origin, 0, 0, true).pending, false);
  }
});
