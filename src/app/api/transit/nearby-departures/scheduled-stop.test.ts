import { createHash } from 'node:crypto';
import { sharedAsset } from '../../../../lib/transit/bundled-asset.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import type { TransitConnection } from '../../../../lib/transit/contracts.ts';
import { availableDirections, boardForDirection, matchingDepartures } from '../../../../lib/transit/stop-directions.ts';
import { streamScheduledStopDepartures } from '../../../../lib/transit/router.ts';
import { indexedBoardings, prepareStopHours, type HourCache } from '../../../../lib/transit/stop-hours.ts';
import { clearTransitSnapshotCacheForTests, loadActiveSnapshot } from '../../../../lib/transit/snapshot-source.ts';
import { connectionPath, contentPath, decoyStopPath, fixtureStorage, originStopPath } from '../test-storage.ts';
import { createNearbyDeparturesHandler } from './handler.ts';

const url = 'https://test.invalid/api/transit/nearby-departures?stopCode=100';
const now = () => new Date('2026-11-10T07:00:00Z');
const lookupStop = async () => ({ data: { YKOORDINATI: 41.001, XKOORDINATI: 29.0001 }, lineCodes: ['T1', 'T2'] });
const handler = createNearbyDeparturesHandler(now, lookupStop);
const ndjson = { Accept: 'application/x-ndjson' };
const freshCancellation = () => ({
  metadata: { source: 'current' as const, fetchedAt: now().toISOString(), total: 1 },
  data: [{
    HATKODU: 'T1', HAT: 'Test', TIP: 'Sefer', GUNCELLEME_SAATI: 'Kayıt Saati: 09:55',
    MESAJ: 'Başlangıç durağı kalkışlı 10:05 seferi yapılamayacaktır.', KAYNAK_URL: null,
  }],
});
const connection = (departure: number, overrides: Partial<TransitConnection> = {}): TransitConnection => ({
  departure, arrival: departure + 120, stopSequence: 1, arrivalStopSequence: 2,
  tripId: String(departure), routeId: '0', serviceId: '0', serviceClass: 'a'.repeat(64),
  patternId: 'c'.repeat(64), shapeId: 'd'.repeat(64), directionId: '0', headsign: 'Merkez',
  fromStopId: '0', toStopId: '1', pickupType: 0, dropOffType: 0, ...overrides,
});

test('a warmed hour re-applies the requested time window, stop, pickup rules and service date', async (t) => {
  const fixture = fixtureStorage(t);
  const rows = [
    connection(36_000), connection(36_100, { pickupType: 1 }), connection(36_200, { fromStopId: 'decoy' }),
    connection(36_300, { headsign: 'Merkez, "Yeni"' }), connection(36_400),
  ];
  fixture.publish('current', 'board', {
    overrides: { [connectionPath(10)]: { connections: rows } },
    editManifest(manifest) {
      manifest.serviceDateRange.end = '2026-11-11';
      manifest.indexes.serviceClasses['a'.repeat(64)].calendar.addedDates.push('2026-11-11');
    },
  });
  const snapshot = await loadActiveSnapshot();
  async function read(stop: string, start: number, end: number, date = now()) {
    const values = [];
    const at = (delta: number) => new Date(date.getTime() + delta * 1000);
    for await (const item of streamScheduledStopDepartures(snapshot, new Set([stop]), at(start), at(end), () => {}, () => true)) {
      values.push(item);
    }
    return values;
  }
  const cold = await read('0', 300, 300);
  assert.deepEqual(cold.map((item) => item.connection), [rows[3]]);
  cold[0].connection.headsign = 'not shared';
  assert.deepEqual((await read('0', 0, 400)).map((item) => item.connection), [rows[0], rows[3], rows[4]]);
  assert.deepEqual((await read('0', 401, 500)), []);
  assert.deepEqual((await read('decoy', 0, 400)).map((item) => item.connection), [rows[2]]);
  const nextDay = await read('0', 0, 0, new Date('2026-11-11T07:00:00Z'));
  assert.equal(nextDay[0].serviceDate, '2026-11-11');
  assert.equal(nextDay[0].departureEpochMs, Date.parse('2026-11-11T07:00:00Z'));
});

