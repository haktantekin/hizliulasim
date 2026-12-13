import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aggregateGroup, createAggregateSample, isAggregateSample } from './aggregateSample.ts';

test('reduces allowlisted public paths to broad groups and excludes private or unknown paths', () => {
  for (const [path, group] of Object.entries({
    '/': 'home', '/yol-tarifi': 'directions', '/otobus-duraklari/abcd-123': 'stops',
    '/otobus-hatlari/istanbul/500t': 'lines', '/minibus-hatlari/ankara': 'lines',
    '/rayli-sistemler/m4': 'lines', '/saat-bilgileri/basmane-odemis': 'schedules',
    '/ULASIM-REHBERI/kadikoy/': 'guides', '/harita': 'maps', '/iletisim': 'other',
  })) assert.equal(aggregateGroup(path), group);
  for (const path of [null, '', '/hesabim', '/u/name', '/profil', '/canli-yolculuk', '/api/test',
    '/yol-tarifi?o=41,29', '/harita#secret', '/otobus-duraklari/abc/xyz', '/unknown']) {
    assert.equal(aggregateGroup(path), null);
  }
});

test('initial render is unengaged and the final sample can only be emitted once', () => {
  const page = createAggregateSample('home', 2000);
  const sample = page.finish(64_500);
  assert.deepEqual(sample, { group: 'home', clicks: 0, routes: 0, depth: 0, active: 30, idle: 35, engaged: 0 });
  assert.ok(isAggregateSample(sample));
  page.click(65_000);
  assert.equal(page.finish(68_000), null);
});

test('splits active and idle at each 30 second gap and keeps maximum scroll bucket', () => {
  const page = createAggregateSample('directions', 0);
  page.click(45_000);
  page.route(60_000);
  page.interact(100_000);
  page.scroll(99.99, 120_000);
  page.scroll(30, 121_000);
  const sample = page.finish(122_499);
  assert.deepEqual(sample, { group: 'directions', clicks: 1, routes: 1, depth: 75, active: 95, idle: 25, engaged: 1 });
  assert.ok(isAggregateSample(sample));
});

test('an explicit gesture alone counts as engagement even below the first scroll threshold', () => {
  for (const percent of [0, 24.99, 25, 50, 100, 110]) {
    const page = createAggregateSample('guides', 0);
    page.scroll(percent, 1);
    const sample = page.finish(2500)!;
    assert.equal(sample.engaged, 1);
    assert.equal(sample.active, 5);
    assert.equal(sample.depth, percent < 25 ? 0 : Math.min(percent, 100));
    assert.ok(isAggregateSample(sample));
  }
  const page = createAggregateSample('other', 0);
  page.interact(1);
  assert.equal(page.finish(2)?.engaged, 1);
});

test('caps counters and total duration including ties in both rounding buckets', () => {
  const page = createAggregateSample('lines', 0);
  for (let i = 0; i < 25; i++) {
    page.click(1_797_500);
    page.route(1_797_500);
  }
  const sample = page.finish(3_600_000);
  assert.deepEqual(sample, { group: 'lines', clicks: 20, routes: 20, depth: 0, active: 35, idle: 1765, engaged: 1 });
  assert.ok(isAggregateSample(sample));
});

test('rejects identifiers, extra fields, missing fields, invalid buckets, and inconsistent counts', () => {
  const valid = { group: 'maps', clicks: 0, routes: 0, depth: 0, active: 5, idle: 0, engaged: 0 };
  for (const field of Object.keys(valid)) {
    const copy: Record<string, unknown> = { ...valid };
    delete copy[field];
    assert.equal(isAggregateSample(copy), false);
  }
  for (const invalid of [null, undefined, 0, 'text', [], [valid], {}, Object.create(valid)]) {
    assert.equal(isAggregateSample(invalid), false);
  }
  for (const change of [
    { tab: 'id' }, { path: '/' }, { target: 'url' }, { events: [] }, { source: 'google' }, { time: 123 },
    { group: '/harita' }, { group: 'constructor' }, { group: ['maps'] }, { engaged: true }, { engaged: 2 },
    { clicks: 1 }, { routes: 1 }, { depth: 25 }, { clicks: -1, engaged: 1 }, { clicks: 0.5, engaged: 1 },
    { routes: 21, engaged: 1 }, { routes: '1', engaged: 1 }, { depth: 99, engaged: 1 },
    { depth: 125, engaged: 1 }, { active: -5 }, { active: NaN }, { idle: 3 }, { idle: 1800 },
  ]) assert.equal(isAggregateSample({ ...valid, ...change }), false, JSON.stringify(change));
});
