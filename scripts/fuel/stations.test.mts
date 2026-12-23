import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fuelMapPoint, findStations, initialFilters, options, toStation, validSnapshot } from '../../src/lib/fuelStations.ts';
import { roadUrl } from '../../src/lib/maps/road-url.ts';

const data: unknown = JSON.parse(gunzipSync(readFileSync('wordpress/mu-plugins/hizliulasim-fuel-stations/stations.json.gz')).toString());
assert.ok(validSnapshot(data));
const stations = data.stations.map(toStation);
test('Türkiye verisi ve eksik CMS yanıtı', () => {
  assert.equal(options(stations, 'province').length, 81);
  assert.equal(validSnapshot({ ...data, stations: data.stations.slice(0,100) }), false);
  assert.equal(validSnapshot({ ...data, stations: data.stations.filter(s => s[3] !== 'İzmir') }), false);
  assert.equal(validSnapshot({ ...data, stations: [...data.stations, data.stations[1]] }), false);
});
test('İl, ilçe, marka, arama ve LPG aynı anda çalışır', () => {
  const filters = { ...initialFilters, province: 'İstanbul', district: 'Esenler', brand: 'Opet', search: 'atisalani', fuel: 4 };
  const result = findStations(stations, filters, null);
  assert.ok(result.length > 0);
  assert.ok(result.every(({ station: s }) => s.district === 'Esenler' && s.province === 'İstanbul' && s.brand === 'Opet' && !!(s.flags & 4)));
  assert.equal(findStations(stations, { ...filters, province: 'Ankara' }, null).length, 0);
});
test('Kayıtsız yakıt veya saat filtreyi geçmez', () => {
  const unknown = stations.filter(s => !s.flags && !s.hours);
  assert.ok(unknown.length);
  assert.equal(findStations(unknown, { ...initialFilters, allDay: true }, null).length, 0);
  for (const fuel of [1,2,4]) assert.equal(findStations(unknown, { ...initialFilters, fuel }, null).length, 0);
});
test('Yol Tarifi filtresi tüm illerin koordinatını ve sadece kayıtlı bilgileri korur', () => {
  const points = stations.map(fuelMapPoint);
  assert.equal(new Set(points.map(p => p.id)).size, stations.length);
  for (const province of options(stations, 'province')) {
    const i = stations.findIndex(s => s.province === province);
    assert.equal(points[i].latitude, stations[i].latitude);
    assert.equal(points[i].longitude, stations[i].longitude);
    assert.ok(points[i].address?.includes(province));
  }
  const sample = fuelMapPoint(toStation(['n1', 38, 43, 'Van', 'İpekyolu', 'Opet', '', '', '', '24/7', 6]));
  assert.equal(sample.name, 'Opet');
  assert.equal(sample.address, 'İpekyolu / Van · Motorin · LPG · 24 saat açık');
});

test('Konum sıralaması ve araçla rota', () => {
  for (const province of ['İstanbul','Ankara','Van','Hakkâri','İzmir']) {
    const s = stations.find(s => s.province === province)!;
    const found = findStations(stations, initialFilters, [s.latitude, s.longitude]);
    assert.equal(found[0].station.id, s.id);
    assert.equal(found[0].distance, 0);
    const url = new URL(roadUrl(s.latitude, s.longitude, s.name, 'driving'), 'https://hizliulasim.com');
    assert.equal(url.searchParams.get('tur'), 'driving');
    assert.equal(url.searchParams.get('rota'), [s.latitude.toFixed(5), s.longitude.toFixed(5)].join(','));
  }
});
