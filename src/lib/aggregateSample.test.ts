import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aggregateDevice, aggregateGroup, createAggregateSample, isAggregateSample } from './aggregateSample.ts';

test('reduces allowlisted public paths to broad groups and excludes private or unknown paths', () => {
  for (const [path, group] of Object.entries({
    '/yuruyus-rotalari/istanbul/feshane-fener': 'walks', '/otobus-duraklari': 'directories',
    '/otobus-duraklari/harf/0-9': 'directories', '/otobus-duraklari/harf/a': 'directories',
    '/otobus-hatlari': 'directories', '/otobus-hatlari/konya': 'directories',
    '/otobus-hatlari/istanbul': 'directories', '/otobus-hatlari/500t': 'lines',
    '/minibus-hatlari': 'directories', '/rayli-sistemler': 'directories',
    '/minibus-hatlari/istanbul/a-17': 'lines',
    '/': 'home', '/yol-tarifi': 'directions', '/otobus-duraklari/abcd-123': 'stops',
    '/otobus-hatlari/istanbul/500t': 'lines', '/minibus-hatlari/ankara': 'directories',
    '/rayli-sistemler/m4': 'lines', '/saat-bilgileri/basmane-odemis': 'schedules',
    '/ULASIM-REHBERI/kadikoy/': 'guides', '/harita': 'maps', '/iletisim': 'other',
  })) assert.equal(aggregateGroup(path), group);
  assert.equal(aggregateGroup('/minibus-hatlari/istanbul/kadikoy', true), 'directories');
  assert.ok(isAggregateSample(createAggregateSample('directories', 0, 'mobile', false).finish(2000)));
  for (const path of [null, '', '/hesabim', '/u/name', '/profil', '/canli-yolculuk', '/api/test',
    '/yol-tarifi?o=41,29', '/harita#secret', '/yuruyus-rotalari/istanbul/foo?private', '/otobus-duraklari/abc/xyz', '/unknown']) {
    assert.equal(aggregateGroup(path), null);
  }
});

const screen = {
  device: 'mobile', resumed: 0, results: 0, schedule: 0, guideRoute: 0, guideMap: 0, stop: 'none', wait: 0,
};

test('initial render is unengaged and the final sample can only be emitted once', () => {
  const page = createAggregateSample('home', 2000, 'mobile', false);
  const sample = page.finish(64_500);
  assert.deepEqual(sample, { ...screen, group: 'home', clicks: 0, routes: 0, depth: 0, active: 30, idle: 33, engaged: 0 });
  assert.ok(isAggregateSample(sample));
  page.click(65_000);
  assert.equal(page.finish(68_000), null);
});

test('splits active and idle at each 30 second gap and keeps maximum scroll bucket', () => {
  const page = createAggregateSample('directions', 0, 'mobile', false);
  page.click(45_000);
  page.route(60_000);
  page.interact(100_000);
  page.scroll(99.99, 120_000);
  page.scroll(30, 121_000);
  const sample = page.finish(122_499);
  assert.deepEqual(sample, { ...screen, group: 'directions', clicks: 1, routes: 1, depth: 95, active: 97, idle: 25, engaged: 1 });
  assert.ok(isAggregateSample(sample));
});

test('an explicit gesture alone counts as engagement even below the first scroll threshold', () => {
  for (const percent of [0, 24.99, 25, 50, 100, 110]) {
    const page = createAggregateSample('guides', 0, 'mobile', false);
    page.scroll(percent, 1);
    const sample = page.finish(2500)!;
    assert.equal(sample.engaged, 1);
    assert.equal(sample.active, 3);
    assert.equal(sample.depth, Math.min(Math.floor(percent / 5) * 5, 100));
    assert.ok(isAggregateSample(sample));
  }
  const page = createAggregateSample('other', 0, 'mobile', false);
  page.interact(1);
  assert.equal(page.finish(2)?.engaged, 1);
});

