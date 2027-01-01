import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requestNightRoutes, requestTransitRoutes, TransitRouteError } from './client.ts';
import type { TransitItinerary, TransitRouteRequest } from './contracts.ts';
import { buildTransitPlannerUrl, parseTransitPlannerUrl } from './share-url.ts';

const input: TransitRouteRequest = {
  origin: [41.001234, 28.999876],
  destination: [41.021234, 29.021234],
  departureAt: new Date('2026-11-10T07:00:00Z'),
  preference: 'less-walking',
  travelMode: 'transit',
};
const board = { role: 'board', name: 'Çarşı', coordinate: [41, 29] } as const;
const itinerary: TransitItinerary = {
  durationMinutes: 10,
  walkingMinutes: 0,
  transferCount: 0,
  departureTime: '10:00',
  arrivalTime: '10:10',
  steps: [{
    kind: 'ride', mode: 'bus', lineCode: '25G', color: '#f59e0b', stopCount: 4,
    durationMinutes: 10, distanceMeters: 2300, departureTime: '10:00', arrivalTime: '10:10',
    geometry: [[41, 29], [41.02, 29.02]], geometryQuality: 'approximate',
    board: { ...board, coordinate: [41, 29] },
    alight: { role: 'alight', name: 'İskele', coordinate: [41.02, 29.02] },
  }],
  keyPoints: [
    { role: 'origin', name: 'Başlangıç', coordinate: input.origin },
    { ...board, coordinate: [41, 29] },
    { role: 'alight', name: 'İskele', coordinate: [41.02, 29.02] },
    { role: 'destination', name: 'Hedef', coordinate: input.destination },
  ],
  metadata: {
    dataVersion: 'fixture_v1', generatedAt: '2026-11-10T06:59:00Z', serviceDate: '2026-11-10',
    approximateWalking: false, geometryQuality: 'approximate',
  },
};
const payload = {
  itineraries: [itinerary],
  metadata: { dataVersion: 'fixture_v1', usedFallback: false },
  diagnostics: { connectionBuckets: 1, connectionShards: 1, originCandidates: 2, destinationCandidates: 3 },
};
const nightInput = { ...input, departureAt: new Date('2026-11-10T23:55:00+03:00') };
const nightTrip = {
  ...itinerary, departureTime: '23:55', arrivalTime: '00:05',
  departureAt: nightInput.departureAt.toISOString(), arrivalAt: '2026-11-11T00:05:00+03:00',
  steps: [{ ...itinerary.steps[0], departureTime: '23:55', arrivalTime: '00:05' }],
};

const orderedStops = [
  { stopId: 'board', name: 'Çarşı', coordinate: [41, 29] },
  { stopId: 'after', name: 'Park', coordinate: [41.01, 29.01] },
  { stopId: 'alight', name: 'İskele', coordinate: [41.02, 29.02] },
];

function payloadWithStops(stops = orderedStops) {
  const ride = {
    ...itinerary.steps[0],
    stopCount: 2,
    board: { role: 'board', ...orderedStops[0] },
    alight: { role: 'alight', ...orderedStops[2] },
    stops,
  };
  return { ...payload, itineraries: [{ ...itinerary, steps: [ride] }] };
}

test('posts the seven route contract fields without putting coordinates in the request URL', async (t) => {
  const fetchRoute = t.mock.method(globalThis, 'fetch', async () => Response.json(payload));
  const signal = new AbortController().signal;

  assert.deepEqual(await requestTransitRoutes(input, signal), payload);
  assert.equal(fetchRoute.mock.callCount(), 1);
  const [url, init] = fetchRoute.mock.calls[0].arguments as Parameters<typeof fetch>;
  assert.equal(url, '/api/transit/route');
  assert.equal(init?.method, 'POST');
  assert.deepEqual(init?.headers, { 'Content-Type': 'application/json' });
  assert.deepEqual(JSON.parse(String(init?.body)), {
    originLat: 41.00123, originLng: 28.99988,
    destinationLat: 41.02123, destinationLng: 29.02123,
    departureAt: '2026-11-10T07:00:00.000Z', preference: 'less-walking', travelMode: 'transit',
  });
  assert.equal(init?.cache, 'no-store');
  assert.equal(init?.signal, signal);
});