test('changes in the verified manifest invalidate the stop hour even when a version name is reused', async (t) => {
  const fixture = fixtureStorage(t);
  fixture.publish('current', 'board');
  const first = await handler(new Request(url));
  assert.equal((await first.json()).stops[0].departures[0].direction, 'Merkez');
  fixture.publish('current', 'board', { overrides: {
    [connectionPath(10)]: { connections: [connection(36_300, { headsign: 'Yeni yön' })] },
  } });
  const second = await handler(new Request(url));
  assert.equal((await second.json()).stops[0].departures[0].direction, 'Yeni yön');
});

test('four matches never hide a corrupt unrelated tail or leave a partial cache entry', async (t) => {
  const fixture = fixtureStorage(t);
  fixture.publish('current', 'board', { overrides: {
    [connectionPath(10)]: { connections: [
      ...Array.from({ length: 260 }, (_, i) => connection(36_000 + i)),
      connection(36_000, { fromStopId: 'decoy' }),
    ] },
  } });
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await handler(new Request(url));
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.match(response.headers.get('server-timing') ?? '', /^stop;dur=\d+, schedule;dur=\d+$/u);
  }
});

test('a fresh cancellation and passing-line notice cannot leak into the next cached schedule', async (t) => {
  fixtureStorage(t).publish('current', 'board');
  let stale = false;
  const exact = createNearbyDeparturesHandler(now, lookupStop, async () => ({
    metadata: { source: 'current', fetchedAt: stale ? '2026-11-10T06:49:00Z' : now().toISOString(), total: 2 },
    data: ['T1', 'T2'].map((code) => ({
      HATKODU: code, HAT: 'Test', TIP: 'Sefer', GUNCELLEME_SAATI: 'Kayıt Saati: 09:55',
      MESAJ: 'Başlangıç durağı kalkışlı 10:05 seferi yapılamayacaktır.', KAYNAK_URL: null,
    })),
  }));
  const first = (await (await exact(new Request(url))).json()).stops[0];
  assert.equal(first.departures[0].cancelled, true);
  assert.equal(first.cancellations.length, 2);
  assert.equal(first.cancellationsUnavailable, undefined);
  stale = true;
  const second = (await (await exact(new Request(url))).json()).stops[0];
  assert.equal(second.departures[0].cancelled, undefined);
  assert.equal(second.cancellations, undefined);
  assert.equal(second.cancellationsUnavailable, true);
});

test('a failed alert check preserves the plan and emits only anonymous stage timings', async (t) => {
  fixtureStorage(t).publish('current', 'board');
  const exact = createNearbyDeparturesHandler(now, lookupStop, async () => {
    throw new Error('private upstream message');
  });
  const response = await exact(new Request(url));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('server-timing') ?? '', /^stop;dur=\d+, schedule;dur=\d+, cancellations;dur=\d+$/u);
  const body = await response.text();
  assert.doesNotMatch(body, /private upstream message/u);
  const [stop] = JSON.parse(body).stops;
  assert.equal(stop.departures[0].source, 'scheduled');
  assert.equal(stop.departures[0].cancelled, undefined);
  assert.equal(stop.cancellationsUnavailable, true);
});

test('a failed origin check keeps the notice without labelling an unverified departure cancelled', async (t) => {
  const fixture = fixtureStorage(t);
  fixture.publish('current', 'board');
  fixture.files.delete('versions/board/patterns/' + 'c'.repeat(64) + '.json.gz');
  const exact = createNearbyDeparturesHandler(now, lookupStop, async () => freshCancellation());
  const response = await exact(new Request(url));
  assert.equal(response.status, 200);
  const [stop] = (await response.json()).stops;
  assert.equal(stop.departures[0].cancelled, undefined);
  assert.equal(stop.cancellations.length, 1);
  assert.equal(stop.cancellationsUnavailable, true);
});

