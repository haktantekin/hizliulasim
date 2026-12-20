import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { eskisehirBusLinePath, eskisehirLineLabel, type EskisehirBusDetail } from './eskisehirBus.ts';
import { createEskisehirSnapshotReader } from './eskisehirSnapshot.ts';
import { getEskisehirPilotRoutes } from './eskisehirPilotMap.ts';

const redLine: EskisehirBusDetail = {
  id: '14',
  code: '11',
  slug: '11-kirmizi',
  color: 'KIRMIZI',
  name: 'KARACAŞEHİR MH. - ODUNPAZARI',
  sourceUrl: 'https://www.eskisehir.bel.tr/ulasim-hizmetleri-otobus-saatleri-dvm.php?otobus_hat_id=14&menu_id=57',
  updatedAt: '2026-02-02',
  notes: ['Bazı kalkışlar huzurevine uğrar.'],
  directions: [{
    id: 'outbound', name: 'ODUNPAZARI', route: ['ODUNPAZARI', 'ALAEDDİN CD.'],
    schedules: [{ label: 'Hafta içi', departures: [{ time: '06:10', note: null }] }],
  }, {
    id: 'return', name: 'KARACAŞEHİR', route: ['KARACAŞEHİR MH.', 'ODUNPAZARI'],
    schedules: [{ label: 'Hafta içi', departures: [{ time: '06:15', note: 'Bu kalkış farklı yerden başlar.' }] }],
  }],
};

const blackLine: EskisehirBusDetail = {
  ...redLine,
  id: '15',
  slug: '11-siyah',
  color: 'SİYAH',
  name: 'ORHANGAZİ FİDANLIK MEVKİ - ODUNPAZARI',
  sourceUrl: redLine.sourceUrl.replace('id=14', 'id=15'),
  directions: [{
    id: 'outbound', name: 'ODUNPAZARI', route: ['ODUNPAZARI', 'ORHANGAZİ FİDANLIK MEVKİ'],
    schedules: [{ label: 'Hafta içi', departures: [{ time: '06:45', note: null }] }],
  }, {
    id: 'return', name: 'ORHANGAZİ FİDANLIK MEVKİ', route: ['ORHANGAZİ FİDANLIK MEVKİ', 'ODUNPAZARI'],
    schedules: [{ label: 'Hafta içi', departures: [{ time: '06:30', note: null }] }],
  }],
};

function snapshot(files: Map<string, Buffer>, slot: 'current' | 'previous', lines: EskisehirBusDetail[]) {
  const version = `eskisehir-${(slot === 'current' ? 'a' : 'b').repeat(32)}`;
  const root = `versions/${version}`;

  function store(path: string, value: unknown) {
    const bytes = Buffer.from(JSON.stringify(value));
    files.set(path, bytes);
    return createHash('sha256').update(bytes).digest('hex');
  }

  const directory = lines.map(({ id, code, slug, color, name, sourceUrl }) => ({ id, code, slug, color, name, sourceUrl }));
  const directorySha256 = store(`${root}/directory.json`, directory);
  const lineSha256 = Object.fromEntries(lines.map(line => [line.slug, store(`${root}/lines/${line.slug}.json`, line)]));
  const manifestSha256 = store(`${root}/manifest.json`, { schemaVersion: 1, version, directorySha256, lineSha256 });
  store(`${slot}.json`, { version, manifestSha256 });
  return root;
}

function reader(files: Map<string, Buffer>) {
  return createEskisehirSnapshotReader(async file => {
    const bytes = files.get(file);
    assert.ok(bytes, `Snapshot file ${file}`);
    return bytes;
  });
}

test('number 11 keeps separate colors, URLs and directional timetables', async () => {
  const files = new Map<string, Buffer>();
  snapshot(files, 'current', [redLine, blackLine]);
  const active = reader(files);
  const lines = await active.directory();
  assert.deepEqual(lines.map(eskisehirLineLabel), ['Kırmızı 11', 'Siyah 11']);
  assert.deepEqual(lines.map(({ slug }) => eskisehirBusLinePath(slug)), [
    '/otobus-hatlari/eskisehir/11-kirmizi', '/otobus-hatlari/eskisehir/11-siyah',
  ]);
  assert.deepEqual(await active.line('11-kirmizi'), redLine);
  assert.deepEqual(await active.line('11-siyah'), blackLine);
  assert.equal(await active.line('11'), null);
});

test('map snapshots retain ordered stops and separate directions without enlarging the directory', async () => {
  const files = new Map<string, Buffer>();
  const mapped = { ...redLine, mapRoutes: [...getEskisehirPilotRoutes(redLine.slug)] };
  snapshot(files, 'current', [mapped, { ...blackLine, mapRoutes: [] }]);
  const active = reader(files);
  assert.deepEqual(await active.line(redLine.slug), mapped);
  assert.deepEqual((await active.line(blackLine.slug))?.mapRoutes, []);
  assert.ok((await active.directory()).every(line => !('mapRoutes' in line)));
});

test('invalid map data falls back to the previous fully verified line', async () => {
  const files = new Map<string, Buffer>();
  const route = getEskisehirPilotRoutes(redLine.slug)[0];
  const previous = { ...redLine, mapRoutes: [route] };
  snapshot(files, 'previous', [previous]);
  for (const mapRoutes of [
    [route, route],
    [{ ...route, polyline: 'broken' }],
    [{ ...route, stops: [...route.stops].reverse() }],
    [{ ...route, stops: [{ ...route.stops[0], latitude: 0 }, ...route.stops.slice(1)] }],
    [{ ...route, id: '../outside' }],
  ]) {
    snapshot(files, 'current', [{ ...redLine, mapRoutes }]);
    assert.deepEqual(await reader(files).line(redLine.slug), previous);
  }
});

test('a failed detail falls back to the last valid snapshot and a confirmed missing line stays missing', async () => {
  const files = new Map<string, Buffer>();
  const root = snapshot(files, 'current', [redLine]);
  snapshot(files, 'previous', [redLine, blackLine]);
  files.set(`${root}/lines/${redLine.slug}.json`, Buffer.from('{}'));
  const active = reader(files);
  assert.deepEqual(await active.line('11-kirmizi'), redLine);
  assert.equal(await active.line('11-siyah'), null);

  files.set('current.json', Buffer.from('{}'));
  await assert.rejects(active.line('12-siyah'), /Doğrulanmış Eskişehir otobüsleri CMS paketi bulunamadı/);

  snapshot(files, 'current', [{ ...redLine, sourceUrl: blackLine.sourceUrl }]);
  assert.deepEqual(await active.line('11-kirmizi'), redLine);
  assert.equal((await active.directory()).length, 2);
});
