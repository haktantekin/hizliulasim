import test from 'node:test';
import assert from 'node:assert/strict';
import { routeCamera, trackingCamera } from './google-tracking-camera.ts';
import { placeJourneyLabel } from './google-journey-labels.ts';

const size = { width: 145, height: 64 };
const viewport = { width: 411, height: 392 };
const controls = { x: 209, y: 346, width: 132, height: 40 };
const legend = { x: 12, y: 316, width: 179, height: 25 };

test('11SA southbound stop labels avoid zoom, location, legend and the other pin', () => {
  for (const x of [18, 110, 205, 312, 395]) {
    const here = { x:x-9, y:134, width:18, height:18 };
    const stop = placeJourneyLabel({x,y:294}, size, viewport, [controls,legend,here], true);
    assert.ok(stop);
    assert.ok(stop.y + stop.height < legend.y);
    assert.ok(stop.x >= 5 && stop.x + stop.width <= viewport.width - 5);
    const me = placeJourneyLabel({ x, y:143 }, {width:72,height:25}, viewport, [controls,legend,stop], false);
    assert.ok(me && me.y + me.height < stop.y);
  }
});

test('a northbound destination uses the space above and flips at the top edge', () => {
  assert.equal(placeJourneyLabel({ x: 290, y: 120 },size,viewport,[],false)?.side, 'above');
  assert.equal(placeJourneyLabel({ x: 290, y: 10 },size,viewport,[],false)?.side, 'below');
});

test('one free side is enough on a short screen', () => {
  const label = placeJourneyLabel({ x:20, y:65 },size,{width:260,height:130},[],false);
  assert.equal(label?.side,'right');
});

test('an impossible fit leaves the name in the journey card instead of covering controls', () => {
  assert.equal(placeJourneyLabel({ x: 88, y: 10 },size,{width:117,height:49},[],true),undefined);
});

test('an offscreen stop is not shown at a different location after panning', () => {
  assert.equal(placeJourneyLabel({x:-10,y:90},size,viewport,[],true),undefined);
});

test('the Galata overview fits again when the alternative routes and warnings shrink the map', () => {
  const sw = { lat: 41.0221, lng: 28.9731 };
  const ne = { lat: 41.0261, lng: 28.9751 };
  const full = routeCamera(sw, ne, 390, 704)!;
  const aboveCard = routeCamera(sw, ne, 390, 370)!;
  assert.equal(full.zoom, 17);
  assert.equal(aboveCard.zoom, 15);
  assert.deepEqual(full.center, aboveCard.center);
  assert.equal(routeCamera(sw, ne, 390, 0), undefined);
  assert.deepEqual(routeCamera(sw, sw, 390, 370), { center: sw, zoom: 15 });
});

test('first camera fits Bakkal and the next 11SA stop without a second tile zoom', () => {
  const from = { lat: 40.97757399, lng: 29.23764003 };
  const to = { lat: 40.97385968, lng: 29.23765224 };
  const pair = {from, to, near: false};
  const view = trackingCamera(pair, viewport.width, viewport.height);
  assert.ok(view);
  // At z16 these latitudes are 229px apart, greater than the 224px
  // available after padding. The next lower integer zoom fits both.
  assert.equal(view.zoom, 15);
  assert.equal(trackingCamera(pair, 411, 410)?.zoom, 16);
  assert.ok(view.center.lat < from.lat && view.center.lat > to.lat);
  assert.deepEqual(trackingCamera({from: to, to: from, near: false}, viewport.width, viewport.height), view);
  assert.equal(trackingCamera(pair, 0, 0), undefined);
  assert.ok(trackingCamera(pair, 200, 125)!.zoom < view.zoom);
  assert.deepEqual(trackingCamera({...pair, near:true}, 411, 392), {center:from, zoom:17});
});

test('horizontal and coincident points always produce a bounded integer zoom', () => {
  const from = { lat: 40.97426, lng: 29.23450 };
  const to = {...from, lng: from.lng + .003 };
  const view = trackingCamera({from, to, near:false}, 411, 392)!;
  assert.equal(view.zoom, 16);
  assert.equal(trackingCamera({from, to:from, near:false}, 411, 392)?.zoom, 19);
});
