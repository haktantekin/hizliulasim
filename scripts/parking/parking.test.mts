import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { defaultParkingFilters, findParking, mergeParking, parkingLots, parkingMapPoint, parkingOptions, validParkingSnapshot, type ParkingSnapshot } from '../../src/lib/parking.ts';

const snapshot: ParkingSnapshot = JSON.parse(gunzipSync(readFileSync('wordpress/mu-plugins/hizliulasim-parking/parks.json.gz')).toString());
const lots = parkingLots(mergeParking(snapshot,null,true));
test('Türkiye paketi 81 ili kapsar, eksik veya hatalı veriyi reddeder', () => {
  assert.equal(validParkingSnapshot(snapshot),true);
  assert.equal(validParkingSnapshot({...snapshot,parks:snapshot.parks.filter(r => r[3] !== 'Ağrı')}),false);
  assert.equal(validParkingSnapshot({...snapshot,parks:[...snapshot.parks,snapshot.parks[0]]}),false);
  assert.equal(validParkingSnapshot({...snapshot,parks:[...snapshot.parks,[null]]}),false);
  assert.equal(parkingOptions(lots,'province').length,81);
});
test('Ücret, saat ve erişim bilinmiyorsa kesin bilgi filtrelerine girmez', () => {
  const subset = lots.filter(lot => !lot.access && !lot.hours && !lot.fee);
  assert.ok(subset.length);
  for (const patch of [{fee:'Ücretsiz'},{fee:'Ücretli'},{general:true},{allDay:true},{ispark:true}]) {
    assert.equal(findParking(subset, {...defaultParkingFilters,...patch}, null).length,0);
  }
});
test('İl, ilçe ve ücret birlikte filtrelenir, konum sıralaması en yakın otoparktan başlar', () => {
  const example = lots.find(lot => lot.province === 'Ankara' && lot.fee === 'Ücretsiz')!;
  const filters = {...defaultParkingFilters,province:'Ankara',district:example.district,fee:'Ücretsiz'};
  const results = findParking(lots,filters,[example.latitude, example.longitude]);
  assert.equal(results[0].distance,0);
  assert.ok(results.every(({lot})=>lot.province === 'Ankara' && lot.district === example.district && lot.fee === filters.fee));
  assert.equal(parkingMapPoint(example).longitude,example.longitude);
});
test('İSPARK eşleşmesi resmi kaydı korur, komşu farklı otoparkı silmez', () => {
  const parks: ParkingSnapshot['parks'] = [
    ['n10',41.0001,29,'İstanbul','Eyüpsultan','İspark','','','','',0,'',''],
    ['n11',41.0002,29,'İstanbul','Eyüpsultan','Başka Otopark','','','','',0,'',''],
  ];
  const official = { fetchedAt: '2026-12-21T08:00:00Z', details: {}, parks: [
    { parkID: 4, parkName: 'Meydan', lat:'41,0', lng:'29', district:'EYÜP', isOpen:1, capacity:12, emptyCapacity:3, parkType:'AÇIK OTOPARK', workHours:'24 Saat',freeTime:0 },
  ] };
  const result = parkingLots(mergeParking({...snapshot,parks},official,false));
  assert.deepEqual(result.map(r=>r.id),['i4','n11']);
  assert.equal(result[0].available,3);
  assert.equal(result[0].fee,'');
  assert.equal(result[0].district,'Eyüpsultan');
  assert.equal(result[0].hours,'24/7');
  assert.equal(parkingLots(mergeParking({...snapshot,parks},null,true)).length,2);
});
