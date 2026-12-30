import { buildMapLayers } from './map-layers.mjs';
// Offline generator for illustrative trees. Input: the two existing local
// Istanbul archives and the project's Topografya/OSM district boundaries.
import { openSync, readFileSync, readSync, writeFileSync, closeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { PMTiles } from 'pmtiles';
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';

import { buildStopBoards } from './iett-boards.mjs';
import { cityPoints } from './city-points.mjs';
import { packGroves } from './tree-archive.mjs';
import { side, sample } from '../../src/app/harita/ortakoy/tree-grid.ts';

const [folder, output, iettFolder, layerFolder] = process.argv.slice(2);
if (!folder || !output || !iettFolder || !layerFolder)
  throw Error('Expected archive directory, output JSON path , local IETT mirror and map layer folder');
const boundaries = 'wordpress/mu-plugins/hizliulasim-parking';
const raw = readFileSync(join(boundaries, 'districts.bin'));
const regions = JSON.parse(readFileSync(join(boundaries, 'index.json'), 'utf8'))
  .filter(([, , , , city]) => city === 'İstanbul')
  .map(([w, s, e, n, , district, offset, size]) => ({
    district: district.replace('Kâğıthane', 'Kağıthane'),
    bounds: [w, s, e, n],
    rings: JSON.parse(gunzipSync(raw.subarray(offset, offset + size))),
  }));
if (new Set(regions.map((r) => r.district)).size !== 39) throw Error('Missing district');
const handles = [];
function open(name) {
  const fd = openSync(join(folder, 'istanbul-' + name + '.pmtiles'), 'r');
  handles.push(fd);
  return new PMTiles({
    getKey: () => name,
    async getBytes(start, length) {
      const buf = new Uint8Array(length);
      if (readSync(fd, buf, 0, length, start) !== length) throw Error('Incomplete archive');
      return { data: buf.buffer };
    },
  });
}
const base = open('base'),
  blocks = open('buildings');
const size = 32768;
const mx = (lng) => (lng / 360 + 0.5) * size;
const my = (lat) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * size) / 2;
const lng = (x) => (x / size - 0.5) * 360;
const lat = (y) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / size))) * 180) / Math.PI;
const units = 1024; // ~90 cm at 41° north
const groups = {};
const green = new Set([
  'park',
  'garden',
  'wood',
  'forest',
  'grassland',
  'grass',
  'recreation_ground',
  'meadow',
  'nature_reserve',
  'scrub',
]);
const roadWidth = { highway: 19, major_road: 13, minor_road: 9, rail: 7, path: 5 };
function shape(paths, margin, polygon, kind) {
  let l = Infinity,
    r = -Infinity,
    t = Infinity,
    b = -Infinity;
  for (const path of paths)
    for (const [x, y] of path) {
      l = Math.min(l, x);
      r = Math.max(r, x);
      t = Math.min(t, y);
      b = Math.max(b, y);
    }
  return { paths, l: l - margin, r: r + margin, t: t - margin, b: b + margin, margin, polygon, kind };
}
function touches(o, x, y) {
  if (x < o.l || x > o.r || y < o.t || y > o.b) return false;
  let inside = false;
  for (const path of o.paths) {
    for (let i = o.polygon ? 0 : 1, j = o.polygon ? path.length - 1 : 0; i < path.length; j = i++) {
      const [a, b] = path[j],
        [c, d] = path[i];
      if (o.polygon && b > y !== d > y && x < a + ((c - a) * (y - b)) / (d - b)) inside = !inside;
      if (!o.margin) continue;
      const dx = c - a,
        dy = d - b;
      const u = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1)));
      if ((x - a - u * dx) ** 2 + (y - b - u * dy) ** 2 < o.margin ** 2) return true;
    }
  }
  return inside;
}
// Index polygons by latitude strip. Using all 39 district polygons for every
// sample would turn each small park into a city-wide point-in-polygon scan.
function boundary(rings) {
  const strips = new Map();
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [a, b] = ring[j],
        [c, d] = ring[i];
      if (b === d) continue;
      const edge = [a, b, c, d];
      for (let k = Math.floor(Math.min(b, d) * 1000); k <= Math.floor(Math.max(b, d) * 1000); k++) {
        if (!strips.has(k)) strips.set(k, []);
        strips.get(k).push(edge);
      }
    }
  }
  return (x, y) => {
    const edges = strips.get(Math.floor(y * 1000));
    if (!edges) return false;
    let inside = false;
    for (const [a, b, c, d] of edges)
      if (b > y !== d > y && x < a + ((c - a) * (y - b)) / (d - b)) inside = !inside;
    return inside;
  };
}