test('NDJSON supplies three validated rows before a delayed cancellation and ends with the exact JSON board', async (t) => {
  const fixture = fixtureStorage(t);
  fixture.publish('current', 'board', { overrides: {
    [connectionPath(10)]: { connections: [300, 600, 900, 1_200].map((seconds) => connection(36_000 + seconds)) },
  } });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  t.after(release);
  let alertReads = 0;
  let stopReads = 0;
  const exact = createNearbyDeparturesHandler(now, async () => { stopReads++; return lookupStop(); }, async () => {
    alertReads++;
    await gate;
    return freshCancellation();
  });
  const response = await exact(new Request(url, { headers: ndjson }));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /^application\/x-ndjson/u);
  assert.match(response.headers.get('cache-control') ?? '', /private, no-store/u);
  assert.equal(response.headers.get('x-accel-buffering'), 'no');
  assert.match(response.headers.get('server-timing') ?? '', /^stop;dur=\d+, schedule;dur=\d+$/u);
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  const previewText = decoder.decode((await reader.read()).value);
  assert.ok(previewText.endsWith('\n'));
  const preview = JSON.parse(previewText);
  assert.deepEqual(Object.keys(preview).sort(), ['pending', 'stops']);
  assert.equal(preview.pending, true);
  assert.equal(preview.stops[0].departures.length, 3);
  assert.doesNotMatch(previewText, /cancelled|cancellations|private-storage/u);
  release();
  const checkedText = decoder.decode((await reader.read()).value);
  assert.ok(checkedText.endsWith('\n'));
  const checked = JSON.parse(checkedText);
  assert.equal((await reader.read()).done, true);
  assert.equal(checked.stops[0].departures.length, 4);
  assert.equal(checked.stops[0].departures[0].cancelled, true);
  assert.equal(alertReads, 1);
  assert.equal(stopReads, 1);
  assert.equal(fixture.reads.filter((path) => path.endsWith(connectionPath(10))).length, 1);
  const ordinary = await exact(new Request(url));
  assert.match(ordinary.headers.get('content-type') ?? '', /^application\/json/u);
  assert.match(ordinary.headers.get('server-timing') ?? '', /cancellations;dur=\d+$/u);
  assert.deepEqual(checked, await ordinary.json());
});

test('NDJSON is opt-in for exact stops, and a failed feed never repeats a cached cancellation', async (t) => {
  fixtureStorage(t).publish('current', 'board');
  let failed = false;
  const exact = createNearbyDeparturesHandler(now, lookupStop, async () => {
    if (failed) throw new Error('private feed');
    return freshCancellation();
  });
  for (const Accept of ['*/*', 'application/json, application/x-ndjson;q=0.00']) {
    const response = await exact(new Request(url, { headers: { Accept } }));
    assert.match(response.headers.get('content-type') ?? '', /^application\/json/u);
    assert.equal((await response.json()).stops[0].departures[0].cancelled, true);
  }
  failed = true;
  const coordinate = await exact(new Request(url + '&lat=41.001&lng=29.0001', { headers: ndjson }));
  assert.match(coordinate.headers.get('content-type') ?? '', /^application\/json/u);
  const stream = await exact(new Request(url, { headers: ndjson }));
  const text = await stream.text();
  assert.doesNotMatch(text, /cancelled|private feed/u);
  const last = JSON.parse(text.trim().split('\n').at(-1)!);
  assert.equal(last.pending, undefined);
  assert.equal(last.stops[0].cancellationsUnavailable, true);
});

