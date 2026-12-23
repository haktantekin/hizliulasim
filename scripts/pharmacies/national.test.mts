import assert from 'node:assert/strict';
import test from 'node:test';
import { dutyScheduleLabel, nearestDutyPharmacies, parseDutyPharmacies } from '../../src/lib/transit/duty-pharmacies.ts';
import { placeRoute } from '../../src/lib/maps/road-url.ts';

const now = Math.trunc(Date.now() / 1000);
const row = {
  id: 'ea-ankara-9', name: 'Test', address: 'Cadde', province: 'Ankara', district: 'Çankaya',
  latitude: 39.92, longitude: 32.86, startsAt: now - 60, endsAt: now + 600,
};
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
