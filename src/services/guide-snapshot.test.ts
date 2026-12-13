import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGuideSource, parseGuideSnapshot } from './guide-snapshot.ts';

const point = { id: '90', name: 'Hastane', latitude: 41, longitude: 29, href: '/ulasim-rehberi/hastaneler/hastane' };
const seed = parseGuideSnapshot({ version: 1, count: 1, generatedAt: '2025-03-01T00:00:00Z', points: [point] });
const newer = { ...seed, generatedAt: '2025-04-01T00:00:00Z', points: [{ ...point, name: 'Yeni' }] };

test('bundled production snapshot is complete and valid', () => {
  const data = JSON.parse(readFileSync(new URL('../data/guide-points.snapshot.json', import.meta.url), 'utf8'));
  assert.deepEqual(parseGuideSnapshot(data), data);
});

test('rejects corrupt, empty, out of bounds and unsorted or unsafe documents', () => {
  for (const value of [null, [], {}, { ...seed, count: 0, points: [] }, { ...seed, count: 3 },
    { ...seed, version: 2 }, { ...seed, count: 2, points: [point, point] }, { ...seed, generatedAt: 'broken' },
    ...[{ name: '' }, { href: '//example.com' }, { href: '/ulasim-rehberi/../bad' }, { latitude: 98 },
      { longitude: '29' }, { id: '26667', latitude: 40 }, { id: 5 }].map(p => ({ ...seed, points: [{ ...point, ...p }] })),
  ]) assert.throws(() => parseGuideSnapshot(value));
});

test('parallel requests share one static download without WordPress REST or per-stop keys', async () => {
  const urls: string[] = [];
  const source = createGuideSource(seed, async url => {
    urls.push(String(url));
    return Response.json(newer);
  });
  const results = await Promise.all(Array.from({ length: 100 }, source.refresh));
  for (const result of results) assert.deepEqual(result, newer);
  assert.deepEqual(await source.refresh(), newer);
  assert.deepEqual(urls, ['https://cms.hizliulasim.com/wp-content/uploads/hizliulasim-guides/points.json']);
});

test('cold start uses previous on invalid current, then local copy if both unavailable', async () => {
  for (const backup of [true, false]) {
    const urls: string[] = [];
    const source = createGuideSource(seed, async url => {
      urls.push(String(url).split('/').pop()!);
      if (urls.length === 1) return Response.json({ ...newer, count: 2 });
      return backup ? Response.json(newer) : new Response(null, { status: 503 });
    });
    assert.deepEqual(await source.refresh(), backup ? newer : seed);
    assert.deepEqual(urls, ['points.json', 'previous.json']);
  }
});

test('retains latest shared snapshot on timeout or stale CDN response and limits retries', async () => {
  for (const fail of [true, false]) {
    let calls = 0;
    const source = createGuideSource(seed, async () => {
      calls++;
      if (fail) throw new Error('timeout');
      return Response.json(seed);
    });
    source.remember(newer);
    assert.deepEqual(await source.refresh(), newer);
    assert.deepEqual(await source.refresh(), newer);
    assert.equal(calls, 1);
  }
});