test('an empty stop and an invalid schedule return only a final NDJSON line, with no speculative departures', async (t) => {
  const fixture = fixtureStorage(t);
  const missing = createNearbyDeparturesHandler(now, async () => ({ data: null }));
  const empty = await missing(new Request(url, { headers: ndjson }));
  assert.equal(empty.status, 200);
  assert.equal(await empty.text(), '{"stops":[]}\n');
  fixture.publish('current', 'board', { overrides: {
    [connectionPath(10)]: { connections: [connection(36_100), connection(36_000)] },
  } });
  const exact = createNearbyDeparturesHandler(now, lookupStop, async () => freshCancellation());
  const broken = await exact(new Request(url, { headers: ndjson }));
  assert.equal(broken.status, 503);
  assert.match(broken.headers.get('content-type') ?? '', /^application\/x-ndjson/u);
  assert.deepEqual(await broken.json(), { error: 'Yakındaki seferler şu anda alınamıyor.' });
});

test('an aborted request stops the stream with one generic terminal line, even while alert work is pending', async (t) => {
  const fixture = fixtureStorage(t);
  fixture.publish('current', 'board');
  const controller = new AbortController();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  t.after(release);
  const exact = createNearbyDeparturesHandler(now, lookupStop, async () => { await gate; return freshCancellation(); });
  const response = await exact(new Request(url, { headers: ndjson, signal: controller.signal }));
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  assert.equal(JSON.parse(decoder.decode((await reader.read()).value)).pending, true);
  controller.abort(new Error('private abort reason'));
  assert.deepEqual(JSON.parse(decoder.decode((await reader.read()).value)), { error: 'Yakındaki seferler şu anda alınamıyor.' });
  assert.equal((await reader.read()).done, true);
  release();
  await setImmediate();
  assert.ok(!fixture.reads.some((path) => path.includes('/patterns/')));
});

test('reader cancellation halts further confirmation work', async (t) => {
  const fixture = fixtureStorage(t);
  fixture.publish('current', 'board');
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  t.after(release);
  const exact = createNearbyDeparturesHandler(now, lookupStop, async () => { await gate; return freshCancellation(); });
  const response = await exact(new Request(url, { headers: ndjson }));
  const reader = response.body!.getReader();
  assert.equal((await reader.read()).done, false);
  await reader.cancel();
  release();
  await setImmediate();
  assert.equal((await reader.read()).done, true);
  assert.ok(!fixture.reads.some((path) => path.includes('/patterns/')));
});

test('preflight overlaps neighborhood requests and still falls back to one consistent package', async (t) => {
  const fixture = fixtureStorage(t);
  fixture.publish('current', 'broken');
  fixture.files.delete('versions/broken/' + decoyStopPath);
  fixture.publish('previous', 'good');
  let active = 0;
  let peak = 0;
  for (const path of [originStopPath, decoyStopPath, contentPath]) {
    fixture.readHooks.set('versions/broken/' + path, async () => {
      peak = Math.max(peak, ++active);
      await setImmediate();
      active--;
    });
  }
  const response = await handler(new Request(url));
  assert.equal(response.status, 200);
  assert.ok(peak > 1 && peak <= 4);
  assert.ok(fixture.reads.includes('versions/good/' + connectionPath(10)));
  assert.ok(!fixture.reads.includes('versions/broken/' + connectionPath(10)));
});

test('abort during stop resolution prevents snapshot and alert reads', async (t) => {
  const fixture = fixtureStorage(t);
  const controller = new AbortController();
  let alertsRequested = false;
  const aborted = createNearbyDeparturesHandler(now, async () => {
    controller.abort();
    return lookupStop();
  }, async () => {
    alertsRequested = true;
    throw new Error('unexpected alert request');
  });
  const response = await aborted(new Request(url, { signal: controller.signal }));
  assert.equal(response.status, 503);
  assert.match(response.headers.get('server-timing') ?? '', /^stop;dur=\d+$/u);
  assert.equal(alertsRequested, false);
  assert.deepEqual(fixture.reads, []);
});

function testHours() {
  const entries = new Map<string, string>();
  const cache: HourCache = async (key, build) => {
    if (!entries.has(key)) entries.set(key, await build());
    return entries.get(key)!;
  };
  return { cache, entries };
}

