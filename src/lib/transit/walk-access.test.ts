import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import type { Coordinate } from './contracts.ts';
import { inArea, walkWarnings, type AccessSnapshot, type Obstacle } from './walk-access.ts';
import { profileWalk } from './walk-elevation.ts';

const data: AccessSnapshot=JSON.parse(readFileSync(new URL('../../../public/terrain/istanbul-access-v2.json', import.meta.url),'utf8'));
const line:Coordinate[]=[[41,29],[41.001,29]];
const feature=(o:Obstacle):AccessSnapshot=>({bbox:data.bbox,features:[o]});
const stairs:Obstacle={kind:'steps',points:[[41.0003,29],[41.0006,29]],osm:'way/1'};

test('stairs require shared travel, not a nearby parallel street, crossing or landing',()=>{
  const source=feature(stairs);
  assert.equal(walkWarnings(line,0,source).length,1);
  assert.equal(walkWarnings([[41,29.00005],[41.001,29.00005]],0,source).length,0);
  assert.equal(walkWarnings([[41.0004,28.9999],[41.0004,29.0001]],0,source).length,0);
  assert.equal(walkWarnings([[41,29],[41.0003,29],[41.0003,29.0002]],0,source).length,0);
  assert.equal(walkWarnings([[41,29],[41,29]],0,source).length,0);
});

test('mapped kerb lines must be crossed, and crossings have a direction',()=>{
  const kerb:Obstacle={kind:'kerb',osm:'way/2',points:[[41.0005,28.9999],[41.0005,29.0001]],heightCm:12};
  assert.equal(walkWarnings(line,0,feature(kerb))[0].detail,'12 cm bordür');
  assert.equal(walkWarnings([[41.0005,29],[41.0005,29.001]],0,feature(kerb)).length,0);
  const node={...kerb,points:[[41.0005,29] as Coordinate],axis:0};
  assert.equal(walkWarnings(line,0,feature(node)).length,0);
  assert.equal(walkWarnings(line,0,feature({...node,axis:Math.PI/2})).length,1);
});

test('distinguish missing ramp data, explicit restrictions and separate ramps for each use',()=>{
  const item=walkWarnings(line,3,feature({...stairs,chairRamp:'separate',stroller:'no'}))[0];
  assert.equal(item.chair,'Ayrı rampa kayıtlı');
  assert.equal(item.stroller,'Uygun değil');
  assert.equal(item.step,3);
  assert.equal(walkWarnings(line,0,feature(stairs))[0].chair,'Rampa bilgisi yok');
  assert.equal(walkWarnings(line,0,feature({...stairs,strollerRamp:'yes'}))[0].chair,'Rampa bilgisi yok');
});

test('consecutive steep intervals make one warning in each direction, with no OSM dependency',()=>{
  const terrain=([lat]: Coordinate)=>(lat-41)*14000;
  const back=[...line].reverse();
  const up=walkWarnings(line,0,undefined,profileWalk(line,terrain));
  assert.equal(up.length,1);
  assert.equal(up[0].title,'Dik yokuş');
  assert.equal(walkWarnings(back,0,undefined,profileWalk(back,terrain))[0].title,'Dik iniş');
  assert.equal(walkWarnings(line,0,undefined,profileWalk(line,()=>0)).length,0);
  assert.equal(walkWarnings(line,0).length,0);
});

test('short walk on Kamondo includes a known staircase without needing terrain',()=>{
  const path:Coordinate[]=[[41.02378,28.97367],[41.02389,28.97373],[41.02397,28.97378],[41.02405,28.97383],[41.02422,28.97395]];
  const warnings=walkWarnings(path,0,data);
  assert.equal(warnings.length,1);
  assert.equal(warnings[0].osm,'way/319029239');
  assert.match(warnings[0].detail,/Kamondo Merdivenleri · 44 basamak/);
  assert.equal(warnings[0].chair,'Rampasız merdiven');
  assert.equal(warnings[0].stroller,'Rampasız merdiven');
  assert.equal(inArea(path,data.bbox),true);
  assert.equal(inArea([...path,[39,29]],data.bbox),false);
});

test('Kadıköy crossing does not flag the path joining after the raised kerb',()=>{
  const crossing:Coordinate[]=[[40.99533,29.05294],[40.99569,29.05237],[40.99566,29.05234],[40.99561,29.05227]];
  const after:Coordinate[]=[[40.99577,29.05231],[40.99571,29.0523],...crossing.slice(2)];
  assert.equal(walkWarnings(crossing,0,data)[0].osm,'node/12335495429');
  assert.equal(walkWarnings(after,0,data).length,0);
  assert.equal(walkWarnings([...crossing].reverse(),0,data)[0].kind,'kerb');
});
