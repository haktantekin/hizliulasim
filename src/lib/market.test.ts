import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import test from 'node:test';
import { directoryTransitPoints, findPlaces, initialFilters, options, toPlace, validDirectory, type DirectorySnapshot } from './operatorDirectory.ts';
import { homeServiceItems } from './homeActionLinks.ts';
import { headerDrawerItems, bottomDrawerItems } from './siteNavigation.ts';

const data: DirectorySnapshot<'market'> = JSON.parse(gunzipSync(readFileSync(new URL('../data/market.json.gz', import.meta.url))).toString());
const items = data.market.map(toPlace);
test('Semt pazarı excludes review records and repeats', () => {
  assert.ok(validDirectory(data, 'market'));
  assert.ok(!validDirectory(data, 'wifi'));
  assert.ok(!validDirectory({ ...data, market: [data.market[1], ...data.market.slice(1)] }, 'market'));
  assert.equal(items.length, 735);
  assert.equal(new Set(items.map(p => p.latitude + ',' + p.longitude)).size, items.length);
  assert.deepEqual(options(items, 'province'), ['İstanbul', 'İzmir', 'Konya']);
  assert.equal(items.filter(p => p.province === 'İstanbul').length, 432);
  assert.equal(items.filter(p => p.marketDays?.length).length, 662);
  assert.ok(items.every(p => p.id.startsWith('market-')));
  for (const days of [['Paz'], ['Salı', 'Salı'], null]) {
    const sample = structuredClone(data);
    Object.assign(sample.market[0], { 11: days });
    assert.ok(!validDirectory(sample, 'market'));
  }
});
test('Market days match exactly, including multi-day markets', () => {
  const filter = (day: string) => findPlaces(items, { ...initialFilters, day }, null);
  assert.equal(filter('Cuma').length, 99);
  assert.equal(filter('Cumartesi').length, 119);
  assert.equal(filter('Pazar').length, 110);
  assert.equal(filter('Pazartesi').length, 70);
  const results = findPlaces(items, { ...initialFilters, province: 'İstanbul', district: 'Kadıköy', search: 'hasanpasa', day: 'Salı' }, [40.97, 29.06]);
  assert.equal(results.length, 1);
  assert.deepEqual(results[0].point.marketDays, ['Salı', 'Cuma']);
  assert.ok(directoryTransitPoints([results[0].point])[0].address?.includes('Salı, Cuma'));
  assert.ok(filter('Cuma').some(r => r.point.id === results[0].point.id));
  assert.ok(directoryTransitPoints(items).every(p => p.canRoute && p.address));
});
test('Semt pazarı links on home and in both menus', () => {
  for (const list of [homeServiceItems, headerDrawerItems, bottomDrawerItems]) {
    assert.equal(list.filter(i => i.href === '/semt-pazarlari').length, 1);
  }
});
