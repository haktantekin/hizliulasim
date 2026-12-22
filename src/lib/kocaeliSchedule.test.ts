import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kocaeliSchedule } from './kocaeliSchedule.ts';
import { regions } from './regional.ts';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

const header='<option selected="selected" value="10">10</option> GÜNCELLEME: 22.12.2026';
const times='<table><tr><td>Hafta İçi</td><td>Cumartesi</td></tr><tr><td>1</td><td>05:45</td><td></td><td>08:30</td></tr></table>';
const ids='<table><tr><td>Durak No</td></tr><tr><td>1</td><td>1234</td><td>İlk</td></tr><tr><td>2</td><td>2345</td><td>Son</td></tr></table>';

test('municipal schedule preserves empty columns and validates the route and direction count',()=>{
 const html=header+times+ids;
 assert.deepEqual(kocaeliSchedule(html,'10')?.rows[0],{stops:['1234','2345'],week:[['05:45'],[],['08:30']]});
 assert.equal(kocaeliSchedule(html,'11'),undefined);
 assert.equal(kocaeliSchedule(html+times,'10'),undefined);
});
test('municipal fallback resolves every Kocaeli stop and preserves separate ferry routes',()=>{
 const source=JSON.parse(gunzipSync(readFileSync(new URL('../data/regional/kocaeli.json.gz',import.meta.url))).toString());
 const slugs=new Set();
 for(const line of source.lines){
  assert(!slugs.has(line.slug)); slugs.add(line.slug);
  assert.match(line.slug,/^[a-z0-9-]+$/);
  for(const d of line.directions){
   assert.equal(d.week.length,3);
   for(const id of d.ids)assert.ok(source.stops[id]);
  }
 }
 assert.ok(slugs.size>=350);
 assert.equal(new Set(regions.map(r=>r.slug)).size,regions.length);
});
