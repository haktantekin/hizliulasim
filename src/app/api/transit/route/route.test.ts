import assert from 'node:assert/strict';
import { dirname } from 'node:path';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';
import { transpileConfig } from 'next/dist/build/next-config-ts/transpile-config.js';
import {
  checkedAt, connectionPath, contentPath, decoyStopPath, destinationStopPath,
  fixtureStorage, originStopPath, shapePath,
} from '../test-storage.ts';
import { createTransitRouteHandler } from './handler.ts';
import { dynamic, POST, runtime } from './route.ts';
import type { TransitItinerary, TransitManifest, TransitRouteRequest } from '../../../../lib/transit/contracts.ts';
import { fallbackIstanbulkartTariff, fallbackMinibusDistanceTariff } from '../../../../data/transit/istanbul-fares.ts';
import { buildWalkingItinerary } from '../../../../lib/transit/walking-route.ts';
import { googleTransitItinerary, rankRoutes } from '../../../../lib/maps/google-transit.ts';
import { mobilityLevel } from '../../../../lib/transit/mobility.ts';

const params: Record<string, unknown> = {
  originLat: 41.000987, originLng: 28.999913,
  destinationLat: 41.021234, destinationLng: 29.021234,
  departureAt: '2026-11-10T07:00:00Z', preference: 'fastest',
  travelMode: 'transit',
};
const now = () => new Date(checkedAt);
const routeRequest = (
  edit?: (body: Record<string, unknown>) => void,
  options: { method?: string; contentType?: string | null; rawBody?: string; contentLength?: string } = {},
) => {
  const body = { ...params };
  edit?.(body);
  const method = options.method ?? 'POST';
  const headers = new Headers();
  if (options.contentType !== null) headers.set('Content-Type', options.contentType ?? 'application/json');
  if (options.contentLength !== undefined) headers.set('Content-Length', options.contentLength);
  return new Request('https://hizliulasim.com/api/transit/route', {
    method,
    headers,
    ...(method !== 'GET' && method !== 'HEAD' && { body: options.rawBody ?? JSON.stringify(body) }),
  });
};
const routeHandler = (options: Parameters<typeof createTransitRouteHandler>[0] = {}) => {
  const logs: unknown[] = [];
  return { get: createTransitRouteHandler({ now, log: (entry) => logs.push(entry), ...options }), logs };
};

function metroSample(query: TransitRouteRequest) {
  const at = query.departureAt.getTime() / 1000;
  const stop = (name: string) => ({ name, location: { lat: 41, lng: 29 } });
  function ride(code: string, type: string, agency: string, from: string, to: string, minute: number) {
    return {
      travel_mode: 'TRANSIT', duration: { value: 600 }, distance: { value: 4500 },
      polyline: { points: '_p~iF~ps|U_ulLnnqC' },
      transit_details: {
        line: { short_name: code, vehicle: { type }, agencies: [{ name: agency }] },
        departure_stop: stop(from), arrival_stop: stop(to), num_stops: 9,
        departure_time: { value: at + minute * 60 }, arrival_time: { value: at + (minute + 10) * 60 },
      },
    };
  }
  return googleTransitItinerary({ legs: [{
    departure_time: { value: at + 300 }, arrival_time: { value: at + 1800 }, duration: { value: 1500 },
    steps: [
      ride('M1B', 'SUBWAY', 'Metro İstanbul', 'Menderes', 'Yenikapı', 5),
      ride('B1 (Marmaray)', 'HEAVY_RAIL', 'TCDD', 'Yenikapı', 'Bostancı', 20),
    ],
  }] }, query);
}

test('metro includes a rail transfer, initial wait and shared fare tariff, even without a local metro', async t => {
  fixtureStorage(t).publish('current', 'google_test');
  let fareReads = 0;
  const { get } = routeHandler({
    searchGoogle: async q => [metroSample(q), metroSample(q)],
    loadFareTariff: async () => {
      fareReads++;
      return { table: fallbackIstanbulkartTariff, fallback: false };
    },
  });
  const request = routeRequest(body => { body.travelMode = 'metro'; });
  request.headers.set('X-HU-Map', 'google');
  const response = await get(request);
  assert.equal(response.status, 200);
  const { itineraries } = await response.json();
  assert.equal(itineraries.length, 1);
  const [trip] = itineraries;
  assert.equal(trip.durationMinutes, 30);
  assert.equal(trip.transferCount, 1);
  assert.equal(trip.fare.fullKurus, 9394);
  assert.equal(trip.fare.studentKurus, 4487);
  assert.equal(trip.fare.tariff.fallback, false);
  assert.equal(fareReads, 1);
});

