import assert from 'node:assert/strict';
import test from 'node:test';
import { dutyScheduleLabel, nearestDutyPharmacies, parseDutyPharmacies, pharmacySources } from '../../src/lib/transit/duty-pharmacies.ts';
import { placeRoute } from '../../src/lib/maps/road-url.ts';

const now = Math.trunc(Date.now() / 1000);
const row = {
  id: 'ea-ankara-9', name: 'Test', address: 'Cadde', province: 'Ankara', district: 'Çankaya',
  latitude: 39.92, longitude: 32.86, startsAt: now - 60, endsAt: now + 600,
};

test('TİTCK shifts survive the proxy, keep distinct addresses and never create invented map pins', () => {
  const item = { ...row, province:'İstanbul', id:'titck-istanbul-a', latitude:null, longitude:null };
  const data = parseDutyPharmacies(parseDutyPharmacies({
    provinces:['İstanbul'], automaticStatus:'available', pharmacies:[
      item, { ...item, id:'titck-istanbul-b', address:'Adres 2', startsAt: now + 30 },
      { ...item, id:'titck-istanbul-c', endsAt:now }, { ...item, id:'titck-istanbul-d', startsAt:undefined },
    ],
  }))!;
  assert.deepEqual(data.coveredProvinces, ['İstanbul']);
  assert.equal(data.automaticStatus, 'available');
  assert.deepEqual(data.pharmacies.map(p=>p.dutyStatus), ['active','upcoming']);
  assert.equal(nearestDutyPharmacies(data.pharmacies, [41,29]).length, 0);
});
test('TİTCK map details survive the proxy without changing schedule attribution or duplicating the source', () => {
  const data = parseDutyPharmacies(parseDutyPharmacies({ pharmacies: [
    { ...row, pinSource: 'titck' },
    { ...row, id: 'titck-ankara-2', name: 'İkinci', pinSource: 'titck' },
    { ...row, id: 'ea-ankara-3', name: 'Üçüncü', latitude: null, pinSource: 'titck' },
  ] }))!;
  assert.deepEqual(data.pharmacies.map(p => pharmacySources(p).map(s => s.label)), [
    ['Eczane Adresi', 'TİTCK (e-Devlet)'], ['TİTCK (e-Devlet)'], ['Eczane Adresi'],
  ]);
  assert.equal(nearestDutyPharmacies(data.pharmacies, [39.92, 32.86]).length, 2);
});
test('dated backup is labelled, never active, and expires at the Istanbul day boundary', () => {
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul' }).format(new Date());
  const backup = { ...row, id: 'local-ankara-1', dutyDate: date, dutyNote: 'Giriş katta' };
  const batch = parseDutyPharmacies({ pharmacies: [backup, { ...backup, id: 'local-ankara-2', dutyDate:'2020-01-01' }],
    automaticStatus: 'available', provinces:['Ankara', 'İstanbul'] });
  const parsed = parseDutyPharmacies(batch)!;
  assert.equal(parsed.automaticStatus, 'partial');
  assert.deepEqual(parsed.coveredProvinces, ['Ankara']);
  assert.equal(parsed.pharmacies.length, 1);
  assert.equal(parsed.pharmacies[0].dutyStatus, undefined);
  assert.match(dutyScheduleLabel(parsed.pharmacies[0]), /Ankara Eczacı Odası.*Giriş katta.*telefonla/);
});

test('Reference lists distinguish exact times, dated entries and pin attribution after both parses', () => {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul' }).format(new Date());
  const item = { ...row, id:'ref-burdur-1', province:'Burdur', dutyDate:today };
  const data = parseDutyPharmacies(parseDutyPharmacies({
    provinces:['İstanbul','Burdur'], automaticStatus:'available', pharmacies:[
      item, { ...item, id:'ref-burdur-2', dutyDate:'2020-01-01' },
      { ...row, id:'ref-istanbul-1', province:'İstanbul', startsAt:now+90 },
      { ...row, id:'ref-istanbul-2', province:'İstanbul', endsAt:now },
      { ...row, id:'titck-istanbul-1', province:'İstanbul', pinSource:'reference' },
    ],
  }))!;
  assert.equal(data.automaticStatus, 'available');
  assert.deepEqual(data.pharmacies.map(p=>p.dutyStatus), [undefined,'upcoming','active']);
  assert.match(dutyScheduleLabel(data.pharmacies[0]), /Nöbetçi Eczaneler.*telefonla/);
  assert.deepEqual(pharmacySources(data.pharmacies[2]).map(s=>s.label), ['TİTCK (e-Devlet)','Nöbetçi Eczaneler']);
});
test('Keeps dated current and planned duties and excludes expired or malformed ones', () => {
  const data = parseDutyPharmacies({ provinces: ['Ankara', 'Van'], pharmacies: [
    row, { ...row, id: 'ea-2', endsAt: now }, { ...row, id: 'ea-3', startsAt: now + 80 },
    { ...row, id: 'ea-4', endsAt: undefined }, { ...row, id: 'ea-5', startsAt: now + 900 },
  ] });
  assert.equal(data?.pharmacies.length, 2);
  assert.equal(data?.provinces?.length, 2);
  assert.match(dutyScheduleLabel(data!.pharmacies[0]), /Şu an nöbette/);
  assert.match(dutyScheduleLabel(data!.pharmacies[1]), /Planlanan nöbet/);
});
test('Address-only results have no pin and Ankara directions open a road route', () => {
  const data = parseDutyPharmacies({pharmacies: [row, { ...row, id: 'ibb-123', latitude: null }]})!;
  assert.equal(data.pharmacies.length, 2);
  assert.equal(nearestDutyPharmacies(data.pharmacies, [39.92, 32.86]).length, 1);
  assert.match(placeRoute(row), /rota=39.92000%2C32.86000/);
});
test('Combines duplicate shifts but keeps both phone numbers across the Next.js proxy', () => {
  const input = { pharmacies: [
    { ...row, phone: '+903121111111' },
    { ...row, id: 'ea-2', phone: '+905551111111' },
    { ...row, id: 'ea-3', startsAt: now + 10 },
  ] };
  const data = parseDutyPharmacies(parseDutyPharmacies(input))!;
  assert.equal(data.pharmacies.length, 2);
  assert.equal(data.pharmacies[0].phone, '+903121111111');
  assert.equal(data.pharmacies[0].alternatePhone, '+905551111111');
});
