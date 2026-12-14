import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import type { EshotBusDetail } from './eshotBus.ts';
import { createKonyaSnapshotReader } from './konyaSnapshot.ts';
import { buildSitemapGroups } from './sitemapEngine.ts';

const serviceDate = '2026-12-14';
const sourceUpdatedAt = '2026-11-18T09:24:39+03:00';
const line: EshotBusDetail = {
  code: '1-A', name: 'Hocafakıh Tıp Fakültesi - Anasultan', origin: 'Hocafakıh Tıp Fakültesi', destination: 'Anasultan',
  directions: [{
    id: '0-1', origin: 'Hocafakıh Tıp Fakültesi', destination: 'Anasultan', sharedShape: true,
    stops: [{ code: '2415a', name: 'Alaaddin', longitude: 32.49, latitude: 37.87, order: 1 }],
    shape: [[32.49, 37.87], [32.47, 37.86]],
    departures: { [serviceDate]: ['06:35', '24:10'] },
  }],
};
const lineWithoutTrips: EshotBusDetail = {
  code: '104-D', name: '104-D', origin: '104-D', destination: '104-D', directions: [],
};

function snapshot(files: Map<string, Buffer>, slot: 'current' | 'previous', sourceDate: string) {
  const version = `konya-${(slot === 'current' ? 'a' : 'b').repeat(32)}`;
  const base = `versions/${version}/`;
  function write(path: string, value: unknown) {
    const bytes = Buffer.from(JSON.stringify(value));
    files.set(path, bytes);
    return createHash('sha256').update(bytes).digest('hex');
  }

  const entries = [line, lineWithoutTrips];
  const directorySha256 = write(`${base}directory.json`, entries.map(({ code, name, origin, destination }) => ({ code, name, origin, destination })));
  const lineSha256 = Object.fromEntries(entries.map(detail => [detail.code, write(`${base}lines/${detail.code}.json`, detail)]));
  const manifestSha256 = write(`${base}manifest.json`, {
    version, schemaVersion: 1, directorySha256, lineSha256, sourceUpdatedAt: sourceDate,
    updatedAt: '2026-12-14T20:00:00Z', serviceStart: serviceDate, serviceEnd: serviceDate,
  });
  write(`${slot}.json`, { version, manifestSha256 });
}

test('reads the official feed date, hyphenated codes, shared paths and lines without scheduled trips', async () => {
  const files = new Map<string, Buffer>();
  snapshot(files, 'current', 'invalid');
  snapshot(files, 'previous', sourceUpdatedAt);
  const reader = createKonyaSnapshotReader(async file => {
    const bytes = files.get(file);
    assert.ok(bytes, `Unexpected snapshot file ${file}`);
    return bytes;
  });
  const directory = await reader.directory();
  assert.deepEqual(directory.lines.map(({ code }) => code), ['1-A', '104-D']);
  assert.equal(directory.sourceUpdatedAt, sourceUpdatedAt);
  assert.deepEqual(await reader.line('1-A'), { ...line, sourceUpdatedAt });
  assert.deepEqual(await reader.line('104-D'), { ...lineWithoutTrips, sourceUpdatedAt });
  assert.equal(await reader.line('114A'), null);
});

test('includes unique lowercase Konya line paths alongside the existing bus catalogues', () => {
  const groups = buildSitemapGroups({
    baseUrl: 'https://hizliulasim.com', staticPaths: [], categories: [], cmsItems: [],
    busCodes: ['89M'], ankaraBusCodes: ['442'], konyaBusCodes: ['1-A', '1-A', '114-A', '../500'],
  });
  const urls = groups.find(({ name }) => name === 'otobus-hatlari')?.entries.map(({ url }) => url) ?? [];
  assert.deepEqual(urls.filter(url => url.includes('/konya')), [
    'https://hizliulasim.com/otobus-hatlari/konya',
    'https://hizliulasim.com/otobus-hatlari/konya/1-a',
    'https://hizliulasim.com/otobus-hatlari/konya/114-a',
  ]);
  assert.ok(urls.includes('https://hizliulasim.com/otobus-hatlari/89m'));
});
