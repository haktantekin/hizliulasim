import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseRoad} from './iett-roads.mjs';
const sample={stationPlaces:[{stationName:' A ',lng:'29.10',lat:'41.0'},{stationName:'B',lng:'29.12',lat:'41.0'}],line:'LINESTRING (29.1 41,29.11 41.001)|LINESTRING (29.11 41.001,29.12 41)'};
test('IETT road segments retain intermediate turns in longitude, latitude order',()=>{
 const r=parseRoad([sample]);assert.equal(r.stops[0].name,'A');
 assert.deepEqual(r.path,[[29.1,41],[29.11,41.001],[29.12,41]]);
});
test('reject absent, malformed, disconnected or misaligned road data',()=>{
 for(const x of [[],[sample,sample],[{...sample,line:'LINESTRING (41 29,41 29.1)'}],[{...sample,line:sample.line.replace('|LINESTRING (29.11','|LINESTRING (29.16')}],[{...sample,line:'LINESTRING (29.12 41,29.1 41)'}]])assert.throws(()=>parseRoad(x));
});

test('trim a duplicated road tail only when the shared platform and following segment both agree', () => {
  const stationPlaces = ['29.1','29.102','29.107'].map((lng, i) => ({ stationName: String(i), lng, lat: '41' }));
  const line = 'LINESTRING (29.1 41,29.101 41,29.103 41,29.104 41,29.105 41)|' +
    'LINESTRING (29.102 41,29.103 41,29.104 41,29.105 41,29.107 41)';
  assert.deepEqual(parseRoad([{ stationPlaces, line }]).path.map(([x]) => x),
    [29.1,29.101,29.102,29.103,29.104,29.105,29.107]);
  assert.throws(() => parseRoad([{ stationPlaces, line: line.replace('29.104 41', '29.104 41.002') }]), /Broken path/);
  stationPlaces[1].lat = '41.002';
  assert.throws(() => parseRoad([{ stationPlaces, line }]), /Broken path/);
});
