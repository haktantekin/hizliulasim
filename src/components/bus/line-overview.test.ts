import test from 'node:test';
import assert from 'node:assert/strict';
import type { IETTDurakDetay, IETTPlanlananSefer } from '../../types/iett.ts';
import { lineOverview } from './line-overview.ts';

function route(code: string, names: string[], direction = 'D'): IETTDurakDetay[] {
  return names.map((name, i) => ({
    HATKODU: code, YON: direction, SIRANO: i + 1, YON_ADI: names.at(-1)!,
    DURAKADI: name, DURAKKODU: String(100000 + names.indexOf(name)),
    DURAKTIPI: '', ISLETMEALTBOLGE: '', ISLETMEBOLGE: '', ILCEADI: '', XKOORDINATI: 29, YKOORDINATI: 41,
  }));
}

function group(destination: string, times: string[], overrides: Partial<IETTPlanlananSefer> = {}) {
  return {
    first: { SHATKODU: 'E-10', SYON: 'D', SGUNTIPI: 'C', SGUZERAH: 'main', SSERVISTIPI: 'Planlanan',
      HATADI: '', GUZERGAH_ISARETI: destination, DT: times[0], ...overrides },
    rest: times.slice(1),
  };
}

test('the published route name stays in the heading even when D runs in reverse', () => {
  const airport = 'SABİHA GÖKÇEN HAVALİMANI';
  const { heading, rows } = lineOverview('E-10', 'KADIKÖY - ' + airport, [
    ...route('E-10', [airport, 'KADIKÖY']).reverse(), ...route('E-10', ['KADIKÖY', airport], 'G'),
  ], [group('KADIKÖY', ['27:30', '23:40']), group(airport, ['25:05', '28:55'], { SYON: 'G' })]);
  assert.equal(heading, 'Kadıköy – Sabiha Gökçen Havalimanı Otobüs Saatleri ve Durakları');
  assert.equal(rows[0].origin.href, '/otobus-duraklari/sabiha-gokcen-havalimani-100000');
  assert.equal(rows[1].origin.name, 'Kadıköy');
  assert.deepEqual(rows[0].departure, { label: 'Hafta içi', first: '23:40', last: '03:30 (+1 gün)' });
  assert.equal(rows[1].departure?.first, '01:05 (+1 gün)');
});

test('rings with a shared pier use the second stop instead of repeating the pier', () => {
  const island = (code: string, via: string, second: string) => {
    const name = 'KINALIADA İSKELE - ' + via;
    return lineOverview(code, name, route(code, ['KINALIADA İSKELE', second, via, 'KINALIADA İSKELE']), [
      group(name + ' (Ring)', ['08:35'], { SHATKODU: code }), group(via, ['23:00'], { SHATKODU: code }),
    ]);
  };
  const one = island('KA-1', 'KİLİSE', 'SERAP SOKAK');
  const seven = island('KA-7', 'NARÇİÇEĞİ SOKAK', 'GÜNSERİ SOKAK');
  assert.notEqual(one.heading, seven.heading);
  assert.match(one.description, /Ring 4 durak\. İkinci durak Serap Sokak/);
  assert.equal(seven.rows[0].destination.href, '/otobus-duraklari/gunseri-sokak-100001');
  assert.equal(one.rows[0].departure?.last, '08:35');
});

test('the first and last times cover the destination across patterns but exclude short turns and foreign data', () => {
  const rows = lineOverview('E-10', 'A - KADIKÖY', route('E-10', ['A', 'KADIKÖY']), [
    group('KADIKÖY', ['07:55', '21:00', '25:80']), group('KADIKÖY', ['05:50'], { SGUZERAH: 'early' }),
    group('ARA DURAK', ['22:00']), group('KADIKÖY', ['22:30'], { SYON: 'G' }),
    group('KADIKÖY', ['03:30'], { SGUNTIPI: 'P' }), group('KADIKÖY', ['03:00'], { SHATKODU: 'E-58' }),
  ]).rows;
  assert.deepEqual(rows[0].departure, { label: 'Hafta içi', first: '05:50', last: '21:00' });
});

test('a missing direction, broken sequence or unavailable timetable does not invent service', () => {
  const stops = route('E-10', ['A', 'B', 'C']);
  assert.deepEqual(lineOverview('E-10', 'A - C', [stops[0], stops[2]], []).rows, []);
  const [only] = lineOverview('E-10', 'A - C', stops, [group('B', ['11:00'])]).rows;
  assert.equal(only.departure, undefined);
  assert.deepEqual(lineOverview('19V-1', 'Hastane', route('19V', ['A', 'B']), []).rows, []);
  assert.equal(lineOverview('E-10', 'A - C', stops, [group('C', ['11:00'], { SGUNTIPI: 'P' })])
    .rows[0].departure?.label, 'Pazar');
});
