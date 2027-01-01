import test from 'node:test';
import assert from 'node:assert/strict';
import type { TransitLeg, TransitStopReference } from './contracts.ts';
import type { WeeklyLine } from './weekly-stop-times.ts';
import { timeBusRoute, type TimingCandidate, type TimingData } from './iett-timing.ts';
import { createIettTimingService } from '../../services/iett-route-times.ts';
import { buildTimelineItems, getTransitCoverageNotice } from './presentation.ts';
import { replaceJourneyAlighting } from './journey-alighting.ts';

const minute = 60_000;
const now = Date.parse('2027-01-01T10:09:00+03:00');
const fmt = (n: number) => new Date(now + n * minute).toISOString();

function line(code: string, names: string[], times: string[], x = 0): WeeklyLine {
  return {
    minutes: (names.length - 1) * 5,
    stops: names.map((name, i) => ({
      HATKODU: code, YON: 'D', YON_ADI: names.at(-1)!, SIRANO: i + 1, DURAKKODU: String(100 + i + x),
      DURAKADI: name, YKOORDINATI: 41, XKOORDINATI: 29 + (i + x) * 0.005, DURAKTIPI: '', ILCEADI: '',
      ISLETMEBOLGE: '', ISLETMEALTBOLGE: '',
    })),
    times: times.map(DT => ({ SHATKODU: code, SYON: 'D', DT, SGUNTIPI: 'I', SGUZERAH: code + '_D_D0',
      GUZERGAH_ISARETI: null, HATADI: 'Test', SSERVISTIPI: 'Normal' })),
  };
}
const a = line('11SA', ['Yenidoğan', 'Ara durak', 'Bakkal', 'Meydan', 'Aktarma', 'Uğur Mumcu'], ['10:01', '10:31']);
const b = line('KM60', ['Aktarma', 'Cevizli'], ['10:21', '10:24', '10:40', '11:00'], 4);
const detail = { durationMinutes: 1, distanceMeters: 80, departureTime: '05:00', arrivalTime: '05:01',
  geometry: [], geometryQuality: 'approximate' as const };
const walk: TransitLeg = { ...detail, kind: 'walk', mode: 'walking' };
function bus(line: WeeklyLine, from: number, to: number): Extract<TransitLeg, {kind:'ride'}> {
  const all = line.stops.map((s): TransitStopReference & { code: string } => ({
    stopId: s.DURAKKODU, code: s.DURAKKODU, coordinate: [s.YKOORDINATI, s.XKOORDINATI], name: s.DURAKADI,
  }));
  return { ...detail, kind: 'ride', mode: 'bus', color: '#fff', lineCode: line.stops[0].HATKODU,
    board: { ...all[from], role: 'board' }, alight: { ...all[to], role: 'alight' },
    stopCount: to - from, stops: all.slice(from, to + 1) };
}
const first = bus(a, 2, 4);
const second = bus(b, 0, 1);
first.alightingOptions = {
  previous: { point: bus(a,2,3).alight, arrivalAt: fmt(-1), durationMinutes: 1 },
  next: { point: bus(a,2,5).alight, arrivalAt: fmt(-1), durationMinutes: 1 },
};
const candidate: TimingCandidate = {
  walks: [{ seconds: 60 }, { seconds: 60 }],
  itinerary: { steps: [walk, first, second, walk], durationMinutes: 4, walkingMinutes: 2, transferCount: 1,
    departureTime: '05:00', arrivalTime: '05:04', keyPoints: [], metadata: { dataVersion: 'test', serviceDate: '2027-01-01',
      topologyReferenceDate: '2026-12-25', generatedAt: fmt(0), approximateWalking: true, geometryQuality: 'approximate' } },
};
const vehicle = { kapino: 'test-only', hatkodu: '11SA', guzergahkodu: '11SA_D_D0', yon: 'UĞUR MUMCU',
  son_konum_zamani: '2027-01-01 10:09:00', yakinDurakKodu: '101', enlem: '41', boylam: '29.005', hatad: 'test' };
const feeds = (fleet: unknown[] = []) => new Map<string, TimingData>([
  ['11SA', { line: a, fleet }], ['KM60', { line: b }],
]);
const rides = (v: TimingCandidate['itinerary']) => v.steps.filter(s => s.kind === 'ride');

