import assert from 'node:assert/strict';
import test from 'node:test';
import type { IETTPlanlananSefer } from '../../types/iett.ts';
import { nightSchedule } from './night-schedule.ts';

const at = (time: string) => Date.parse(time + ':00+03:00');
const empty = { last: null, night: [], next: null };
function rows(day: string, times: string[], changes: Partial<IETTPlanlananSefer> = {}): IETTPlanlananSefer[] {
  return times.map(DT => ({
    SHATKODU: '134YK', HATADI: 'KARTAL - UĞUR MUMCU', SGUZERAH: 'main', SYON: 'D',
    SGUNTIPI: day, GUZERGAH_ISARETI: 'KARTAL', SSERVISTIPI: 'Planlanan', DT, ...changes,
  }));
}

test('134YK Kartal direction switches from Sunday evening to Monday morning in Istanbul', () => {
  const timetable = [
    ...rows('C', ['05:45', '21:50']), ...rows('I', ['06:20', '21:40']), ...rows('P', ['06:20', '21:20']),
    ...rows('P', ['22:30'], { SYON: 'G', GUZERGAH_ISARETI: 'UĞUR MUMCU' }),
  ];
  assert.deepEqual(nightSchedule('134YK', 'D', timetable, '2026-12-13', 'Kartal'), {
    last: at('2026-12-13T21:20'), night: [], next: at('2026-12-14T05:45'),
  });
});

test('Friday carryover combines with Saturday early departures, excludes 05:00, and preserves service-day last', () => {
  const timetable = Object.freeze([
    ...rows('C', ['28:59', '24:10', '23:40', '24:00', '29:00']),
    ...rows('I', ['00:10', '01:15', '05:15', '24:12']), ...rows('P', ['00:20']),
  ]);
  assert.deepEqual(nightSchedule('134YK', 'D', timetable, '2026-12-11', 'KARTAL'), {
    last: at('2026-12-12T05:00'),
    night: ['00:00', '00:10', '01:15', '04:59'].map(t => at('2026-12-12T' + t)),
    next: at('2026-12-12T05:00'),
  });
});

test('a service-day time above 48 hours can contribute to the civil night two days later', () => {
  const timetable = [...rows('C', ['49:10']), ...rows('I', ['25:30']), ...rows('P', ['24:05'])];
  assert.deepEqual(nightSchedule('134YK', 'D', timetable, '2026-12-12', 'KARTAL'), {
    last: at('2026-12-13T01:30'), night: [at('2026-12-13T01:10'), at('2026-12-13T01:30')], next: null,
  });
});

test('34G includes the verified return pattern with no headsign, ignoring other blank and conflicting terminals', () => {
  const route = { SHATKODU: '34G', SYON: 'G', GUZERGAH_ISARETI: null,
    SGUZERAH: 'b57a1f8f03fda59d09c5a524a55a58c2c37687d887cad3afbb518585373c581e' };
  const timetable = [
    ...rows('I', ['24:00', '24:01', '28:58'], route),
    ...rows('P', ['05:00'], route),
    ...rows('I', ['28:59'], { ...route, SGUZERAH: 'unknown' }),
    ...rows('I', ['24:55'], { ...route, GUZERGAH_ISARETI: 'DİĞER' }),
  ];
  assert.deepEqual(nightSchedule('34G', 'G', timetable, '2026-12-12', 'B.SONDURAK'), {
    last: at('2026-12-13T04:58'),
    night: ['00:00', '00:01', '04:58'].map(t => at('2026-12-13T' + t)), next: at('2026-12-13T05:00'),
  });
});

test('19V and 19V-1 retain independent departures even when traveling to the same destination', () => {
  const route = { SHATKODU: '19V', SYON: 'G', GUZERGAH_ISARETI: 'RECEP TAYYİP ERDOĞAN CADDESİ' };
  const timetable = [
    ...rows('C', ['21:00'], route),
    ...rows('C', ['22:30'], { ...route, SGUZERAH: '4d1e1c49f893eca2572dd543437c42b2374166712a5318fae76c6dcfea35c286' }),
  ];
  const last = (code: string) => nightSchedule(code, 'G', timetable, '2026-12-14', ' Recep Tayyip Erdoğan  Caddesi ').last;
  assert.equal(last('19V'), at('2026-12-14T21:00'));
  assert.equal(last('19V-1'), at('2026-12-14T22:30'));
});

test('E-10 missing Saturday timetable cannot borrow Sunday service times above 24:00', () => {
  const route = { SHATKODU: 'E-10', SYON: 'G', GUZERGAH_ISARETI: 'SABİHA GÖKÇEN HAVALİMANI' };
  const timetable = ['P', 'C'].flatMap(day => rows(day, ['25:05', '26:15', '27:45', '28:55'], route));
  assert.deepEqual(nightSchedule('E-10', 'G', timetable, '2026-12-12', route.GUZERGAH_ISARETI), empty);
  assert.deepEqual(nightSchedule('E-10', 'G', timetable, '2026-12-13', route.GUZERGAH_ISARETI), {
    last: at('2026-12-14T04:55'),
    night: ['01:05', '02:15', '03:45', '04:55'].map(t => at('2026-12-14T' + t)), next: null,
  });
});

test('invalid dates, missing dates, malformed times and unconfirmed destinations do not invent service', () => {
  const timetable = [
    ...rows('C', ['5:20', '72:00', '24:60', 'oops']),
    ...rows('C', ['22:00'], { SHATKODU: '500T' }), ...rows('C', ['22:00'], { SGUZERAH: '  ' }),
    ...rows('C', ['22:00'], { GUZERGAH_ISARETI: null }), ...rows('x', ['22:00']),
    ...rows('C', ['22:00'], { GUZERGAH_ISARETI: 'BAŞKA YÖN' }),
  ];
  assert.deepEqual(nightSchedule('134YK', 'D', timetable, '2026-12-14', 'KARTAL'), empty);
  assert.deepEqual(nightSchedule('134YK', 'D', rows('C', ['23:00']), '2026-02-30', 'KARTAL'), empty);
  assert.deepEqual(nightSchedule('134YK', 'D', rows('C', ['23:00']), '2026-12-14', ''), empty);
});
