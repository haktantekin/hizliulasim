// node --experimental-strip-types scripts/harita/istanbul-terrain.mjs [cached-png-directory]
// Fixed Istanbul extent only. Mapzen Terrain Tiles (Terrarium) attribution:
// https://github.com/tilezen/joerd/blob/master/docs/attribution.md
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import sharp from 'sharp';
import { terrainGrid, terrainPath, terrainBytes } from '../../src/lib/transit/walk-terrain.ts';

const { left, top, side, columns, rows } = terrainGrid;
const width = side * columns, height = side * rows;
const grid = Buffer.alloc(width * height * 2);
const cache = process.argv[2];
if (cache) await mkdir(cache, { recursive: true });
async function png(x, y) {
  const path = cache && cache + '/' + x + '-' + y + '.png';
  if (path) {
    try { return await readFile(path); } catch (err) { if (err.code !== 'ENOENT') throw err; }
  }
  const key = [12, x, y].join('/');
  const res = await fetch('https://elevation-tiles-prod.s3.amazonaws.com/terrarium/' + key + '.png',
    { signal: AbortSignal.timeout(30000), redirect: 'error' });
  if (!res.ok) throw Error('Missing tile ' + key);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (path) await writeFile(path, bytes);
  return bytes;
}
async function readTile(x, y) {
  const { data, info } = await sharp(await png(left + x, top + y)).removeAlpha().raw()
    .toBuffer({ resolveWithObject: true });
  if (info.width !== 256 || info.height !== 256 || info.channels !== 3) throw Error('Invalid tile');
  for (let i = 0; i < 256 * 256; i++) {
    const meters = data[i*3] * 256 + data[i*3+1] - 32768 + data[i*3+2] / 256;
    // Some Black Sea cells are voids. Never project their sentinel onto a coastal path.
    const valid = meters >= -200 && meters <= 1500;
    const index = (y * 256 + Math.floor(i / 256)) * width + x * 256 + i % 256;
    grid.writeInt16LE(valid ? Math.round(meters * 4) : -32768, index * 2);
  }
}
for (let i = 0; i < width * height / 65536; i += 4) {
  await Promise.all([0, 1, 2, 3].map(k => readTile((i+k) % (width/256), Math.floor((i+k)/(width/256)))));
}
await mkdir('public/terrain/istanbul-v2', { recursive: true });
let bytes = 0;
for (let key = 0; key < rows * columns; key++) {
  const tile = Buffer.alloc(terrainBytes);
  const leftPx = key % columns * side, topPx = Math.floor(key / columns) * side;
  for (let y = 0; y <= side; y++) {
    const start = (Math.min(height - 1, topPx + y) * width + leftPx) * 2;
    const offset = y * (side + 1) * 2;
    grid.copy(tile, offset, start, start + side * 2);
    grid.copy(tile, offset + side * 2, start + Math.min(side, width - leftPx - 1) * 2,
      start + (Math.min(side, width - leftPx - 1) + 1) * 2);
  }
  const file = gzipSync(tile, { level: 9 });
  await writeFile('public' + terrainPath(key), file);
  bytes += file.length;
}
console.log({ blocks: columns * rows, bytes });
