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