test('keeps a valid IETT estimate but drops malformed or unobserved live times without losing the route', async (t) => {
  const timing = { scheduledAt: input.departureAt.toISOString(), source: 'vehicle', waitMinutes: 4,
    observedAt: '2026-11-10T06:59:50.000Z' };
  const options = [timing, { ...timing, observedAt: undefined }, { ...timing, waitMinutes: -1 }];
  const itineraries = options.map(iettTiming => ({ ...itinerary, steps: [{ ...itinerary.steps[0], iettTiming }] }));
  t.mock.method(globalThis, 'fetch', async () => Response.json({ ...payload, itineraries }));
  const result = await requestTransitRoutes(input);
  assert.deepEqual(result.itineraries.map(r => r.steps[0].kind === 'ride' && r.steps[0].iettTiming),
    [timing, undefined, undefined]);
});

test('requests only fastest transit departures from the night endpoint and accepts midnight crossings', async (t) => {
  const result = { ...payload, itineraries: [nightTrip] };
  const fetchRoute = t.mock.method(globalThis, 'fetch', async () => Response.json(result));
  const signal = new AbortController().signal;
  const request = { ...nightInput, arrivalAt: new Date('2026-11-11T03:00:00+03:00'), travelMode: 'walking' };

  assert.deepEqual(await requestNightRoutes(request, signal), result);
  assert.equal(fetchRoute.mock.callCount(), 1);
  const [url, init] = fetchRoute.mock.calls[0].arguments as Parameters<typeof fetch>;
  assert.equal(url, '/api/transit/night-route');
  assert.equal(init?.method, 'POST');
  assert.equal(init?.signal, signal);
  assert.equal(init?.cache, 'no-store');
  assert.deepEqual(JSON.parse(String(init?.body)), {
    originLat: 41.00123, originLng: 28.99988, destinationLat: 41.02123, destinationLng: 29.02123,
    departureAt: '2026-11-10T20:55:00.000Z', preference: 'fastest', travelMode: 'transit',
  });
});

test('requires a ride and exact times inside the 150 minutes after the requested night departure for every option', async (t) => {
  const deadline = new Date(nightInput.departureAt.getTime() + 150 * 60_000);
  const atLimit = { ...nightTrip, arrivalAt: deadline.toISOString() };
  const fetchRoute = t.mock.method(globalThis, 'fetch', async () => Response.json({ ...payload, itineraries: [atLimit] }));
  for (const invalid of [
    itinerary,
    { ...nightTrip, arrivalAt: undefined },
    { ...nightTrip, departureAt: '2026-11-10T23:54:59+03:00' },
    { ...nightTrip, arrivalAt: '2026-11-11T00:05:00' },
    { ...nightTrip, departureAt: '2026-11-11T00:01:00+03:00', arrivalAt: new Date(deadline.getTime() + 1).toISOString() },
    { ...nightTrip, steps: [{ ...nightTrip.steps[0], kind: 'walk', mode: 'walking' }] },
  ]) {
    fetchRoute.mock.mockImplementationOnce(async () => Response.json({ ...payload, itineraries: [nightTrip, invalid] }));
    await assert.rejects(requestNightRoutes(nightInput), { code: 'DATA_UNAVAILABLE' });
  }
  assert.deepEqual((await requestNightRoutes(nightInput)).itineraries, [atLimit]);
});

