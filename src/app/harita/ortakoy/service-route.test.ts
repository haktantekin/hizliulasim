import { test } from 'node:test';
import assert from 'node:assert/strict';
import {loadRoute, pickPlan, matchRoad, routeFleet, type Plan} from './service-route.ts';
import type {Point} from './engine-types.ts';
const stop=(code:string,name:string,y:number)=>({code,name,point:[29.2,y] as Point});
const go:Plan={lineCode:'11SA',direction:'UĞUR MUMCU',way:'G',stops:[stop('1','YENİDOĞAN',41.01),stop('222491','BAKKAL',40.98),stop('3','UĞUR MUMCU',40.93)]};
const back:Plan={lineCode:'11SA',direction:'YENİDOĞAN',way:'D',stops:[go.stops[2],stop('222492','BAKKAL',40.979),go.stops[0]]};
const selected={...go,name:'BAKKAL',code:'222491',href:''};
const plan=pickPlan([go,back],selected);
const road={stops:go.stops.map(s=>s.code==='222491'?stop('','BAKKAL',40.981):s),path:go.stops.map(s=>s.point)};
const result=matchRoad(plan,road,'11SA_D_D0')!;
const now=Date.parse('2026-12-29T11:00:00Z');
const vehicle={kapino:'TEST',hatkodu:'11SA',guzergahkodu:'11SA_D_D0',yon:'UĞUR MUMCU',son_konum_zamani:'2026-12-29 13:59:45',enlem:'40.98',boylam:'29.2',yakinDurakKodu:'222491'};
test('both matching neighbours allow a relocated Bakkal on the verified leg',()=>{
 assert.equal(result.anchor,1);
 assert.equal(result.stops[1].code,selected.code);
 assert.equal(result.stops[1].point[1],40.981);
 assert.equal(routeFleet(result,[vehicle],now).vehicles.length,1);
});
test('opposite road and another platform are never substituted',()=>{
 assert.equal(matchRoad(plan,{...road,stops:back.stops},'11SA_G_D0'),null);
 assert.throws(()=>pickPlan([back],selected));
 assert.throws(()=>pickPlan([go],{...selected,code:'222492'}));
 assert.equal(matchRoad(plan,{...road,stops:[...road.stops.slice(0,2),stop('','other',40.93)]},'11SA_D_D0'),null);
});
test('a missing hospital pattern cannot open the standard 19V service',()=>{
 assert.throws(()=>pickPlan([{...go,lineCode:'19V'}],{...selected,lineCode:'19V-1',pattern:'variant'}));
 assert.throws(()=>pickPlan([{...go,pattern:'a'}],{...selected,pattern:'b'}));
});
test('filter opposite, old, duplicate, off-route and other-line vehicles before display',()=>{
 for(const changes of [{guzergahkodu:'11SA_G_D0'},{yakinDurakKodu:'222492'},{son_konum_zamani:'2026-12-29 13:56:59'},{enlem:'41.25'},{hatkodu:'11Ş'}]){
 assert.deepEqual(routeFleet(result,[{...vehicle,...changes}],now).vehicles,[]);
 }
 const other={...vehicle,guzergahkodu:'11SA_G_D0',son_konum_zamani:'2026-12-29 13:59:55'};
 assert.equal(routeFleet(result,[vehicle,other],now).vehicles.length,0);
 assert.equal(routeFleet(result,[vehicle,vehicle],now).vehicles.length,1);
});
test('missing way cannot imply a bus on an ambiguous segment',()=>{
 assert.deepEqual(routeFleet(plan,[{...vehicle,guzergahkodu:'',yon:'',yakinDurakKodu:'1'}],now).vehicles,[]);
 assert.equal(routeFleet(plan,[vehicle],now).vehicles.length,1);
});

test('route snapshot and preferred road start together and the matching road saves a request', async t => {
 const requests: string[] = [];
 t.mock.method(globalThis, 'fetch', async (path: string) => {
   requests.push(path);
   return Response.json(path.includes('/roads/') ? road : [go, back]);
 });
 const pending = loadRoute('/archive', selected, new AbortController().signal);
 assert.deepEqual(requests.slice().sort(), ['/archive/roads/11SA_D_D0.json','/archive/routes/11SA.json']);
 assert.equal((await pending).roadId, '11SA_D_D0');
 assert.equal(requests.length, 2);
});

test('an opposite first response is rejected before trying the other road', async t => {
 const requests: string[] = [];
 t.mock.method(globalThis, 'fetch', async (path: string) => {
   requests.push(path);
   return Response.json(path.includes('/routes/') ? [go, back] :
     path.endsWith('_D_D0.json') ? { ...road, stops: back.stops } : road);
 });
 const loaded = await loadRoute('/archive', selected, new AbortController().signal, true);
 assert.equal(loaded.roadId, '11SA_G_D0');
 assert.equal(loaded.stops[loaded.anchor].code, selected.code);
 assert.equal(requests.length, 3);
});

test('an interrupted map cannot continue to request another direction', async t => {
 const controller = new AbortController();
 const mock = t.mock.method(globalThis, 'fetch', async (path: string) =>
   Response.json(path.includes('/routes/') ? [go, back] : null));
 const pending = loadRoute('/archive', selected, controller.signal);
 controller.abort();
 await assert.rejects(pending, { name: 'AbortError' });
 assert.equal(mock.mock.callCount(), 2);
});
