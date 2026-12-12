import assert from 'node:assert/strict';
import test from 'node:test';
import type { IETTDurakDetay, IETTPlanlananSefer } from '../../types/iett.ts';
import { describeStopLine, serviceClock, stopLineKey, summarizeLine } from './stop-line-info.ts';

function point(yon: string, order: number, code: string, name: string, lat = 40.911): IETTDurakDetay {
  return { HATKODU: '134YK', DURAKKODU: code, DURAKADI: name, SIRANO: order, YON: yon,
    YON_ADI: yon === 'D' ? 'KARTAL' : 'UĞUR MUMCU', XKOORDINATI: 29.164, YKOORDINATI: lat,
    DURAKTIPI: '', ISLETMEBOLGE: '', ISLETMEALTBOLGE: '', ILCEADI: '' };
}
const stops = [
  point('D', 28, '208012', 'HACILAR SOKAK'), point('G', 18, '207991', 'SARAYLAR CADDESİ'),
  point('D', 27, '208002', 'ÇINAR'), point('G', 17, '208001', 'ÇINAR', 40.9111),
  point('G', 16, '208011', 'HACILAR SOKAK'), point('D', 26, '207992', 'SARAYLAR CADDESİ'),
];
const line = { hatKodu: '134YK', hatAdi: 'KARTAL - UĞUR MUMCU', yon: 'D', sirano: 27 };
const time: IETTPlanlananSefer = { SHATKODU: '134YK', HATADI: line.hatAdi, SGUZERAH: 'one',
  SYON: 'D', SGUNTIPI: 'C', GUZERGAH_ISARETI: 'KARTAL', SSERVISTIPI: 'Planlanan', DT: '07:00' };

test('Çınar platforms are distinguished by direction, code and sequence even on an unsorted route', () => {
  const summary = summarizeLine('134YK', stops, []);
  const outbound = describeStopLine('208002', line, summary)!;
  assert.equal(outbound.terminal, 'KARTAL');
  assert.equal(outbound.previous?.href, '/otobus-duraklari/saraylar-caddesi-207992');
  assert.equal(outbound.next?.code, '208012');
  assert.equal(outbound.opposite?.href, '/otobus-duraklari/cinar-208001');
  const back = describeStopLine('208001', { ...line, yon: 'G', sirano: 17 }, summary)!;
  assert.equal(back.terminal, 'UĞUR MUMCU');
  assert.equal(back.previous?.code, '208011');
  assert.equal(back.next?.code, '207991');
  assert.equal(back.opposite?.terminal, 'KARTAL');
  assert.equal(describeStopLine('208001', line, summary), undefined);
  assert.equal(describeStopLine('208002', { ...line, sirano: 28 }, summary), undefined);
  assert.notEqual(stopLineKey(line), stopLineKey({ ...line, patternId: 'other' }));
});

test('no false opposite for distant, same-code, same-direction, ambiguous or shared-terminal platforms', () => {
  const row = stops[2];
  for (const more of [[point('G', 12, '1', 'ÇINAR', 40.95)], [point('G', 12, row.DURAKKODU, 'ÇINAR')],
    [point('D', 12, '1', 'ÇINAR')], [stops[3], point('G', 19, '3', 'ÇINAR')],
    [{ ...stops[3], YON_ADI: 'KARTAL' }]]) {
    const summary = summarizeLine('134YK', [row, ...more], []);
    assert.equal(describeStopLine('208002', line, summary)?.opposite, undefined);
  }
});

test('missing neighbors are not invented and duplicate sequence numbers cannot select an arbitrary branch', () => {
  const missing = summarizeLine('134YK', [stops[2], stops[5]], []);
  assert.equal(describeStopLine('208002', line, missing)?.next, undefined);
  assert.equal(describeStopLine('208002', line, missing)?.atEnd, false);
  const terminal = summarizeLine('134YK', [point('D', 27, '208002', 'KARTAL')], []);
  assert.equal(describeStopLine('208002', line, terminal)?.atEnd, true);
  const duplicate = summarizeLine('134YK', [...stops, point('D', 27, '1', 'A')], []);
  assert.equal(describeStopLine('208002', line, duplicate), undefined);
});

test('line-origin timetable separates day types, directions and termini, with overnight rollover', () => {
  const summary = summarizeLine('134YK', stops, [time, { ...time, DT: '24:15' }, { ...time, DT: '06:00' },
    { ...time, SGUNTIPI: 'I', DT: '08:00' }, { ...time, SGUNTIPI: 'P', DT: '10:00' },
    { ...time, DT: '03:00', SYON: 'G' }, { ...time, GUZERGAH_ISARETI: 'FARKLI', DT: '04:00' },
    { ...time, SHATKODU: '19V', DT: '03:00' }, { ...time, DT: '00:60' }]);
  assert.deepEqual(describeStopLine('208002', line, summary)?.departures, [
    { day: 'Hafta içi', first: '06:00', last: '00:15 (+1 gün)' },
    { day: 'Cumartesi', first: '08:00', last: '08:00' },
    { day: 'Pazar', first: '10:00', last: '10:00' },
  ]);
  assert.equal(serviceClock('49:12'), '01:12 (+2 gün)');
});

test('19V-1 cannot inherit the parent path or service times', () => {
  const variant = { ...line, hatKodu: '19V-1', patternId: 'hospital' };
  const summary = summarizeLine('19V', [], [{ ...time, SHATKODU: '19V', SGUZERAH: 'hospital' },
    { ...time, SHATKODU: '19V', DT: '23:00' }]);
  assert.equal(describeStopLine('208002', variant, summary), undefined);
  const result = describeStopLine('208002', variant, summary, [
    { id: 'hospital', direction: 'D', displayCode: '19V-1', stops: stops.filter(s => s.YON === 'D') },
  ]);
  assert.deepEqual(result?.departures, [{ day: 'Hafta içi', first: '07:00', last: '07:00' }]);
});
