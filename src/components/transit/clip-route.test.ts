import test from 'node:test';
import assert from 'node:assert/strict';
import { routeWorldWidth, sameRouteScale } from './google-route-scale.ts';
import { clipRoute } from './clip-route.ts';

test('route crosses the entire viewport with both endpoints outside', () => {
  assert.deepEqual(clipRoute([{x:-1200,y:10},{x:200,y:10}], 80, 40),
    [{offset:1200, path:[{x:0,y:10},{x:80,y:10}]}]);
});

test('preserve phase after leaving and re-entering, without a diagonal shortcut', () => {
  const points = [{x:5,y:5},{x:15,y:5},{x:15,y:9},{x:5,y:9}];
  assert.deepEqual(clipRoute(points, 10, 10), [
    {offset:0, path:[points[0],{x:10,y:5}]},
    {offset:19, path:[{x:10,y:9},points[3]]},
  ]);
});

test('parallel lines outside, corner touches and repeated vertices', () => {
  assert.deepEqual(clipRoute([{x:0,y:-1},{x:3,y:-1}], 10, 10), []);
  assert.deepEqual(clipRoute([{x:1,y:-1},{x:-1,y:1}], 10, 10), []);
  const points = [{x:0,y:11},{x:0,y:6},{x:0,y:6},{x:5,y:0}];
  assert.deepEqual(clipRoute(points, 10, 10),
    [{offset:1,path:[{x:0,y:10},points[1],points[3]]}]);
});

test('moving the pane keeps the original projection and visible dash offsets', () => {
  const points = [{x:0,y:0}, {x:60,y:0}, {x:60,y:12}, {x:0,y:12}];
  const saved = structuredClone(points);
  for (const [dx,dy] of [[-18,2],[-42,-4],[24,7],[200,300],[-18,2]]) {
    const moved = saved.map(p => ({x:p.x+dx, y:p.y+dy}));
    assert.deepEqual(clipRoute(points, 30, 20, dx, dy), clipRoute(moved, 30, 20));
  }
  assert.deepEqual(points, saved);
});


test('zoom cache follows the drawn Google overlay, including after a pan or an interrupted zoom', () => {
  let origin = 120, width = 2 ** 22;
  const projection = { fromLatLngToDivPixel: ({ lng }: { lng: number }) =>
    ({ x: origin + (lng - 28.31) * width / 360 }) };
  const initial = routeWorldWidth(projection)!;
  assert.ok(sameRouteScale(initial, width));
  origin = -15400.14;
  assert.ok(sameRouteScale(initial, routeWorldWidth(projection)!));
  for (const factor of [0.5, 1.134, 2]) {
    width = 2 ** 22 * factor;
    const current = routeWorldWidth(projection)!;
    assert.ok(!sameRouteScale(initial, current));
    assert.ok(sameRouteScale(width, current));
  }
  assert.equal(routeWorldWidth({ fromLatLngToDivPixel: () => null }), undefined);
});
