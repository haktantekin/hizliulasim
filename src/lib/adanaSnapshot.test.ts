import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import type { AdanaBusDetail } from './adanaBus.ts';
import { createAdanaSnapshotReader } from './adanaSnapshot.ts';
import { buildSitemapGroups } from './sitemapEngine.ts';

const updatedAt = '2026-12-14T18:30:00+00:00';
const line: Omit<AdanaBusDetail, 'updatedAt'> = {
  code: '114-A', name: 'M1 AVM – Optimum', origin: 'M1 AVM', destination: 'Optimum',
  directions: [{
    id: '22', name: 'M1 AVM – Optimum', origin: 'M1 AVM', destination: 'Optimum',
    stops: [{ code: '42343', name: 'M1 AVM 1A', longitude: 35.24, latitude: 37.02, order: 1 }],
    shape: [[35.24, 37.02], [35.25, 37.02]],
    schedules: { weekday: [{ time: '06:25', note: 'Ek servis' }], saturday: [], sunday: [{ time: '07:00' }] },
    notice: { title: 'Ek servis duyurusu', description: '06:25 ek araç kalkışı.' },
  }],
};

test('falls back on malformed schedules and keeps weekly groups, route notes and variants', async () => {
  const files = new Map<string, Buffer>();
  function write(path: string, value: unknown) {
    const bytes = Buffer.from(JSON.stringify(value));
    files.set(path, bytes);
    return createHash('sha256').update(bytes).digest('hex');
  }
  function addPackage(slot: 'current' | 'previous', detail: Omit<AdanaBusDetail, 'updatedAt'>) {
    const version = `adana-${(slot === 'current' ? 'a' : 'b').repeat(32)}`;
    const base = `versions/${version}/`;
    const { directions, ...summary } = detail;
    const directorySha256 = write(`${base}directory.json`, [summary]);
    const lineSha256 = { [detail.code]: write(`${base}lines/${detail.code}.json`, { ...summary, directions }) };
    const manifestSha256 = write(`${base}manifest.json`, { version, schemaVersion: 1, directorySha256, lineSha256, updatedAt });
    write(`${slot}.json`, { version, manifestSha256 });
  }

  const malformed = structuredClone(line);
  malformed.directions[0].schedules.weekday[0].time = '06:99';
  addPackage('current', malformed);
  addPackage('previous', line);
  const reader = createAdanaSnapshotReader(async file => {
    const bytes = files.get(file);
    assert.ok(bytes, `Unexpected snapshot file ${file}`);
    return bytes;
  });

  assert.equal((await reader.directory()).lines[0].code, '114-A');
  assert.deepEqual(await reader.line('114-A'), { ...line, updatedAt });
  assert.equal(await reader.line('114-B'), null);
});

test('adds canonical Adana variant URLs to the bus sitemap', () => {
  const groups = buildSitemapGroups({
    baseUrl: 'https://hizliulasim.com', staticPaths: [], categories: [], cmsItems: [],
    busCodes: ['89M'], adanaBusCodes: ['105', '114-A', '114-B', '114-B', '../500'],
  });
  const urls = groups.find(({ name }) => name === 'otobus-hatlari')?.entries.map(({ url }) => url) ?? [];
  assert.deepEqual(urls.filter(url => url.includes('/adana')), [
    'https://hizliulasim.com/otobus-hatlari/adana',
    'https://hizliulasim.com/otobus-hatlari/adana/105',
    'https://hizliulasim.com/otobus-hatlari/adana/114-a',
    'https://hizliulasim.com/otobus-hatlari/adana/114-b',
  ]);
  assert.ok(urls.includes('https://hizliulasim.com/otobus-hatlari/89m'));
});
