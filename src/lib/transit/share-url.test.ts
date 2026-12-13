import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPlannerState, reducePlanner } from './presentation.ts';
import {
  buildTransitPlannerDestinationUrl,
  buildTransitPlannerStopOriginUrl,
  buildTransitPlannerUrl,
  parseTransitPlannerUrl,
  type ShareablePlannerState,
} from './share-url.ts';

const state: ShareablePlannerState = {
  origin: { name: 'Şişli & Çağlayan', latitude: 41.06078543, longitude: 28.98765432 },
  destination: { name: 'Kadıköy İskelesi + Rıhtım', latitude: 40.99068888, longitude: 29.02123333 },
  departureAt: '2026-11-10T07:00:00.000Z',
  preference: 'fewer-transfers',
  travelMode: 'metro',
  selectedAlternative: 2,
};

test('shares both endpoints with Turkish labels, bounded precision and the selected options', () => {
  const url = buildTransitPlannerUrl(state);
  const { pathname, searchParams } = new URL(url, 'https://hizliulasim.com');
  assert.equal(pathname, '/yol-tarifi');
  assert.match(url, /^\/yol-tarifi\?/u);
  assert.match(url, /%C5%9Ei%C5%9Fli\+%26\+%C3%87a%C4%9Flayan/u);
  assert.deepEqual(Object.fromEntries(searchParams), {
    o: '41.06079,28.98765', on: 'Şişli & Çağlayan',
    d: '40.99069,29.02123', dn: 'Kadıköy İskelesi + Rıhtım',
    p: 'fewer-transfers', m: 'metro', a: '2',
  });
  assert.deepEqual(parseTransitPlannerUrl(searchParams), {
    origin: { name: 'Şişli & Çağlayan', latitude: 41.06079, longitude: 28.98765 },
    destination: { name: 'Kadıköy İskelesi + Rıhtım', latitude: 40.99069, longitude: 29.02123 },
    preference: 'fewer-transfers', travelMode: 'metro', selectedAlternative: 2,
  });
});

const stop = {
  SDPICARETNO: '208001', SDURAKADI: 'ÇINAR DURAĞI', YKOORDINATI: 40.911282009, XKOORDINATI: 29.164118971,
};

test('a stop link sets only the origin and keeps it when choosing a saved destination', () => {
  const href = buildTransitPlannerStopOriginUrl(stop);
  assert.ok(href);
  const url = new URL(href, 'https://hizliulasim.com');
  assert.equal(url.pathname, '/yol-tarifi');
  assert.deepEqual(Object.fromEntries(url.searchParams), { o: '40.91128,29.16412', on: 'ÇINAR Durağı (208001)' });
  const initial = createPlannerState(parseTransitPlannerUrl(url.searchParams));
  assert.equal(initial.origin.lookup.kind, 'idle');
  assert.equal(initial.origin.usesCurrentLocation, false);
  assert.equal(initial.destination.value, null);
  assert.equal(initial.route.kind, 'idle');
  const chosen = reducePlanner(initial, {
    type: 'route-to-saved', destination: state.destination, departureAt: state.departureAt,
  });
  assert.equal(chosen.route.kind, 'loading');
  assert.deepEqual(chosen.route.origin, { name: 'ÇINAR Durağı (208001)', latitude: 40.91128, longitude: 29.16412 });
  const edited = reducePlanner(initial, { type: 'edit-location', role: 'origin', query: 'Kadıköy' });
  assert.equal(edited.origin.value, null);
  assert.equal(edited.origin.query, 'Kadıköy');
});

test('stop links require a usable location and preserve the stop code on long labels', () => {
  for (const patch of [{ SDPICARETNO: 'A' }, { SDURAKADI: ' ' }, { XKOORDINATI: NaN }, { YKOORDINATI: 0 }]) {
    assert.equal(buildTransitPlannerStopOriginUrl({ ...stop, ...patch }), null);
  }
  const href = buildTransitPlannerStopOriginUrl({ ...stop, SDURAKADI: 'İ'.repeat(200) });
  assert.ok(href);
  const label = new URL(href, 'https://hizliulasim.com').searchParams.get('on');
  assert.ok(label?.endsWith(' Durağı (208001)'));
  assert.equal(label?.length, 120);
});

