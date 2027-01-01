import assert from 'node:assert/strict';
import test from 'node:test';
import type { IETTDurakDetay, IETTHat } from '../../types/iett.ts';
import type { TransitConnection, TransitManifest } from '../transit/contracts.ts';
import { findNearbyDepartureStops } from '../transit/spatial.ts';
import { checkCoverage, collectNetwork, indexNetwork, networkDirectory, networkLine, networkStop } from './network.ts';
import { joinNetwork, networkGrid, type NetworkIds } from './network-join.ts';
import { changedEdges } from './network-edges.ts';
import { mapBoard, mapPlans } from '../maps/iett-network.ts';
import { resolveLineLink } from '../maps/iett-link.ts';
import { matchRoad, pickPlan } from '../../app/harita/ortakoy/service-route.ts';

const checked = '2027-01-01T07:00:00Z';
const hat: IETTHat = { SHATKODU: '89M', SHATADI: 'MARMARA SANAYİ SİTESİ - ZEYTİNBURNU',
  HAT_UZUNLUGU: 1, TARIFE: '', SEFER_SURESI: 20 };
function row(DURAKKODU: string, SIRANO: number, YON = 'G'): IETTDurakDetay {
  return { HATKODU: '89M', YON, SIRANO, DURAKKODU, DURAKADI: DURAKKODU === '185991' ? 'BASIN EKSPRES KAVŞAĞI' : DURAKKODU,
    YON_ADI: YON === 'G' ? ' ZEYTİNBURNU ' : 'MARMARA SANAYİ SİTESİ',
    XKOORDINATI: 28.81, YKOORDINATI: 41.03 - 0.001 * SIRANO, DURAKTIPI: '', ILCEADI: '',
    ISLETMEBOLGE: '', ISLETMEALTBOLGE: '' };
}
const rows = [row('305211', 3), row('127391', 1), row('185991', 2), row('185992', 1, 'D'), row('127392', 2, 'D')];
const data = collectNetwork([hat], rows, checked);
const network = indexNetwork(data);

test('active İETT stop order and passing directions replace the catalogue without generating departures', () => {
  const base = networkLine(network, '89M', null)!;
  assert.deepEqual(base.stops.map(s => [s.YON, s.DURAKKODU]), [
    ['D','127391'], ['D','185991'], ['D','305211'], ['G','185992'], ['G','127392'],
  ]);
  assert.equal(base.stops[1].YON_ADI, 'ZEYTİNBURNU');
  assert.deepEqual(base.schedules, []);
  assert.equal(networkLine(network, '89M', base)?.schedules, base.schedules);
  assert.equal(base.paths?.[0].quality, 'approximate');
  const stop = networkStop(network, '185991', null)!;
  assert.deepEqual(stop.lines, [{ hatKodu: '89M', yon: 'D', sirano: 2, hatAdi: hat.SHATADI }]);
  const old = { ...stop, lines: [...stop.lines, { ...stop.lines[0], hatKodu: 'OTHER' }] };
  assert.deepEqual(networkStop(network, '400', old)?.lines.map(l => l.hatKodu), ['OTHER']);
  const directory = networkDirectory(network, { schemaVersion: 2, generatedAt: checked, lines: [], stops: [],
    stopsWithoutPlannedLines: ['185991', '8888'] });
  assert.equal(directory.stops.length, 5);
  assert.deepEqual(directory.stopsWithoutPlannedLines, ['8888']);
});

test('inactive lines, mixed directions, gaps, inconsistent locations and incomplete bulk replies fail closed', () => {
  assert.equal(collectNetwork([], rows, checked).lines.length, 0);
  for (const invalid of [rows.filter(row => row.DURAKKODU !== '185991'), rows.concat(row('12', 4, 'X')),
    rows.concat(row('12', 3)), rows.concat({ ...row('12', 4), XKOORDINATI: 0 })]) {
    assert.equal(collectNetwork([hat], invalid, checked).lines.length, 0);
  }
  assert.throws(() => collectNetwork([hat], rows.concat(row('185991', 4)), checked), /Conflicting/);
  assert.throws(() => checkCoverage(data), /Incomplete/);
  const bulk = { ...data, lines: Array(720).fill(data.lines[0]), stops: Array(12000).fill(data.stops[0]) };
  checkCoverage(bulk);
  assert.throws(() => checkCoverage({ ...bulk, lines: bulk.lines.slice(0, 660) }, bulk), /Incomplete/);
});

