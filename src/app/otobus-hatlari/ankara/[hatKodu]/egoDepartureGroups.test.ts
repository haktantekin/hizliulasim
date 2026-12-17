import assert from 'node:assert/strict';
import test from 'node:test';
import { egoDepartureGroups } from './egoDepartureGroups.ts';

test('separates EGO 442 airport and AŞTİ departures even when rows alternate', () => {
  const groups = egoDepartureGroups([
    '00:01 HAVAALANI NDAN HAREKET SAATİ', '01:00 AŞTİDEN HAREKET SAATİ',
    '02:00 HAVAALANI NDAN HAREKET SAATİ', '03:00 AŞTİDEN HAREKET SAATİ',
    '06:00 AŞTİ’den hareket saati', '06:20 HAVAALANI’NDAN HAREKET SAATİ',
  ]);
  assert.equal(groups.length, 2);
  assert.match(groups[0].label, /^HAVAALANI ·/);
  assert.match(groups[1].label, /^AŞTİ ·/);
  assert.deepEqual(groups[0].times, ['00:01', '02:00', '06:20']);
  assert.deepEqual(groups[1].times, ['01:00', '03:00', '06:00']);
});

test('preserves ambiguous entries without assigning an origin or using them for countdowns', () => {
  const notes = ['06:00', '06:30 EK SEFER', '07:00 - 07:30', '08:00 SADECE SALI', '22:99'];
  const groups = egoDepartureGroups(['06:10 AŞTİDEN HAREKET SAATİ', ...notes]);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].times, ['06:10']);
  assert.deepEqual(groups[1].entries, notes);
  assert.deepEqual(groups[1].times, []);
  assert.deepEqual(egoDepartureGroups(notes)[0].times, []);
});

test('only a plain EGO timetable can show a generic upcoming card', () => {
  assert.deepEqual(egoDepartureGroups(['6:30 -', '12:40'])[0].times, ['06:30', '12:40']);
  assert.deepEqual(egoDepartureGroups([])[0].times, []);
});
