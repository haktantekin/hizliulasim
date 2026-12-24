import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import test from 'node:test';
import { directoryTransitPoints, findPlaces, initialFilters, options, toPlace, validDirectory, type DirectorySnapshot } from './operatorDirectory.ts';
import { homeServiceItems } from './homeActionLinks.ts';
import { headerDrawerItems, bottomDrawerItems } from './siteNavigation.ts';

const data: DirectorySnapshot<'bread'> = JSON.parse(gunzipSync(readFileSync(new URL('../data/bread.json.gz', import.meta.url))).toString());
const items = data.bread.map(toPlace);
test('Halk Ekmek excludes review records and repeats', () => {
  assert.ok(validDirectory(data, 'bread'));
  assert.ok(!validDirectory(data, 'wifi'));
  assert.ok(!validDirectory({ ...data, bread: [data.bread[1], ...data.bread.slice(1)] }, 'bread'));
  assert.equal(items.length, 781);
  assert.equal(new Set(items.map(p => p.latitude + ',' + p.longitude)).size, items.length);
  assert.deepEqual(options(items, 'province'), ['İstanbul', 'İzmir']);
  assert.equal(items.filter(p => p.province === 'İstanbul').length, 688);
  assert.ok(items.every(p => p.sourceDate === '2025' && p.address && p.id.startsWith('bread-')));
});
test('Halk Ekmek filters, neighbourhoods and routing', () => {
  const results = findPlaces(items, { ...initialFilters, province: 'İstanbul', district: 'Kadıköy', search: 'caddebostan' }, [40.97, 29.06]);
  assert.equal(results.length, 2);
  assert.ok(results[0].distance! <= results[1].distance!);
  assert.equal(findPlaces(items, { ...initialFilters, operator: 'Grand Plaza Halk Ekmek' }, null).length, 93);
  assert.equal(findPlaces(items, { ...initialFilters, kind: 'Büfe' }, null).length, 778);
  assert.ok(directoryTransitPoints(items).every(p => p.canRoute && p.address));
});
test('Halk Ekmek links on home and in both menus', () => {
  for (const list of [homeServiceItems, headerDrawerItems, bottomDrawerItems]) {
    assert.equal(list.filter(i => i.href === '/halk-ekmek-bufeleri').length, 1);
  }
});
