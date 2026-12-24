import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import test from 'node:test';
import { cargoTransitPoints, findCargo, initialFilters, options, toCargo, validCargo, type CargoSnapshot } from './cargo.ts';
import { homeServiceItems } from './homeActionLinks.ts';
import { headerDrawerItems, bottomDrawerItems } from './siteNavigation.ts';

const directory: CargoSnapshot = JSON.parse(gunzipSync(readFileSync(new URL('../data/cargo.json.gz', import.meta.url))).toString());
const items = directory.cargo.map(toCargo);

test('cargo snapshot, coverage and validation', () => {
  assert.ok(validCargo(directory));
  assert.equal(items.length, 3024);
  assert.equal(items.filter(i => i.address).length, 2100);
  assert.equal(options(items, 'province').length, 78);
  assert.equal(options(items, 'operator').length, 13);
  assert.equal(options(items, 'kind').length, 4);
  assert.ok(!validCargo({ ...directory, cargo: directory.cargo.slice(1) }));
  assert.ok(!validCargo({ ...directory, cargo: [directory.cargo[1], ...directory.cargo.slice(1)] }));
});

test('cargo filters, Turkish search and distances', () => {
  const results = findCargo(items, { ...initialFilters, province: 'İstanbul', operator: 'PUDO', district: 'Kadıköy', search: 'kadikoy' }, [40.99, 29.03]);
  assert.equal(results.length, 15);
  assert.ok(results.every(({ point, distance }, i) => point.operator === 'PUDO' && (!i || results[i - 1].distance! <= distance!)));
  assert.equal(findCargo(items, { ...initialFilters, kind: 'Kargo dolabı' }, null).length, 52);
  assert.equal(findCargo(items, { ...initialFilters, kind: 'PTT şubesi' }, null).length, 1182);
  const pins = cargoTransitPoints(items);
  assert.equal(new Set(pins.map(p => p.latitude + ',' + p.longitude)).size, 3024);
  assert.ok(pins.every(p => p.canRoute && p.address));
});

test('cargo finder is listed once in home and menus', () => {
  for (const list of [homeServiceItems, headerDrawerItems, bottomDrawerItems]) {
    assert.equal(list.filter(i => i.href === '/kargo-teslimat-noktalari').length, 1);
  }
});
