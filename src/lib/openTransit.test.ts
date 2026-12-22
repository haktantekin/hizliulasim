import { readFerryCatalog, readIzmirCatalog } from './openTransitCatalogs.ts';
import { publicEquipment } from './metroEquipmentPage.ts';
import { loadEquipment } from './equipmentClient.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEquipment, equipmentLabels, readCmsEquipment } from './equipment.ts';
import { readSchedule, savedSchedule } from './izmirServices.ts';
import { activeEshotAlerts, parseEshotAlerts } from './eshotAlerts.ts';
import { kioskPoints, cardFares } from './gaziantepCard.ts';
import rail from '../data/izmir-rail.json' with { type: 'json' };
import saved from '../data/izmir-service.json' with { type: 'json' };
import ferries from '../data/istanbul-ferries.json' with { type: 'json' };
import gaz from '../data/gaziantep-index.json' with { type: 'json' };
import cards from '../data/gaziantep-card.json' with { type: 'json' };
import eshot from '../data/eshot-alerts.json' with { type: 'json' };
import { getBundledGaziantepLine } from './gaziantepFallback.ts';

test('CMS equipment cannot conceal a missing group, expose extra fields or refresh an old timestamp', () => {
  const now = Date.now();
  const row = { group: 'Asansör', line: 'M2', lineId: 2, station: 'Taksim', stationId: 24, reason: 'Arıza' };
  const data = { checked: new Date(now).toISOString(), items: [{ ...row, asset: 5 }], unavailable: ['Yürüyen Merdiven'] };
  assert.deepEqual(readCmsEquipment(data, now), { ...data, items: [row] });
  assert.throws(() => readCmsEquipment(data, now + 360000));
  assert.throws(() => readCmsEquipment({ ...data, unavailable: ['Asansör'] }));
  assert.throws(() => readCmsEquipment({ ...data, items: [{ ...row, stationId: 0 }] }));
  assert.deepEqual(readCmsEquipment({ ...data, items: [] }).items, []);
});

test('direct equipment requests omit credentials and only recover the unavailable group', async () => {
  const group = 'Asansör';
  const first = {
    LineId: 1,
    LineName: 'M2',
    StationId: 24,
    StationName: 'Taksim',
    Group: group,
    Type: 'Revizyon',
  };
  let calls = 0;
  const report = await loadEquipment(new AbortController().signal, async (url, init) => {
    calls++;
    if (url === '/api/metro/ekipman')
      return Response.json({
        checked: new Date().toISOString(),
        unavailable: [],
        items: [{ group }, { group: 'Yürüyen Merdiven', station: 'Haliç' }],
      });
    assert.equal(init?.credentials, 'omit');
    assert.equal(init?.referrerPolicy, 'no-referrer');
    if (JSON.parse(String(init?.body)).EquipmentGroupName !== group) throw Error('offline');
    return Response.json({ Success: true, Data: [{ Equipments: [first] }] });
  });
  assert.equal(calls, 3);
  assert.deepEqual(
    report.items.map((e) => e.station),
    ['Taksim', 'Haliç'],
  );
  assert.deepEqual(report.unavailable, []);
  await assert.rejects(
    loadEquipment(new AbortController().signal, async () => {
      throw Error('offline');
    }),
  );
});

test('fallback uses only published row IDs that match the same line and station', () => {
  const stations = [{ Id: 24, LineId: 1, LineName: 'M2', Description: 'Taksim' }];
  const html =
    '<table id="ariza_ASANSOR"><tr data-hatid="M2" data-istasyonid="24" data-arizaneden="Ariza" data-refekipman="ASANSOR"><td>Taksim</td></tr></table>';
  assert.equal(publicEquipment(html, stations, 'Asansör')[0].station, 'Taksim');
  assert.throws(() => publicEquipment(html.replace('M2', 'F1'), stations, 'Asansör'));
  assert.throws(() => publicEquipment(html, stations, 'Yürüyen Merdiven'));
});

