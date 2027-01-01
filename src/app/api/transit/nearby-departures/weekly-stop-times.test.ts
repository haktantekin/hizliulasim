import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createLineReader, weeklyStopBoard } from '../../../../lib/transit/weekly-stop-times.ts';
import { boardForDirection } from '../../../../lib/transit/stop-directions.ts';
import { fixtureStorage } from '../test-storage.ts';
import { createNearbyDeparturesHandler } from './handler.ts';

const stop = { stopId: '0', name: 'BAKKAL', latitude: 41, longitude: 29, stopCode: '222491' };
const route = (YON: string, YON_ADI: string, code: string) => ['1', code, '3'].map((DURAKKODU, i) => ({
  HATKODU: '11SA', YON, YON_ADI, SIRANO: i + 1, DURAKKODU, DURAKADI: ['Başlangıç', 'Bakkal', YON_ADI][i],
  YKOORDINATI: 41, XKOORDINATI: 29 + i / 100, DURAKTIPI: '', ILCEADI: '', ISLETMEALTBOLGE: '', ISLETMEBOLGE: '',
}));
const time = (SYON: string, DT: string, SGUNTIPI = 'I', path = 'D0') => ({
  SHATKODU: '11SA', SYON, DT, SGUNTIPI, SGUZERAH: '11SA_' + SYON + '_' + path,
  GUZERGAH_ISARETI: null, HATADI: 'Test', SSERVISTIPI: 'Normal',
});
const line = {
  minutes: 40,
  stops: [...route('D', 'UĞUR MUMCU', '222491'), ...route('G', 'YENİDOĞAN PERONLAR', '222492')],
  times: [time('D', '10:00'), time('G', '10:05'), time('D', '10:01', 'I', 'D123'), time('D', '10:00'),
    time('D', '10:12', 'C'), time('D', '10:21', 'P'), time('D', '23:50'), time('D', '00:10', 'C')],
};
const read = (stopCode: string, at: string) => weeklyStopBoard(
  { stop: { ...stop, stopCode }, distanceMeters: 10 }, new Date(at), new Date(Date.parse(at) + 90 * 60_000),
  new AbortController().signal, null, ['11SA', '11SA', 'T2'], true, 4,
  async code => code === '11SA' ? line : null,
);

test('the two Bakkal platforms follow SOAP stop codes, not old GTFS letters or detours', async () => {
  const a = await read('222491', '2027-01-01T06:59:00Z');
  const b = await read('222492', '2027-01-01T06:59:00Z');
  assert.equal(a.incompleteSchedule, true);
  assert.deepEqual(a.departures, [{ lineCode: '11SA', direction: 'UĞUR MUMCU', source: 'scheduled',
    departureAt: '2027-01-01T07:20:00.000Z', plannedOrigin: { name: 'Başlangıç', departureAt: '2027-01-01T07:00:00.000Z' } }]);
  assert.equal(b.departures.length, 1);
  assert.equal(b.departures[0].direction, 'YENİDOĞAN PERONLAR');
  assert.equal(b.departures[0].departureAt, '2027-01-01T07:25:00.000Z');
  assert.equal((await read('3', '2027-01-01T06:59:00Z')).departures.length, 0);
  assert.equal((await read('1', '2027-01-01T06:59:00Z')).departures[0].plannedOrigin, undefined);
});

test('weekly service uses Istanbul I/C/P service days and allows a departure before midnight', async () => {
  const night = await read('222491', '2027-01-01T21:00:00Z');
  assert.deepEqual(night.departures.map(d => d.departureAt), ['2027-01-01T21:10:00.000Z', '2027-01-01T21:30:00.000Z']);
  assert.equal((await read('222491', '2027-01-02T07:00:00Z')).departures[0].departureAt, '2027-01-02T07:32:00.000Z');
  assert.equal((await read('222491', '2027-01-03T07:00:00Z')).departures[0].departureAt, '2027-01-03T07:41:00.000Z');
});

test('cancellations are matched against published origin times, not interpolated times', async () => {
  const now = new Date('2027-01-01T06:59:00Z');
  const board = await weeklyStopBoard({ stop, distanceMeters: 0 }, now, new Date('2027-01-01T08:29:00Z'),
    new AbortController().signal, Promise.resolve({
      metadata: { source: 'current', fetchedAt: now.toISOString(), total: 1 },
      data: [{ HATKODU: '11SA', HAT: 'Test', TIP: 'Sefer', GUNCELLEME_SAATI: 'Kayıt Saati: 09:54',
        MESAJ: 'Başlangıç kalkışlı 10:00 seferi yapılamayacaktır.', KAYNAK_URL: null }],
    }), ['11SA'], true, 4, async () => line);
  assert.equal(board.departures[0].cancelled, true);
  assert.equal(boardForDirection(board, 'Uğur Mumcu').cancellations?.length, 1);
  assert.equal(boardForDirection(board, 'Yenidoğan Peronlar').cancellations?.length, 0);
});

test('concurrent refreshes share work, bound parallelism, and isolate failed lines', async () => {
  let count = 0, peak = 0, running = 0;
  const load = createLineReader(async code => {
    count++; running++; peak = Math.max(running, peak);
    await setImmediate();
    running--;
    if (code === '2') throw new Error('service unavailable');
    return line;
  });
  const all = await Promise.all(Array.from({ length: 30 }, (_, n) => load(String(n % 10))));
  assert.equal(count, 10);
  assert.equal(peak, 4);
  assert.equal(all[2], null);
  assert.equal(all[9], line);
  await load('1');
  assert.equal(count, 10);
});

test('expiry switches both NDJSON and JSON to current IETT times, renewed calendar restores GTFS', async t => {
  const fixture = fixtureStorage(t);
  fixture.publish('current', 'december');
  const storage = globalThis.fetch;
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    if (!String(url).startsWith('https://api.ibb.gov.tr/')) return storage(url, init);
    calls++;
    if (String(url).endsWith('ibb.asmx')) {
      return new Response(route('D', 'UĞUR MUMCU', '100').map(s => '<Table>' + Object.entries(s)
        .map(([key, value]) => '<'+key+'>'+value+'</'+key+'>').join('') + '</Table>').join(''));
    }
    const schedule = String(url).endsWith('PlanlananSeferSaati.asmx');
    const key = (schedule ? 'GetPlanlananSeferSaati_json' : 'GetHat_json') + 'Result';
    const rows = schedule ? line.times : [{ SHATKODU: '11SA', SEFER_SURESI: 80 }];
    return new Response('<'+key+'>'+JSON.stringify(rows)+'</'+key+'>');
  });
  let date = new Date('2027-01-01T07:00:00Z');
  const handler = createNearbyDeparturesHandler(() => date, async () => ({
    data: { YKOORDINATI: 41.001, XKOORDINATI: 29.0001 }, lineCodes: ['11SA'],
  }));
  const url = 'https://test.invalid/api/transit/nearby-departures?stopCode=100&scope=directions';
  for (const Accept of ['application/x-ndjson', 'application/json']) {
    const response = await handler(new Request(url, { headers: { Accept } }));
    assert.equal(response.status, 200);
    const board = (await response.json()).stops[0];
    assert.equal(board.timetable, 'iett-weekly');
    assert.equal(board.departures[0].departureAt, '2027-01-01T07:20:00.000Z');
  }
  assert.equal(calls, 3);
  date = new Date('2026-11-10T07:00:00Z');
  const active = (await (await handler(new Request(url))).json()).stops[0];
  assert.equal(active.timetable, undefined);
  assert.equal(active.departures[0].direction, 'Merkez');
  assert.equal(calls, 3);
});
