import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseCityRestaurants } from '../src/lib/city-restaurants.ts';
import { cityRestaurantPoint, rankCityRestaurants } from '../src/lib/city-restaurant-location.ts';
import { placeRoute } from '../src/lib/maps/road-url.ts';
import { parseTransitPlannerUrl } from '../src/lib/transit/share-url.ts';
import { formatTransitDistance } from '../src/lib/transit/distance.ts';

const list = parseCityRestaurants(JSON.parse(readFileSync(
  new URL('../src/data/city-restaurants.snapshot.json', import.meta.url), 'utf8',
)))!.restaurants;

test('İBB pin is distinct from centre and invalid pins are not placed on the map', () => {
  const base = 'https://harita.istanbul/2d/embed/0001?@=29,41,16';
  assert.deepEqual(cityRestaurantPoint(base + '&duk=40.91%2C29.03'), { latitude: 40.91, longitude: 29.03 });
  for (const url of [null, base, 'bad', 'https://example.com/?duk=41,29', base + '&duk=29,41',
    base + '&duk=41,29&duk=42,28', base + '&duk=41,', base + '&duk=1e2,29']) {
    assert.equal(cityRestaurantPoint(url), null);
  }
});

test('Istanbul branches sort by distance without changing the original list or hiding unlocated branches', () => {
  const missing = { ...list[0], id: 'missing', mapUrl: null };
  const all = [missing, ...list];
  const sorted = rankCityRestaurants(all, [41.02361, 29.01698]);
  assert.equal(sorted[0].restaurant.district, 'Üsküdar');
  assert.equal(formatTransitDistance(sorted[0].distance!), '0 m');
  assert.equal(sorted.at(-1)!.restaurant, missing);
  assert.equal(sorted.at(-1)!.distance, null);
  assert.ok(sorted.slice(0, -1).every((row, i) => row.point && (!i || row.distance! >= sorted[i-1].distance!)));
  assert.equal(all[0], missing);
  assert.deepEqual(rankCityRestaurants(all, null).map(r => r.restaurant), all);
});

test('Each restaurant opens its own planner destination without embedding the user position', () => {
  for (const { restaurant, point } of rankCityRestaurants(list, null)) {
    assert.ok(point);
    const params = new URL(placeRoute({ ...point, name: restaurant.name }), 'https://hizliulasim.com').searchParams;
    const state = parseTransitPlannerUrl(params);
    assert.equal(state.locateOrigin, true);
    assert.equal(state.origin, undefined);
    assert.equal(state.destination?.name, restaurant.name);
    assert.equal(state.destination?.latitude, Number(point.latitude.toFixed(5)));
    assert.equal(state.destination?.longitude, Number(point.longitude.toFixed(5)));
  }
});