function grid(list) {
  const bins = Array.from({ length: 256 }, () => []);
  for (const entry of list)
    for (let u = Math.max(0, Math.floor(entry.l / 64)); u <= Math.min(15, Math.floor(entry.r / 64)); u++)
      for (let v = Math.max(0, Math.floor(entry.t / 64)); v <= Math.min(15, Math.floor(entry.b / 64)); v++)
        bins[u * 16 + v].push(entry);
  return bins;
}
const outline = regions.map((r) => boundary(r.rings));
const tiles = new Map();
for (const [
  index,
  {
    bounds: [w, s, e, n],
  },
] of regions.entries()) {
  for (let x = Math.floor(mx(w)); x <= mx(e); x++)
    for (let y = Math.floor(my(n)); y <= my(s); y++) {
      const key = x * size + y;
      if (!tiles.has(key)) tiles.set(key, []);
      tiles.get(key).push(index);
    }
}
const counts = regions.map(() => 0);
let progress = 0;
for (const [id, candidates] of tiles) {
  if (++progress % 1000 === 0) console.log(progress, '/', tiles.size, Math.round(process.uptime()), 's');
  const x = Math.floor(id / size),
    y = id % size;
  const plots = [],
    excluded = [];
  async function collect(archive, z, dx, dy) {
    const scale = z === 16 ? 2 : 1;
    const tile = await archive.getZxy(z, x * scale + dx, y * scale + dy);
    if (!tile) return;
    const { layers } = new VectorTile(new Pbf(new Uint8Array(tile.data)));
    for (const [name, layer] of Object.entries(layers)) {
      if (!['landuse', 'buildings', 'roads', 'water'].includes(name)) continue;
      for (let i = 0; i < layer.length; i++) {
        const f = layer.feature(i),
          { kind, is_tunnel: underground } = f.properties;
        if (name === 'roads' && (underground || kind === 'ferry')) continue;
        if (name === 'landuse' && !green.has(kind) && kind !== 'pedestrian') continue;
        const paths = f
          .loadGeometry()
          .map((r) =>
            r.map((p) => [
              ((dx + p.x / layer.extent) * units) / scale,
              ((dy + p.y / layer.extent) * units) / scale,
            ]),
          );
        if (name === 'landuse') {
          if (f.type === 3) plots.push(shape(paths, 0, true, kind));
        } else {
          const gap = name === 'roads' ? (roadWidth[kind] ?? 6) : name === 'water' ? 5 : 4;
          excluded.push(shape(paths, gap, f.type === 3));
          if (kind === 'major_road' || kind === 'minor_road')
            plots.push(shape(paths, gap + 6, false, 'verge'));
        }
      }
    }
  }
  await collect(base, 15, 0, 0);
  if (!plots.length) continue;
  for (let i = 0; i < 4; i++) await collect(blocks, 16, i % 2, i >> 1);
  const areas = grid(plots);
  const avoid = grid(excluded);
  const bytes = Buffer.alloc(Math.ceil((side * side) / 8));
  for (let i = 0; i < side * side; i++) {
    const { x: a, y: b, hash } = sample(id, i);
    const bin = (a >> 6) * 16 + (b >> 6);
    const land = areas[bin].find(
      (o) =>
        touches(o, a, b) &&
        (o.kind !== 'verge' || hash % 3 === 0) &&
        (o.kind !== 'pedestrian' || hash % 2 === 0),
    );
    if (
      !land ||
      (['forest', 'wood'].includes(land.kind) && hash % 3) ||
      avoid[bin].some((o) => touches(o, a, b))
    )
      continue;
    const lon = lng(x + a / units);
    const latitude = lat(y + b / units);
    const owner = candidates.find((n) => outline[n](lon, latitude));
    if (owner === undefined) continue;
    counts[owner]++;
    bytes[i >> 3] |= 1 << (i & 7);
  }
  if (bytes.some(Boolean)) groups[id] = bytes.toString('base64');
}
handles.forEach((fd) => closeSync(fd));
const totals = {};
regions.forEach(({ district }, i) => {
  totals[district] = (totals[district] ?? 0) + counts[i];
});
console.log(
  JSON.stringify(totals),
  counts.reduce((a, b) => a + b, 0),
  Object.keys(groups).length,
);
const { points, version } = buildStopBoards(
  buildMapLayers(await cityPoints(join(folder, '..', 'istanbul.pmtiles'), regions), layerFolder, regions),
  iettFolder,
  folder,
);
const { index, bytes } = packGroves(groups, points);
writeFileSync(join(folder, 'istanbul-details.bin'), bytes);
// The compact line renderer needs the page index, never the district polygons.
writeFileSync(join(dirname(output), 'district-borders.json'), JSON.stringify(regions) + '\n');
writeFileSync(output, JSON.stringify({ index, iettVersion: version }) + '\n');