test('night searches do not retry service errors, and reject invalid or aborted input before fetching', async (t) => {
  const fetchRoute = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: { code: 'DATA_UNAVAILABLE' } }, { status: 503 }));
  await assert.rejects(requestNightRoutes({ ...nightInput, departureAt: new Date(NaN) }), { code: 'INVALID_REQUEST' });
  await assert.rejects(requestNightRoutes({ ...nightInput, destination: [0, 0] }), { code: 'INVALID_REQUEST' });
  await assert.rejects(requestNightRoutes(nightInput, AbortSignal.abort()), { name: 'AbortError' });
  assert.equal(fetchRoute.mock.callCount(), 0);
  await assert.rejects(requestNightRoutes(nightInput), { code: 'DATA_UNAVAILABLE' });
  assert.equal(fetchRoute.mock.callCount(), 1);
});

test('retries a now route once with the same request after data becomes unavailable', async (t) => {
  const fetchRoute = t.mock.method(globalThis, 'fetch', async () => Response.json(payload));
  fetchRoute.mock.mockImplementationOnce(async () =>
    Response.json({ error: { code: 'DATA_UNAVAILABLE' } }, { status: 503 }));
  const signal = new AbortController().signal;

  assert.deepEqual(await requestTransitRoutes(input, signal), payload);
  assert.equal(fetchRoute.mock.callCount(), 2);
  const [first, second] = fetchRoute.mock.calls;
  assert.deepEqual(second.arguments, first.arguments);
  assert.equal((second.arguments as Parameters<typeof fetch>)[1]?.signal, signal);
});

test('keeps a valid fare with its alternative and drops malformed optional fare data without losing a route', async (t) => {
  const fare = { effectiveDate: '2026-07-20', fullKurus: 4620, studentKurus: 2255,
    rides: [{ lineCode: '25G', fullKurus: 4620, studentKurus: 2255 }] };
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ ...payload, itineraries: [
    { ...itinerary, fare }, { ...itinerary, fare: { ...fare, fullKurus: -1 } },
  ] }));

  const result = await requestTransitRoutes(input);
  assert.equal(mock.mock.callCount(), 1);
  assert.deepEqual(result.itineraries[0].fare, fare);
  assert.deepEqual(result.itineraries[1], itinerary);
});

test('posts the minibus filter without changing the requested mode', async (t) => {
  const fetchRoute = t.mock.method(globalThis, 'fetch', async () => Response.json(payload));
  await requestTransitRoutes({ ...input, travelMode: 'minibus' });
  const [, init] = fetchRoute.mock.calls[0].arguments as Parameters<typeof fetch>;
  assert.equal(JSON.parse(String(init?.body)).travelMode, 'minibus');
});

test('posts only the arrival instant for arrive-by routes and preserves exact itinerary times', async (t) => {
  const arrivalAt = new Date('2026-11-10T08:00:00.000Z');
  const timedPayload = { ...payload, itineraries: [{ ...itinerary,
    departureAt: '2026-11-10T10:31:17+03:00', arrivalAt: '2026-11-10T07:44:04.000Z',
  }] };
  const fetchRoute = t.mock.method(globalThis, 'fetch', async () => Response.json(timedPayload));

  assert.deepEqual(await requestTransitRoutes({ ...input, arrivalAt }), timedPayload);
  const [url, init] = fetchRoute.mock.calls[0].arguments as Parameters<typeof fetch>;
  assert.equal(url, '/api/transit/route');
  assert.deepEqual(JSON.parse(String(init?.body)), {
    originLat: 41.00123, originLng: 28.99988, destinationLat: 41.02123, destinationLng: 29.02123,
    arrivalAt: arrivalAt.toISOString(), preference: 'less-walking', travelMode: 'transit',
  });
});

test('rejects an invalid arrive-by instant before fetching', async (t) => {
  const fetchRoute = t.mock.method(globalThis, 'fetch', async () => Response.json(payload));

  await assert.rejects(requestTransitRoutes({ ...input, arrivalAt: new Date(NaN) }), { code: 'INVALID_REQUEST' });
  assert.equal(fetchRoute.mock.callCount(), 0);
});

