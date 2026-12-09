import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import type { EshotBusDetail } from './eshotBus.ts';
import { createEshotSnapshotReader } from './eshotSnapshot.ts';
import { buildSitemapGroups } from './sitemapEngine.ts';

const SERVICE_DATE = '2026-12-09';
const line: EshotBusDetail = {
  code: '446',
  name: 'Egekent – Şirinyer Aktarma Merkezi',
  origin: 'Egekent',
  destination: 'Şirinyer Aktarma Merkezi',
  directions: [{
    id: '0',
    origin: 'Egekent',
    destination: 'Şirinyer Aktarma Merkezi',
    stops: [{ code: '21056', name: 'Egekent', latitude: 38.5, longitude: 27.04, order: 1 }],
    shape: [[27.04, 38.5], [27.13, 38.4]],
    departures: { [SERVICE_DATE]: ['06:15', '24:30'] },
  }],
};

function store(files: Map<string, Buffer>, path: string, value: unknown) {
  const data = Buffer.from(JSON.stringify(value));
  files.set(path, data);
  return createHash('sha256').update(data).digest('hex');
}

function snapshot(files: Map<string, Buffer>, slot: 'current' | 'previous', detail: EshotBusDetail) {
  const version = `eshot-${(slot === 'current' ? 'a' : 'b').repeat(32)}`;
  const root = `versions/${version}`;
  const { code, name, origin, destination } = detail;
  const entry = { code, name, origin, destination };
  const directorySha256 = store(files, `${root}/directory.json`, [entry]);
  const lineSha256 = { [detail.code]: store(files, `${root}/lines/${detail.code}.json`, detail) };
  const manifestSha256 = store(files, `${root}/manifest.json`, {
    schemaVersion: 1, version, directorySha256, lineSha256,
    updatedAt: '2026-12-09T16:00:00Z', serviceStart: SERVICE_DATE, serviceEnd: '2026-12-22',
  });
  store(files, `${slot}.json`, { version, manifestSha256 });
  return root;
}

function reader(files: Map<string, Buffer>) {
  return createEshotSnapshotReader(async (file) => {
    const data = files.get(file);
    assert.ok(data, `Unexpected snapshot file: ${file}`);
    return data;
  });
}

test('returns the dated timetable, coordinates and ordered stops from the active snapshot', async () => {
  const files = new Map<string, Buffer>();
  snapshot(files, 'current', line);
  const active = reader(files);
  assert.deepEqual((await active.directory()).map(({ code }) => code), ['446']);
  assert.deepEqual(await active.line('446'), line);
});

test('falls back after an invalid package and preserves a confirmed missing line', async () => {
  const files = new Map<string, Buffer>();
  const root = snapshot(files, 'current', line);
  snapshot(files, 'previous', { ...line, name: 'Önceki doğrulanmış hat' });
  files.set(`${root}/lines/446.json`, Buffer.from('{}'));

  const active = reader(files);
  assert.equal((await active.line('446'))?.name, 'Önceki doğrulanmış hat');
  assert.equal(await active.line('999'), null);
});

test('adds unique valid ESHOT lines to the existing bus sitemap', () => {
  const groups = buildSitemapGroups({
    baseUrl: 'https://hizliulasim.com', staticPaths: [], categories: [], cmsItems: [],
    busCodes: ['89M'], ankaraBusCodes: ['442'], izmirBusCodes: ['446', '446', '../500'],
  });
  const entries = groups.find(({ name }) => name === 'otobus-hatlari')?.entries;
  assert.equal(entries?.filter(({ url }) => url.endsWith('/izmir/446')).length, 1);
  assert.ok(entries?.some(({ url }) => url.endsWith('/izmir')));
  assert.ok(entries?.some(({ url }) => url.endsWith('/ankara/442')));
  assert.ok(entries?.every(({ url }) => !url.endsWith('/izmir/500')));
});