test('expired GTFS only supplies the path, the two waits, in-vehicle times and next alighting are recomputed', () => {
  const result = timeBusRoute(candidate, feeds(), now, now)!;
  const [one, two] = rides(result);
  assert.deepEqual([one.departureTime, one.arrivalTime, two.departureTime, two.arrivalTime], ['10:11','10:21','10:24','10:29']);
  assert.equal(result.durationMinutes, 21);
  assert.equal(result.arrivalTime, '10:30');
  assert.equal(result.arrivalAt, fmt(21));
  assert.equal(one.alightingOptions?.previous?.arrivalAt, fmt(7));
  assert.equal(one.alightingOptions?.next?.arrivalAt, fmt(17));
  assert.deepEqual([one.iettTiming?.waitMinutes, two.iettTiming?.waitMinutes], [1,3]);
  assert.equal(candidate.itinerary.steps[1].departureTime, '05:00');
  assert.match(getTransitCoverageNotice(result)!, /İETT tarifesi · 4 dk bekleme/);
  assert.equal(replaceJourneyAlighting(result, 1, 'previous')?.itinerary.durationMinutes, 7);
});

test('a recent vehicle delays boarding and makes the connection move to the following departure', () => {
  const result = timeBusRoute(candidate, feeds([vehicle]), now, now)!;
  const [one, two] = rides(result);
  assert.deepEqual([one.departureTime, one.arrivalTime, two.departureTime, result.arrivalTime], ['10:14','10:24','10:40','10:46']);
  assert.equal(one.iettTiming?.scheduledAt, fmt(2));
  assert.equal(one.iettTiming?.observedAt, fmt(0));
  assert.equal(two.iettTiming?.source, 'schedule');
  assert.equal(result.durationMinutes, 37);
  assert.doesNotMatch(JSON.stringify(result), /test-only|kapino|yakinDurakKodu/);
  assert.match(getTransitCoverageNotice(result)!, /11SA araç konumu/);
  const items = buildTimelineItems(result).filter(item => item.kind === 'board');
  assert.match(items[0].stopCountLabel, /Canlı tahmin/);
  assert.match(items[1].stopCountLabel, /Planlı sefer/);
});

test('a fresh off-timetable bus can be used without inventing a scheduled time or reviving a cancelled service', () => {
  const data = feeds([vehicle]);
  data.set('11SA', { line: { ...a, times: [a.times[1]] }, fleet: [vehicle] });
  const [one] = rides(timeBusRoute(candidate, data, now, now)!);
  assert.equal(one.departureTime, '10:14');
  assert.equal(one.iettTiming?.source, 'vehicle');
  assert.equal(one.iettTiming?.scheduledAt, undefined);
  const cancelled = [{ lineCode: '11SA', origin: 'Yenidoğan', scheduledAt: fmt(-8), message: '', sourceUrl: null }];
  assert.equal(rides(timeBusRoute(candidate, data, now, now, cancelled)!)[0].departureTime, '10:41');
});

test('stale, future, parked, opposite, detached or variant vehicles never count as live', () => {
  for (const change of [{ son_konum_zamani:'2027-01-01 10:05:59' }, { son_konum_zamani:'2027-01-01 10:12:00' },
    { yon:'YENİDOĞAN' }, { guzergahkodu:'11SA_G_D0' }, { guzergahkodu:'11SA_D_D9' }, { enlem:'42' },
    { yakinDurakKodu:'100', boylam:'29' }, { yakinDurakKodu:'104', boylam:'29.02' }, { hatkodu:'11' }]) {
    const route = timeBusRoute(candidate, feeds([{ ...vehicle, ...change }]), now, now)!;
    assert.equal(rides(route)[0].iettTiming?.source, 'schedule');
  }
});

test('a bus just past the platform cannot be offered again at its scheduled time', () => {
  const passed = { ...vehicle, yakinDurakKodu: '102', boylam: '29.011' };
  const result = timeBusRoute(candidate, feeds([passed]), now, now)!;
  assert.equal(rides(result)[0].departureTime, '10:41');
  assert.equal(rides(result)[0].iettTiming?.source, 'schedule');
});

