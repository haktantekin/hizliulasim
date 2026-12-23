import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import test from 'node:test';
import type { CityMinibus } from '../services/cityMinibuses.ts';
import {minibusProvinces} from '../services/cityMinibuses.ts';

for (const city of minibusProvinces) {
 test(city.name + ' minibus fallback has unique, usable routes',()=>{
 const raw=gunzipSync(readFileSync('src/data/minibus-cities/'+city.slug+'.json.gz'));
 const {city:key,lines}:{city:string;lines:CityMinibus[]}=JSON.parse(raw.toString());
 assert.equal(key,city.slug);
 assert.ok(lines.length);
 assert.equal(new Set(lines.map(l=>l.slug)).size, lines.length);
 for(const l of lines){
 assert.ok(l.name.trim() && l.publisher);
 assert.match(l.slug,/^[a-z0-9-]+$/);
 for(const url of [l.url,...l.maps??[],l.fares,l.schedule].filter(Boolean))assert.equal(new URL(url!).protocol,'https:');
 if (l.listing) {assert.ok(['rize','samsun'].includes(city.slug));continue}
 assert.ok(l.notes?.length || l.routes?.length || l.blocks?.length || l.tables?.length, l.name);
 for(const r of l.routes??[]) {
 assert.ok(r.stops.length||r.paths.some(p=>p.length>=2));
 for(const s of r.stops) assert.ok(s.name&&Number.isFinite(s.lat)&&Number.isFinite(s.lng));
 }
 }
 })
}
