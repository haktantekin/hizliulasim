import assert from 'node:assert/strict';
import test from 'node:test';
import { getEskisehirPilotRoutes } from './eskisehirPilotMap.ts';
import { decodeGooglePolyline } from './transit/walking-route.ts';

test('Eskişehir pilot keeps direction and variant geometry separate', () => {
  const siyah = getEskisehirPilotRoutes('11-siyah');
  const kirmizi = getEskisehirPilotRoutes('11-kirmizi');

  assert.deepEqual(siyah.map(({ id, direction, variant, polyline, stops }) => (
    [id, direction, variant, decodeGooglePolyline(polyline).length, stops.length]
  )), [
    ['118215', 'outbound', 'Ömür', 461, 35],
    ['118216', 'return', 'Ömür', 383, 30],
  ]);
  assert.deepEqual(kirmizi.map(({ id, direction, variant, polyline, stops }) => (
    [id, direction, variant, decodeGooglePolyline(polyline).length, stops.length]
  )), [
    ['118219', 'outbound', 'Karacaşehir', 442, 33],
    ['118217', 'return', 'Karacaşehir', 401, 35],
    ['72790', 'outbound', 'Eşenkara', 577, 34],
    ['72791', 'return', 'Eşenkara', 529, 36],
  ]);
  assert.equal(siyah[0].stops.at(-1)?.name, 'ORMAN FİDANLIĞI');
  assert.equal(kirmizi[0].stops.at(-1)?.code, '2508');
  assert.equal(kirmizi[2].stops.at(-1)?.id, kirmizi[3].stops[0].id);
  assert.deepEqual(getEskisehirPilotRoutes('61-siyah'), []);
});

test('all pilot stops align with the published route in Leaflet latitude-longitude order', () => {
  const routes = [...getEskisehirPilotRoutes('11-siyah'), ...getEskisehirPilotRoutes('11-kirmizi')];
  for (const { polyline, stops } of routes) {
    const shape = decodeGooglePolyline(polyline);
    assert.ok(shape.every(([latitude, longitude]) => longitude > 30 && longitude < 31 && latitude > 39 && latitude < 40));
    const stopAccuracy = 0.00001;
    for (const { longitude, latitude } of stops) {
      assert.ok(shape.some(([lat, lng]) => Math.hypot(lng - longitude, lat - latitude) < stopAccuracy));
    }
    for (const [stop, point] of [[stops[0], shape[0]], [stops.at(-1)!, shape.at(-1)!]] as const) {
      assert.ok(Math.hypot(stop.latitude - point[0], stop.longitude - point[1]) < stopAccuracy);
    }
  }
});