test('all modes compares a usable local trip and Google, and preserves local service on provider errors', async t => {
  fixtureStorage(t).publish('current', 'compare_test');
  let calls = 0;
  const { get } = routeHandler({ searchGoogle: async q => {
    if (++calls > 1) throw new Error('quota');
    return [metroSample(q)];
  } });
  const local = await (await get(routeRequest())).json();
  assert.equal(calls, 0);
  const search = () => {
    const request = routeRequest();
    request.headers.set('X-HU-Map', 'google');
    return get(request);
  };
  const mixed = await (await search()).json();
  assert.equal(mixed.itineraries.length, 2);
  const [a, b] = mixed.itineraries;
  assert.ok(a.durationMinutes <= b.durationMinutes);
  assert.equal(a.metadata.dataVersion !== b.metadata.dataVersion, true);
  const fallback = await (await search()).json();
  assert.deepEqual(fallback.itineraries, local.itineraries);
  const request = routeRequest(body => { body.travelMode = 'metro'; });
  request.headers.set('X-HU-Map', 'google');
  await expectError(await get(request), 503, 'DATA_UNAVAILABLE');
});

test('compares a nearby street walk with scheduled transit only for all modes', async t => {
  fixtureStorage(t).publish('current', 'short_walk');
  let walks = 0;
  const { get } = routeHandler({
    searchGoogle: async q => [metroSample(q)],
    walkingRoute: async q => {
      walks++;
      return buildWalkingItinerary(q, now(), [q.origin, q.destination], 420, 500, 'google-directions');
    },
  });
  for (const mode of ['metro', 'transit']) {
    const request = routeRequest(body => { body.destinationLat = 41.004; body.destinationLng = 29; body.travelMode = mode; });
    request.headers.set('X-HU-Map', 'google');
    const response = await get(request);
    assert.equal(response.status, 200);
    const { itineraries } = await response.json();
    assert.equal(itineraries.some((i: TransitItinerary) => i.metadata.dataVersion === 'google-directions'), mode === 'transit');
  }
  assert.equal(walks, 1);
});

test('prices minibus stop pairs from their own tariff, without assuming a student discount', async t => {
  fixtureStorage(t).publish('current', 'minibus_rates');
  const { get } = routeHandler({
    searchGoogle: async q => {
      const trip = metroSample(q);
      const ride = trip.steps[0];
      assert.equal(ride.kind, 'ride');
      ride.mode = 'minibus';
      ride.lineCode = 'A31';
      ride.board.name = 'Bakırköy';
      ride.alight.name = '4. Caddesi';
      trip.steps = [ride];
      return [trip];
    },
    loadMinibusRates: async lines => {
      assert.deepEqual(lines, ['A31']);
      return { table: fallbackMinibusDistanceTariff, fallback: false, lines: new Map([['A31', {
        lineCode: 'A31', lineName: 'Bakırköy–İkitelli', flatFares: [], studentFareTry: 28,
        entries: [{ boarding: 'BAKIRKÖY', alighting: 'İKİTELLİ-ORGANİZE SAN.', fareTry: 52, distanceKm: 17.11 }],
      }]]) };
    },
  });
  const request = routeRequest(body => { body.travelMode = 'minibus'; });
  request.headers.set('X-HU-Map', 'google');
  const { itineraries: [trip] } = await (await get(request)).json();
  assert.equal(trip.fare.includesMinibus, true);
  assert.equal(trip.fare.fullKurus, 5200);
  assert.equal(trip.fare.studentKurus, 5200);
});

