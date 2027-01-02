// Run from the project root after rebuilding the pedestrian graph:
// node --experimental-strip-types scripts/harita/istanbul-walk-audit.mjs pedestrian-net.json walks.json gaps.geojson
// walks.json: [[label, [fromLat, fromLon], [toLat, toLon]], ...]
// This offline review never infers sidewalk continuity from a road name,
// a crossing node, a municipal point, or a nearby parallel path.
import { readFile, writeFile } from 'node:fs/promises';
import { loadPedestrianNetwork } from '../../src/lib/transit/mobility-source.ts';
import { mobilityPlanner } from '../../src/lib/transit/mobility-route.ts';

const [streets, walks, output] = process.argv.slice(2);
if (!streets || !walks || !output?.endsWith('.geojson'))
  throw Error('Expected pedestrian-net.json, walks.json, and a new .geojson output path');

const source = JSON.parse(await readFile(streets, 'utf8'));
const { date, license } = JSON.parse(await readFile('public/terrain/istanbul-access-v2.json', 'utf8'));
if (!date || source.osm3s?.timestamp_osm_base !== date) throw Error('OSM snapshot dates do not match');
const paths = await loadPedestrianNetwork();
const cases = JSON.parse(await readFile(walks, 'utf8'));
const features = new Map();
const results = [];
const point = ([lat, lon]) => [lon, lat];
const key = ([lat, lon]) => Math.round(lat * 1e6) + ',' + Math.round(lon * 1e6);
const wanted = new Map();
const valid = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);

for (const [label, origin, destination] of cases) {
  if (!label || !valid(origin) || !valid(destination)) throw Error('Invalid walk');
  for (const preference of ['wheelchair', 'stroller']) {
    const now = new Date();
    const request = { origin, destination, preference, travelMode: 'walking', departureAt: now };
    const [trip] = mobilityPlanner(request, preference, paths).walking(now);
    const leg = trip?.steps[0];
    const gaps = leg?.mobility?.sidewalkGaps ?? [];
    const state = !trip ? 'no_route' : gaps.length ? 'preview' : 'turns_available';
    if (trip && Boolean(leg.mobility.turns.length) !== (state === 'turns_available'))
      throw Error('Inconsistent guidance state for ' + label);
    results.push({ label, origin, destination, preference, state, meters: leg?.distanceMeters,
      gapMeters: gaps.reduce((sum, gap) => sum + gap.meters, 0), turns: leg?.mobility.turns.length });
    // A disconnected pair has no geometry. Never represent it by a straight walking line.
    if (!trip) continue;
    for (const { start, end, street, meters } of gaps) {
      const coordinates = leg.geometry.slice(start, end + 1);
      const id = JSON.stringify([label, street, coordinates]);
      if (!features.has(id)) {
        features.set(id, { type: 'Feature', geometry: { type: 'LineString', coordinates: coordinates.map(point) },
          properties: { label, street, meters, profiles: [], status: 'unverified' } });
        for (const p of coordinates) wanted.set(key(p), []);
      }
      features.get(id).properties.profiles.push(preference);
    }
  }
}

// The packed router rounds positions to microdegrees. Keep coincident OSM
// nodes separate and require a unique match to an actual consecutive edge.
const nodes = new Map(), edges = new Map();
for (const n of source.elements) {
  if (n.type !== 'node') continue;
  const list = wanted.get(key([n.lat, n.lon]));
  if (!list) continue;
  list.push(n.id);
  nodes.set(n.id, n.tags ?? {});
}
for (const way of source.elements) {
  if (way.type !== 'way' || !way.nodes.some(id => nodes.has(id))) continue;
  for (let i = 1; i < way.nodes.length; i++) {
    const a = way.nodes[i - 1], b = way.nodes[i];
    if (!nodes.has(a) || !nodes.has(b)) continue;
    const name = way.tags['name:tr'] || way.tags.name;
    for (const pair of [[a, b], [b, a]]) {
      const id = JSON.stringify([name, ...pair]);
      if (!edges.has(id)) edges.set(id, []);
      edges.get(id).push(way.id);
    }
  }
}
for (const { geometry, properties: p } of features.values()) {
  const refs = geometry.coordinates.map(xy => wanted.get(key(point(xy))));
  const ids = [], ways = new Set();
  for (let i = 1; i < refs.length; i++) {
    const matches = [];
    for (const a of refs[i - 1]) for (const b of refs[i]) {
      const wayIds = edges.get(JSON.stringify([p.street, a, b])) ?? [];
      for (const way of wayIds) matches.push({ a, b, way });
    }
    if (matches.length !== 1 || (ids.length && ids.at(-1) !== matches[0].a))
      throw Error('No unique OSM chain for ' + p.street);
    if (!ids.length) ids.push(matches[0].a);
    ids.push(matches[0].b);
    ways.add(matches[0].way);
  }
  p.ways = [...ways];
  p.nodes = ids;
  p.crossings = ids.filter(id => nodes.get(id).highway === 'crossing')
    .map(id => ({ id, crossing: nodes.get(id).crossing, kerb: nodes.get(id).kerb }));
}
const report = { type: 'FeatureCollection', source: '© OpenStreetMap contributors', license, date,
  results, features: [...features.values()] };
await writeFile(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.table(results.map(({ label, preference, state, meters, gapMeters }) => ({ label, preference, state, meters, gapMeters })));
