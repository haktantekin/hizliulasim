// Regenerate from the existing street graph with node --experimental-strip-types scripts/harita/istanbul-slopes.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { slopeBands } from '../../src/lib/transit/walk-elevation.ts';

// Keep the steepest mapped pedestrian segment per ~30 m cell. The grade is
// the segment maximum, NOT a measurement of a kerb or a direction of travel.
export async function writeSlopes(xy, edges) {
  const cells = new Map();
  for (let i = 0; i < edges.length; i += 5) {
    const grade = edges[i + 4];
    if (grade < slopeBands[3].min * 10 || (edges[i + 3] & 256)) continue;
    const a = edges[i] * 2, b = edges[i + 1] * 2;
    const lat = Math.round((xy[a] + xy[b]) / 2);
    const lng = Math.round((xy[a + 1] + xy[b + 1]) / 2);
    const key = Math.floor(lat / 270) * 100000 + Math.floor(lng / 355);
    const prev = cells.get(key);
    if (!prev || grade > prev.grade) cells.set(key, { lat, lng, grade });
  }
  // A sorted table lets the phone jump straight to the visible latitudes.
  const file = Buffer.alloc(4 + cells.size * 10);
  file.write('HUS1');
  let i = 4;
  for (const { lat, lng, grade } of [...cells.values()].sort((a,b) => a.lat - b.lat || a.lng - b.lng)) {
    file.writeInt32LE(lat, i);
    file.writeInt32LE(lng, i + 4);
    file.writeUInt16LE(grade, i + 8);
    i += 10;
  }
  await writeFile('public/terrain/istanbul-slopes-v1.bin', file);
  console.log({ slopes: cells.size, bytes: file.length });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const b = gunzipSync(await readFile('src/data/transit/istanbul-pedestrian-v3.bin'));
  if (b.toString('ascii', 0, 4) !== 'HUP3') throw Error('Unexpected street graph');
  const n = b.readUInt32LE(4), m = b.readUInt32LE(8);
  await writeSlopes(new Int32Array(b.buffer, b.byteOffset + 12, n), new Int32Array(b.buffer, b.byteOffset + 12 + n * 4, m));
}
