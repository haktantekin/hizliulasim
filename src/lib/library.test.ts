import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import test from 'node:test';
import { directoryTransitPoints, findPlaces, initialFilters, options, toPlace, validDirectory, type DirectorySnapshot } from './operatorDirectory.ts';
import { homeServiceItems } from './homeActionLinks.ts';
import { headerDrawerItems, bottomDrawerItems } from './siteNavigation.ts';

const data: DirectorySnapshot<'library'> = JSON.parse(gunzipSync(readFileSync(new URL('../data/library.json.gz', import.meta.url))).toString());
const items = data.library.map(toPlace);
test('Kütüphane haritasında yalnızca tekil ve doğrulanan kayıtlar yer alır', () => {
  assert.ok(validDirectory(data, 'library'));
  assert.ok(!validDirectory(data, 'taxi'));
  assert.ok(!validDirectory({ ...data, library: [data.library[1], ...data.library.slice(1)] }, 'library'));
  assert.equal(items.length, 1088);
  assert.equal(new Set(items.map(p => p.latitude + ',' + p.longitude)).size, items.length);
  assert.equal(options(items, 'province').length, 80);
  assert.ok(items.every(p => p.id.startsWith('library-') && p.sources && p.province !== 'Hakkâri'));
});
test('Kütüphane türü, ilçe, ad ve yol tarifi', () => {
  const results = findPlaces(items, { ...initialFilters, province: 'İstanbul', district: 'Beyoğlu', search: 'ataturk kitapligi' }, [41.04, 28.99]);
  assert.equal(results.length, 1);
  assert.match(results[0].point.address, /Miralay/);
  assert.ok(results[0].distance! < 250);
  assert.equal(findPlaces(items, { ...initialFilters, kind: 'Çocuk' }, null).length, 42);
  assert.equal(findPlaces(items, { ...initialFilters, province: 'İstanbul', search: 'rami kutuphanesi', district: 'Eyüpsultan' }, null).length, 1);
  assert.ok(directoryTransitPoints(items).every(p => p.canRoute && p.address));
});
test('Ana sayfa ve menülerde kütüphane bağlantısı bir kez yer alır', () => {
  for (const list of [homeServiceItems, headerDrawerItems, bottomDrawerItems]) {
    assert.equal(list.filter(i => i.href === '/yakindaki-kutuphaneler').length, 1);
  }
});