test('one verified hour serves a different stop and a new date without rereading the timetable', async t => {
  const fixture = fixtureStorage(t);
  const { cache, entries } = testHours();
  fixture.publish('current', 'board', {
    overrides: { [connectionPath(10)]: { connections: [
      connection(36_001), connection(36_030, { pickupType: 1 }),
      connection(36_040, { fromStopId: 'decoy', headsign: 'Köprü' }), connection(36_100),
    ] } },
    editManifest(manifest) {
      manifest.serviceDateRange.end = '2026-11-11';
      manifest.indexes.serviceClasses['a'.repeat(64)].calendar.addedDates.push('2026-11-11');
    },
  });
  const ignore = () => {};
  const first = await loadActiveSnapshot();
  assert.deepEqual(await prepareStopHours(first, now(), ignore, cache), { built: 1, shared: 0, direct: 0 });
  assert.equal(entries.size, 1);
  clearTransitSnapshotCacheForTests();
  fixture.files.delete('versions/board/' + connectionPath(10));
  const next = await loadActiveSnapshot();
  const read = async (stop: string, date: Date) => {
    const rows = [];
    for await (const row of indexedBoardings(next, stop, date, new Date(+date + 180_000), ignore, () => true, cache)) rows.push(row);
    return rows;
  };
  assert.equal((await read('decoy', now()))[0].connection.headsign, 'Köprü');
  const tomorrow = await read('0', new Date('2026-11-11T07:00:03Z'));
  assert.equal(tomorrow.length, 1);
  assert.equal(tomorrow[0].departureEpochMs, Date.parse('2026-11-11T07:01:40Z'));
  assert.equal(fixture.reads.filter(path => path.includes('/connections/')).length, 1);
});

test('shared stop hours preserve JSON and NDJSON, fresh alerts, next-hour ordering and version identity', async t => {
  const fixture = fixtureStorage(t);
  fixture.publish('current', 'board', { laterBucket: true });
  const { cache } = testHours();
  let cancelled = true;
  const alerts = async () => ({ ...freshCancellation(), data: cancelled ? freshCancellation().data : [] });
  const query = createNearbyDeparturesHandler(now, lookupStop, alerts, cache);
  const plain = createNearbyDeparturesHandler(now, lookupStop, alerts);
  const first = await query(new Request(url));
  assert.equal(first.headers.get('X-Stop-Hours'), 'built,built');
  const body = await first.json();
  assert.deepEqual(body, await (await plain(new Request(url))).json());
  assert.equal(body.stops[0].departures[0].cancelled, true);
  cancelled = false;
  const second = await query(new Request(url, { headers: ndjson }));
  assert.equal(second.headers.get('X-Stop-Hours'), 'shared,shared');
  const lines = (await second.text()).trim().split('\n').map(line => JSON.parse(line));
  assert.equal(lines[0].pending, true);
  assert.equal(lines[1].stops[0].departures[0].cancelled, undefined);
  assert.deepEqual(lines[1], await (await plain(new Request(url))).json());
  fixture.publish('current', 'board', { overrides: {
    [connectionPath(10)]: { connections: [connection(36_300, { headsign: 'Yeni yön' })] },
  } });
  const third = await query(new Request(url));
  assert.equal(third.headers.get('X-Stop-Hours'), 'built');
  assert.equal((await third.json()).stops[0].departures[0].direction, 'Yeni yön');
});

test('corrupt cache values and cache outages fall back to the same verified schedule', async t => {
  fixtureStorage(t).publish('current', 'board');
  const reference = await (await handler(new Request(url))).json();
  const broken: HourCache[] = [async () => 'broken', async () => { throw Error('cache offline'); }];
  for (const cache of broken) {
    const result = await createNearbyDeparturesHandler(now, lookupStop, undefined, cache)(new Request(url));
    assert.equal(result.headers.get('X-Stop-Hours'), 'direct');
    assert.deepEqual(await result.json(), reference);
  }
});