test('metro filters out bus-only alternatives, accessible Google alternatives never count as verified', () => {
  for (const preference of ['wheelchair', 'stroller'] as const) {
    const query: TransitRouteRequest = { origin: [41, 29], destination: [41, 29.1], departureAt: now(), preference, travelMode: 'metro' };
    const train = metroSample(query);
    const bus = metroSample(query);
    for (const step of bus.steps) if (step.kind === 'ride') step.mode = 'bus';
    assert.deepEqual(rankRoutes([bus, train], query, 3), [train]);
    assert.equal(mobilityLevel(train), 'partial');
    assert.equal(train.metadata.unverifiedAccess, preference);
    assert.deepEqual(rankRoutes([bus], query, 3), []);
    train.metadata.previewBarriers = { steps: 1, kerbs: 0, slopes: 0 };
    assert.equal(mobilityLevel(train), 'obstacle');
    const longer = metroSample(query);
    longer.walkingMinutes = 22;
    longer.metadata.previewBarriers = { steps: 0, kerbs: 0, slopes: 0 };
    assert.equal(rankRoutes([train, longer], query, 1)[0], longer);
    assert.equal(mobilityLevel(longer), 'partial');
    const extraChanges = { ...train, transferCount: 3, walkingMinutes: 10, durationMinutes: 164 };
    const fewerChanges = { ...train, transferCount: 1, walkingMinutes: 15, durationMinutes: 87 };
    assert.equal(rankRoutes([extraChanges, fewerChanges], query, 1)[0], fewerChanges);
  }
});
const arriveBy = (arrivalAt: string) => (body: Record<string, unknown>) => {
  delete body.departureAt;
  body.arrivalAt = arrivalAt;
};

async function expectError(response: Response, status: number, code: string) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const body = await response.json();
  assert.deepEqual(body, { error: { code, message: body.error.message } });
  assert.match(body.error.message, /[çğıöşüÇĞİÖŞÜ]/u);
  assert.doesNotMatch(JSON.stringify(body), /private-storage|internal-assets|versions\/|\.json\.gz|41\.000987|originLat|[a-f0-9]{64}/u);
}

test('the public route is dynamic and writes one coordinate-free JSON line with the default logger', async (t) => {
  assert.equal(runtime, 'nodejs');
  assert.equal(dynamic, 'force-dynamic');
  const lines: string[] = [];
  const writer = t.mock.method(process.stdout, 'write', (line: string) => {
    lines.push(line);
    return true;
  });
  const response = await POST(routeRequest((body) => delete body.preference));
  writer.mock.restore();
  await expectError(response, 400, 'INVALID_REQUEST');
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^[^\r\n]+\n$/u);
  assert.doesNotMatch(lines[0], /41\.000987|28\.999913|originLat|destinationLng|departureAt/u);
  const { elapsedMs, ...entry } = JSON.parse(lines[0]);
  assert.ok(Number.isInteger(elapsedMs) && elapsedMs >= 0);
  assert.deepEqual(entry, {
    event: 'transit_route', outcome: 'INVALID_REQUEST', version: null, usedFallback: false,
    connectionShards: 0, transferShards: 0, originCandidates: 0, destinationCandidates: 0,
    alternatives: 0, errorCode: 'INVALID_REQUEST',
  });
});

test('Next development request logging does not need to hide the coordinate-free route endpoint', async () => {
  const nextConfigPath = fileURLToPath(new URL('../../../../../next.config.ts', import.meta.url));
  const { default: config }: { default: NextConfig } = await transpileConfig({ nextConfigPath, dir: dirname(nextConfigPath) });
  const logging = config.logging;
  assert.ok(logging && typeof logging.incomingRequests === 'object' && logging.incomingRequests.ignore);
  const { ignore } = logging.incomingRequests;
  const ignored = (url: string) => ignore.some((pattern) => pattern.test(url));
  for (const url of ['/api/transit/route', '/api/transit/route/', '/api/transit/status']) {
    assert.equal(ignored(url), false, url);
  }
  for (const url of ['/yol-tarifi?o=41,29&d=41.1,29.1', '/yol-tarifi/?o=41,29']) {
    assert.equal(ignored(url), true, url);
  }
});

