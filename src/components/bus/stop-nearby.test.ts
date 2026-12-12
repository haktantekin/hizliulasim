import assert from 'node:assert/strict';
import test from 'node:test';
import type { MetroLine, MetroStation } from '../../types/metro.ts';
import { buildNearbyBusIndex, nearbyStopDetails } from './stop-nearby.ts';

function stop(code: string, latitude: number, name = 'ÇINAR') {
  return { SDPICARETNO: code, SDURAKADI: name, YKOORDINATI: latitude, XKOORDINATI: 29 };
}
const origin = stop('208001', 41);

test('nearest real stops exclude self, invalid codes, missing coordinates and distances beyond 350 m', () => {
  const index = buildNearbyBusIndex([
    origin, stop('2', 40.998), stop('208002', 41.0001), stop('3', 41.004),
    stop('4', NaN), stop('bad', 41.0001), stop('5', 41.0001, ''),
  ], new Set());
  const { buses, transfers } = nearbyStopDetails(origin, index);
  assert.deepEqual(buses.map(row => [row.href, row.meters]), [
    ['/otobus-duraklari/cinar-208002', 11], ['/otobus-duraklari/cinar-2', 222],
  ]);
  assert.equal(transfers.length, 0);
  assert.deepEqual(nearbyStopDetails(stop('0', 29), index).buses, []);
});

test('only one nearby platform per Metrobüs station, based on route membership rather than the stop name', () => {
  const index = buildNearbyBusIndex([
    stop('1', 41.002, 'ALTUNİZADE METROBÜS'), stop('2', 41.005, 'ALTUNİZADE'),
    stop('3', 41.004, 'ALTUNİZADE'), stop('4', 41.008, 'UZAK'),
  ], new Set(['2', '3', '4']));
  const { buses, transfers } = nearbyStopDetails(origin, index);
  assert.deepEqual(buses.map(row => row.badge), ['1']);
  assert.deepEqual(transfers.map(row => row.href), ['/otobus-duraklari/altunizade-3']);
  assert.equal(transfers[0].badge, 'Metrobüs');
});

test('rail links use the closest station on each active line and keep distinct lines', () => {
  const lines = [1, 2, 3].map(Id => ({ Id, IsActive: Id !== 3, Name: 'M' + Id } as MetroLine));
  const station = (LineId: number, Name: string, Latitude: string, IsActive: boolean | null) => ({
    LineId, Name, IsActive, DetailInfo: { Latitude, Longitude: '29' },
  } as MetroStation);
  const stations = [
    station(1, 'YENİKAPI', '41.001', null), station(1, 'DİĞER', '41.004', true),
    station(2, 'YENİKAPI', '41,0015', true), station(3, 'PASİF', '41', true),
    station(2, 'HATALI', 'bad', true), station(2, 'KAPALI', '41', false),
  ];
  const { transfers } = nearbyStopDetails(origin, undefined, { lines, stations });
  assert.deepEqual(transfers.map(row => row.href), ['/rayli-sistemler/M1', '/rayli-sistemler/M2']);
  assert.deepEqual(transfers.map(row => row.label), ['YENİKAPI', 'YENİKAPI']);
});

test('guide links retain published URLs, omit location centroids and show Marmaray transfers separately', () => {
  const guide = (href: string, name = 'X', latitude = 41.003) => ({ id: '1', name, href, longitude: 29, latitude });
  const { guides, transfers } = nearbyStopDetails(origin, undefined, undefined, [
    guide('/ulasim-rehberi/avmler/akasya', 'Akasya’ya Nasıl Gidilir?'),
    guide('/ulasim-rehberi/bostanci-marmaray-istasyonu', 'Bostancı Marmaray İstasyonu’na Nasıl Gidilir?'),
    guide('https://example.com'), guide('/ulasim-rehberi/ilceler/merter'),
    guide('/ulasim-rehberi/hastaneler/uzak', 'Y', 41.01), guide('/ulasim-rehberi/x', 'X', 0),
  ]);
  assert.deepEqual(guides.map(row => row.label), ['Akasya']);
  assert.deepEqual(transfers.map(row => [row.badge, row.label]), [['Marmaray', 'Bostancı']]);
});
