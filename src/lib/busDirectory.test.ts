import assert from 'node:assert/strict';
import test from 'node:test';
import { groupIstanbulStops, istanbulLineSlug } from './busDirectory.ts';
import { buildFallbackPostEntries, buildSitemapGroups, buildStopSitemap, serializeSitemapIndex, serializeUrlSet } from './sitemapEngine.ts';
import { loadSitemapGroups } from './sitemapData.ts';

const baseUrl = 'https://hizliulasim.com';

test('WP cannot restore retired lines, while the current E-3 route remains discoverable', () => {
  assert.equal(istanbulLineSlug('E-3'), 'e-3');
  assert.equal(istanbulLineSlug('../1'), null);
  assert.equal(istanbulLineSlug('19V-1'), '19v-1');
  const groups = buildSitemapGroups({
    baseUrl, staticPaths: [], categories: [], busCodes: ['19V', '19V-1', 'e-3', '19v'],
    ankaraBusCodes: ['442'], izmirBusCodes: ['446'], includeStopDirectory: true,
    cmsItems: ['e-3', '39d', '19v', 'ankara/999', 'izmir/888'].map((code) => ({ url: '/otobus-hatlari/' + code })),
  });
  const entries = groups.find(({ name }) => name === 'otobus-hatlari')!.entries;
  assert.deepEqual(entries.map(({ url }) => new URL(url).pathname), [
    '/otobus-hatlari', '/otobus-hatlari/19v', '/otobus-hatlari/19v-1',
    '/otobus-hatlari/ankara', '/otobus-hatlari/ankara/442', '/otobus-hatlari/e-3', '/otobus-hatlari/istanbul',
    '/otobus-hatlari/izmir', '/otobus-hatlari/izmir/446',
  ]);
  assert.match(serializeSitemapIndex(groups, baseUrl), /sitemaps\/otobus-duraklari\.xml/);
});

test('Beylerbeyi no longer redirects away from its canonical station', () => {
  const [group] = groupIstanbulStops([{ SDURAKADI: 'BEYLERBEYİ', SDPICARETNO: '219312' }]);
  assert.equal(group.stops[0].href, '/otobus-duraklari/beylerbeyi-219312');
});

test('stop links use the detail slug, group accented initials, and deduplicate by code', () => {
  const groups = groupIstanbulStops([
    { SDPICARETNO: '220051', SDURAKADI: 'KİRAZLITEPE' },
    { SDPICARETNO: '220051', SDURAKADI: 'Duplicate' },
    { SDPICARETNO: '200', SDURAKADI: 'ŞİŞLİ' },
    { SDPICARETNO: '201', SDURAKADI: 'SİRKECİ' },
    { SDPICARETNO: '202', SDURAKADI: '15 TEMMUZ' },
    { SDPICARETNO: '../23', SDURAKADI: 'Bad' },
    { SDPICARETNO: '999', SDURAKADI: ' ' },
  ]);
  assert.deepEqual(groups.map(({ key }) => key), ['0-9', 'k', 's']);
  const entries = buildStopSitemap(baseUrl, groups);
  assert.equal(entries.length, 8);
  assert.equal(entries.some(({ url }) => url.endsWith('/otobus-duraklari/kirazlitepe-220051')), true);
  assert.equal(entries.some(({ url }) => url.endsWith('/otobus-duraklari/harf/s')), true);
  assert.doesNotMatch(serializeUrlSet(entries), /lastmod|duplicate/);
});

test('WP fallback reads UTC fields, never guesses a local time', () => {
  const entries = buildFallbackPostEntries({
    baseUrl, categories: [{ id: 1, count: 2, slug: 'ulasim-rehberi', parent: 0 }],
    posts: [
      { slug: 'a', categories: [1], modified_gmt: '2026-12-11T21:30:00', modified: '2026-12-12T00:30:00' },
      { slug: 'b', categories: [1], modified: '2026-12-12T00:30:00' },
    ],
  });
  assert.equal(entries[0].modified, '2026-12-11T21:30:00.000Z');
  assert.equal(entries[1].modified, undefined);
});

test('the production index covers routing and stops and propagates a failed bus catalogue', async () => {
  const fetchImpl = async (input: string | URL) => Response.json(String(input).endsWith('sitemap-feed') ? { items: [] } : []);
  const groups = await loadSitemapGroups({ fetchImpl, getBusCodes: async () => ['1'] });
  assert.ok(groups.find(({ name }) => name === 'static')?.entries.some(({ url }) => url === baseUrl + '/yol-tarifi'));
  assert.ok(groups.find(({ name }) => name === 'otobus-duraklari'));
  await assert.rejects(loadSitemapGroups({ fetchImpl, getBusCodes: async () => { throw new Error('snapshot'); } }), /snapshot/);
});