test('caps counters and total duration including ties in both rounding buckets', () => {
  const page = createAggregateSample('lines', 0, 'mobile', false);
  for (let i = 0; i < 25; i++) {
    page.click(1_797_500);
    page.route(1_797_500);
  }
  const sample = page.finish(3_600_000);
  assert.deepEqual(sample, { ...screen, group: 'lines', clicks: 20, routes: 20, depth: 0, active: 33, idle: 1767, engaged: 1 });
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

test('responsive widths, very short successful tasks and refocus are explicit', () => {
  assert.equal(aggregateDevice(767), 'mobile');
  assert.equal(aggregateDevice(768), 'desktop');
  const page = createAggregateSample('guides', 0, 'mobile', false);
  page.action('guide_route', 60);
  page.action('guide_route', 70);
  page.action('guide_map', 80);
  page.click(100);
  const sample = page.finish(220)!;
  assert.equal(sample.active, 1);
  assert.equal(sample.guideMap, 1);
  assert.equal(sample.guideRoute, 1);
  assert.ok(isAggregateSample(sample));
  const second = createAggregateSample('guides', 50000, 'desktop', true).finish(52100)!;
  assert.deepEqual(second, { ...screen, resumed: 1, device: 'desktop', group: 'guides', guideSection: 0,
    clicks: 0, routes: 0, depth: 0, active: 2, idle: 0, engaged: 0 });
  assert.ok(isAggregateSample(second));
});

test('pair searches with results only once, ignore arbitrary events or guide actions outside guides', () => {
  const page = createAggregateSample('lines', 0, 'mobile', false);
  for (const name of ['route_result', 'route_search', 'route_search', 'route_result', 'route_result',
    'schedule', 'guide_route', { location: 'private' }]) page.action(name, 500);
  const sample = page.finish(3500)!;
  assert.deepEqual(sample, { ...screen, group: 'lines', results: 1, schedule: 1,
    clicks: 0, routes: 2, depth: 0, active: 4, idle: 0, engaged: 1 });
  assert.ok(isAggregateSample(sample));
});

test('first observed stop response separates success, empty, error, and leaving while waiting', () => {
  for (const stop of ['ready', 'empty', 'error', 'pending']) {
    const page = createAggregateSample('stops', 1000, 'mobile', false);
    page.stopState('loading', 1000);
    if (stop !== 'pending') {
      page.stopState(stop, 2630);
      page.stopState('error', 5000);
    }
    const sample = page.finish(6900)!;
    assert.equal(sample.stop, stop);
    assert.equal(sample.wait, stop === 'pending' ? 6 : 2);
    assert.equal(sample.engaged, 0);
    assert.ok(isAggregateSample(sample));
  }
});

test('strict screen summary schema rejects added data, partial schemas and inconsistent counters', () => {
  const valid = createAggregateSample('stops', 0, 'desktop', true).finish(2050)!;
  for (const edit of [{ referrer: 'x' }, { device: 'user-agent' }, { device: null }, { resumed: 2 },
    { depth: 3, engaged: 1 }, { schedule: 2 }, { guideMap: 1 }, { guideRoute: 1, engaged: 1 },
    { results: 1 }, { stop: 'unknown' }, { stop: 'pending', wait: 0 }, { stop: 'ready', wait: 3 },
    { stop: 'ready', group: 'home' }, { wait: 1 }]) assert.equal(isAggregateSample({ ...valid, ...edit }), false);
  for (const key of Object.keys(valid)) {
    const copy = { ...valid } as Record<string, unknown>;
    delete copy[key];
    assert.equal(isAggregateSample(copy), false);
  }
});

test('guide shortcuts are binary, non-identifying and optional for prior clients', () => {
  for (const group of ['guides', 'walks'] as const) {
    const page = createAggregateSample(group, 0, 'mobile', false);
    page.action('guide_section', 200);
    page.action('guide_section', 400);
    const sample = page.finish(1800)!;
    assert.equal(sample.guideSection, 1);
    assert.equal(sample.engaged, 1);
    assert.ok(isAggregateSample(sample));
    const previous = { ...sample };
    delete previous.guideSection;
    assert.ok(isAggregateSample(previous));
    assert.equal(isAggregateSample({ ...sample, engaged: 0 }), false);
    for (const bad of [2, -1, 'section', true, null, undefined, { href: 'private' }]) {
      assert.equal(isAggregateSample({ ...sample, guideSection: bad }), false);
    }
  }
  const other = createAggregateSample('stops', 0, 'mobile', false);
  other.action('guide_section', 200);
  const summary = other.finish(500)!;
  assert.equal(Object.hasOwn(summary, 'guideSection'), false);
  assert.equal(isAggregateSample({ ...summary, guideSection: 0 }), false);
});
