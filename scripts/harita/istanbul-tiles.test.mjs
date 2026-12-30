import test from 'node:test';
import assert from 'node:assert/strict';
import { fromVectorTileJs } from '@maplibre/vt-pbf';
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import { baseLayers, quadrants } from './istanbul-tiles.mjs';

const extent=4096;
const ring=(a,b,c,d)=>[[a,b],[c,b],[c,d],[a,d],[a,b]].map(([x,y])=>({x,y}));
const sample=geometry=>({id:322232387,type:3,extent,properties:{kind:'building',height:32.5},loadGeometry:()=>geometry});
function decode(f){
  const buildings={version:2,name:'buildings',extent,length:1,feature:()=>f};
  const data=fromVectorTileJs({layers:{buildings}});
  return new VectorTile(new Pbf(data)).layers.buildings.feature(0);
}

test('An interior building uses only its visible child tile',()=>{
  const geometry=[ring(2400,300,2712,421)];
  const result=quadrants(sample(geometry),extent);
  assert.deepEqual(result.map(p=>[p.dx,p.dy]),[[1,0]]);
  assert.deepEqual(result[0].feature.loadGeometry(),[ring(704,600,1328,842)]);
});
test('A crossing footprint and its courtyard round-trip through all children with the same id and height',()=>{
  const geometry=[ring(1960,1902,2354,2304),ring(2012,2010,2118,2128).reverse()];
  const original=sample(geometry);
  const result=quadrants(original,extent);
  assert.deepEqual(result.map(p=>[p.dx,p.dy]),[[0,0],[1,0],[0,1],[1,1]]);
  for(const {dx,dy,feature} of result){
    const f=decode(feature);
    assert.equal(f.id,original.id);
    assert.deepEqual({...f.properties},original.properties);
    assert.deepEqual(f.loadGeometry().map(r=>r.map(({x,y})=>({x:(x+dx*extent)/2,y:(y+dy*extent)/2}))),geometry);
  }
});
test('A parent-edge footprint keeps its buffer and does not fill unrelated child tiles',()=>{
  const result=quadrants(sample([ring(-50,2750,128,3100)]),extent);
  assert.deepEqual(result.map(p=>[p.dx,p.dy]),[[0,1]]);
  assert.deepEqual(result[0].feature.loadGeometry(),[ring(-100,1404,256,2104)]);
  assert.deepEqual(quadrants(sample([ring(-70,200,-10,300)]),extent),[]);
});


function inputLayer(name, items) {
  return {
    name, version: 2, extent, length: items.length,
    feature(i) {
      const {type, properties} = items[i];
      const shape = ring(0, 0, 50, 70);
      return {
        id: 100 + i, type, extent, properties: {...properties},
        loadGeometry: () => [type === 3 ? shape : shape.slice(0, type)],
      };
    },
  };
}

test('Mobile road tiles retain Turkish labels, line shapes and the tunnel flag in drawing order', () => {
  const roads = inputLayer('roads', [
    {type: 2, properties: {kind:'major_road', name:'Bridge', 'name:tr':'Köprü', is_tunnel:true, ref:'D100'}},
    {type: 2, properties: {kind:'runway', name:'Airport'}},
    {type: 2, properties: {kind:'highway', name:'Tünel', is_tunnel:false}},
    {type: 2, properties: {kind:'path', surface:'gravel'}},
    {type: 2, properties: {kind:'rail'}},
    {type: 2, properties: {kind:'ferry'}},
    {type: 2, properties: {kind:'minor_road'}},
  ]);
  const data = fromVectorTileJs({layers:baseLayers({roads})});
  const layer = new VectorTile(new Pbf(data)).layers.roads;
  assert.equal(layer.length, 6);
  assert.deepEqual({...layer.feature(0).properties}, {kind:'major_road',name:'Köprü',is_tunnel:true});
  assert.deepEqual({...layer.feature(1).properties}, {kind:'highway',name:'Tünel'});
  assert.deepEqual({...layer.feature(2).properties}, {kind:'path'});
  for (const [i,index] of [0,2,3,4,5,6].entries()) {
    const f = layer.feature(i);
    assert.equal(f.id, 100+index);
    assert.deepEqual(f.loadGeometry().map(r=>r.map(({x,y})=>({x,y}))), roads.feature(index).loadGeometry());
  }
});

test('Retain named neighbourhoods, label priority, shoreline and styled land, skipping unused layers', () => {
  const layers = baseLayers({
    places:inputLayer('places',[
      {type:1,properties:{kind:'locality', name:'İstanbul', min_zoom:0, population:123}},
      {type:1,properties:{kind:'neighbourhood', name:'Ortakoy', 'name:tr':'Ortaköy'}},
      {type:1,properties:{kind:'locality'}},
      {type:1,properties:{kind:'country', name:'Türkiye'}},
    ]),
    water:inputLayer('water',[1,2,3].map(type=>({type,properties:{name:'Su'}}))),
    landuse:inputLayer('landuse',['wood','pier','hospital','parking'].map(kind=>({type:3,properties:{kind}}))),
    pois:inputLayer('pois',[{type:1,properties:{kind:'shop'}}]),
    roads:inputLayer('roads',[]),
  });
  assert.deepEqual(Object.keys(layers),['places','water','landuse']);
  assert.equal(layers.places.length,2);
  assert.deepEqual(layers.places.feature(0).properties,{kind:'locality',name:'İstanbul',min_zoom:0});
  assert.deepEqual(layers.places.feature(1).properties,{kind:'neighbourhood',name:'Ortaköy'});
  assert.equal(layers.landuse.length,3);
  assert.equal(layers.water.length,2);
  assert.deepEqual(layers.water.feature(0).properties,{});
  const out = new VectorTile(new Pbf(fromVectorTileJs({layers}))).layers;
  assert.equal(out.water.feature(0).type,2);
  assert.equal(out.water.feature(1).type,3);
  assert.equal(out.places.feature(1).properties.name,'Ortaköy');
});