test('a cancelled trip, a late arrival on foot, and a transfer walk move to the next usable service', () => {
  const cancelled = [{ lineCode: '11SA', origin: 'Yenidoğan', scheduledAt: fmt(-8), message: '', sourceUrl: null }];
  const result = timeBusRoute(candidate, feeds(), now, now, cancelled)!;
  assert.equal(rides(result)[0].departureTime, '10:41');
  assert.equal(rides(timeBusRoute({ ...candidate, walks: [{ seconds: 100 }, { seconds: 60 }] }, feeds(), now, now)!)[0].departureTime, '10:41');
  const withWalk = { walks: [{ seconds: 60 }, { seconds: 150 }, { seconds: 60 }],
    itinerary: { ...candidate.itinerary, steps: [walk, first, walk, second, walk] } };
  assert.equal(rides(timeBusRoute(withWalk, feeds(), now, now)!)[1].departureTime, '10:40');
  const withMinimum = { ...withWalk, walks: [{ seconds: 60 }, { seconds: 30, minimumTransfer: 240 }, { seconds: 60 }] };
  assert.equal(rides(timeBusRoute(withMinimum, feeds(), now, now)!)[1].departureTime, '10:40');
});

test('partial data cannot mix a new leg with an unverified connection, or extend a cancelled timetable', () => {
  const partial = feeds();
  partial.delete('KM60');
  assert.equal(timeBusRoute(candidate, partial, now, now), undefined);
  const noDeparture = feeds();
  noDeparture.set('KM60', { line: { ...b, times: [{ ...b.times[0], DT:'09:00' }] } });
  assert.equal(timeBusRoute(candidate, noDeparture, now, now), null);
  const wrong = feeds();
  wrong.set('11SA', { line: { ...a, stops: a.stops.filter(s => s.DURAKKODU !== '103') } });
  assert.equal(timeBusRoute(candidate, wrong, now, now), undefined);
});

test('a Friday departure can pick up after midnight and connect to the Saturday schedule', () => {
  const friday = Date.parse('2027-01-01T23:58:00+03:00');
  const data = feeds();
  data.set('11SA', { line: { ...a, times: [{ ...a.times[0], DT: '23:53' }] } });
  data.set('KM60', { line: { ...b, times: [{ ...b.times[0], DT: '00:16', SGUNTIPI: 'C' }] } });
  const result = timeBusRoute(candidate, data, friday, friday)!;
  assert.deepEqual(rides(result).map(s => s.departureTime), ['00:03', '00:16']);
  assert.equal(result.arrivalTime, '00:22');
  assert.equal(result.durationMinutes, 24);
});

test('failure to fetch a vehicle falls back to the timetable, and a missing timetable preserves the whole estimate', async () => {
  for (const available of [true, false]) {
    const load = createIettTimingService({
      clock: () => now, verify: async () => 'valid',
      getFleet: async () => { throw Error('provider unavailable'); },
      getLine: async code => code === '11SA' ? a : available ? b : null,
      alerts: async () => { throw Error('optional alerts offline'); },
    });
    const [route] = await load([candidate], new Date(now),
      new Request('https://example.com', { headers: { cookie: 'auth_token=test-only' } }));
    if (available) assert.deepEqual(rides(route).map(s => s.iettTiming?.source), ['schedule', 'schedule']);
    else assert.equal(route, candidate.itinerary);
  }
});

test('session verification gates vehicle reads, schedule-only remains public and calls are shared across options', async () => {
  let calls = 0;
  const load = createIettTimingService({
    clock: () => now, verify: async key => key === 'valid' ? 'valid' : 'invalid',
    getFleet: async code => { calls++; return code === '11SA' ? [vehicle] : []; },
    getLine: async code => code === '11SA' ? a : b,
    alerts: async () => { throw Error('optional alerts offline'); },
  });
  const request = (value?: string) => new Request('https://example.com', { headers: value ? { cookie: 'auth_token=' + value } : {} });
  for (const key of [undefined, 'invalid']) {
    const [route] = await load([candidate], new Date(now), request(key));
    assert.equal(rides(route)[0].iettTiming?.source, 'schedule');
    assert.equal(calls, 0);
  }
  const [member] = await load([candidate,candidate], new Date(now), request('valid'));
  assert.equal(rides(member)[0].iettTiming?.source, 'vehicle');
  assert.equal(calls, 2);
  await load([candidate], new Date(now + 30 * minute), request('valid'));
  assert.equal(calls, 2);
});
