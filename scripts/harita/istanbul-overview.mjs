// Bake the six wide-angle tiles from the same local Protomaps archive as
// the street map. Labels, service geometry and interactive pins stay live.
import { mkdir, open, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PMTiles } from 'pmtiles';
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import sharp from 'sharp';

const directory = process.argv[2] || process.env.HU_ISTANBUL_MAP_DIR || '.tmp/istanbul-test/mobile-opt';
const output = 'public/map-assets/istanbul-v1';
const file = await open(join(directory, 'istanbul-base.pmtiles'));
const archive = new PMTiles({
  getKey: () => 'istanbul-base',
  async getBytes(offset, size) {
    const data = new ArrayBuffer(size);
    const result = await file.read(new Uint8Array(data), 0, size, offset);
    if (result.bytesRead !== size) throw Error('Incomplete overview tile');
    return {data};
  },
});

function shapes(layer, kind, polygon) {
  if (layer === 'water') return polygon ? 'water' : 'river';
  if (layer === 'roads' && ['major_road', 'highway', 'ferry', 'rail'].includes(kind)) return kind;
  if (layer !== 'landuse') return;
  if (['forest','wood','nature_reserve'].includes(kind)) return 'wood';
  if (['park','garden','grass','grassland','scrub','pitch','meadow','cemetery','recreation_ground'].includes(kind)) return 'green';
  if (kind === 'industrial') return 'industrial';
}

const inks = {
  industrial: 'fill="#dedad6"', green: 'fill="#c8e5a6"', wood: 'fill="#abd699"',
  water: 'fill="#57cdca"', river: 'stroke="#57cdca" stroke-width="1"',
  ferry: 'stroke="#259fa8" stroke-dasharray="4 4" stroke-opacity=".62"',
  rail: 'stroke="#a3898c" stroke-width=".8" stroke-dasharray="3 3"',
  major_road: 'stroke="#fffefa" stroke-width="1.1"',
  highway: 'stroke="#ffda95" stroke-width="1.6"',
};
const previews = [];
const previewOnly = process.argv.includes('--preview-only');
async function render(x, y) {
  const tile = await archive.getZxy(8, x, y);
  if (!tile) throw Error('Missing tile ' + x + '/' + y);
  const layers = new VectorTile(new Pbf(new Uint8Array(tile.data))).layers;
  const paths = {};
  for (const [key, layer] of Object.entries(layers)) {
    for (let i = 0; i < layer.length; i++) {
      const feature = layer.feature(i);
      const name = shapes(key, feature.properties.kind, feature.type === 3);
      if (!name) continue;
      const scale = 768 / layer.extent;
      const commands = feature.loadGeometry().map(ring =>
        'M' + ring.map(p => (p.x * scale).toFixed(1) + ',' + (p.y * scale).toFixed(1)).join(' ') +
        (feature.type === 3 ? 'Z' : '')).join('');
      (paths[name] ??= []).push('<path d="' + commands + '"/>');
    }
  }
  const body = Object.entries(inks).map(([name, attrs]) =>
    '<g ' + attrs + '>' + (paths[name] ?? []).join('') + '</g>').join('');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="768" height="768" fill="none" fill-rule="evenodd">' +
    '<rect width="768" height="768" fill="#f8ead7"/>' + body + '</svg>';
  // Small, georeferenced fallback baked from the same source. No network
  // roundtrip is needed to show the first line over the city.
  previews.push({ left: (x - 147) * 128, top: (y - 95) * 128,
    input: await sharp(Buffer.from(svg)).resize(128,128).png().toBuffer() });
  if (!previewOnly) await sharp(Buffer.from(svg)).resize(512,512).webp({quality:90}).toFile(join(output,x+'-'+y+'.webp'));
}
try {
  await mkdir(output, {recursive:true});
  for (let x = 147; x <= 149; x++) for (let y = 95; y <= 96; y++) await render(x, y);
  const preview = await sharp({create: {width: 384, height: 256, channels: 3, background: '#f8ead7'}})
    .composite(previews).webp({quality: 65}).toBuffer();
  await writeFile('src/app/harita/ortakoy/line-overview.json', JSON.stringify(preview.toString('base64')) + '\n');
} finally {
  await file.close();
}
