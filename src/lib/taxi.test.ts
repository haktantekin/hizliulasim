import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import test from 'node:test';
import { directoryTransitPoints, findPlaces, initialFilters, options, toPlace, validDirectory, type DirectorySnapshot } from './operatorDirectory.ts';
import { homeServiceItems } from './homeActionLinks.ts';
import { headerDrawerItems, bottomDrawerItems } from './siteNavigation.ts';

const data: DirectorySnapshot<'taxi'> = JSON.parse(gunzipSync(readFileSync(new URL('../data/taxi.json.gz', import.meta.url))).toString());
const items = data.taxi.map(toPlace);
test('Taksi excludes review records and repeats', () => {
  assert.ok(validDirectory(data, 'taxi'));
  assert.ok(!validDirectory(data, 'wifi'));
  assert.ok(!validDirectory({ ...data, taxi: [data.taxi[1], ...data.taxi.slice(1)] }, 'taxi'));
  assert.equal(items.length, 1122);
  assert.equal(new Set(items.map(p => p.latitude + ',' + p.longitude)).size, items.length);
  assert.deepEqual(options(items, 'province'), ['İstanbul', 'İzmir', 'Konya']);
  assert.equal(items.filter(p => p.province === 'İstanbul').length, 578);
  assert.ok(items.every(p => (p.province === 'İstanbul' ? !p.address : !!p.address) && p.id.startsWith('taxi-')));
});
test('Taksi filters, neighbourhoods and routing', () => {
  const results = findPlaces(items, { ...initialFilters, province: 'İstanbul', district: 'Kadıköy', search: 'kalamis' }, [40.97, 29.06]);
  assert.equal(results.length, 3);
  assert.ok(results[0].distance! <= results[1].distance!);
  assert.equal(findPlaces(items, { ...initialFilters, province: 'İzmir' }, null).length, 463);
  assert.equal(findPlaces(items, { ...initialFilters, province: 'Konya' }, null).length, 81);
  assert.ok(directoryTransitPoints(items).every(p => p.canRoute && p.address));
});
test('Taksi links on home and in both menus', () => {
  for (const list of [homeServiceItems, headerDrawerItems, bottomDrawerItems]) {
    assert.equal(list.filter(i => i.href === '/taksi-duraklari').length, 1);
  }
});
