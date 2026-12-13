import assert from 'node:assert/strict';
import test from 'node:test';
import type { IETTDurakDetay } from '../../types/iett.ts';
import type { MetroLine, MetroStation } from '../../types/metro.ts';
import { lineConnections, nearestConnections } from './line-connections.ts';

function stop(order: number, latitude: number, direction = 'D'): IETTDurakDetay {
  return {
    HATKODU: '134YK', YON: direction, YON_ADI: direction === 'D' ? 'UĞUR MUMCU' : 'KARTAL',
    DURAKADI: 'ÇINAR', DURAKKODU: String((direction === 'D' ? 100 : 200) + order),
    SIRANO: order, XKOORDINATI: 29, YKOORDINATI: latitude,
    DURAKTIPI: '', ILCEADI: '', ISLETMEBOLGE: '', ISLETMEALTBOLGE: '',
  };
}
const guide = (latitude = 41, href = '/ulasim-rehberi/avmler/akasya', name = 'Akasya’ya Nasıl Gidilir?') =>
  ({ id: '1', latitude, longitude: 29, href, name });
const origin = stop(1, 41);

test('long routes show nearby stops in travel order and preserve a different railway', () => {
  const [base] = lineConnections([origin, stop(2, 41)], undefined, [guide()]).guides;
  const stations = Array.from({ length: 8 }, (_, i) => ({
    ...base, badge: i === 0 ? 'Marmaray' : 'M4', meters: 200 - i, stopOrder: i + 2,
  }));
  assert.deepEqual(nearestConnections(stations, 'D').map(s => s.stopOrder), [2, 5, 6, 7, 8, 9]);
  assert.deepEqual(nearestConnections(stations, 'G'), []);
});
const station = (LineId: number, Description: string, Latitude: string, IsActive: boolean | null = true) =>
  ({ LineId, Name: Description, Description, IsActive, DetailInfo: { Latitude, Longitude: '29' } } as MetroStation);
const lines = [1, 2, 3].map(Id => ({ Id, Name: 'M' + Id, IsActive: Id !== 3 } as MetroLine));

test('picks the closest alighting stop on each direction before rounding, retaining stop details', () => {
  const stops = Object.freeze([
    stop(3, 41.001), stop(2, 41.001002), origin, stop(1, 41, 'G'), stop(2, 41.002, 'G'),
  ]);
  const { guides } = lineConnections(stops, undefined, [guide(), guide()]);
  assert.deepEqual(guides.map(({ direction, stopCode, stopOrder, meters }) =>
    [direction, stopCode, stopOrder, meters]), [['D', '103', 3, 111], ['G', '202', 2, 222]]);
  assert.equal(guides[0].stopHref, '/otobus-duraklari/cinar-103');
  assert.equal(guides[0].stopName, 'ÇINAR');
  assert.equal(guides[0].label, 'Akasya');
  assert.equal(guides[0].href, '/ulasim-rehberi/avmler/akasya');
});

test('an origin is not an alighting stop, but a loop may return to it', () => {
  assert.deepEqual(lineConnections([origin, stop(2, 41.03)], undefined, [guide()]).guides, []);
  const loop = [origin, stop(2, 41.03), { ...origin, SIRANO: 3 }, { ...origin, SIRANO: 5 }];
  const { guides } = lineConnections(loop, undefined, [guide()]);
  assert.deepEqual(guides.map(row => row.stopOrder), [3]);
});

test('distinct stations on the same rail line and interchanges remain in travel order', () => {
  const stations = [
    station(1, 'İKİNCİ', '41,0101', null), station(1, 'İLK', '41.001'),
    station(2, 'İLK', '41.002'), station(1, 'İLK', '41.003'),
    station(3, 'PASİF HAT', '41'), station(1, 'KAPALI', '41', false), station(1, 'KONUMSUZ', 'yok'),
  ];
  const { transfers } = lineConnections([origin, stop(2, 41), stop(3, 41.01)], { lines, stations });
  assert.deepEqual(transfers.map(row => [row.label, row.badge, row.stopOrder, row.meters]), [
    ['İLK', 'M1', 2, 111], ['İLK', 'M2', 2, 222], ['İKİNCİ', 'M1', 3, 11],
  ]);
  assert.equal(transfers[0].href, '/rayli-sistemler/M1');
});

test('published Marmaray records stay separate from places and invalid guide links are ignored', () => {
  const href = '/ulasim-rehberi/ulasim-yapilari/kartal-marmaray-istasyonu';
  const { transfers, guides } = lineConnections([origin, stop(2, 41)], undefined, [
    guide(41, href, 'Kartal Marmaray İstasyonu’na Nasıl Gidilir? Marmaray ve Otobüs'),
    guide(41, '/ulasim-rehberi/ilceler/kartal'), guide(41, '/ulasim-rehberi/iller/istanbul'),
    guide(41, 'https://example.com'), guide(41, ''), guide(41, '/ulasim-rehberi/bos', ''),
  ]);
  assert.deepEqual(transfers.map(row => [row.badge, row.label, row.href]), [['Marmaray', 'Kartal', href]]);
  assert.deepEqual(guides, []);
});

test('the 800 m threshold is a geographic distance, invalid coordinates and stop IDs are ignored', () => {
  const stops = [
    origin, stop(2, NaN), { ...stop(3, 41), DURAKKODU: 'abc' }, { ...stop(4, 41), DURAKADI: '' }, stop(5, 41),
  ];
  const { guides } = lineConnections(stops, undefined, [
    guide(0), guide(NaN), guide(41.0072, '/ulasim-rehberi/uzak'),
    { ...guide(), longitude: 29.0095 }, { ...guide(41, '/ulasim-rehberi/disarida'), longitude: 29.0096 },
  ]);
  assert.deepEqual(guides.map(row => [row.stopOrder, row.meters]), [[5, 797]]);
});

test('never mixes lines or ambiguous branches and skips empty data', () => {
  const empty = { transfers: [], guides: [] };
  assert.deepEqual(lineConnections([origin, stop(2, 41)]), empty);
  assert.deepEqual(lineConnections([], { lines, stations: [] }, [guide()]), empty);
  assert.deepEqual(lineConnections([origin, { ...stop(2, 41), HATKODU: '2' }], undefined, [guide()]), empty);
  assert.deepEqual(lineConnections([origin, { ...stop(2, 41), YON_ADI: 'BAŞKA' }], undefined, [guide()]), empty);
  const mixed = [origin, stop(2, 41), { ...stop(2, 41), DURAKKODU: '9' }, stop(1, 41, 'G'), stop(2, 41, 'G')];
  assert.deepEqual(lineConnections(mixed, undefined, [guide()]).guides.map(row => row.direction), ['G']);
});
