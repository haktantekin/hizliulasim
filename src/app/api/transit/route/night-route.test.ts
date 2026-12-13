import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { connectionPath, contentPath, decoyStopPath, destinationStopPath, fixtureStorage, originStopPath } from '../test-storage.ts';
import { createTransitRouteHandler } from './handler.ts';

const evening = '2026-11-10T18:00:00+03:00';

function search(body: Record<string, unknown>, now = evening) {
  const post = createTransitRouteHandler({ night: true, now: () => new Date(now), log: () => {} });
  return post(new Request('https://hizliulasim.com/api/transit/night-route', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      originLat: 41.000987, originLng: 28.999913,
      destinationLat: 41.021234, destinationLng: 29.021234,
      preference: 'fastest', travelMode: 'transit', ...body,
    }),
  }));
}

// The fixture runs only on 10 November. GTFS hour 24 belongs to that service day.
function publishNightTrip(t: TestContext, hour: number, withPrevious = false) {
  const storage = fixtureStorage(t);
  const serviceClass = 'a'.repeat(64);
  const path = connectionPath(hour);
  const departure = hour * 3600 + 5 * 60;
  const publish = (pointer: 'current' | 'previous', version: string) => storage.publish(pointer, version, {
    schemaVersion: 2,
    overrides: {
      [path]: { connections: [{
        departure, arrival: departure + 15 * 60, stopSequence: 1, arrivalStopSequence: 2,
        tripId: 'test-trip', routeId: '0', serviceId: '0', serviceClass,
        patternId: 'c'.repeat(64), shapeId: 'd'.repeat(64), directionId: '0',
        headsign: 'Merkez', fromStopId: '0', toStopId: '1', pickupType: 0, dropOffType: 0,
        mode: 'bus', durationSecondsEstimated: false,
      }] },
    },
    editManifest(manifest) {
      manifest.serviceDateRange.end = '2026-11-11';
      manifest.indexes.connectionBuckets = { [`${serviceClass}-${hour}`]: path };
    },
  });
  publish('current', 'night_test');
  if (withPrevious) publish('previous', 'night_previous');
  return storage;
}

async function expectError(response: Response, status: number, code: string) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal((await response.json()).error.code, code);
}

test('night search uses a dated trip at the 18:00 Istanbul boundary and returns ISO journey times', async (t) => {
  const storage = publishNightTrip(t, 18);
  const response = await search({ departureAt: '2026-11-10T15:00:00Z' });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const { itineraries } = await response.json();
  assert.equal(itineraries.length, 1);
  const [journey] = itineraries;
  assert.equal(journey.metadata.serviceDate, '2026-11-10');
  assert.equal(journey.steps[1].lineCode, 'T1');
  assert.equal(journey.steps[1].departureTime, '18:05');
  assert.equal(journey.departureAt, '2026-11-10T15:00:00.000Z');
  assert.equal(journey.arrivalAt, new Date(journey.arrivalAt).toISOString());
  assert.ok(Date.parse(journey.arrivalAt) > Date.parse('2026-11-10T15:20:00Z'));
  assert.ok(Date.parse(journey.arrivalAt) < Date.parse('2026-11-10T15:21:00Z'));
  assert.equal(storage.reads.some((path) => path.includes('/transfers/') || path.includes('pilot')), false);
});

test('night preflight caps simultaneous reads and drains a failed version before starting fallback', async (t) => {
  const storage = publishNightTrip(t, 18, true);
  storage.files.delete(`versions/night_test/${contentPath}`);
  let active = 0;
  let peak = 0;
  let activeAtFallback = -1;
  storage.readHooks.set('previous.json', () => { activeAtFallback = active; });
  for (const version of ['night_test', 'night_previous']) {
    for (const path of [contentPath, originStopPath, destinationStopPath, decoyStopPath, connectionPath(18)]) {
      if (version === 'night_test' && path === contentPath) continue;
      storage.readHooks.set(`versions/${version}/${path}`, async () => {
        peak = Math.max(peak, ++active);
        await setImmediate();
        active--;
      });
    }
  }
  const response = await search({ departureAt: evening });
  assert.equal(response.status, 200);
  const { metadata } = await response.json();
  assert.equal(metadata.usedFallback, true);
  assert.equal(metadata.dataVersion, 'night_previous');
  assert.equal(activeAtFallback, 0);
  assert.equal(peak, 4);
  assert.equal(storage.reads.includes(`versions/night_test/${connectionPath(18)}`), false);
});

test('24:05 GTFS service can be boarded before or after Istanbul midnight on the original service day', async (t) => {
  publishNightTrip(t, 24);
  for (const departureAt of ['2026-11-10T23:55:00+03:00', '2026-11-11T00:00:00+03:00']) {
    const response = await search({ departureAt });
    assert.equal(response.status, 200);
    const { itineraries: [journey] } = await response.json();
    assert.equal(journey.metadata.serviceDate, '2026-11-10');
    assert.equal(journey.steps[1].departureTime, '00:05');
    assert.equal(journey.steps[1].arrivalTime, '00:20');
    assert.equal(journey.departureAt, new Date(departureAt).toISOString());
    assert.ok(Date.parse(journey.arrivalAt) > Date.parse('2026-11-11T00:20:00+03:00'));
  }
});

test('night search does not reuse a missed trip or repeat it on an inactive date', async (t) => {
  publishNightTrip(t, 18);
  for (const departureAt of ['2026-11-10T18:06:00+03:00', '2026-11-11T18:00:00+03:00']) {
    await expectError(await search({ departureAt }), 404, 'NO_ROUTE');
  }
});

test('night search does not suggest departures beyond the 150-minute horizon', async (t) => {
  publishNightTrip(t, 21);
  await expectError(await search({ departureAt: evening }), 404, 'NO_ROUTE');
});

test('a missing snapshot or an uncovered date is reported as unavailable service', async (t) => {
  const storage = fixtureStorage(t);
  await expectError(await search({ departureAt: evening }), 503, 'DATA_UNAVAILABLE');
  storage.publish('current', 'calendar_test');
  await expectError(await search({ departureAt: '2026-11-11T04:59:00+03:00' }), 503, 'DATA_UNAVAILABLE');
});

test('night search rejects malformed, past, daytime, arrive-by and unsupported requests before reading data', async (t) => {
  const storage = fixtureStorage(t);
  for (const body of [
    { departureAt: '2026-11-10T24:05:00+03:00' },
    { departureAt: '2026-11-10T02:30:00+03:00' },
    { departureAt: '2026-11-11T02:00:00Z' }, // 05:00 in Istanbul
    { departureAt: '2026-11-11T17:59:59+03:00' },
    { arrivalAt: '2026-11-10T21:00:00+03:00' },
    { departureAt: evening, travelMode: 'walking' },
    { departureAt: evening, preference: 'less-walking' },
  ]) {
    await expectError(await search(body), 400, 'INVALID_REQUEST');
  }
  assert.deepEqual(storage.reads, []);
});
