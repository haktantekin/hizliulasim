import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cityAt,
  venueCity,
  emptyFilters,
  findVenues,
  inView,
  istanbulClock,
  openAt,
  prepareVenues,
  validVenueData,
  venueMapPoints,
  venuePaths,
  type Venue,
} from './workplaces.ts';
import { placeRoute, readRoadTarget } from './maps/road-url.ts';
import { parseTransitPlannerUrl } from './transit/share-url.ts';
import { headerDrawerItems, bottomDrawerItems } from './siteNavigation.ts';
import { homeServiceItems } from './homeActionLinks.ts';

const point: Venue = {
  id: 'way-32',
  name: 'Çınar Kahve',
  district: 'Kadıköy',
  address: 'Moda',
  latitude: 40.99,
  longitude: 29.03,
  kind: 'cafe',
  wifi: 'yes',
  power: 'unknown',
  laptop: 'unknown',
  quiet: 'unknown',
  note: '',
  hours: 'Mo-Fr 08:00-17:00',
};
const now = new Date('2026-12-21T05:00:00Z');
test('Yol Tarifi uses the same directory, only draws a shared cafe once and combines features', () => {
  const approved = { ...point, id: 'node-10', laptop: 'yes', power: 'yes' } as const;
  const library = { ...point, id: 'node-12', kind: 'library' } as const;
  const all = [point, approved, library];
  assert.deepEqual(venueMapPoints(all, false, false, []), { cafes: [], work: [] });
  assert.equal(venueMapPoints(all, true, false, []).cafes.length, 2);
  const both = venueMapPoints(all, true, true, []);
  assert.equal(both.cafes.length, 1);
  assert.equal(both.work.length, 2);
  assert.equal(new Set([...both.work, ...both.cafes].map(item => item.id)).size, 3);
  const filtered = venueMapPoints(all, true, true, ['wifi', 'power', 'laptop']);
  assert.equal(filtered.cafes.length, 0);
  assert.equal(filtered.work.length, 1);
  assert.match(filtered.work[0].address!, /Wi-Fi · Priz · Laptopa uygun/);
  assert.equal(placeRoute(filtered.work[0]), placeRoute(approved));
  assert.equal(venueMapPoints(all, false, true, ['quiet']).work.length, 0);
});

test('City, district, list links and directions stay together outside Istanbul', () => {
  assert.equal(venueCity('unknown'), 'istanbul');
  assert.equal(cityAt(40.99, 29.03), 'istanbul');
  assert.equal(cityAt(36.9, 30.71), undefined);
  for (const [city, province, district, latitude, longitude] of [
    ['ankara', 'Ankara', 'Çankaya', 39.9208, 32.8541],
    ['izmir', 'İzmir', 'Konak', 38.427, 27.135],
  ] as const) {
    const venue = { ...point, district, latitude, longitude, kind: 'coworking' } as const;
    const payload = { version: 1, updatedAt: now.toISOString(), city, items: [venue] };
    assert.equal(cityAt(latitude, longitude), city);
    assert.ok(validVenueData(payload, city));
    assert.equal(validVenueData({ ...payload }), false);
    assert.ok(!validVenueData({ ...payload, items: [point] }, city));
    const [p] = prepareVenues([venue], 'work', city);
    assert.equal(p.province, province);
    const pins = venueMapPoints([venue], true, true, ['wifi'], city);
    assert.equal(pins.cafes.length, 0);
    assert.equal(pins.work[0].href, '/calisilabilecek-mekanlar?il=' + city);
    assert.ok(pins.work[0].address?.includes(province));
    const link = new URL(placeRoute(pins.work[0]), 'https://hizliulasim.com');
    assert.equal(link.searchParams.get('rota'), [latitude.toFixed(5), longitude.toFixed(5)].join(','));
    assert.equal(readRoadTarget(link.searchParams)?.name, venue.name);
  }
});

test('Only public Istanbul data is accepted', () => {
  const data = { version: 1, updatedAt: now.toISOString(), items: [point] };
  assert.ok(validVenueData(data));
  for (const changes of [
    { name: ' ' },
    { visible: 'no' },
    { id: 'bogus' },
    { latitude: 39 },
    { kind: 'office' },
    { wifi: true },
  ]) {
    assert.ok(!validVenueData({ ...data, items: [{ ...point, ...changes }] }));
  }
  assert.ok(!validVenueData({ ...data, items: [point, point] }));
});
test('Wi-Fi alone is insufficient for laptop work and explicit restrictions are respected', () => {
  assert.equal(inView(point, 'cafes'), true);
  assert.equal(inView(point, 'work'), false);
  assert.equal(inView({ ...point, laptop: 'yes' }, 'work'), true);
  for (const kind of ['library', 'coworking'] as const) {
    assert.equal(inView({ ...point, kind }, 'work'), true);
    assert.equal(inView({ ...point, kind, laptop: 'no' }, 'work'), false);
    assert.equal(inView({ ...point, kind }, 'cafes'), false);
  }
});
test('Istanbul schedules cover overnight periods and leave ambiguous exceptions unknown', () => {
  const t = istanbulClock(now);
  assert.deepEqual(t, { day: 0, minute: 480 });
  assert.equal(openAt(point.hours, t), true);
  assert.equal(openAt(point.hours, { ...t, minute: 1020 }), false);
  assert.equal(openAt('24/7', t), true);
  assert.equal(openAt('Fr-Su 21:00-02:00', { day: 0, minute: 100 }), true);
  assert.equal(openAt('Su off; Mo-Sa 09:00-19:00', t), false);
  for (const hours of ['', 'Mo 25:00-28:00', 'Mo-Fr 09:00-18:00; PH off', '24/7; Mo off'])
    assert.equal(openAt(hours, t), null);
});
test('Distance order, Turkish search, opening hours and multiple features', () => {
  const items = prepareVenues(
    [point, { ...point, id: 'node-20', name: 'Ada', latitude: 41.1, power: 'yes', hours: '' }],
    'cafes',
  );
  const list = findVenues(items, emptyFilters, [40.99, 29.03], now);
  assert.equal(list[0].distance, 0);
  assert.ok(list[1].distance! > 10000);
  assert.equal(
    findVenues(
      items,
      { ...emptyFilters, district: 'Kadıköy', search: 'cinar moda kadikoy', open: true },
      null,
      now,
    ).length,
    1,
  );
  assert.equal(
    findVenues(items, { ...emptyFilters, features: ['wifi', 'power'] }, null, now)[0].point.name,
    'Ada',
  );
  assert.equal(findVenues(items, { ...emptyFilters, features: ['power'], open: true }, null, now).length, 0);
  assert.equal(findVenues(items, { ...emptyFilters, kind: 'library' }, null, now).length, 0);
});
test('Both pages are accessible from the home and menu. Directions keep destination and locate the origin', () => {
  for (const links of [homeServiceItems, headerDrawerItems, bottomDrawerItems]) {
    for (const path of Object.values(venuePaths))
      assert.equal(links.filter((l) => l.href === path).length, 1);
  }
  const u = new URL(placeRoute(point), 'https://hizliulasim.com');
  assert.equal(u.pathname, '/yol-tarifi');
  const state = parseTransitPlannerUrl(u.searchParams);
  assert.equal(state.locateOrigin, true);
  assert.deepEqual(state.destination, {
    name: point.name,
    latitude: point.latitude,
    longitude: point.longitude,
  });
});
