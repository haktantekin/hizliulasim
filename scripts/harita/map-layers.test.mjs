import assert from 'node:assert/strict';
import test from 'node:test';
import {matchGuide, identity} from './map-layers.mjs';
import {lineStops, stopPoints} from './iett-boards.mjs';

test('Tepe Nautilus uses the mall coordinate, not the pharmacy or displaced editorial point',()=>{
 const guide={name:'Tepe Nautilus AVM Yol Tarifi',href:'/ulasim-rehberi/avmler/tepe-nautilus-avm',longitude:29.041266,latitude:40.99265};
 const mall=[2903150,4099962,'mall','Tepe Nautilus Alışveriş Merkezi'];
 const pharmacy=[2903246,4099977,'pharmacy','Nautilus Eczanesi'];
 assert.equal(identity(guide.name),identity(mall[3]));
 assert.equal(matchGuide(guide,[mall,pharmacy]),mall);
 assert.equal(matchGuide(guide,[pharmacy]),undefined);
 assert.equal(matchGuide(guide,[mall,[...mall]]),undefined);
 assert.equal(matchGuide({...guide,href:'/ulasim-rehberi/avmler/farkli'},[mall]),undefined);
});
test('a regular leg and the return half of a ring point at the correct terminals',()=>{
 const seq=['İstinye','Ortaköy','Kabataş','Ortaköy','İstinye'];
 const rows=seq.map((DURAKADI,i)=>({DURAKKODU:String(i),DURAKADI,YON:'D',YON_ADI:'İstinye',SIRANO:i+1}));
 const stops=lineStops({line:{SHATKODU:'22'},stops:rows,schedules:[{SYON:'D',GUZERGAH_ISARETI:'Kabataş'}]});
 assert.equal(stops[1][1].direction,'Kabataş');
 assert.equal(stops[3][1].direction,'İstinye');
});
test('official pins replace the OSM bus layer and retain coincident platform codes',()=>{
 const points=stopPoints({1:[[0,0,'park','A'],[0,0,'bus_stop','B']]},['1234','5678'].map(SDPICARETNO=>({
 SDPICARETNO,SDURAKADI:'X',XKOORDINATI:29,YKOORDINATI:41
 })));
 assert.deepEqual(Object.values(points).flat().filter(p=>p[2]==='bus_stop').map(p=>p[4]),['1234','5678']);
});