test('preflights adjacent stop grids and the first connection hour before routing against the selected version', async (t) => {
  const storage = fixtureStorage(t);
  storage.publish('current', 'current_test', { laterBucket: true });
  const { get, logs } = routeHandler({ clock: () => 5 });
  const response = await get(routeRequest());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const { itineraries, metadata, diagnostics } = await response.json();
  assert.deepEqual(metadata, { dataVersion: 'current_test', usedFallback: false });
  assert.equal(itineraries.length, 1);
  assert.deepEqual(itineraries[0].steps.map(({ mode }: { mode: string }) => mode), ['walking', 'bus', 'walking']);
  assert.equal(itineraries[0].steps[1].lineCode, 'T1');
  assert.equal(itineraries[0].steps[1].board.contentLink.title, 'Başlangıç durağı');
  assert.equal(itineraries[0].metadata.serviceDate, '2026-11-10');
  assert.deepEqual(diagnostics, { connectionBuckets: 1, connectionShards: 1, transferShards: 0,
    originCandidates: 1, destinationCandidates: 1 });
  assert.deepEqual(new Set(storage.reads.slice(3, 7)), new Set(
    [originStopPath, destinationStopPath, decoyStopPath, connectionPath(10)].map((path) => `versions/current_test/${path}`),
  ));
  assert.equal(storage.reads.includes(`versions/current_test/${connectionPath(11)}`), false);
  assert.equal(storage.reads.filter((path) => path === `versions/current_test/${connectionPath(10)}`).length, 1);
  assert.deepEqual(logs, [{ event: 'transit_route', outcome: 'ok', elapsedMs: 0, version: 'current_test',
    usedFallback: false, connectionShards: 1, transferShards: 0, originCandidates: 1,
    destinationCandidates: 1, alternatives: 1 }]);
  assert.equal(storage.reads.some((path) => path.includes('/transfers/')), false);
  assert.doesNotMatch(JSON.stringify(logs), /41\.000987|29\.021234|originLat|Başlangıç|hizliulasim|internal-assets/u);
});

test('retimes depart-now candidates before fare calculation and ranking, but not an arrive-by query', async (t) => {
  fixtureStorage(t).publish('current', 'current_test', { schemaVersion: 2 });
  const request = routeRequest();
  let seen = 0;
  const { get } = routeHandler({ now: () => new Date(String(params.departureAt)),
    timeBuses: async ([{ itinerary, walks }], start, original) => {
      if (original === request && start.getTime() === Date.parse(String(params.departureAt))
        && walks.length === 2 && !itinerary.fare) seen++;
      return [48, 31].map(durationMinutes => ({ ...itinerary, durationMinutes }));
    } });
  const result = await get(request);
  assert.equal(result.status, 200);
  const { itineraries } = await result.json();
  assert.deepEqual(itineraries.map((i: TransitItinerary) => i.durationMinutes), [31, 48]);
  assert.ok(itineraries.every((i: TransitItinerary) => i.fare));
  assert.equal(seen, 1);
  const by = await get(routeRequest(arriveBy('2026-11-10T07:30:00Z')));
  assert.equal(by.status, 200);
  assert.equal((await by.json()).itineraries.length, 1);
});

test('returns v2 provider coverage after preflighting the compact transfer graph', async (t) => {
  const storage = fixtureStorage(t);
  storage.publish('current', 'multimodal_test', { schemaVersion: 2 });
  const response = await routeHandler().get(routeRequest());

  assert.equal(response.status, 200);
  const { metadata, diagnostics } = await response.json();
  assert.equal(metadata.dataVersion, 'multimodal_test');
  assert.equal(metadata.providerCoverage.length, 5);
  assert.equal(metadata.providerCoverage[1].provider, 'metro');
  assert.equal(diagnostics.transferGraphLoaded, true);
  assert.equal(storage.reads.filter((path) => path === 'versions/multimodal_test/transfers/graph.json.gz').length, 1);
});

test('uses the refreshed tariff in route quotes and reports when the fallback is used', async (t) => {
  fixtureStorage(t).publish('current', 'fare_test');
  const table = { ...fallbackIstanbulkartTariff, effectiveDate: '2026-11-01', standard: [5000, 2500, 3308, 4158] as const };
  const current = await routeHandler({ loadFareTariff: async () => ({ table, fallback: false }) }).get(routeRequest());
  const unavailable = await routeHandler({ loadFareTariff: async () => { throw new Error('Official source unavailable'); } }).get(routeRequest());
  assert.equal(current.status, 200);
  assert.equal(unavailable.status, 200);
  const currentFare = (await current.json()).itineraries[0].fare;
  const fallbackFare = (await unavailable.json()).itineraries[0].fare;
  assert.equal(currentFare.effectiveDate, table.effectiveDate);
  assert.equal(currentFare.fullKurus, 5000);
  assert.equal(currentFare.studentKurus, 2500);
  assert.deepEqual(currentFare.tariff, { checkedAt: table.checkedAt, sourceUrl: table.sourceUrl, fallback: false });
  assert.equal(fallbackFare.fullKurus, 4620);
  assert.equal(fallbackFare.tariff.fallback, true);
});