test('rejects missing, impossible, and reversed exact itinerary times', async (t) => {
  let exactTimes: { departureAt?: string; arrivalAt?: string };
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ ...payload, itineraries: [{ ...itinerary, ...exactTimes }] }));
  for (const times of [
    { departureAt: '2026-11-10T07:00:00.000Z' },
    { departureAt: '2026-11-10T07:00:00', arrivalAt: '2026-11-10T07:10:00Z' },
    { departureAt: '2026-11-31T07:00:00Z', arrivalAt: '2026-12-01T07:10:00Z' },
    { departureAt: '2026-11-10T07:11:00Z', arrivalAt: '2026-11-10T07:10:00Z' },
  ]) {
    exactTimes = times;
    await assert.rejects(requestTransitRoutes(input), { code: 'DATA_UNAVAILABLE' });
  }
});

test('requires exact itinerary times at or before the arrival deadline', async (t) => {
  const request = { ...input, arrivalAt: new Date('2026-11-10T08:00:00.000Z') };
  let route = itinerary;
  t.mock.method(globalThis, 'fetch', async () => Response.json({ ...payload, itineraries: [route] }));

  await assert.rejects(requestTransitRoutes(request), { code: 'DATA_UNAVAILABLE' });
  route = { ...itinerary, departureAt: '2026-11-10T07:45:00Z', arrivalAt: '2026-11-10T08:00:00.001Z' };
  await assert.rejects(requestTransitRoutes(request), { code: 'DATA_UNAVAILABLE' });
  route = { ...route, arrivalAt: '2026-11-10T11:00:00+03:00' };
  assert.deepEqual((await requestTransitRoutes(request)).itineraries, [route]);
});

test('surfaces data unavailability on an arrive-by route without retrying', async (t) => {
  const fetchRoute = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: { code: 'DATA_UNAVAILABLE' } }, { status: 503 }));

  await assert.rejects(requestTransitRoutes({ ...input, arrivalAt: new Date('2026-11-10T08:00:00Z') }), { code: 'DATA_UNAVAILABLE' });
  assert.equal(fetchRoute.mock.callCount(), 1);
});

test('accepts validated provider coverage and estimated multimodal ride metadata', async (t) => {
  const providerCoverage = [
    { provider: 'iett', modes: ['bus'], retrievedAt: '2026-11-10T12:00:00Z', status: 'current', sourceSha256: '1'.repeat(64) },
    { provider: 'metro', modes: ['metro', 'tram', 'funicular', 'cable_car'], retrievedAt: '2026-11-10T12:01:00Z', status: 'stale', sourceSha256: '2'.repeat(64) },
    { provider: 'tcdd', modes: ['rail'], retrievedAt: '2026-11-10T12:02:00Z', status: 'current', sourceSha256: '3'.repeat(64) },
    { provider: 'sehirhatlari', modes: ['ferry'], retrievedAt: '2026-11-10T12:03:00Z', status: 'current', sourceSha256: '4'.repeat(64) },
    { provider: 'minibus', modes: ['minibus'], retrievedAt: '2026-11-10T12:04:00Z', status: 'current', sourceSha256: '5'.repeat(64) },
  ];
  const multimodalPayload = {
    ...payload,
    itineraries: [{ ...itinerary, steps: [{ ...itinerary.steps[0], mode: 'cable_car', headsign: 'Merkez', estimatedDuration: true }] }],
    metadata: { ...payload.metadata, providerCoverage },
    diagnostics: { ...payload.diagnostics, transferGraphLoaded: true },
  };
  t.mock.method(globalThis, 'fetch', async () => Response.json(multimodalPayload));

  assert.deepEqual(await requestTransitRoutes(input), multimodalPayload);
});

test('preserves each stop in the ride sequence', async (t) => {
  const orderedPayload = payloadWithStops();
  t.mock.method(globalThis, 'fetch', async () => Response.json(orderedPayload));

  assert.deepEqual(await requestTransitRoutes(input), orderedPayload);
});

