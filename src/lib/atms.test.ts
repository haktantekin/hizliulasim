import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import test from 'node:test';
import { atmTransitPoints, findAtms, initialFilters, options, toAtm, validAtms, type AtmSnapshot } from './atms.ts';
import { clinicTransitPoints, toCenter, type CenterRow } from './healthCenters.ts';
import { homeServiceItems } from './homeActionLinks.ts';
import { headerDrawerItems, bottomDrawerItems } from './siteNavigation.ts';

const directory: AtmSnapshot = JSON.parse(gunzipSync(readFileSync(new URL('../data/atms.json.gz', import.meta.url))).toString());
const atms = directory.atms.map(toAtm);

test('ATM snapshot and bank filters', () => {
  assert.ok(validAtms(directory));
  assert.equal(atms.length, 22800);
  assert.equal(options(atms, 'province').length, 81);
  assert.equal(options(atms, 'bank').length, 23);
  assert.equal(findAtms(atms, { ...initialFilters, province: 'İstanbul' }, null).length, 6009);
  const results = findAtms(atms, { ...initialFilters, bank: 'QNB', search: 'kadikoy', district: 'Kadıköy' }, [40.99, 29.03]);
  assert.ok(results.length > 1 && results.every(r => r.atm.bank === 'QNB' && r.atm.district === 'Kadıköy'));
  assert.ok(results[0].distance! <= results[1].distance!);
  assert.ok(!validAtms({ ...directory, atms: directory.atms.slice(0, 50) }));
  assert.ok(!validAtms({ ...directory, atms: [...directory.atms, directory.atms[0]] }));
});

test('exactly overlapping ATM locations retain every bank name', () => {
  const pins = atmTransitPoints(atms);
  assert.equal(pins.length, 22740);
  assert.ok(pins.some(p => p.name.includes(' · ')));
  assert.equal(new Set(pins.map(p => p.id)).size, pins.length);
});

test('clinic map skips missing locations and restricts directions', () => {
  const rows: CenterRow[] = JSON.parse(readFileSync(new URL('../data/health-centers.snapshot.json', import.meta.url), 'utf8')).centers;
  const points = clinicTransitPoints(rows.map(toCenter));
  assert.equal(points.length, 3138);
  const allowed = new Set(rows.filter(r => r.status === 'official' && !r.warning).map(r => r.id));
  assert.ok(allowed.size > 1400 && points.every(p => !!p.canRoute === allowed.has(p.id)));
});

test('both directories appear once on the home page and in both menus', () => {
  for (const list of [homeServiceItems, headerDrawerItems, bottomDrawerItems]) {
    for (const href of ['/atmler', '/saglik-ocaklari']) assert.equal(list.filter(i => i.href === href).length, 1);
  }
});
