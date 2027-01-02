import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { fixtureStorage, checkedAt } from '../test-storage.ts';
import { createTransitRouteHandler } from './handler.ts';
import { requestTransitRoutes, TransitRouteError } from '../../../../lib/transit/client.ts';
import type { TransitItinerary } from '../../../../lib/transit/contracts.ts';

const now = () => new Date(checkedAt);
function request(mode: string, preference = 'wheelchair', end = [41.02422, 28.97396]) {
  return new Request('http://localhost/api/transit/route', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-HU-Map': 'google' },
    body: JSON.stringify({
      originLat: 41.0238,
      originLng: 28.9736,
      destinationLat: end[0],
      destinationLng: end[1],
      departureAt: '2026-11-10T07:00:00Z',
      travelMode: mode,
      preference,
    }),
  });
}

test('the client rejects a missing assessment, a mismatched profile or an out-of-bounds turn', async (t) => {
  const handler = createTransitRouteHandler({ now, log: () => {} });
  const result = await (await handler(request('walking'))).json();
  t.mock.method(globalThis, 'fetch', async () => Response.json(result));
  const load = () =>
    requestTransitRoutes({
      origin: [41.0238, 28.9736],
      destination: [41.02422, 28.97396],
      preference: 'wheelchair',
      travelMode: 'walking',
      departureAt: now(),
    });
  assert.equal((await load()).itineraries.length, 1);
  const step = result.itineraries[0].steps[0];
  step.mobility.profile = 'stroller';
  await assert.rejects(load, TransitRouteError);
  step.mobility.profile = 'wheelchair';
  step.mobility.turns[0].end = step.geometry.length;
  await assert.rejects(load, TransitRouteError);
  delete step.mobility;
  await assert.rejects(load, TransitRouteError);
});

test('both preferences use the city graph instead of generic Google or Mapbox paths, including in all modes on a transit outage', async (t) => {
  const storage = fixtureStorage(t);
  const handler = createTransitRouteHandler({
    now,
    log: () => {},
    walkingRoute: () => {
      throw Error('unsafe fallback');
    },
  });
  for (const p of ['wheelchair', 'stroller']) {
    const response = await handler(request('walking', p));
    assert.equal(response.status, 200);
    const { itineraries } = await response.json();
    const step = itineraries[0].steps[0];
    assert.equal(step.mobility.profile, p);
    assert.equal(step.geometryQuality, 'exact');
    assert.ok(step.distanceMeters > 200);
    assert.ok(step.mobility.turns.length > 1);
  }
  assert.equal(storage.reads.length, 0);
  assert.equal((await handler(request('walking', 'wheelchair', [41.2, 30.2]))).status, 404);
  assert.equal((await handler(request('walking', 'anything'))).status, 400);
  const fallback = await handler(request('transit'));
  assert.equal(fallback.status, 200);
  assert.equal((await fallback.json()).itineraries[0].metadata.walkOnlyReason, 'unavailable');
  assert.equal((await handler(request('bus'))).status, 503);
});

test('sidewalk gaps must be valid, non-navigable and confined to walking previews', async (t) => {
  const handler = createTransitRouteHandler({ now, log: () => {} });
  const query = {
    origin: [41.00214, 28.86194] as [number, number],
    destination: [41.00368, 28.86632] as [number, number],
    travelMode: 'walking' as const, preference: 'wheelchair' as const, departureAt: now(),
  };
  const response = await handler(new Request('http://localhost/api/transit/route', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      originLat: query.origin[0], originLng: query.origin[1],
      destinationLat: query.destination[0], destinationLng: query.destination[1],
      travelMode: query.travelMode, preference: query.preference, departureAt: checkedAt,
    }),
  }));
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.metadata.usedFallback, true);
  t.mock.method(globalThis, 'fetch', async () => Response.json(payload));
  const load = () => requestTransitRoutes(query);
  const leg = payload.itineraries[0].steps[0];
  assert.deepEqual(leg.mobility.turns, []);
  assert.ok(leg.mobility.sidewalkGaps.length > 0);
  assert.equal((await load()).itineraries.length, 1);
  leg.mobility.verified = true;
  await assert.rejects(load, TransitRouteError);
  delete leg.mobility.verified;
  await assert.rejects(requestTransitRoutes({ ...query, travelMode: 'transit' }), TransitRouteError);
  leg.mobility.turns.push({ instruction: 'Devam edin', start: 0, end: leg.geometry.length - 1, meters: 100 });
  await assert.rejects(load, TransitRouteError);
  leg.mobility.turns = [];
  leg.mobility.sidewalkGaps[0].end = leg.geometry.length;
  await assert.rejects(load, TransitRouteError);
});

test('a scheduled bus is timed using the two actual detours, not straight-line estimates', async (t) => {
  const grid: Record<string, string> = {},
    transfers: Record<string, string> = {},
    stops: Record<string, string> = {},
    overrides: Record<string, unknown> = {};
  function add(stopId: string, cell: string, latitude: number, longitude: number) {
    const hash = createHash('sha256').update(cell).digest('hex');
    const path = 'stops-grid/' + hash + '.json.gz',
      transfer = 'transfers/' + hash + '.json.gz';
    stops[stopId] = path;
    grid[cell] = path;
    transfers[cell] = transfer;
    overrides[path] = {
      cell,
      precision: 0.01,
      stops: [{ stopId, stopCode: '10' + stopId, name: 'Durak ' + stopId, latitude, longitude }],
    };
    overrides[transfer] = { cell, transfers: [] };
  }
  add('0', '4102_2897', 41.02422, 28.97396);
  add('1', '4099_2905', 40.99531, 29.05315);
  fixtureStorage(t).publish('current', 'mobility_test', {
    schemaVersion: 2,
    overrides,
    editManifest(manifest) {
      Object.assign(manifest.indexes, { stopGrid: grid, stops, transfers });
    },
  });
  let timed = 0;
  const logs: object[] = [];
  const handler = createTransitRouteHandler({
    now,
    log: (entry) => logs.push(entry),
    timeBuses: async (candidates) => {
      timed = candidates[0].walks[0].seconds;
      return candidates.map((c) => c.itinerary);
    },
  });
  const response = await handler(request('bus', 'wheelchair', [40.99526, 29.05167]));
  assert.equal(response.status, 200, JSON.stringify(logs));
  const itinerary: TransitItinerary = (await response.json()).itineraries[0];
  assert.deepEqual(
    itinerary.steps.map((s) => s.kind),
    ['walk', 'ride', 'walk'],
  );
  assert.ok(timed > 300);
  for (const step of itinerary.steps)
    if (step.kind === 'walk') {
      assert.equal(step.mobility?.profile, 'wheelchair');
      assert.equal(step.geometryQuality, 'exact');
      assert.ok(step.geometry.length > 2);
    }
  assert.equal(itinerary.metadata.approximateWalking, false);
});