test('builds a destination-only planner URL without triggering an origin or route search', () => {
  const url = buildTransitPlannerDestinationUrl({
    name: `  ${'İ🚉'.repeat(100)}  `,
    latitude: 40.99068888,
    longitude: 29.02123333,
  });
  const params = new URL(url, 'https://hizliulasim.com').searchParams;
  assert.deepEqual([...params.keys()].sort(), ['d', 'dn']);
  assert.equal(params.get('d'), '40.99069,29.02123');
  assert.equal(params.get('dn'), 'İ🚉'.repeat(60));
  assert.deepEqual(parseTransitPlannerUrl(params), {
    destination: { name: 'İ🚉'.repeat(60), latitude: 40.99069, longitude: 29.02123 },
  });
});

test('keeps the minibus choice in shared routes', () => {
  const url = new URL(buildTransitPlannerUrl({ ...state, travelMode: 'minibus' }), 'https://hizliulasim.com');
  assert.equal(url.searchParams.get('m'), 'minibus');
  assert.equal(parseTransitPlannerUrl(url.searchParams).travelMode, 'minibus');
});

test('a guide link fills the destination and requests a device origin without putting it in the URL', () => {
  const destination = { name: 'Esenler Otogarı', latitude: 41.0399143, longitude: 28.8911107 };
  const href = buildTransitPlannerDestinationUrl(destination, { locateOrigin: true });
  const { pathname, searchParams } = new URL(href, 'https://hizliulasim.com');
  assert.equal(pathname, '/yol-tarifi');
  assert.deepEqual(Object.fromEntries(searchParams), { d: '41.03991,28.89111', dn: 'Esenler Otogarı', from: 'location' });
  const { locateOrigin, ...endpoints } = parseTransitPlannerUrl(searchParams);
  assert.equal(locateOrigin, true);
  const initial = createPlannerState(endpoints);
  assert.equal(initial.origin.value, null);
  assert.equal(initial.destination.query, 'Esenler Otogarı');
  assert.equal(initial.route.kind, 'idle');

  const locating = reducePlanner(initial, { type: 'locate', role: 'origin' });
  assert.equal(locating.origin.lookup.kind, 'geolocation');
  const resolved = reducePlanner(locating, {
    type: 'resolve-location', role: 'origin', id: locating.serial,
    value: { name: 'Konumum', latitude: 41.06, longitude: 28.98 },
  });
  assert.equal(resolved.origin.query, 'Konumum');
  assert.equal(resolved.origin.usesCurrentLocation, true);
  assert.equal(resolved.destination.value, initial.destination.value);

  assert.equal(parseTransitPlannerUrl(new URLSearchParams('d=41,29&from=location&from=location')).locateOrigin, undefined);
  assert.equal(parseTransitPlannerUrl(new URLSearchParams('d=41,29&o=41.1,29&from=location')).locateOrigin, undefined);
  assert.equal(parseTransitPlannerUrl(new URLSearchParams('d=0,0&from=location')).locateOrigin, undefined);
  assert.equal(buildTransitPlannerDestinationUrl({ ...destination, latitude: 0 }, { locateOrigin: true }), '/yol-tarifi');
});

test('falls back to the empty planner when a recommendation destination is outside the route area', () => {
  assert.equal(buildTransitPlannerDestinationUrl({ name: 'Ankara', latitude: 39.9334, longitude: 32.8597 }), '/yol-tarifi');
});

test('preserves the planner state when URLSearchParams has no size value', (t) => {
  t.mock.getter(URLSearchParams.prototype, 'size', () => undefined);

  const url = new URL(buildTransitPlannerUrl(state), 'https://hizliulasim.com');
  assert.deepEqual(parseTransitPlannerUrl(url.searchParams), {
    origin: { ...state.origin, latitude: 41.06079, longitude: 28.98765 },
    destination: { ...state.destination, latitude: 40.99069, longitude: 29.02123 },
    preference: 'fewer-transfers', travelMode: 'metro', selectedAlternative: 2,
  });
});

