import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createSavedTransitHandlers } from '../../app/api/auth/saved-transit/handler.ts';
import type { MetroStation } from '../../types/metro.ts';
import { metroCode, searchMetroStations, stopCaption, stopLabel, toFavoriteMetroStation } from './metro-favorites.ts';
import { parseSavedTransit, readSavedTransit } from './saved-transit.ts';

function station(code = 'M2', name = 'Taksim', id = 24) {
  return {
    Id: id, Name: name.toUpperCase(), Description: name, LineName: code, IsActive: true,
    DetailInfo: { Latitude: '41,038496', Longitude: '28.985783' },
  } as MetroStation;
}

test('metro and IETT favorites keep distinct IDs, coordinates and labels through device and account storage', () => {
  const metro = toFavoriteMetroStation(station());
  const bus = { id: 'code:222491', stopCode: '222491', name: 'BAKKAL', latitude: 40.97757, longitude: 29.23764 };
  assert.deepEqual(metro, { id: 'metro:M2:24', name: 'Taksim', latitude: 41.038496, longitude: 28.985783 });
  const saved = { places: {}, stops: [bus, metro] };
  assert.deepEqual(parseSavedTransit(JSON.stringify(saved)), saved);
  assert.deepEqual(readSavedTransit(saved), saved);
  assert.equal(stopCaption(metro), 'M2 Metro');
  assert.equal(stopLabel(metro), 'M2 · Taksim');
  assert.equal(stopLabel(bus), 'BAKKAL (222491)');
  assert.equal(metroCode(bus.id), undefined);
  assert.equal(metroCode('stop:123'), undefined);
  assert.equal(metroCode('metro:M2:24/other'), undefined);
});

test('search distinguishes transfers and branches and tolerates Turkish characters', () => {
  const rows = [station('M1A', 'Yenikapı'), station('M1B', 'Yenikapı'), station('M2', 'Şişli'),
    station('M2', 'Şişli'), station('M2', 'Yenikapı', 20), station('F1'), station('T1')];
  assert.deepEqual(searchMetroStations(rows, 'yenikapi').map(stop => stop.id), ['metro:M1A:24', 'metro:M1B:24', 'metro:M2:20']);
  assert.deepEqual(searchMetroStations(rows, 'M1b YENİKAPI').map(stop => stop.id), ['metro:M1B:24']);
  assert.equal(searchMetroStations([...rows, station('M10')], 'M1').length, 2);
  assert.equal(searchMetroStations(rows, 'SISLI').length, 1);
  assert.equal(searchMetroStations(rows, 'Taksim').length, 0);
  assert.equal(searchMetroStations(rows, ' ').length, 0);
});

test('invalid metro records cannot become stop shortcuts', () => {
  assert.equal(toFavoriteMetroStation(station('M2', 'Taksim', 0)), null);
  assert.equal(toFavoriteMetroStation({ ...station(), IsActive: false }), null);
  assert.equal(toFavoriteMetroStation({ ...station(), DetailInfo: { ...station().DetailInfo, Longitude: '0' } }), null);
  assert.equal(toFavoriteMetroStation({ ...station(), DetailInfo: {} as MetroStation['DetailInfo'] }), null);
});

test('the authenticated saved-transit API keeps the metro ID without making it a bus code', async () => {
  const stationStop = toFavoriteMetroStation(station());
  const origin = 'https://local.example';
  const body = { action: 'save-stop', userId: 3, stop: stationStop };
  const api = createSavedTransitHandlers({
    wpApi: 'https://cms.example/wp-json',
    siteUrl: origin,
    fetchImpl: async (_url, init) => {
      assert.deepEqual(JSON.parse(String(init?.body)), body);
      return Response.json({ userId: 3, places: {}, stops: [stationStop] });
    },
  });
  const request = () => new Request(origin + '/api/auth/saved-transit', {
    method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  assert.equal((await api.post(request())).status, 401);
  const response = await api.post(request(), 'local-test');
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).stops, [stationStop]);
});
