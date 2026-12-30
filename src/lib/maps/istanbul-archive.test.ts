import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {hasIstanbulArchive,mapResource} from './istanbul-archive.ts';
import {rankPlaces} from './istanbul-places.ts';
import groves from '../../app/harita/ortakoy/groves.json' with {type:'json'};
import {insideIstanbulMap} from '../../app/harita/ortakoy/istanbul.ts';

test('Planner uses the city archive only when the local package is complete', async t=>{
 const previous=process.env.HU_ISTANBUL_MAP_DIR;
 const dir=await mkdtemp(join(tmpdir(),'hu-city-'));
 process.env.HU_ISTANBUL_MAP_DIR=dir;
 t.after(async()=>{
   if(previous===undefined)delete process.env.HU_ISTANBUL_MAP_DIR;
   else process.env.HU_ISTANBUL_MAP_DIR=previous;
   await rm(dir,{recursive:true,force:true});
 });
 const file='istanbul-base.pmtiles';
 await writeFile(join(dir,file),'0123456789');
 assert.equal(await hasIstanbulArchive(),false);
 await writeFile(join(dir,'istanbul-buildings.pmtiles'),'b');
 await writeFile(join(dir,'istanbul-details.bin'),'d');
 const folder=join(dir,'iett',groves.iettVersion,'routes');
 await mkdir(folder,{recursive:true});
 await writeFile(join(folder,'11SA.json'),'{"line":"11SA"}');
 assert.equal(await hasIstanbulArchive(),true);
 const [id,[start,length]]=Object.entries(groves.index).find(([,v])=>v[0]>0)!;
 const page=['istanbul-details',id];
 assert.equal((await mapResource(page,null)).status,503);
 const payload=Buffer.alloc(start+length+1,42);
 payload.fill(19,start,start+length);
 await writeFile(join(dir,'istanbul-details.bin'),payload);
 const details=await mapResource(page,null);
 assert.equal(details.status,200);
 assert.equal(details.headers.get('content-length'),String(length));
 assert.equal(details.headers.has('content-range'),false);
 assert.deepEqual(Buffer.from(await details.arrayBuffer()),payload.subarray(start,start+length));
 for(const invalid of ['0','../.env','constructor','__proto__',id+'.bin']){
   assert.equal((await mapResource(['istanbul-details',invalid],null)).status,404);
 }
 const bytes=await mapResource([file],'bytes=3-6');
 assert.equal(bytes.status,206);
 assert.equal(bytes.headers.get('Content-Range'),'bytes 3-6/10');
 assert.equal(await bytes.text(),'3456');
 for(const range of [null,'bytes=20-24','bytes=3-1','bytes=0-1,2-4']){
   assert.equal((await mapResource([file],range)).status,416);
 }
 const line=await mapResource(['iett',groves.iettVersion,'routes','11SA.json'],null);
 assert.deepEqual(await line.json(),{line:'11SA'});
 for(const parts of [['.env'],['..',file],['iett','other','routes','11SA.json'],['iett',groves.iettVersion,'routes','../1.json'],['iett',groves.iettVersion,'roads','FAKE_G_D0.json']]){
  assert.equal((await mapResource(parts,null)).status,404);
 }
});
test('Bakkal platforms remain distinct, searchable by code and in planner coordinate order',()=>{
 const entries:Parameters<typeof rankPlaces>[1]=['222491','222492'].map((code,i)=>({
   row:[2923764+i,4097757,'bus_stop','BAKKAL',code],code,priority:0,key:'bakkal'
 }));
 const matches=rankPlaces('Bakkal Durağı',entries);
 assert.equal(matches.length,2);
 assert.deepEqual(matches[0].coordinate,[40.97757,29.23764]);
 assert.equal(rankPlaces('222492',entries)[0].place_id,matches[1].place_id);
 assert.deepEqual(rankPlaces('  ',entries),[]);
 assert.ok(insideIstanbulMap({latitude:40.97757,longitude:29.23764}));
 assert.ok(!insideIstanbulMap({latitude:39.94,longitude:32.85}));
});