test('serializes only the known share fields and bounds display labels', () => {
  const url = buildTransitPlannerUrl({
    ...state,
    origin: { ...state.origin, name: `  ${'İ🚉'.repeat(100)}  ` },
    destination: { ...state.destination, name: '   ' },
    selectedAlternative: 3,
    ...{ placeId: 'opaque-upstream-id', apiKey: 'hidden' },
  });
  const params = new URL(url, 'https://hizliulasim.com').searchParams;
  assert.deepEqual([...params.keys()].sort(), ['d', 'm', 'o', 'on', 'p']);
  assert.equal(params.get('on'), 'İ🚉'.repeat(60));
  assert.equal(parseTransitPlannerUrl(params).destination?.name, 'Hedef');
});

test('ignores missing, duplicate or invalid parameters independently', () => {
  const params = new URLSearchParams([
    ['o', '41,29'], ['o', '41.1,29.1'], ['on', 'Başka başlangıç'],
    ['d', '41.01,29.02'], ['dn', 'A'], ['dn', 'B'],
    ['t', state.departureAt], ['t', state.departureAt],
    ['p', 'fastest'], ['p', 'fastest'], ['m', 'bus'], ['m', 'bus'], ['a', '1'], ['a', '1'],
    ['key', 'opaque'],
  ]);
  assert.deepEqual(parseTransitPlannerUrl(params), {
    destination: { name: 'Hedef', latitude: 41.01, longitude: 29.02 },
  });
  assert.deepEqual(parseTransitPlannerUrl(new URLSearchParams()), {});
});

for (const coordinate of ['41', '41,29,30', ' 41,29', '41,', 'NaN,29', '4.1e1,29', '41.000001,29', '90.1,29', '41,32']) {
  test(`rejects a malformed or out-of-area coordinate pair ${JSON.stringify(coordinate)}`, () => {
    assert.deepEqual(parseTransitPlannerUrl(new URLSearchParams({ o: coordinate })), {});
  });
}

test('ignores legacy departure parameters because searches always use the button click time', () => {
  assert.deepEqual(parseTransitPlannerUrl(new URLSearchParams({ t: state.departureAt })), {});
});

test('round-trips an arrive-by instant without publishing historical departure search time', () => {
  const url = new URL(buildTransitPlannerUrl({ ...state, arrivalAt: '2026-11-10T09:00:00+03:00' }), 'https://hizliulasim.com');
  assert.equal(url.searchParams.get('by'), '2026-11-10T06:00:00.000Z');
  assert.equal(url.searchParams.get('t'), null);
  assert.equal(parseTransitPlannerUrl(url.searchParams).arrivalAt, '2026-11-10T06:00:00.000Z');
});

test('ignores malformed or repeated arrive-by parameters without dropping the destination', () => {
  const params = new URLSearchParams({ d: '41,29', by: '2026-02-29T10:00:00Z' });
  assert.deepEqual(parseTransitPlannerUrl(params), { destination: { name: 'Hedef', latitude: 41, longitude: 29 } });
  params.set('by', '2026-11-10T10:00:00Z');
  params.append('by', '2026-11-10T11:00:00Z');
  assert.equal(parseTransitPlannerUrl(params).arrivalAt, undefined);
});

test('ignores unsupported preferences and malformed or out-of-range alternative indices', () => {
  for (const a of ['-1', '3', '1.0', '01', ' 1', '1e0', '9007199254740992']) {
    assert.deepEqual(parseTransitPlannerUrl(new URLSearchParams({ p: 'quickest', a })), {});
  }
  assert.deepEqual(parseTransitPlannerUrl(new URLSearchParams({ p: 'less-walking', a: '0' })), {
    preference: 'less-walking', selectedAlternative: 0,
  });
});

test('ignores unsupported travel modes and restores supported ones', () => {
  assert.deepEqual(parseTransitPlannerUrl(new URLSearchParams({ m: 'car' })), {});
  assert.deepEqual(parseTransitPlannerUrl(new URLSearchParams({ m: 'walking' })), { travelMode: 'walking' });
});

test('falls back to the endpoint label when a query label is overlong or contains a control character', () => {
  const params = new URLSearchParams({ o: '41,29', on: 'ş'.repeat(121), d: '41.01,29.02', dn: 'A\u0000B' });
  assert.deepEqual(parseTransitPlannerUrl(params), {
    origin: { name: 'Başlangıç', latitude: 41, longitude: 29 },
    destination: { name: 'Hedef', latitude: 41.01, longitude: 29.02 },
  });
});
