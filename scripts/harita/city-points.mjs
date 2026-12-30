// Offline Istanbul map points, extracted from the same Protomaps source as
// the basemap. Keep transport names even if two opposite stops share one.
import { openSync, readSync, closeSync } from 'node:fs';
import { PMTiles } from 'pmtiles';
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import { treePage, tileCount } from '../../src/app/harita/ortakoy/tree-grid.ts';

const types = new Set([
  'bus_stop',
  'bus_station',
  'station',
  'tram_stop',
  'ferry_terminal',
  'stop',
  'hospital',
  'university',
  'mall',
  'museum',
  'attraction',
  'library',
  'theatre',
  'castle',
  'stadium',
  'park',
  'school',
  'monument',
  'courthouse',
  'townhall',
  'marketplace',
  'cinema',
  'place_of_worship',
  'gallery',
  'beach',
  'arts_centre',
  'theme_park',
  'palace',
  'zoo',
  'aquarium',
  'mosque',
  'community_centre',
  'pharmacy',
  'cafe',
  'restaurant',
]);

export async function cityPoints(archive, regions) {
  const fd = openSync(archive, 'r');
  const source = new PMTiles({
    getKey: () => archive,
    async getBytes(start, length) {
      const bytes = new Uint8Array(length);
      if (readSync(fd, bytes, 0, length, start) !== length) throw Error('Incomplete POI archive');
      return { data: bytes.buffer };
    },
  });
  const tileX = (x) => (x / 360 + 0.5) * tileCount;
  const tileY = (y) => ((1 - Math.asinh(Math.tan((y * Math.PI) / 180)) / Math.PI) * tileCount) / 2;
  const tiles = new Map();
  for (const region of regions) {
    const [w, s, e, n] = region.bounds;
    for (let x = Math.floor(tileX(w)); x <= tileX(e); x++)
      for (let y = Math.floor(tileY(n)); y <= tileY(s); y++) {
        const key = x * tileCount + y;
        if (!tiles.has(key)) tiles.set(key, []);
        tiles.get(key).push(region);
      }
  }
  function inside(x, y) {
    const regions = tiles.get(Math.floor(tileX(x)) * tileCount + Math.floor(tileY(y)));
    return regions?.some(({ rings }) => {
      let hit = false;
      for (const ring of rings)
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const [a, b] = ring[j],
            [c, d] = ring[i];
          if (b > y !== d > y && x < a + ((c - a) * (y - b)) / (d - b)) hit = !hit;
        }
      return hit;
    });
  }
  const pages = {},
    seen = new Set();
  const totals = {};
  function add(x, y, kind, name, href) {
    const key = treePage(Math.floor(tileX(x)), Math.floor(tileY(y)));
    const a = Math.round(x * 100000),
      b = Math.round(y * 100000);
    const id = kind + '|' + a + '|' + b + '|' + name;
    if (seen.has(id)) return;
    seen.add(id);
    totals[kind] = (totals[kind] || 0) + 1;
    const row = [a, b, kind, name];
    if (href) row.push(href);
    (pages[key] ??= []).push(row);
  }
  const visited = new Set();
  try {
    for (const key of tiles.keys()) {
      const x = Math.floor(key / tileCount),
        y = key % tileCount;
      const tile = await source.getZxy(15, x, y);
      if (!tile) continue;
      const l = new VectorTile(new Pbf(new Uint8Array(tile.data))).layers.pois;
      if (!l) continue;
      for (let i = 0; i < l.length; i++) {
        const f = l.feature(i),
          props = f.properties,
          kind = props.kind;
        if (!types.has(kind) || f.type !== 1) continue;
        const name = (props['name:tr'] ?? props.name ?? '').trim();
        if (!name && kind !== 'bus_stop') continue;
        const pt = f.loadGeometry()[0]?.[0];
        if (!pt || pt.x < 0 || pt.y < 0 || pt.x >= l.extent || pt.y >= l.extent) continue;
        const id = kind + ':' + f.id;
        if (f.id && visited.has(id)) continue;
        if (f.id) visited.add(id);
        const lng = ((x + pt.x / l.extent) / tileCount - 0.5) * 360;
        const lat =
          (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + pt.y / l.extent)) / tileCount))) * 180) / Math.PI;
        if (!inside(lng, lat)) continue;
        add(lng, lat, kind, name || 'Otobüs durağı');
      }
    }
  } finally {
    closeSync(fd);
  }
  console.log('Places', JSON.stringify(totals));
  return pages;
}
