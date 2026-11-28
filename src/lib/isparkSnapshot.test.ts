import assert from 'node:assert/strict';
import test from 'node:test';
import { readIsparkSnapshot } from './isparkSnapshot.ts';

const fetchedAt = '2026-11-28T17:30:00+00:00';
const park = {
  parkID: 3068, parkName: '15 Temmuz Şehitler Meydanı Zeminaltı Otoparkı',
  capacity: 1029, emptyCapacity: 368, freeTime: 15, lat: '41.0246', lng: '29.0915',
  workHours: '24 Saat', parkType: 'KAPALI OTOPARK', district: 'ÜMRANİYE', isOpen: 1,
};
const detail = {
  ...park, locationName: park.parkName, updateDate: '', address: '', areaPolygon: '',
  tariff: '0-1 Saat : 110,00', monthlyFee: 3500,
};
const current = {
  schemaVersion: 1, fetchedAt, parks: [park, { ...park, parkID: 999 }], details: { 3068: detail, 999: null },
};

test('reads matching fees, explicit unavailable details, and the list collection time from CMS', async () => {
  const result = await readIsparkSnapshot('https://cms.example/ispark', async (url) => {
    assert.equal(String(url), 'https://cms.example/ispark/current.json');
    return Response.json(current);
  });
  assert.equal(result.parks.length, 2);
  assert.equal(result.fetchedAt, fetchedAt);
  assert.equal(result.details[3068]?.tariff, detail.tariff);
  assert.equal(result.details[999], null);
});

test('falls back to the previous package if the current directory and detail IDs disagree', async () => {
  const requests: string[] = [];
  const result = await readIsparkSnapshot('https://cms.example/ispark/', async (url) => {
    const path = new URL(String(url)).pathname;
    requests.push(path);
    return Response.json(path.endsWith('current.json')
      ? { ...current, details: { ...current.details, 3068: { ...detail, parkID: 999 } } }
      : current);
  });
  assert.deepEqual(requests, ['/ispark/current.json', '/ispark/previous.json']);
  assert.equal(result.details[3068]?.monthlyFee, 3500);
});

test('reports unavailable data if neither CMS package can be read', async () => {
  await assert.rejects(readIsparkSnapshot('https://cms.example/ispark/', async () => new Response(null, { status: 404 })),
    /Doğrulanmış İSPARK CMS paketi bulunamadı/);
});