test('arrive-by routes use scheduled ride times and return the actual door-to-door instants', async (t) => {
  const storage = fixtureStorage(t);
  storage.publish('current', 'current_test', { schemaVersion: 2 });
  const requestedArrival = '2026-11-10T07:30:00Z';
  const earliest = new Date('2026-11-10T07:00:00Z');
  const { get, logs } = routeHandler({ now: () => earliest });
  const response = await get(routeRequest(arriveBy(requestedArrival)));

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const { itineraries } = await response.json();
  assert.equal(itineraries.length, 1);
  const [journey] = itineraries;
  assert.equal(journey.steps[1].departureTime, '10:05');
  assert.ok(Date.parse(journey.departureAt) >= earliest.getTime());
  assert.ok(Date.parse(journey.departureAt) < Date.parse('2026-11-10T07:05:00Z'));
  assert.ok(Date.parse(journey.arrivalAt) > Date.parse('2026-11-10T07:20:00Z'));
  assert.ok(Date.parse(journey.arrivalAt) < Date.parse(requestedArrival));
  assert.doesNotMatch(JSON.stringify(logs), /arrivalAt|departureAt|2026-11-10T07/u);
});

test('reports when the chosen arrival time leaves no scheduled journey', async (t) => {
  const storage = fixtureStorage(t);
  storage.publish('current', 'current_test');
  const response = await routeHandler().get(routeRequest(arriveBy('2026-11-10T07:15:00Z')));

  await expectError(response.clone(), 404, 'NO_ROUTE');
  assert.equal((await response.json()).error.message, 'Seçtiğiniz varış saatine yetişen bir rota bulunamadı.');
});

test('filters static alternatives by the requested vehicle family', async (t) => {
  const storage = fixtureStorage(t);
  storage.publish('current', 'current_test');
  const { get } = routeHandler();

  assert.equal((await get(routeRequest((body) => { body.travelMode = 'bus'; }))).status, 200);
  await expectError(await get(routeRequest((body) => { body.travelMode = 'metro'; })), 404, 'NO_ROUTE');
});

test('delegates walking requests without reading the transit snapshot', async (t) => {
  const { reads } = fixtureStorage(t);
  const walkingItinerary = {
    durationMinutes: 10, walkingMinutes: 10, transferCount: 0, departureTime: '10:00', arrivalTime: '10:10',
    steps: [{ kind: 'walk' as const, mode: 'walking' as const, durationMinutes: 10, distanceMeters: 800,
      departureTime: '10:00', arrivalTime: '10:10', geometryQuality: 'exact' as const,
      geometry: [[41, 29], [41.01, 29.01]] as [number, number][] }],
    keyPoints: [{ role: 'origin' as const, name: 'Başlangıç', coordinate: [41, 29] as [number, number] },
      { role: 'destination' as const, name: 'Hedef', coordinate: [41.01, 29.01] as [number, number] }],
    metadata: { dataVersion: 'google-directions', generatedAt: checkedAt, serviceDate: '2026-11-10',
      approximateWalking: false, geometryQuality: 'exact' as const },
  };
  const walkingRoute = t.mock.fn<(query: TransitRouteRequest) => Promise<TransitItinerary>>(async () => walkingItinerary);
  const { get } = routeHandler({ walkingRoute });

  const response = await get(routeRequest((body) => { body.travelMode = 'walking'; }));

  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).itineraries, [walkingItinerary]);
  assert.equal(walkingRoute.mock.callCount(), 1);

  const arrivalAt = '2026-11-10T07:30:00Z';
  const arrivalResponse = await get(routeRequest((body) => {
    arriveBy(arrivalAt)(body);
    body.travelMode = 'walking';
  }));
  assert.equal(arrivalResponse.status, 200);
  assert.equal(walkingRoute.mock.callCount(), 2);
  const [walkingQuery] = walkingRoute.mock.calls[1].arguments;
  assert.equal(walkingQuery.departureAt.toISOString(), checkedAt);
  assert.equal(walkingQuery.arrivalAt?.toISOString(), '2026-11-10T07:30:00.000Z');
  assert.deepEqual(reads, []);
});

