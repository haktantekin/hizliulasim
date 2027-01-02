import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { Coordinate } from './contracts.ts';
import { accessKinds, nearbyAccessPoints, slopeIndex, type Neighborhood } from './nearby-access.ts';
import { walkWarnings, type AccessSnapshot } from './walk-access.ts';

const data: AccessSnapshot = JSON.parse(readFileSync(new URL('../../../public/terrain/istanbul-access-v2.json', import.meta.url), 'utf8'));
const steps = {kind: 'steps' as const, points: [[41, 29], [41.0002, 29]] as Coordinate[], osm: 'way/1'};
const layer: Neighborhood = {kinds: ['steps'], features: [steps], protectedPoints: [], status: () => {}};
function visible(patch: Partial<Neighborhood> = {}, zoom = 16) {
  return nearbyAccessPoints({...layer, ...patch}, [40.99, 28.99, 41.01, 29.01], zoom, 400, 700,
    ([lat, lng]) => ({x: 200 + (lng - 29) * 100000, y: 350 - (lat - 41) * 100000}));
}

test('the four default filters wait for street scale and turn off again on zoom out', () => {
  const scales: boolean[] = [];
  const defaults = { kinds: accessKinds, onStreetScale: (v: boolean) => scales.push(v) };
  assert.deepEqual(accessKinds, ['steps', 'kerb', 'steep', 'ramp']);
  assert.deepEqual(visible(defaults, 13), []);
  assert.equal(visible(defaults, 15).length, 1);
  assert.deepEqual(visible(defaults, 14.99), []);
  assert.deepEqual(scales, [false, true, false]);
});

test('free walk limits pins to enabled, on-screen features at street scale', () => {
  assert.equal(visible().length, 1);
  assert.deepEqual(visible()[0].coordinate, [41.0001, 29]);
  assert.equal(visible()[0].chair, 'Rampa bilgisi yok');
  assert.deepEqual(visible({kinds: ['ramp']}), []);
  assert.deepEqual(visible({}, 14), []);
  assert.deepEqual(visible({features: [{...steps, points: [[41.009,29]]}]}), []);
  assert.deepEqual(visible({features: [{...steps, points: [[42, 29]]}]}), []);
});

test('a mapped ramp is selectable alone and keeps separate mobility information', () => {
  const features = [{...steps, chairRamp: 'yes', stroller: 'no'}];
  const points = visible({features, kinds: ['ramp','steps']});
  assert.equal(points.length, 1);
  assert.equal(points[0].kind, 'ramp');
  assert.equal(points[0].chair, 'Rampa kayıtlı');
  assert.equal(points[0].stroller, 'Uygun değil');
  assert.equal(visible({features, kinds: ['ramp']}).length, 1);
  assert.equal(visible({features})[0].kind, 'steps');
});

test('route warning takes priority, even when the surrounding markers are hidden', () => {
  const warnings = walkWarnings(steps.points, 0, {features: [steps], bbox: data.bbox});
  assert.equal(warnings.length, 1);
  assert.deepEqual(visible({protectedPoints: warnings.map(w => w.coordinate)}), []);
  assert.deepEqual(visible({kinds: []}), []);
  assert.equal(warnings[0].kind, 'steps');
});

test('Istanbul slope file is ordered, view-bounded, optional and density limited', () => {
  const file = readFileSync(new URL('../../../public/terrain/istanbul-slopes-v1.bin', import.meta.url));
  const slopes = slopeIndex(Uint8Array.from(file).buffer);
  assert.throws(() => slopeIndex(new ArrayBuffer(14)));
  for (let i = 4; i < slopes.byteLength; i += 10) {
    assert.ok(slopes.getUint16(i + 8, true) >= 100);
    if (i > 4) assert.ok(slopes.getInt32(i, true) >= slopes.getInt32(i - 10, true));
  }
  const points = nearbyAccessPoints({...layer, slopes, kinds:['steep']}, [41.027,28.977,41.032,28.983], 16, 400, 700,
    ([lat, lng]) => ({x: 200 + (lng - 28.98) * 80000, y: 350 - (lat - 41.03) * 80000}));
  assert.ok(points.length > 0 && points.length <= 36);
  for (const {coordinate:[lat,lng],kind} of points) {
    assert.equal(kind, 'steep');
    assert.ok(lat >= 41.027 && lat <= 41.032 && lng >= 28.977 && lng <= 28.983);
  }
  assert.equal(visible({slopes}).length, 1);
});