test('keeps valid adjacent alighting data and strips an unsafe option without losing the route', async (t) => {
  const ordered = payloadWithStops();
  const { steps } = ordered.itineraries[0];
  const options = {
    previous: { point: { role: 'alight', ...orderedStops[1] }, arrivalAt: '2026-11-10T07:07:00.000Z', durationMinutes: 7 },
    next: { point: { role: 'alight', name: 'Sonraki', stopId: 'next', coordinate: [41.03, 29.03] },
      arrivalAt: '2026-11-10T07:14:00.000Z', durationMinutes: 14 },
  };
  const withOptions = { ...ordered, itineraries: [{ ...ordered.itineraries[0], steps: [{ ...steps[0], alightingOptions: options }] }] };
  const invalidPrevious = { ...options.previous, point: { role: 'alight', ...orderedStops[0] } };
  const invalid = { ...ordered, itineraries: [{ ...ordered.itineraries[0], steps: [
    { ...steps[0], alightingOptions: { ...options, previous: invalidPrevious } },
  ] }] };
  const fetchRoute = t.mock.method(globalThis, 'fetch', async () => Response.json(invalid));
  fetchRoute.mock.mockImplementationOnce(async () => Response.json(withOptions));

  assert.deepEqual(await requestTransitRoutes(input), withOptions);
  assert.deepEqual(await requestTransitRoutes(input), ordered);
});

test('rejects unknown or incomplete provider coverage', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    ...payload,
    metadata: { ...payload.metadata, providerCoverage: [{ provider: 'unknown' }] },
  }));

  await assert.rejects(requestTransitRoutes(input), { code: 'DATA_UNAVAILABLE' });
});

test('requests the same coordinates before and after sharing a route near a boarding threshold', async (t) => {
  const fetchRoute = t.mock.method(globalThis, 'fetch', async () => Response.json(payload));
  // Rounding this origin changes walking time to the nearby stop at [41.00001, 29].
  const origin = { name: 'Başlangıç', latitude: 41.0000049, longitude: 29 };
  const destination = { name: 'Hedef', latitude: 42.4999951, longitude: 30.9999949 };
  const departureAt = input.departureAt.toISOString();
  const preference = input.preference;
  const sharedUrl = new URL(buildTransitPlannerUrl({
    origin, destination, departureAt, preference, travelMode: input.travelMode,
  }), 'https://hizliulasim.com');
  assert.equal(sharedUrl.searchParams.get('o'), '41,29');
  assert.equal(sharedUrl.searchParams.get('d'), '42.5,30.99999');
  const restored = parseTransitPlannerUrl(sharedUrl.searchParams);
  assert.ok(restored.origin && restored.destination && restored.preference && restored.travelMode);

  await requestTransitRoutes({
    origin: [origin.latitude, origin.longitude], destination: [destination.latitude, destination.longitude],
    departureAt: input.departureAt, preference, travelMode: input.travelMode,
  });
  await requestTransitRoutes({
    origin: [restored.origin.latitude, restored.origin.longitude],
    destination: [restored.destination.latitude, restored.destination.longitude],
    departureAt: input.departureAt, preference: restored.preference, travelMode: restored.travelMode,
  });

  const requestBodies = fetchRoute.mock.calls.map(({ arguments: [, init] }) => JSON.parse(String(init?.body)));
  assert.equal(requestBodies.length, 2);
  assert.deepEqual(requestBodies[0], requestBodies[1]);
});

test('rejects an out-of-area coordinate before rounding could bring it into range', async (t) => {
  const fetchRoute = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: { code: 'INVALID_REQUEST' } }, { status: 400 }));

  await assert.rejects(requestTransitRoutes({ ...input, origin: [39.499999, 29] }), {
    name: 'TransitRouteError', code: 'INVALID_REQUEST',
  });
  assert.equal(fetchRoute.mock.callCount(), 0);
});

