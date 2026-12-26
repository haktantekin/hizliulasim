import assert from 'node:assert/strict';
import test from 'node:test';
import { IettStaticSourceError } from '../../lib/iett-static/source.ts';
import { alternativeForLine, lineAlternatives } from '../../lib/istanbulLineAlternatives.ts';
import { busPageGraph, officialLineGuide, readLinePage, readStopPage, routeCode, siteUrl, stopCode, stopPath } from './iett-page-data.ts';
import type { IETTDurak, IETTHat, IETTPlanlananSefer } from '../../types/iett.ts';

const generatedAt = '2026-11-13T07:59:21Z';
const resource = <T>(data: T, usedFallback = false) => ({ data, version: 'test', generatedAt, usedFallback });
const line: IETTHat = { SHATKODU: 'TM9', SHATADI: 'GOP YENÄ° MAHALLE METRO', TARIFE: '—', SEFER_SURESI: 50, HAT_UZUNLUGU: 16.889 };
const stop: IETTDurak = {
  SDPICARETNO: '220051', SDURAKADI: 'KİRAZLITEPE', KOORDINAT: '', ILCEADI: 'Üsküdar', SPICARETNO: '220051',
  YKOORDINATI: 41.01, XKOORDINATI: 29.01, DURAKTIPI: '', ENGELLIKULLANIMI: '', AKPICARETNO: '', BOLESSION: '',
};
const schedule: IETTPlanlananSefer = {
  SHATKODU: 'TM9', HATADI: line.SHATADI, SGUZERAH: 'route-a', SYON: 'D', SGUNTIPI: 'C',
  GUZERGAH_ISARETI: null, SSERVISTIPI: '', DT: '09:00',
};

test('the official 11ÜS guide does not substitute other lines or invent service times', () => {
  const code = routeCode('11%C3%BCs');
  assert.equal(code, '11ÜS');
  const guide = officialLineGuide(code);
  assert.ok(guide);
  assert.equal(new URL(guide.url).searchParams.get('hkod'), code);
  assert.equal(officialLineGuide('11US'), null);
  assert.equal(officialLineGuide('11ST'), null);
  assert.equal(officialLineGuide('39D'), null);
});

test('verified route guides use their own source rather than an unrelated city or schedule', () => {
  for (const code of ['KM45', '29T', '34T']) {
    const guide = officialLineGuide(code);
    assert.equal(guide?.url, 'https://iett.istanbul/RouteDetail?hkod=' + code);
    assert.ok(guide?.note && guide.minutes !== null && guide.minutes > 0);
  }
  for (const code of ['31K', '39D', '49Z', '82S']) assert.equal(officialLineGuide(code), null);
});

test('former services have directions and links, without reactivating any schedule', () => {
  assert.equal(lineAlternatives.length, 4);
  for (const code of ['31K', '39D', '49Z', '82S']) {
    assert.equal(routeCode(code.toLowerCase()), code);
    const item = alternativeForLine(code);
    assert.ok(item && item.steps.length === 2);
    assert.equal(officialLineGuide(code), null);
    assert.match(item.source, /^https:\/\/(www\.)?iett\.istanbul\/Announcement\/Detail\/\d+$/);
    assert.ok(item.steps.every(step => step.href !== '/otobus-hatlari/' + code.toLowerCase()));
  }
  assert.equal(alternativeForLine('31K2'), undefined);
});

test('AND2S has an official name and tariff but no published journey duration', () => {
  assert.equal(routeCode('and2s'), 'AND2S');
  const guide = officialLineGuide('AND2S');
  assert.equal(guide?.minutes, null);
  assert.equal(guide?.route, 'Anadolu2 Depar / Sarıgazi');
  assert.equal(guide?.url, 'https://iett.istanbul/RouteDetail?hkod=AND2S');
});

test('İETT detail URL validation does not invent a stop code or conflate Turkish letters', () => {
  assert.equal(routeCode('tm9'), 'TM9');
  assert.equal(routeCode('19v-1'), '19V-1');
  assert.equal(routeCode('15ck'), '15CK');
  assert.equal(routeCode('15%C3%A7k'), '15ÇK');
  assert.equal(routeCode('19v%2F1'), null);
  assert.equal(routeCode('%ZZ'), null);
  assert.equal(stopCode('kirazlitepe-220051'), '220051');
  assert.equal(stopCode('220051'), '220051');
  assert.equal(stopCode('sisli'), null);
  assert.equal(stopCode('tribun5'), null);
  assert.equal(stopCode('1234567890123'), null);
  assert.equal(stopPath(stop), '/otobus-duraklari/kirazlitepe-220051');
});

