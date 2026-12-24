import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { findCenters, initialFilters, options, toCenter, type CenterRow } from './healthCenters.ts';

const rows: CenterRow[] = JSON.parse(readFileSync(new URL('../data/health-centers.snapshot.json', import.meta.url), 'utf8')).centers;
const centers = rows.map(toCenter);

test('public directory preserves 81 provinces and limits routes to unflagged official locations', () => {
  assert.equal(new Set(rows.map(row => row.id)).size, 5763);
  assert.equal(options(centers, 'province').length, 81);
  assert.equal(centers.filter(c => c.point).length, 3138);
  assert.equal(centers.filter(c => c.status === 'official').length, 1469);
  for (const c of centers) {
    assert.equal(!!c.point, c.status !== 'missing');
    assert.equal(!!c.point?.canRoute, c.status === 'official' && !c.warning);
    assert.match(c.source, /^https:\/\/[a-z0-9.-]+\.(gov|bel)\.tr\//i);
    if (c.phone) assert.match(c.phone, /^0[234]\d{9}$/);
  }
});

test('search by district, missing coordinates and Turkish characters', () => {
  const results = findCenters(centers, { ...initialFilters, search: 'nigde', district: 'Bor' }, null);
  assert.ok(results.length && results.every(({ center }) => center.province === 'Niğde'));
  assert.equal(findCenters(centers, { ...initialFilters, location: 'missing' }, null).length, 2625);
  const nearby = findCenters(centers, initialFilters, [41, 29]);
  assert.ok(nearby[0].distance !== null && nearby[0].distance < 10000);
  assert.equal(nearby.at(-1)?.distance, null);
});
