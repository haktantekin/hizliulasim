import assert from 'node:assert/strict';
import test from 'node:test';
import { lineSearchCopy } from './line-search.ts';

const sample = {
  stops: [{ DURAKADI: 'RUMELİ HİSARÜSTÜ', YON: 'D' }, { DURAKADI: 'KABATAŞ', YON: 'D' }],
  schedules: ['C', 'I', 'P'].map(SGUNTIPI => ({ first: { SGUNTIPI } })),
};
const rows = [{ direction: 'D', ring: true, count: 42 }] as const;

test('a ring mentions two distinct places on the line and its current stop count', () => {
  const result = lineSearchCopy('43R', sample, rows);
  assert.equal(result?.heading, 'Saatleri ve Durakları (Rumeli Hisarüstü–Kabataş)');
  assert.match(result.description, /ring seferinde 42 durak var\. Hafta içi ve hafta sonu/);
});

test('unlisted codes, missing service, and route changes preserve the default page copy', () => {
  assert.equal(lineSearchCopy('99Z', sample, rows), undefined);
  assert.equal(lineSearchCopy('43R', undefined, rows), undefined);
  assert.equal(lineSearchCopy('43R', { ...sample, schedules: [] }, rows), undefined);
  assert.equal(lineSearchCopy('43R', { ...sample, stops: sample.stops.slice(0, 1) }, rows), undefined);
  assert.equal(lineSearchCopy('43R', { ...sample, stops: [sample.stops[0], { DURAKADI: 'KABATAŞ', YON: 'G' }] }, rows), undefined);
});

test('the timetable and each direction supply their own facts', () => {
  const timetable = {
    stops: [{ DURAKADI: '4.LEVENT METRO', YON: 'G' }, { DURAKADI: 'BOSTANCI KÖPRÜSÜ', YON: 'G' }],
    schedules: sample.schedules.slice(0, 1),
  };
  const result = lineSearchCopy('129L', timetable, [
    { direction: 'D', count: 5, ring: false }, { direction: 'G', count: 7, ring: false },
  ]);
  assert.ok(result);
  assert.match(result.description, /gidişte 5, dönüşte 7 durak var\. Hafta içi otobüs/);
  assert.doesNotMatch(result.description, /hafta sonu/);
});

test('guides use the official referral rather than a local timetable', () => {
  const bus = lineSearchCopy('AND2S', undefined, [], { route: 'Anadolu2 Depar / Sarıgazi', minutes: null });
  const metro = lineSearchCopy('34T', undefined, [], { route: 'Avcılar – Topkapı', minutes: 47 });
  assert.ok(bus && metro);
  assert.match(bus.description, /Tek biletli/);
  assert.match(metro.description, /47 dakika/);
  assert.doesNotMatch(bus.heading + metro.heading, /Saatleri ve Durakları/);
  assert.equal(lineSearchCopy('11ÜS', undefined, [], { route: 'Sultanbeyli – Üsküdar', minutes: 75 }), undefined);
});