const keys: NetworkIds = { routesSha: 'r', stopsSha: 's', routes: [['3413','89M','D']],
  stops: [['a','127391'], ['b','305211']] };
const manifest = { schemaVersion: 1, source: { resources: { routes: { sha256: 'r' }, stops: { sha256: 's' } } },
  indexes: { stops: { a: '', b: '', c: '' }, routes: { '3413': '' } } } as unknown as TransitManifest;
const joined = joinNetwork(network, keys, manifest)!;
const mid = 'iett:stop:185991';
const edge = (fromStopId = 'a', toStopId = 'b', seq = 1) => {
  const connection: TransitConnection = { fromStopId, toStopId, routeId: '3413', directionId: '0',
    tripId: 't', serviceId: 'svc', serviceClass: '', patternId: 'p', shapeId: 's', headsign: 'Z',
    pickupType: 0, dropOffType: 0, stopSequence: seq, arrivalStopSequence: seq + 1, departure: 0, arrival: 90 };
  return { connection, durationSeconds: 90, regularDropOff: true };
};

test('a new platform can be found and boarded between verified anchors even without a GTFS stop ID', () => {
  const point: [number, number] = [41.028, 28.81];
  const grid = networkGrid({}, joined, [point]);
  assert.equal(findNearbyDepartureStops(point, grid, 1, '185991')[0].stop.stopId, mid);
  const result = changedEdges([edge()], joined)!;
  assert.deepEqual(result.map(c => [c.fromStopId, c.toStopId, c.durationSecondsEstimated]), [
    ['a',mid,true], [mid,'b',true],
  ]);
  assert.equal(result[1].arrival, 90);
  assert.equal(result[0].arrival, result[1].departure);
  assert.equal(changedEdges([edge('a', 'old'), edge('old', 'b', 2)], joined)?.at(-1)?.arrival, 180);
  assert.equal(changedEdges([edge('a', mid), edge(mid,'b',2)], joined), undefined);
});

test('a mismatched manifest, ambiguous code, opposite journey or restricted stop cannot be spliced', () => {
  assert.equal(joinNetwork(network, { ...keys, stopsSha: 'changed' }, manifest), undefined);
  assert.equal(joinNetwork(network, { ...keys, stops: [...keys.stops, ['c','127391']] }, manifest)?.paths.size, 0);
  assert.equal(changedEdges([edge('b','a')], joined), undefined);
  assert.equal(changedEdges([{ ...edge(), regularDropOff: false }], joined), undefined);
  const opposite = edge();
  opposite.connection.directionId = '1';
  assert.equal(changedEdges([opposite], joined), undefined);
  assert.equal(changedEdges([edge('a','a'), edge('a','b',2)], joined), undefined);
});

test('map deep link and stop board agree even when the road file still omits a platform', () => {
  const plans = mapPlans(network, '89M')!;
  const info = mapBoard(network, '1859', { '185991': [{ lineCode: '19V-1', way: 'D', direction: 'HASTANE' }] });
  const selection = resolveLineLink(new URLSearchParams('hat=89M&yon=D&durak=185991'), plans)!;
  assert.equal(info['185991'].find(l => l.lineCode === selection.lineCode)?.direction, selection.direction);
  assert.equal(info['185991'].length, 2);
  assert.equal(selection.code, '185991');
  const plan = pickPlan(plans, selection);
  assert.equal(plan.anchor, 1);
  const stops = plan.stops.filter(s => s.code !== '185991');
  // A road that cannot be verified falls back to the new numbered sequence.
  const resolved = matchRoad(plan, { stops, path: stops.map(s => s.point) }, '89M_G_D0') ?? plan;
  assert.equal(resolved.stops[resolved.anchor].code, '185991');
});