test('keeps distinct equipment reasons and refuses upstream error envelopes', () => {
  const row = {
    LineId: 1,
    LineName: 'M2',
    StationId: 10,
    StationName: 'Taksim',
    Group: 'Asansör',
    Type: 'Revizyon',
  };
  const items = parseEquipment(
    { Success: true, Data: [{ Equipments: [row, row, { ...row, Type: 'Arıza' }] }] },
    'Asansör',
  );
  assert.deepEqual(equipmentLabels(items), ['Asansör · Revizyon', 'Asansör · Arıza']);
  assert.throws(() => parseEquipment({ Success: false }, 'Asansör'));
});
test('rejects incorrect directions, keeps cancelled sailings and after-midnight arrivals', () => {
  const trip = {
    HareketIstasyonId: 34,
    VarisIstasyonId: 31,
    HareketSaati: '23:46:00',
    VarisSaati: '00:17:00',
  };
  assert.equal(readSchedule([trip], true, 34, 31)[0].arrival, '00:17');
  assert.throws(() => readSchedule([trip], true, 31, 34));
  const boat = {
    iskeleId: 1,
    gunId: 3,
    seferler: [{ KalkisSaati: '08:05:00', VarisYerleri: [{ iskeleAdi: 'Konak' }], IptalMi: true }],
  };
  assert.ok(readSchedule(boat, false, 1, 3)[0].cancelled);
  assert.throws(() => readSchedule(boat, false, 1, 2));
  for (const [key, rows] of Object.entries(saved.journeys)) {
    assert.ok(savedSchedule(rows, key.startsWith('izban/')).length, key);
  }
  assert.ok(rail.trams.every((t) => t.stops.length > 1));
  assert.ok(rail.izban.some((s) => s.IstasyonId === 31 && s.IstasyonAdi.includes('Havalimanı')));
  assert.ok(ferries.lines.every((s) => s.path.length > 1));
  assert.equal(new Set(ferries.piers.map((p) => p.name)).size, ferries.piers.length);
});
test('rail and ferry refreshes reject incomplete snapshots, wrong cities and invalid locations', () => {
  const stamp = { schema: 1, checked: new Date().toISOString() };
  const tr = { ...rail, ...stamp, city: 'izmir' };
  const sea = { ...structuredClone(ferries), ...stamp, city: 'istanbul' };
  assert.equal(readIzmirCatalog(tr).trams.length, rail.trams.length);
  assert.equal(readFerryCatalog(sea).piers.length, ferries.piers.length);
  assert.throws(() => readIzmirCatalog({ ...tr, city: 'istanbul' }));
  assert.throws(() => readIzmirCatalog({ ...tr, piers: tr.piers.slice(1) }));
  assert.throws(() => readIzmirCatalog({ ...tr, izban: [...tr.izban, tr.izban[0]] }));
  assert.throws(() => readIzmirCatalog({ ...tr, metro: [] }));
  assert.throws(() => readIzmirCatalog({ ...tr, service: [{}, {}, {}] }));
  assert.throws(() => readFerryCatalog({ ...sea, lines: [] }));
  sea.lines[0].path[0] = [0, 0];
  assert.throws(() => readFerryCatalog(sea));
});

test('respects Istanbul alert windows, BOM and quoted semicolons', () => {
  const csv =
    '\uFEFFHAT_NO;BASLIK;BASLAMA_TARIHI;BITIS_TARIHI\r\n10;"A; B";2026-12-01 00:00:00;2026-12-02 00:00:00';
  const alerts = parseEshotAlerts(csv);
  assert.equal(alerts[0].title, 'A; B');
  assert.equal(activeEshotAlerts(alerts, Date.parse('2026-11-30T21:00:00Z')).length, 1);
  assert.equal(activeEshotAlerts(alerts, Date.parse('2026-12-01T21:00:00Z')).length, 0);
  assert.throws(() => parseEshotAlerts('<html>'));
  assert.ok(eshot.items.length > 0);
});
test('validates nested Gaziantep responses and groups identical coordinates', () => {
  const point = { lat: '37.1', lng: '37.3', title: 'Bayi', address: 'Sokak' };
  assert.equal(
    kioskPoints({ success: true, data: JSON.stringify({ result: { code: 0 }, kioskList: [point, point] }) })
      .length,
    1,
  );
  assert.throws(() => kioskPoints({ success: true, data: '{"result":{"code":34}}' }));
  assert.throws(() => cardFares({ success: true, data: [] }));
  assert.ok(cards.fares.every((f) => f.category && f.prices.length === 3));
});
test('all Gaziantep route variants have a path, ordered stops and a weekly timetable', () => {
  assert.equal(getBundledGaziantepLine('no-such-line'), null);
  for (const { code } of gaz.lines) {
    const line = getBundledGaziantepLine(code.toLowerCase());
    assert.ok(line && line.directions.length, code);
    for (const d of line.directions) {
      assert.ok(d.stops.length > 1 && d.shape.length > 1, code);
      assert.ok(
        d.stops.every((p, i) => p.order === i + 1 && p.latitude > 36 && p.longitude > 36),
        code,
      );
      assert.equal(d.week.length, 3);
      assert.ok(
        d.week.flat().every((t) => /^\d\d:\d\d$/.test(t)),
        code,
      );
    }
  }
});