for (const [status, code, safeCopy] of [
  [400, 'INVALID_REQUEST', /geçersiz/u],
  [404, 'NO_ROUTE', /rota.*bulunamadı/u],
  [503, 'DATA_UNAVAILABLE', /verileri.*kullanılamıyor/u],
  [504, 'ROUTE_TIMEOUT', /zaman.*sınır/u],
] as const) {
  test(`maps ${code} to safe Turkish copy`, async (t) => {
    const fetchRoute = t.mock.method(globalThis, 'fetch', async () =>
      Response.json({ error: { code, message: 'private upstream response' } }, { status }));

    await assert.rejects(requestTransitRoutes(input), (error: unknown) => {
      assert.ok(error instanceof TransitRouteError);
      assert.equal(error.code, code);
      assert.match(error.message, safeCopy);
      assert.doesNotMatch(error.message, /private upstream/u);
      return true;
    });
    assert.equal(fetchRoute.mock.callCount(), code === 'DATA_UNAVAILABLE' ? 2 : 1);
  });
}

test('explains that an arrive-by search found no route reaching the selected time', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: { code: 'NO_ROUTE', message: 'private upstream response' } }, { status: 404 }));

  await assert.rejects(requestTransitRoutes({ ...input, arrivalAt: new Date('2026-11-10T08:00:00Z') }), {
    code: 'NO_ROUTE', message: 'Seçtiğiniz varış saatine yetişen bir rota bulunamadı.',
  });
});

test('preserves the abort reason when an in-flight request is cancelled', async (t) => {
  const controller = new AbortController();
  const reason = new DOMException('Yolculuk değişti.', 'AbortError');
  const fetchRoute = t.mock.method(globalThis, 'fetch', async (_url: RequestInfo | URL, init?: RequestInit) => {
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
    });
  });

  const result = requestTransitRoutes(input, controller.signal);
  controller.abort(reason);
  await assert.rejects(result, (error: unknown) => error === reason);
  assert.equal(fetchRoute.mock.callCount(), 1);
});

test('does not fetch with an already aborted signal', async (t) => {
  const controller = new AbortController();
  controller.abort();
  const fetchRoute = t.mock.method(globalThis, 'fetch', async () => Response.json(payload));

  await assert.rejects(requestTransitRoutes(input, controller.signal), { name: 'AbortError' });
  assert.equal(fetchRoute.mock.callCount(), 0);
});

for (const [description, makeResponse] of [
  ['an unknown error code', () => Response.json({ error: { code: 'toString' } }, { status: 500 })],
  ['non-JSON', () => new Response('<html>private upstream response</html>')],
  ['a missing itinerary envelope', () => Response.json({ routes: [] })],
  ['an empty itinerary envelope', () => Response.json({ ...payload, itineraries: [] })],
  ['a malformed itinerary', () => Response.json({ ...payload, itineraries: [{ ...itinerary, steps: [null] }] })],
  ['an invalid ride headsign', () => Response.json({ ...payload, itineraries: [{ ...itinerary, steps: [{ ...itinerary.steps[0], headsign: 1 }] }] })],
  ['a blank ride headsign', () => Response.json({ ...payload, itineraries: [{ ...itinerary, steps: [{ ...itinerary.steps[0], headsign: ' ' }] }] })],
  ['a ride stop sequence with missing stops', () => Response.json(payloadWithStops([orderedStops[0], orderedStops[2]]))],
  ['a reversed ride stop sequence', () => Response.json(payloadWithStops([...orderedStops].reverse()))],
  ['a network failure', () => { throw new Error('private upstream response'); }],
] as const) {
  test(`uses a safe data-unavailable error for ${description}`, async (t) => {
    const fetchRoute = t.mock.method(globalThis, 'fetch', async () => makeResponse());

    await assert.rejects(requestTransitRoutes(input), {
      name: 'TransitRouteError', code: 'DATA_UNAVAILABLE', message: /verileri.*kullanılamıyor/u,
    });
    assert.equal(fetchRoute.mock.callCount(), 2);
  });
}