test('one validated line shard supplies metadata and schedules without serializing map paths', async () => {
  let calls = 0;
  const data = await readLinePage('TM9', { loadLine: async (code) => {
    assert.equal(code, 'TM9');
    calls++;
    return resource({
      schemaVersion: 2 as const, generatedAt, line, stops: [],
      schedules: [schedule, { ...schedule, DT: '09:20' }, { ...schedule, SYON: 'G' }, { ...schedule, SGUNTIPI: 'P' }],
      paths: [],
    });
  } });
  assert.equal(calls, 1);
  assert.ok(data);
  assert.equal(data.line.SHATADI, 'GOP YENİ MAHALLE METRO');
  assert.equal(data.schedules.length, 3);
  assert.deepEqual(data.schedules[0].rest, ['09:20']);
  assert.equal('paths' in data, false);
  assert.equal(data.freshness.generatedAt, generatedAt);
});

test('a confirmed absence returns null, while an outage or absence in an older package remains retryable', async () => {
  const directory = { schemaVersion: 2 as const, generatedAt, lines: [line], stops: [stop] };
  const missing = { loadLine: async () => null, loadStop: async () => null, loadDirectory: async () => resource(directory) };
  assert.equal(await readLinePage('39D', missing), null);
  assert.equal(await readStopPage('5', missing), null);
  const fallback = { ...missing, loadDirectory: async () => resource(directory, true) };
  await assert.rejects(readLinePage('39D', fallback), { code: 'DATA_UNAVAILABLE' });
  await assert.rejects(readStopPage('5', fallback), { code: 'DATA_UNAVAILABLE' });
  const outage = async () => { throw new IettStaticSourceError('DATA_UNAVAILABLE'); };
  await assert.rejects(readStopPage('220051', { loadStop: outage }), { code: 'DATA_UNAVAILABLE' });
  await assert.rejects(readLinePage('TM9', { loadLine: outage }), { code: 'DATA_UNAVAILABLE' });
});

test('a stop shares one snapshot for passing lines, public name, coordinates and breadcrumb', async () => {
  let calls = 0;
  const data = await readStopPage('220051', { loadStop: async () => {
    calls++;
    return resource({
      schemaVersion: 2 as const, generatedAt, stop,
      lines: [{ hatKodu: '1', hatAdi: 'KİRAZLITEPE - KADIKÖY', yon: 'D' as const, sirano: 1 }],
    }, true);
  } });
  assert.equal(calls, 1);
  assert.ok(data);
  assert.equal(data.lines[0].yon, 'D');
  assert.equal(data.freshness.source, 'previous');
  const url = siteUrl + stopPath(stop);
  const graph = busPageGraph(url, stop.SDURAKADI, [
    { label: 'Otobüs Durakları', href: '/otobus-duraklari' }, { label: stop.SDURAKADI },
  ], stop)['@graph'];
  assert.ok('mainEntity' in graph[0]);
  assert.equal(graph[0].mainEntity?.['@type'], 'BusStop');
  assert.equal(graph[0].mainEntity?.identifier, '220051');
  assert.equal(graph[1].itemListElement?.at(-1)?.item, url);
  assert.equal(graph[1].itemListElement?.[0].position, 1);
});

test('19V-1 resolves the parent shard before applying the hospital pattern filter', async () => {
  const data = await readLinePage('19V-1', { loadLine: async (code) => {
    assert.equal(code, '19V');
    return resource({
      schemaVersion: 2 as const, generatedAt, line: { ...line, SHATKODU: code }, stops: [],
      schedules: [{ ...schedule, SHATKODU: code, SGUZERAH: 'cf94af85b7c945b6861a1d8e1dbde1bdfb08ee40b32cc6f20a52118b0e2e91f7' }],
    });
  } });
  assert.equal(data?.line.SHATKODU, '19V');
  assert.equal(data?.schedules.length, 1);
  assert.equal(await readLinePage('19V-1', { loadLine: async () => resource({
    schemaVersion: 2 as const, generatedAt, line: { ...line, SHATKODU: '19V' }, stops: [], schedules: [],
  }) }), null);
});

test('keeps a named stop canonical while avoiding a second Durağı in the visible heading', async () => {
  const data = await readStopPage('220051', { loadStop: async () => resource({
    schemaVersion: 2 as const, generatedAt, stop: { ...stop, SDURAKADI: 'BELEDİYE TESİSLERİ DURAĞI' }, lines: [],
  }) });
  assert.ok(data);
  assert.equal(data.name, 'BELEDİYE TESİSLERİ');
  assert.equal(stopPath(data.stop), '/otobus-duraklari/belediye-tesisleri-duragi-220051');
});