test('bad tail never populates shared stop hours, and coordinate queries never use the shared index', async t => {
  const fixture = fixtureStorage(t);
  const { cache, entries } = testHours();
  fixture.publish('current', 'board', { overrides: {
    [connectionPath(10)]: { connections: [...Array.from({ length: 140 }, (_, i) => connection(36_000 + i)), connection(36_001)] },
  } });
  const query = createNearbyDeparturesHandler(now, lookupStop, undefined, cache);
  assert.equal((await query(new Request(url))).status, 503);
  assert.equal(entries.size, 0);
  fixture.publish('current', 'board');
  const result = await query(new Request(url + '&lat=41.001&lng=29.0001'));
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('X-Stop-Hours'), null);
  assert.equal(entries.size, 0);
});

test('a new catalogue is read once across parts and a bad cached part cannot replace the original', async () => {
  const bytes = Buffer.from('tarife'.repeat(200_000));
  const hash = createHash('sha256').update(bytes).digest('hex');
  const { cache, entries } = testHours();
  let reads = 0;
  const read = () => sharedAsset(hash, bytes.length, async () => { reads++; return bytes; }, cache);
  assert.deepEqual(await read(), bytes);
  assert.equal(entries.size, 3);
  assert.deepEqual(await read(), bytes);
  assert.equal(reads, 1);
  entries.set(hash + '-3-1', 'bogus');
  assert.deepEqual(await read(), bytes);
  assert.equal(reads, 2);
  entries.clear();
  const bad = await sharedAsset(hash, bytes.length, async () => Buffer.from('invalid'), cache);
  assert.equal(bad.toString(), 'invalid'); // The outer reader checks the origin digest before parsing.
  assert.equal(entries.size, 0);
});

test('favorite direction keeps later departures even when the first four go elsewhere', async (t) => {
  const fixture = fixtureStorage(t);
  const connections = [1, 2, 3, 4, 5, 6].map(n => connection(36_000 + 60 * n, {
    headsign: n === 6 ? 'SABİHA GÖKÇEN HAVALİMANI' : 'UĞUR MUMCU',
  }));
  fixture.publish('current', 'board', { overrides: { [connectionPath(10)]: { connections } } });
  const ordinary = (await (await handler(new Request(url))).json()).stops[0];
  assert.equal(ordinary.departures.length, 4);
  const favorite = (await (await handler(new Request(url + '&scope=directions'))).json()).stops[0];
  assert.equal(favorite.departures.length, 5);
  assert.equal(boardForDirection(favorite, '').departures.length, 4);
  assert.equal(boardForDirection(favorite, 'Uğur Mumcu').departures.length, 4);
  assert.equal(boardForDirection(favorite, 'Sabiha Gökçen Havalimanı').departures.length, 1);
  assert.equal(boardForDirection(favorite, 'Samandıra Metro').departures.length, 0);
});

test('the favorite selector merges equivalent live and scheduled names but not distinct terminals', () => {
  assert.deepEqual(availableDirections(['UĞUR MUMCU', 'Ugur Mumcu', 'Uğur Mumcu Mahallesi', 'Yön bilgisi yok']),
    ['Uğur Mumcu', 'Uğur Mumcu Mahallesi']);
  const arrivals = [
    { lineCode: '11SA', direction: 'UĞUR MUMCU' },
    { lineCode: 'UM73', direction: 'SABİHA GÖKÇEN HAVALİMANI' },
    { lineCode: '11SA', direction: 'Yenidoğan Peronlar' },
  ];
  assert.deepEqual(matchingDepartures(arrivals, 'Uğur Mumcu'), [arrivals[0]]);
  assert.deepEqual(matchingDepartures(arrivals, 'Sabiha Gökçen Havalimanı'), [arrivals[1]]);
  assert.deepEqual(matchingDepartures(arrivals, ''), arrivals);
});
