import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { ankaraBusLinePath, parseEgoDetail, parseEgoDirectory, parseEgoVehicles } from './egoBus.ts';
import { createEgoSnapshotReader } from './egoSnapshot.ts';
import { buildSitemapGroups } from './sitemapEngine.ts';
import { regions } from './regional.ts';

test('uses the bus-only catalog and preserves suffixed route codes', () => {
  const lines = parseEgoDirectory(`
    <select id="hat_liste_otobus">
      <option value="0">OTOBÜS</option>
      <option value="2010"> (2010 ) - TEST HATTI</option>
      <option value="599-60"> (599-60 ) - PERSONEL SERVİSİ</option>
      <option value="104-2"> (104-2 ) - AŞTİ &amp; GÖLBAŞI</option>
    </select>
    <select id="hat_liste_metro"><option value="2000">Metro</option></select>
  `);
  assert.deepEqual(lines, [{ code: '104-2', name: 'AŞTİ & GÖLBAŞI' }]);
  assert.equal(ankaraBusLinePath(lines[0].code), '/otobus-hatlari/ankara/104-2');
  assert.throws(() => parseEgoDirectory('<html>Geçici hizmet hatası</html>'));
});

test('keeps departure notes and EGO stop order without inventing a direction', () => {
  const html = `
    <table class="hs-kv">
      <tr><td>Hat No</td><td>:</td><td>104-2</td></tr>
      <tr><td>Hat Adı</td><td>:</td><td>AKKÖPRÜ–GÖLBAŞI</td></tr>
    </table>
    <p class="hs-note">Bayramlarda cumartesi programı uygulanır.</p>
    <table class="hs-table">
      <tr><th>Hafta içi</th><th>Cumartesi</th><th>Pazar</th></tr>
      <tr><td>06:00<br />07:00 EK SEFER</td><td>06:30<br></td><td>&nbsp;</td></tr>
    </table>
    <table class="table route-table">
      <tr><th>Sıra</th><th>Durak No</th><th>Durak Adı</th><th>Durak Adres</th></tr>
      <tr><td>2</td><td>10230</td><td>İkinci durak</td><td>Adres</td></tr>
      <tr><td>1<text></text></td><td>10210</td><td>İlk durak</td><td>Adres</td></tr>
    </table>
  `;
  const detail = parseEgoDetail(html, '104-2');
  assert.deepEqual(detail.departures, [['06:00', '07:00 EK SEFER'], ['06:30'], []]);
  assert.deepEqual(detail.stops.map((stop) => stop.code), ['10210', '10230']);
  assert.throws(() => parseEgoDetail(html, '104'));
});

test('only normalizes actual vehicle positions and omits plate data', () => {
  const row = { arac_no: '22-17', hat_kod: '442', lat: '39.95', lng: '32.86', durak_no: '14367', konum_tarihi: '28.11.2026 15:06:02', plaka_no: 'omit' };
  const vehicles = parseEgoVehicles({ status: 'TRUE', table: [
    { arac_no: '-', hat_kod: '442', sure: '15:15' },
    { ...row, arac_no: '23-08', hat_kod: '413' },
    { ...row, arac_no: '23-18', lng: '' },
    { ...row, konum_tarihi: '28.11.2026 15:03:00' },
    row,
  ] }, '442');
  assert.deepEqual(vehicles, [{ id: '22-17', lat: 39.95, lng: 32.86, stopCode: '14367', observedAt: Date.parse('2026-11-28T12:06:02Z') }]);
  assert.throws(() => parseEgoVehicles({ status: 'FALSE', table: [] }, '442'));
});

test('sitemap keeps İstanbul, Ankara, Eskişehir and Gaziantep bus URLs', () => {
  const groups = buildSitemapGroups({
    baseUrl: 'https://hizliulasim.com', staticPaths: [], categories: [], cmsItems: [],
    busCodes: ['12C', '442'], ankaraBusCodes: ['442', '104-2', '442', '../12c'],
    gaziantepBusCodes: ['B06', 'b06', 'M15-1', '../bad'],
    eskisehirBusSlugs: ['11-kirmizi', '11-siyah', '11-siyah', '../11'],
  });
  assert.deepEqual(groups.find(group => group.name === 'otobus-hatlari')?.entries.map(({ url }) => new URL(url).pathname), [
    '/otobus-hatlari', '/otobus-hatlari/12c', '/otobus-hatlari/442',
    '/otobus-hatlari/ankara', '/otobus-hatlari/ankara/104-2', '/otobus-hatlari/ankara/442',
    '/otobus-hatlari/eskisehir', '/otobus-hatlari/eskisehir/11-kirmizi', '/otobus-hatlari/eskisehir/11-siyah',
    '/otobus-hatlari/gaziantep', '/otobus-hatlari/gaziantep/b06', '/otobus-hatlari/gaziantep/m15-1',
    '/otobus-hatlari/istanbul', '/otobus-hatlari/izmir', ...regions.map(city => city.href),
  ].sort((a, b) => a.localeCompare(b)));
});

test('uses the previous verified CMS package when a current shard fails its checksum', async () => {
  const files = new Map<string, string>();
  function put(path: string, data: unknown) {
    const bytes = JSON.stringify(data);
    files.set(path, bytes);
    return createHash('sha256').update(bytes).digest('hex');
  }
  for (const [slot, digit] of [['current', '1'], ['previous', '2']]) {
    const version = `ego-${digit.repeat(32)}`;
    const path = `/data/versions/${version}/`;
    const line = { code: '442', name: `Hat ${digit}` };
    const directorySha256 = put(`${path}directory.json`, [line]);
    const lineSha256 = { '442': put(`${path}lines/442.json`, { ...line, departures: [[], [], []], scheduleNote: '', stops: [] }) };
    const manifestSha256 = put(`${path}manifest.json`, { version, schemaVersion: 1, directorySha256, lineSha256 });
    put(`/data/${slot}.json`, { version, manifestSha256 });
    if (slot === 'current') files.set(`${path}lines/442.json`, '{}');
  }
  const reader = createEgoSnapshotReader('https://cms.example/data/', async (input) => {
    const body = files.get(new URL(String(input)).pathname);
    return new Response(body, { status: body ? 200 : 404 });
  });
  assert.equal((await reader.line('442'))?.name, 'Hat 2');
  assert.equal((await reader.directory())[0].name, 'Hat 1');
  assert.equal(await reader.line('9999'), null);
});