test('default route continues after the former wall-clock deadline', async (t) => {
  const storage = fixtureStorage(t);
  storage.publish('current', 'current_test');
  let monotonicTime = 0;
  storage.readHooks.set(`versions/current_test/${contentPath}`, () => { monotonicTime = 60_000; });
  const { get } = routeHandler({ clock: () => monotonicTime });

  const response = await get(routeRequest());

  assert.equal(response.status, 200);
});

const invalidBodies: [string, (body: Record<string, unknown>) => void][] = [
  ['missing parameter', (body) => delete body.departureAt],
  ['both route time fields', (body) => { body.arrivalAt = '2026-11-10T07:30:00Z'; }],
  ['past arrival', arriveBy('2026-11-09T21:59:59Z')],
  ['unexpected parameter', (body) => { body.originName = 'private place'; }],
  ['malformed coordinate', (body) => { body.originLng = '0x1d'; }],
  ['coordinate outside İstanbul', (body) => { body.destinationLat = 43; }],
  ['malformed timestamp', (body) => { body.departureAt = '2026-11-10T07:00'; }],
  ['timestamp outside request horizon', (body) => { body.departureAt = '2026-11-17T00:00:00Z'; }],
  ['unsupported preference', (body) => { body.preference = 'walking'; }],
];
for (const [label, edit] of invalidBodies) {
  test(`rejects ${label} before reading storage`, async (t) => {
    const { reads } = fixtureStorage(t);
    const { get, logs } = routeHandler();
    await expectError(await get(routeRequest(edit)), 400, 'INVALID_REQUEST');
    assert.deepEqual(reads, []);
    assert.equal(logs.length, 1);
  });
}

test('rejects a non-POST method, missing JSON content type, malformed JSON and oversized body before storage', async (t) => {
  const { reads } = fixtureStorage(t);
  const { get, logs } = routeHandler();
  const requests = [
    routeRequest(undefined, { method: 'GET' }),
    routeRequest(undefined, { contentType: null }),
    routeRequest(undefined, { rawBody: '{' }),
    routeRequest(undefined, { rawBody: JSON.stringify({ ...params, padding: 'x'.repeat(1024) }) }),
    routeRequest(undefined, { contentLength: '2048' }),
  ];
  for (const request of requests) await expectError(await get(request), 400, 'INVALID_REQUEST');
  assert.deepEqual(reads, []);
  assert.equal(logs.length, requests.length);
});

test('returns no route when a valid endpoint has no nearby stop', async (t) => {
  const storage = fixtureStorage(t);
  storage.publish('current', 'current_test');
  const { get } = routeHandler();
  await expectError(await get(routeRequest((body) => { body.destinationLat = 41.5; })), 404, 'NO_ROUTE');
  assert.equal(storage.reads.some((path) => path.includes('/transfers/')), false);
  assert.equal(storage.reads.includes('previous.json'), false);
});

test('returns no route for a valid scan with no reachable destination', async (t) => {
  const storage = fixtureStorage(t);
  storage.publish('current', 'current_test', { noServiceToDestination: true });
  storage.publish('previous', 'previous_test');
  await expectError(await routeHandler().get(routeRequest()), 404, 'NO_ROUTE');
  assert.equal(storage.reads.includes('previous.json'), false);
});

for (const problem of ['missing current pointer', 'corrupt current startup bucket', 'missing current adjacent stop grid']) {
  test(`validates the previous version's own startup paths after ${problem}`, async (t) => {
    const storage = fixtureStorage(t);
    const warn = t.mock.method(console, 'warn', () => {});
    const fallbackClass = 'b'.repeat(64);
    storage.publish('previous', 'previous_test', { classId: fallbackClass });
    if (problem !== 'missing current pointer') storage.publish('current', 'current_test');
    if (problem === 'corrupt current startup bucket') {
      storage.files.set(`versions/current_test/${connectionPath(10)}`, Buffer.from('corrupt'));
    }
    if (problem === 'missing current adjacent stop grid') storage.files.delete(`versions/current_test/${decoyStopPath}`);
    const { get, logs } = routeHandler();
    const response = await get(routeRequest());
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(body.metadata, { dataVersion: 'previous_test', usedFallback: true });
    assert.equal(body.itineraries[0].metadata.dataVersion, 'previous_test');
    assert.ok(storage.reads.includes(`versions/previous_test/${connectionPath(10, fallbackClass)}`));
    assert.equal(storage.reads.includes(`versions/previous_test/${connectionPath(10)}`), false);
    assert.equal(logs.length + warn.mock.callCount(), 1);
  });
}

