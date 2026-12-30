import assert from 'node:assert/strict';
import test from 'node:test';
import { cacheArchive } from './archive-cache.ts';
import { ISTANBUL_DISTRICTS } from '../../../lib/districts.ts';
import { cityBounds, districts, inOrtakoy, pixelBudget } from './istanbul.ts';
import line from './line.json' with { type: 'json' };

test('all district shortcuts are distinct and inside the local archive', () => {
  assert.deepEqual(Object.keys(districts), ISTANBUL_DISTRICTS);
  assert.equal(new Set(Object.values(districts).map(([x,y])=>x+','+y)).size,39);
  const [[west,south],[east,north]]=cityBounds;
  for (const [name,[lng,lat]] of Object.entries(districts)) {
    assert.ok(west<lng && lng<east && south<lat && lat<north,name);
    assert.equal(inOrtakoy(lng,lat,16.45),false,name);
  }
});
test('the line panel covers both sets of stops but not the city overview',()=>{
  for(const key of [line.G,line.D])for (const {name,point} of key.stops){
    assert.equal(inOrtakoy(point[0],point[1],17),true,name);
    assert.equal(inOrtakoy(point[0],point[1],10),false,name);
  }
});
test('pixel budget never oversamples a low-density display',()=>{
  assert.equal(pixelBudget(1,true),1);
  assert.equal(pixelBudget(2.625,true),1.5);
  assert.equal(pixelBudget(3,false),2);
  assert.equal(pixelBudget(0,false),1);
});

test('byte cache respects recency, byte and entry budgets, versions and cancellation',async()=>{
  let reads=0;
  const local=cacheArchive({getKey:()=>'test',async getBytes(offset,length){
    reads++;return {data:new Uint8Array(length).fill(offset).buffer};
  }},6,2);
  const first=await local.getBytes(1,2);
  new Uint8Array(first.data)[0]=88;
  await local.getBytes(3,2);
  assert.equal(new Uint8Array((await local.getBytes(1,2)).data)[0],1);
  await local.getBytes(5,2);
  await local.getBytes(3,2);
  assert.equal(reads,4);
  await local.getBytes(7,6);
  await local.getBytes(3,2);
  assert.equal(reads,6);
  await local.getBytes(3,2,undefined,'new');
  assert.equal(reads,7);
  await assert.rejects(local.getBytes(3,2,AbortSignal.abort()),{name:'AbortError'});
  assert.equal(reads,7);
});


test('neighbouring and overlapping ranges share one request, then cache each exact tile', async () => {
  const reads: [number, number][] = [];
  const source=cacheArchive({
    getKey: () => 'local',
    async getBytes(start,len,_,etag) {
      reads.push([start,len]);
      return { data: Uint8Array.from({ length: len }, (_, i) => start + i).buffer, etag, cacheControl:'immutable' };
    }
  });
  const parts=await Promise.all([source.getBytes(5,3),source.getBytes(1,4),source.getBytes(2,4),source.getBytes(5,3)]);
  assert.deepEqual(reads,[[1,7]]);
  assert.deepEqual(parts.map(p=>Array.from(new Uint8Array(p.data))),[[5,6,7],[1,2,3,4],[2,3,4,5],[5,6,7]]);
  assert.ok(parts.every(part=>part.cacheControl==='immutable'));
  structuredClone(parts[0].data,{transfer:[parts[0].data]});
  assert.equal(parts[3].data.byteLength,3);
  assert.equal((await source.getBytes(5,3)).data.byteLength,3);
  assert.equal(reads.length,1);
});

test('a batch respects archive versions, gaps and transfer limits', async()=>{
  const reads: [number,number,string?][]=[];
  const source=cacheArchive({getKey:()=>'city',async getBytes(start,len,_,etag){
    reads.push([start,len,etag]);return {data:new ArrayBuffer(len),etag};
  }});
  await Promise.all([source.getBytes(0,4,undefined,'a'),source.getBytes(4,6,undefined,'b'),
   source.getBytes(12,64000,undefined,'b'),source.getBytes(64012,64000,undefined,'b')]);
  assert.deepEqual(reads,[[0,4,'a'],[4,6,'b'],[12,64000,'b'],[64012,64000,'b']]);
});

test('canceling one request does not abort the shared range while another tile needs it',async()=>{
  const a=new AbortController();
  const b=new AbortController();
  const early=new AbortController();
  let reads=0;
  const source=cacheArchive({getKey:()=>'test',async getBytes(start,length,signal){
    reads++;
    assert.equal(start,4);
    assert.equal(length,8);
    a.abort();
    assert.equal(signal?.aborted,false);
    return {data:new ArrayBuffer(length)};
  }});
  const first=source.getBytes(4,4,a.signal);
  const second=source.getBytes(8,4,b.signal);
  const third=source.getBytes(0,4,early.signal);
  early.abort();
  await Promise.all([assert.rejects(first,{name:'AbortError'}),assert.rejects(third,{name:'AbortError'})]);
  assert.equal((await second).data.byteLength,4);
  assert.equal(reads,1);
});

test('all cancelled, truncated and failed batches leave no cached partial bytes',async()=>{
  const a=new AbortController(),b=new AbortController();
  let reads=0;
  const source=cacheArchive({getKey:()=>'test',async getBytes(_,len,signal){
    reads++;
    if(reads===1){
      a.abort(); b.abort(); assert.equal(signal?.aborted,true);
    }
    if(reads===2) return {data:new ArrayBuffer(len-1)};
    if(reads===3) throw new Error('network');
    return {data:new ArrayBuffer(len)};
  }});
  const batch=()=>[source.getBytes(0,4),source.getBytes(4,2)];
  await Promise.all([source.getBytes(0,4,a.signal),source.getBytes(4,2,b.signal)].map(p=>assert.rejects(p,{name:'AbortError'})));
  await Promise.all(batch().map(p=>assert.rejects(p,/Incomplete PMTiles range/)));
  await Promise.all(batch().map(p=>assert.rejects(p,/network/)));
  assert.deepEqual((await Promise.all(batch())).map(v=>v.data.byteLength),[4,2]);
  assert.equal(reads,4);
});
