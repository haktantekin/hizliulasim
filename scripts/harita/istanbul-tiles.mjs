// Offline prep only. Keep the original z15 roads and labels, but allow the
// phone to fetch buildings in quarter-sized areas at street level.
import { PMTiles, Compression } from 'pmtiles';
import { VectorTile } from '@mapbox/vector-tile';
import { fromVectorTileJs } from '@maplibre/vt-pbf';
import Pbf from 'pbf';
import { DatabaseSync } from 'node:sqlite';
import { openSync, readSync, closeSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync, gunzipSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';

// Only properties read by cityStyle need to travel to a mobile tile worker.
// Retain feature order, geometry and identifiers so placement and colour stay stable.
const visibleLand = new Set([
  'park', 'garden', 'forest', 'wood', 'pitch', 'meadow', 'nature_reserve', 'grassland',
  'grass', 'playground', 'cemetery', 'recreation_ground', 'scrub', 'national_park',
  'golf_course', 'hospital', 'school', 'university', 'industrial', 'pedestrian', 'pier',
]);
const roads = new Set(['rail', 'ferry', 'path', 'minor_road', 'major_road', 'highway']);
export function baseLayers(layers) {
  const result = {};
  for (const [name, layer] of Object.entries(layers)) {
    if (!['landuse', 'water', 'roads', 'places'].includes(name)) continue;
    const rows = [];
    for (let i = 0; i < layer.length; i++) {
      const feature = layer.feature(i);
      const props = feature.properties;
      const { kind } = props;
      if (name === 'landuse' && !visibleLand.has(kind)) continue;
      if (name === 'roads' && !roads.has(kind)) continue;
      if (name === 'places' && (!('name' in props) || !['locality', 'neighbourhood'].includes(kind))) continue;
      if (name === 'water' && feature.type !== 2 && feature.type !== 3) continue;
      const fields = name === 'water' ? {} : { kind };
      if (name === 'places' || name === 'roads') {
        if ('name' in props) fields.name = props['name:tr'] ?? props.name;
        if (name === 'places' && 'min_zoom' in props) fields.min_zoom = props.min_zoom;
        if (name === 'roads' && props.is_tunnel === true) fields.is_tunnel = true;
      }
      feature.properties = fields;
      rows.push(feature);
    }
    if (rows.length) {
      result[name] = {
        name, version: layer.version, extent: layer.extent,
        length: rows.length, feature: (i) => rows[i],
      };
    }
  }
  return result;
}

function database(folder, temp, name, header, meta, min, max, keep) {
  const file = join(temp, name + '.mbtiles'),
    dest = join(folder, name + '.pmtiles');
  if (existsSync(file) || existsSync(dest)) throw Error('Choose an empty output directory: ' + folder);
  const db = new DatabaseSync(file);
  db.exec(
    'CREATE TABLE metadata(name TEXT PRIMARY KEY,value TEXT); CREATE TABLE tiles(zoom_level INTEGER,tile_column INTEGER,tile_row INTEGER,tile_data BLOB, PRIMARY KEY(zoom_level,tile_column,tile_row)); BEGIN',
  );
  const add = db.prepare('INSERT INTO metadata VALUES (?,?)');
  for (const [k, v] of Object.entries({
    name,
    format: 'pbf',
    attribution: meta.attribution,
    minzoom: min,
    maxzoom: max,
    bounds: [header.minLon, header.minLat, header.maxLon, header.maxLat].join(','),
    json: JSON.stringify({
      vector_layers: meta.vector_layers
        .filter((row) => keep(row.id))
        .map((row) => ({
          ...row,
          minzoom: Math.max(min, row.minzoom),
          maxzoom: Math.min(max, row.id === 'buildings' ? max : row.maxzoom),
        })),
    }),
  }))
    add.run(k, String(v));
  const insert = db.prepare('INSERT INTO tiles VALUES (?,?,?,?)');
  return {
    write(z, x, y, layers) {
      if (!Object.keys(layers).length) return;
      const bytes = fromVectorTileJs({ layers });
      insert.run(z, x, 2 ** z - 1 - y, gzipSync(bytes, { level: 6 }));
    },
    dispose() {
      if (db.isOpen) db.close();
    },
    close(bin) {
      db.exec('COMMIT');
      db.close();
      execFileSync(bin, ['convert', file, dest, '--tmpdir=' + temp, '-q'], { stdio: 'inherit' });
      execFileSync(bin, ['verify', dest], { stdio: 'inherit' });
    },
  };
}
export function quadrants(f, e) {
  const geometry = f.loadGeometry();
  let l = Infinity,
    t = Infinity,
    r = -Infinity,
    b = -Infinity;
  for (const ring of geometry)
    for (const { x, y } of ring) {
      l = Math.min(x, l);
      r = Math.max(x, r);
      t = Math.min(y, t);
      b = Math.max(y, b);
    }
  const pieces = [];
  for (let dy = 0; dy < 2; dy++)
    for (let dx = 0; dx < 2; dx++) {
      // Never cut a building polygon at an internal seam. Copy its complete
      // footprint and holes into every intersecting child, preserving its ID.
      if (r * 2 < dx * e || l * 2 > (dx + 1) * e || b * 2 < dy * e || t * 2 > (dy + 1) * e) continue;
      const shifted = geometry.map((ring) =>
        ring.map(({ x, y }) => ({ x: x * 2 - dx * e, y: y * 2 - dy * e })),
      );
      pieces.push({ dx, dy, feature: { ...f, loadGeometry: () => shifted } });
    }
  return pieces;
}

function projectedBuildings(layer) {
  const result = [];
  for (let i = 0; i < layer.length; i++) {
    const f = layer.feature(i);
    if (f.type !== 3 || f.properties.kind !== 'building') continue;
    const properties = { kind: 'building' };
    if (f.properties.height != null) properties.height = f.properties.height;
    result.push({
      type: 3,
      id: f.id,
      extent: layer.extent,
      properties,
      loadGeometry: () => f.loadGeometry(),
    });
  }
  return result;
}
function writeBuildings(db, z, x, y, extent, items) {
  if (items.length)
    db.write(z, x, y, {
      buildings: { version: 2, name: 'buildings', extent, length: items.length, feature: (i) => items[i] },
    });
}

function xy(z, lng, lat) {
  return [
    Math.floor(2 ** (z - 1) * (1 + lng / 180)),
    Math.floor(2 ** (z - 1) * (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI)),
  ];
}

async function build(input, folder, bin) {
  mkdirSync(folder, { recursive: true });
  const temp = mkdtempSync(join(resolve(folder), 'build-'));
  try {
    await convert(input, folder, bin, temp);
  } finally {
    // Only intermediates created inside this run's private staging directory.
    rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
  }
}
async function convert(input, folder, bin, temp) {
  const fd = openSync(input, 'r');
  try {
    const archive = new PMTiles(
      {
        getKey: () => input,
        async getBytes(pos, len) {
          const data = new ArrayBuffer(len);
          if (readSync(fd, new Uint8Array(data), 0, len, pos) !== len) throw Error('Short PMTiles read');
          return { data };
        },
      },
      undefined,
      async (data, c) => {
        if (c === Compression.None) return data;
        if (c !== Compression.Gzip) throw Error('Unsupported compression');
        const out = gunzipSync(new Uint8Array(data));
        return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
      },
    );
    const h = await archive.getHeader(),
      meta = await archive.getMetadata();
    if (h.maxZoom !== 15 || !meta.vector_layers?.some((layer) => layer.id === 'buildings'))
      throw Error('Expected Protomaps v4, z15');
    const keep = (k) => ['landuse', 'water', 'roads', 'places'].includes(k);
    const base = database(folder, temp, 'istanbul-base', h, meta, h.minZoom, 15, keep);
    let blocks;
    try {
      blocks = database(folder, temp, 'istanbul-buildings', h, meta, 14, 16, (k) => k === 'buildings');
      let count = 0;
      for (let z = h.minZoom; z <= 15; z++) {
        const [x0, y0] = xy(z, h.minLon, h.maxLat),
          [x1, y1] = xy(z, h.maxLon, h.minLat);
        for (let x = x0; x <= x1; x++)
          for (let y = y0; y <= y1; y++) {
            const bytes = await archive.getZxy(z, x, y);
            if (!bytes) continue;
            const { layers } = new VectorTile(new Pbf(new Uint8Array(bytes.data)));
            base.write(z, x, y, baseLayers(layers));
            if (z < 14 || !layers.buildings) continue;
            const layer = layers.buildings,
              items = projectedBuildings(layer);
            writeBuildings(blocks, z, x, y, layer.extent, items);
            if (z !== 15) continue;
            count += items.length;
            const children = [[], [], [], []];
            for (const f of items)
              for (const { dx, dy, feature } of quadrants(f, layer.extent))
                children[2 * dy + dx].push(feature);
            children.forEach((features, i) =>
              writeBuildings(blocks, 16, 2 * x + (i % 2), 2 * y + (i >> 1), layer.extent, features),
            );
          }
        console.log({ z, count });
      }
      base.close(bin);
      blocks.close(bin);
    } finally {
      base.dispose();
      blocks?.dispose();
    }
  } finally {
    closeSync(fd);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.length !== 5)
    throw Error('node istanbul-tiles.mjs input.pmtiles output-folder pmtiles-binary');
  await build(process.argv[2], process.argv[3], process.argv[4]);
}