test('returns data unavailable when neither version is usable', async (t) => {
  const storage = fixtureStorage(t);
  storage.files.set('previous.json', Buffer.from('malformed'));
  const { get } = routeHandler();
  await expectError(await get(routeRequest()), 503, 'DATA_UNAVAILABLE');
  assert.deepEqual(storage.reads, ['current.json', 'previous.json']);
});

const malformedShards: [string, string, unknown][] = [
  ['connection', connectionPath(10), { connections: [{ departure: -1 }] }],
  ['stop', decoyStopPath, { cell: '4101_2899', precision: 0.01, stops: [] }],
  ['incomplete stop grid', decoyStopPath, { cell: '4101_2899', precision: 0.01,
    stops: [{ stopId: 'decoy', stopCode: null, name: 'Uzak durak', latitude: 41.015, longitude: 28.991 }] }],
  ['shape', shapePath, { shapes: [] }],
  ['content link', contentPath, { schemaVersion: 1, links: { '0': { title: 'Gizli', canonicalUrl: 'https://private.invalid/' } } }],
];
for (const [label, path, payload] of malformedShards) {
  test(`returns sanitized 503 for a digest-valid malformed ${label} shard on the pinned version`, async (t) => {
    const storage = fixtureStorage(t);
    storage.publish('current', 'current_test', {
      overrides: { [path]: payload },
      editManifest: (manifest) => {
        if (label === 'incomplete stop grid') manifest.indexes.stops.missing = decoyStopPath;
      },
    });
    storage.publish('previous', 'previous_test');
    const { get, logs } = routeHandler();
    await expectError(await get(routeRequest()), 503, 'DATA_UNAVAILABLE');
    assert.equal(storage.reads.includes('previous.json'), false);
    assert.equal(logs.length, 1);
    assert.match(JSON.stringify(logs), /INVALID_SHARD/u);
  });
}

function weeklyService(manifest: TransitManifest, weekday: 'friday' | 'sunday' = 'friday', end = '2026-12-31') {
  manifest.serviceDateRange = { start: '2026-12-01', end };
  Object.values(manifest.indexes.serviceClasses)[0].calendar = {
    weekdays: weekday === 'friday' ? [0, 0, 0, 0, 1, 0, 0] : [0, 0, 0, 0, 0, 0, 1],
    startDate: '2026-12-01', endDate: end,
    addedDates: [], removedDates: [],
  };
}

for (const travelMode of ['bus', 'transit']) {
  test(`after GTFS expiry, ${travelMode} reuses only the weekly network and keeps the Istanbul departure date`, async (t) => {
    const storage = fixtureStorage(t);
    storage.publish('current', 'expired_test', { editManifest: weeklyService });
    const time = '2026-12-31T21:12:00Z'; // Friday 00:12 in Istanbul.
    const { get, logs } = routeHandler({ now: () => new Date(time) });
    const response = await get(routeRequest(body => {
      body.departureAt = time;
      body.travelMode = travelMode;
    }));
    assert.equal(response.status, 200);
    const { itineraries: [route], metadata } = await response.json();
    assert.equal(metadata.usedFallback, true);
    assert.equal(route.metadata.topologyReferenceDate, '2026-12-25');
    assert.equal(route.metadata.serviceDate, '2027-01-01');
    assert.equal(route.departureTime, '00:12');
    assert.equal(route.steps[1].lineCode, 'T1');
    assert.equal(route.steps[1].estimatedDuration, true);
    assert.equal(route.departureAt, undefined);
    assert.equal(storage.reads.includes(`versions/expired_test/${connectionPath(10)}`), true);
    assert.match(JSON.stringify(logs), /OUTSIDE_SERVICE_CALENDAR/u);
  });
}

