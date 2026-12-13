import assert from 'node:assert/strict';
import test from 'node:test';
import type { IETTPlanlananSefer } from '../../types/iett.ts';
import { summarizeLineSchedules } from './line-schedule-summary.ts';

function times(values: string[], overrides: Partial<IETTPlanlananSefer> = {}): IETTPlanlananSefer[] {
  return values.map(DT => ({
    SHATKODU: '134YK', HATADI: 'KARTAL - UĞUR MUMCU', SYON: 'D', SGUNTIPI: 'C',
    SGUZERAH: 'first', GUZERGAH_ISARETI: 'KARTAL', SSERVISTIPI: 'Planlanan', DT, ...overrides,
  }));
}

test('groups service days in publication order, averages actual gaps, and ignores duplicate minutes', () => {
  const source = [
    ...times(['08:30', '09:00', '09:30'], { SGUNTIPI: 'P' }),
    ...times(['07:15', '07:00'], { SGUNTIPI: 'I' }),
    ...times(['06:50', '06:00', '06:05', '06:50', '06:09']),
  ];
  const [route] = summarizeLineSchedules('134YK', Object.freeze(source));
  assert.equal(route.total, 9);
  assert.deepEqual(route.rows, [
    { label: 'Hafta içi', count: 4, first: '06:00', last: '06:50', average: 16.7, periods: [16.7, null, null] },
    { label: 'Cumartesi', count: 2, first: '07:00', last: '07:15', average: null, periods: [null, null, null] },
    { label: 'Pazar', count: 3, first: '08:30', last: '09:30', average: 30, periods: [30, null, null] },
  ]);
});

test('separates directions, destinations and patterns, even on the same minute', () => {
  const routes = summarizeLineSchedules('134YK', [
    ...times(['06:00'], { SGUZERAH: 'second' }),
    ...times(['06:00'], { SYON: 'G', GUZERGAH_ISARETI: 'UĞUR MUMCU' }),
    ...times(['06:00'], { GUZERGAH_ISARETI: null }),
    ...times(['06:00', '06:05', '06:10']),
  ]);
  assert.equal(routes.length, 4);
  assert.equal(routes[0].pattern, 'first');
  assert.equal(routes[0].rows[0].average, 5);
  assert.equal(routes[1].rows[0].average, null);
  assert.equal(routes[3].destination, '');
  assert.equal(new Set(routes.map(route => route.key)).size, 4);
});

test('only departures inside a period contribute, start inclusive and end exclusive', () => {
  const [route] = summarizeLineSchedules('134YK', times([
    '05:10', '06:00', '06:10', '06:30', '10:00',
    '11:00', '11:10', '11:20', '15:00',
    '16:00', '16:45', '17:30', '20:00',
  ]));
  assert.deepEqual(route.rows[0].periods, [15, 10, 45]);
});

test('counts after-midnight departures in their service day without folding them into today’s hours', () => {
  const [route] = summarizeLineSchedules('134YK', [
    ...times(['24:00', '24:30', '23:30']),
    ...times(['30:15', '30:45', '49:00'], { SGUNTIPI: 'I' }),
  ]);
  assert.deepEqual(route.rows[0], {
    label: 'Hafta içi', first: '23:30', last: '00:30 (+1 gün)', average: 30, count: 3, periods: [null, null, null],
  });
  assert.equal(route.rows[1].last, '01:00 (+2 gün)');
  assert.deepEqual(route.rows[1].periods, [null, null, null]);
});

test('excludes other lines and invalid rows without inventing zero departures', () => {
  assert.deepEqual(summarizeLineSchedules('134YK', [
    ...times(['5:00', '00:60', '72:00', 'oops']),
    ...times(['06:00'], { SHATKODU: '500T' }),
    ...times(['06:00'], { SYON: 'other' }),
    ...times(['06:00'], { SGUNTIPI: 'other' }),
    ...times(['06:00'], { SGUZERAH: ' ' }),
  ]), []);
  assert.deepEqual(summarizeLineSchedules('134YK', []), []);
});

test('keeps 19V-1 hospital departures separate from the regular 19V timetable', () => {
  const data = [
    ...times(['05:45'], { SHATKODU: '19V' }),
    ...times(['07:30', '20:00'], {
      SHATKODU: '19V', SGUZERAH: 'cf94af85b7c945b6861a1d8e1dbde1bdfb08ee40b32cc6f20a52118b0e2e91f7',
    }),
  ];
  assert.deepEqual(summarizeLineSchedules('19V', data).map(route => route.total), [1]);
  assert.deepEqual(summarizeLineSchedules('19V-1', data).map(route => route.total), [2]);
});
