import assert from 'node:assert/strict';
import test from 'node:test';
import type { Coordinate } from './contracts.ts';
import { sortByProximity, stationSuggestions } from './destination-suggestions.ts';
import { formatTransitDistance } from './distance.ts';
import { createPlannerState, reducePlanner } from './presentation.ts';

const salacak = { name: 'Konumum', latitude: 41.02039, longitude: 29.01582 };
const stations = stationSuggestions('Marmaray')!;

test('the generic Marmaray search covers all stations without hijacking a specific destination', () => {
  assert.equal(stations.length, 43);
  assert.equal(new Set(stations.map(s => s.id)).size, 43);
  assert.deepEqual(stationSuggestions('  MARMARAY   İSTASYONLARI '), stations);
  assert.deepEqual(stationSuggestions('Marmaray Durağı'), stations);
  for (const q of ['Marmaray Üsküdar', 'Sirkeci Marmaray', 'Marmaray saatleri', 'Metro']) {
    assert.equal(stationSuggestions(q), undefined);
  }
});

test('ranks all 43 stops from the actual position, preserving the original order for future lookups', () => {
  const ranked = sortByProximity(stations, salacak, new Map());
  assert.equal(ranked[0].description, 'Üsküdar Marmaray İstasyonu');
  assert.ok(ranked[0].distanceMeters! > 600 && ranked[0].distanceMeters! < 660);
  assert.ok(ranked.every((p, i) => !i || p.distanceMeters! >= ranked[i - 1].distanceMeters!));
  for (const station of stations) {
    const [latitude, longitude] = station.coordinate!;
    const [closest] = sortByProximity(stations, { name: 'Konumum', latitude, longitude }, new Map());
    assert.equal(closest.id, station.id);
    assert.equal(closest.distanceMeters, 0);
  }
  assert.equal(stations[0].description, 'Halkalı Marmaray İstasyonu');
  assert.equal(stations.at(-1)?.description, 'Gebze Marmaray İstasyonu');
});

test('ordinary multi-place searches keep ties stable and retain unavailable places without fake distances', () => {
  const raw = ['unknown', 'far', 'near', 'tied', 'invalid'].map(id => ({ id, description: id }));
  const coordinates = new Map<string, Coordinate>([
    ['far', [41.09, 29]], ['near', [41.02, 29.016]], ['tied', [41.02, 29.016]], ['invalid', [NaN, 29]],
  ]);
  const sorted = sortByProximity(raw, salacak, coordinates);
  assert.deepEqual(sorted.map(p => p.id), ['near', 'tied', 'far', 'unknown', 'invalid']);
  assert.equal(sorted[3].distanceMeters, undefined);
  assert.equal(sorted[4].distanceMeters, undefined);
  assert.deepEqual(sortByProximity(raw, salacak, new Map()), raw);
  assert.equal(sortByProximity(raw, { ...salacak, latitude: NaN }, coordinates), raw);
});

test('the closest option is never automatically selected, choosing by id resolves the correct station', () => {
  const initial = createPlannerState({ destinationQuery: 'Marmaray' });
  const choices = reducePlanner(initial, { type: 'suggestions', role: 'destination', id: initial.serial, predictions: stations });
  const locating = reducePlanner(choices, { type: 'locate', role: 'origin' });
  const ready = reducePlanner(locating, { type: 'resolve-location', role: 'origin', id: locating.serial, value: salacak });
  assert.equal(ready.route.kind, 'idle');
  assert.equal(ready.destination.value, null);
  const [closest] = sortByProximity(stations, salacak, new Map());
  const chosen = reducePlanner(ready, { type: 'choose-place', role: 'destination', placeId: closest.id });
  assert.equal(chosen.destination.lookup.kind, 'details');
  assert.deepEqual(chosen.destination.lookup.prediction.coordinate, closest.coordinate);
  const [latitude, longitude] = closest.coordinate!;
  const route = reducePlanner(chosen, {
    type: 'resolve-location', role: 'destination', id: chosen.serial,
    value: { name: closest.description, latitude, longitude },
  }).route;
  assert.equal(route.kind, 'loading');
  assert.equal(route.destination.name, 'Üsküdar Marmaray İstasyonu');
});

test('distances use Turkish metres and kilometres', () => {
  assert.equal(formatTransitDistance(0), '0 m');
  assert.equal(formatTransitDistance(321.15), '321 m');
  assert.equal(formatTransitDistance(1000), '1 km');
  assert.equal(formatTransitDistance(2350), '2,4 km');
});