test('a Sunday request several weeks after expiry uses Sunday routes and switches back on calendar renewal', async (t) => {
  const storage = fixtureStorage(t);
  const time = '2027-01-17T09:00:00Z';
  const { get } = routeHandler({ now: () => new Date(time) });
  for (const [version, end] of [['expired', '2026-12-31'], ['renewed', '2027-04-30']]) {
    storage.publish('current', version, { editManifest: manifest => weeklyService(manifest, 'sunday', end) });
    const response = await get(routeRequest(body => { body.departureAt = time; }));
    assert.equal(response.status, 200);
    const { itineraries: [route], metadata } = await response.json();
    assert.equal(metadata.dataVersion, version);
    assert.equal(metadata.usedFallback, version === 'expired');
    assert.equal(route.metadata.topologyReferenceDate, version === 'expired' ? '2026-12-27' : undefined);
    assert.equal(route.metadata.serviceDate, '2027-01-17');
  }
});

test('the network fallback never supplies timed services, other weekdays or pre-calendar dates', async (t) => {
  const storage = fixtureStorage(t);
  storage.publish('current', 'expired_test', { editManifest: weeklyService });
  const { get } = routeHandler({ now: () => new Date('2027-01-01T06:00:00Z') });
  await expectError(await get(routeRequest(arriveBy('2027-01-01T09:00:00Z'))), 404, 'NO_ROUTE');
  for (const time of ['2027-01-02T07:00:00Z', '2026-11-27T07:00:00Z']) {
    await expectError(await get(routeRequest(body => { body.departureAt = time; })), 404, 'NO_ROUTE');
  }
  assert.equal(storage.reads.some(path => path.includes('/connections/')), false);
});

test('a one-off service does not recur a week after the calendar ends', async (t) => {
  const storage = fixtureStorage(t);
  storage.publish('current', 'single_date');
  const time = '2026-11-17T07:00:00Z';
  const { get } = routeHandler({ now: () => new Date(time) });
  await expectError(await get(routeRequest(body => { body.departureAt = time; })), 404, 'NO_ROUTE');
  assert.equal(storage.reads.some(path => path.includes('/connections/')), false);
});

test('bounds the topology search to one representative bucket', async (t) => {
  const storage = fixtureStorage(t);
  storage.publish('current', 'current_test', { laterBucket: true, noServiceToDestination: true });
  const { get, logs } = routeHandler({ limits: { maxBuckets: 1 } });
  await expectError(await get(routeRequest()), 404, 'NO_ROUTE');
  assert.equal(storage.reads.includes(`versions/current_test/${connectionPath(11)}`), false);
  assert.match(JSON.stringify(logs), /NO_ROUTE/u);
});

test('returns 504 when the pointer read stalls and prevents manifest I/O when it resumes', async (t) => {
  const storage = fixtureStorage(t);
  storage.publish('current', 'current_test');
  const gate = Promise.withResolvers<void>();
  storage.readHooks.set('current.json', () => gate.promise);
  const { get, logs } = routeHandler({ clock: () => 0, limits: { wallTimeMs: 20 } });
  await expectError(await get(routeRequest()), 504, 'ROUTE_TIMEOUT');
  gate.resolve();
  await setImmediate();
  assert.deepEqual(storage.reads, ['current.json']);
  assert.equal(logs.length, 1);
});

for (const [phase, path] of [
  ['startup preflight', contentPath],
  ['itinerary enrichment', shapePath],
]) {
  test(`stops new I/O and returns 504 at the deadline during ${phase}`, async (t) => {
    const storage = fixtureStorage(t);
    storage.publish('current', 'current_test');
    const lateReads: string[] = [];
    let monotonicTime = 0;
    const fetch = globalThis.fetch;
    t.mock.method(globalThis, 'fetch', (url: URL) => {
      if (monotonicTime > 0) lateReads.push(url.pathname);
      return fetch(url);
    });
    storage.readHooks.set(`versions/current_test/${path}`, () => { monotonicTime = 20; });
    const { get, logs } = routeHandler({ clock: () => monotonicTime, limits: { wallTimeMs: 20 } });
    await expectError(await get(routeRequest()), 504, 'ROUTE_TIMEOUT');
    await setImmediate();
    assert.deepEqual(lateReads, []);
    assert.equal(storage.reads.includes('previous.json'), false);
    assert.equal(logs.length, 1);
  });
}
