import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import test from 'node:test';
import { directoryTransitPoints, findPlaces, initialFilters, options, toPlace, validDirectory, type DirectorySnapshot } from './operatorDirectory.ts';
import { homeServiceItems } from './homeActionLinks.ts';
import { headerDrawerItems, bottomDrawerItems } from './siteNavigation.ts';

const data: DirectorySnapshot<'wifi'> = JSON.parse(gunzipSync(readFileSync(new URL('../data/wifi.json.gz', import.meta.url))).toString());
const items = data.wifi.map(toPlace);
test('Wi-Fi snapshot excludes review records and duplicate coordinates', () => {
  assert.ok(validDirectory(data, 'wifi'));
  assert.ok(!validDirectory(data, 'cargo'));
  assert.ok(!validDirectory({ ...data, wifi: [data.wifi[1], ...data.wifi.slice(1)] }, 'wifi'));
  assert.equal(items.length, 1205);
  assert.equal(new Set(items.map(p => p.latitude + ',' + p.longitude)).size, items.length);
  assert.deepEqual(options(items, 'province'), ['Çanakkale', 'İstanbul', 'İzmir', 'Konya']);
  assert.ok(items.every(p => p.sourceDate && !/test/i.test(p.name)));
});
test('Wi-Fi filters, distance and routing', () => {
  const results = findPlaces(items, { ...initialFilters, province: 'İstanbul', district: 'Kadıköy', operator: 'İBB Wi-Fi', search: 'kadikoy' }, [40.99, 29.03]);
  assert.equal(results.length, 25);
  assert.ok(results.every((r, i) => !i || results[i - 1].distance! <= r.distance!));
  assert.equal(findPlaces(items, { ...initialFilters, kind: 'Ulaşım' }, null).length, 341);
  assert.ok(directoryTransitPoints(items).every(p => p.canRoute && p.address));
});
test('Wi-Fi links on home and in both menus', () => {
  for (const list of [homeServiceItems, headerDrawerItems, bottomDrawerItems]) {
    assert.equal(list.filter(i => i.href === '/ucretsiz-wifi-noktalari').length, 1);
  }
});
