import assert from 'node:assert/strict';
import test from 'node:test';
import { groupIstanbulStops, istanbulLineSlug, legacyStopDestination, legacyStopName, officialStopGuides } from './busDirectory.ts';
import { buildFallbackPostEntries, buildSitemapGroups, buildStopSitemap, serializeSitemapIndex, serializeUrlSet } from './sitemapEngine.ts';
import { loadSitemapGroups } from './sitemapData.ts';
import { regions } from './regional.ts';
import { archiveSnapshot, savedArchivePage } from './archiveSnapshot.ts';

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
    '/otobus-hatlari/izmir', '/otobus-hatlari/izmir/446', ...regions.map(city => city.href),
  ].sort((a, b) => a.localeCompare(b)));
  assert.match(serializeSitemapIndex(groups, baseUrl), /sitemaps\/otobus-duraklari\.xml/);
});

test('sitemap retains the verified Turkish line code and emits only the current guide URL', () => {
  const groups = buildSitemapGroups({
    baseUrl, staticPaths: [], categories: [], busCodes: ['11ÜS', '11üs'],
    cmsItems: [
      { url: '/ulasim-rehberi/nasil-giderim/cevahir-avm' },
      { url: '/ulasim-rehberi/avmler/cevahir-avm/' },
      { url: '/ulasim-rehberi/nasil-giderim/unknown' },
      { url: '/eglence-merkezleri' },
    ],
  });
  assert.deepEqual(groups.find(g => g.name === 'ulasim-rehberi')?.entries.map(e => e.url), [
    baseUrl + '/ulasim-rehberi/avmler/cevahir-avm', baseUrl + '/ulasim-rehberi/eglence-merkezleri',
  ]);
  assert.equal(groups.flatMap(g => g.entries).filter(e => e.url.endsWith('/11%C3%BCs')).length, 1);
});

test('official stops have distinct canonical links and cannot override a newer directory entry', () => {
  const listed = buildStopSitemap(baseUrl, groupIstanbulStops([
    { SDPICARETNO: '222531', SDURAKADI: 'Yeni Durak' }, ...officialStopGuides,
  ])).map(item => item.url);
  assert.equal(listed.filter(u => u.endsWith('-222531')).length, 1);
  assert.ok(listed.includes(baseUrl + '/otobus-duraklari/yeni-durak-222531'));
  assert.ok(listed.includes(baseUrl + '/otobus-duraklari/aydogdu-caddesi-259571'));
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

test('old stop names resolve by exact match and show all directions for an ambiguous name', () => {
  const groups = groupIstanbulStops([
    { SDURAKADI: 'BÜYÜKYALI CADDESİ', SDPICARETNO: '175791' },
    { SDURAKADI: 'İSTİNYE ANADOLU LİSESİ', SDPICARETNO: '116511' },
    { SDURAKADI: 'İSTİNYE ANADOLU LİSESİ', SDPICARETNO: '116512' },
    { SDURAKADI: 'İSTİNYE ANADOLU LİSESİ GİRİŞ', SDPICARETNO: '116513' },
  ]);
  assert.equal(legacyStopDestination(legacyStopName('BüyükYalı-Caddesi')!, null, groups), '/otobus-duraklari/buyukyali-caddesi-175791');
  assert.equal(legacyStopDestination('istinye-anadolu-lisesi', null, groups), '/otobus-duraklari?q=istinye-anadolu-lisesi');
  assert.equal(legacyStopDestination('istinye-anadolu', null, groups), null);
});

test('old names ending in a number produce an alias only if the number is not a current stop code', () => {
  const groups = groupIstanbulStops([{ SDURAKADI: 'TEM YOLU 2', SDPICARETNO: '185541' }]);
  const name = legacyStopName('tem-yolu-2')!;
  assert.equal(legacyStopDestination(name, '2', groups), '/otobus-duraklari/tem-yolu-2-185541');
  const shortCodeGroup = groupIstanbulStops([{ SDURAKADI: 'SU YOLU', SDPICARETNO: '2' }]);
  assert.equal(legacyStopDestination(name, '2', [...groups, ...shortCodeGroup]), null);
  for (const slug of ['185541', 'tem-yolu-2-185541', '../tem-yolu-2', 'tem-yolu-2?redirect=https://other.test', '%2Ftem-yolu-2']) {
    assert.equal(legacyStopName(slug), null);
  }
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

test('a non-JSON CMS response keeps full article sitemaps and accurate archive pagination', async () => {
  const groups = await loadSitemapGroups({
    getBusCodes: async () => ['KM45'],
    fetchImpl: async () => new Response('<html>Service unavailable</html>'),
  });
  for (const path of ['ulasim-rehberi', 'saat-bilgileri', 'yuruyus-rotalari', 'ne-kadar-yakar']) {
    const links = groups.find(group => group.name === path)!.entries.map(entry => entry.url);
    assert.ok(links.length > 1);
    assert.equal(links.length, new Set(links).size);
    assert.ok(links.every(link => link.startsWith(baseUrl + '/' + path)));
  }
  for (const category of archiveSnapshot.categories) {
    assert.equal(savedArchivePage(category.id, 1, 20)?.total, category.count);
  }
  const train = archiveSnapshot.tags.find(t => t.slug === 'tren-seferleri')!;
  const page = savedArchivePage(6, 1, 20, train.id);
  assert.ok(page && page.posts.length && page.posts.every(p => p.tags.includes(train.id)));
  assert.equal(savedArchivePage(6, 999, 20), null);
  assert.equal(savedArchivePage(9999999, 1, 20), null);
});

test('the production index covers routing and stops and propagates a failed bus catalogue', async () => {
  const fetchImpl = async (input: string | URL) => Response.json(String(input).endsWith('sitemap-feed') ? { items: [] } : []);
  const groups = await loadSitemapGroups({ fetchImpl, getBusCodes: async () => ['1'] });
  assert.ok(groups.find(({ name }) => name === 'static')?.entries.some(({ url }) => url === baseUrl + '/yol-tarifi'));
  assert.ok(groups.find(({ name }) => name === 'otobus-duraklari'));
  await assert.rejects(loadSitemapGroups({ fetchImpl, getBusCodes: async () => { throw new Error('snapshot'); } }), /snapshot/);
});
