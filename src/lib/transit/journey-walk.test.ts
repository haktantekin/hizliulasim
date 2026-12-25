import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RoadPath } from '../maps/road.ts';
import { matchWalkingTurn, walkLocation, type JourneyWalk } from './journey-walk.ts';
import { buildTransitMapModel } from './map-model.ts';

const path: RoadPath = {
  provider: 'mapbox', meters: 300, seconds: 240, warnings: [],
  coordinates: [[41, 29], [41.001, 29], [41.002, 29], [41.002, 29.001]],
  turns: [
    { instruction: 'Devam et', start: 0, end: 2, meters: 220 },
    { instruction: 'Sağa dön', start: 2, end: 3, meters: 80 },
  ],
};

const leg: JourneyWalk = {
  kind: 'walk', mode: 'walking', geometry: path.coordinates, geometryQuality: 'exact',
  departureTime: '09:30', arrivalTime: '09:34', durationMinutes: 4, distanceMeters: 300,
};

test('start from a fresh nearby GPS fix, never use stale, noisy or unrelated positions', () => {
  const fix = { latitude: 41.0001, longitude: 29, recordedAt: 50_000, accuracy: 12 };
  assert.deepEqual(walkLocation(leg, fix, 51_000), [41.0001, 29]);
  assert.equal(walkLocation(leg, fix, 90_000), null);
  assert.equal(walkLocation(leg, { ...fix, accuracy: 120 }, 51_000), null);
  assert.equal(walkLocation(leg, { ...fix, latitude: 38 }, 51_000), null);
  assert.equal(walkLocation(leg, null, 51_000), null);
});

test('progress is along the street, advancing at the intersection and not at the nearest vertex', () => {
  for (const [point, index, meters] of [
    [[41.0005, 29], 0, 165], [[41.0015, 29], 0, 55],
    [[41.002, 29], 1, 80], [[41.002, 29.0005], 1, 40],
  ] as const) {
    const match = matchWalkingTurn(path, [...point]);
    assert.equal(match.index, index);
    assert.equal(match.meters, meters);
    assert.ok(match.distance < 0.1);
  }
  assert.ok(matchWalkingTurn(path, [41.006, 29]).distance > 60);
});

test('highlight the selected street, preserve the rest and return to the complete path', () => {
  const itinerary = {
    durationMinutes: 4, walkingMinutes: 4, transferCount: 0, departureTime: '09:30', arrivalTime: '09:34',
    steps: [leg], keyPoints: [],
    metadata: { dataVersion: 'test', generatedAt: '', serviceDate: '', approximateWalking: false, geometryQuality: 'exact' as const },
  };
  const first = buildTransitMapModel(itinerary, 0, path.turns![0]);
  const second = buildTransitMapModel(itinerary, 0, path.turns![1]);
  assert.deepEqual(first.segments.filter(s => s.highlighted).map(s => s.coordinates), [path.coordinates.slice(0, 3)]);
  assert.deepEqual(second.segments.filter(s => s.highlighted).map(s => s.coordinates), [path.coordinates.slice(2)]);
  assert.ok(first.segments.every(segment => segment.dotted && !segment.dashed));
  assert.equal(first.hasApproximateGeometry, false);
  assert.deepEqual(first.segments.find(s => !s.highlighted)?.coordinates, path.coordinates.slice(2));
  assert.deepEqual(second.segments.find(s => !s.highlighted)?.coordinates, path.coordinates.slice(0, 3));
  assert.notEqual(second.segments[0].color, second.segments[1].color);
  const tiny = buildTransitMapModel(itinerary, 0, { start: 0, end: 1, meters: 1, instruction: 'Devam et' });
  assert.deepEqual(tiny.segments.find(s => s.highlighted)?.coordinates, path.coordinates.slice(0, 3));
  const approximate = buildTransitMapModel({ ...itinerary, steps: [{ ...leg, geometryQuality: 'approximate' }] }, 0);
  assert.equal(approximate.segments[0].dotted, false);
  assert.equal(approximate.segments[0].dashed, true);
  assert.deepEqual(buildTransitMapModel(itinerary, null).bounds, [[41, 29], [41.002, 29.001]]);
  assert.equal(buildTransitMapModel(itinerary, null).segments.length, 1);
});
