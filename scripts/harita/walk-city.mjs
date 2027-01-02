import { execFile } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, stat, rmdir, unlink } from 'node:fs/promises';
import { delimiter, dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { reviewVersion } from '../../src/lib/transit/mobility-reviews.ts';
import { activeReview as reviewFile } from '../../src/lib/transit/walk-storage.ts';

export const feed = 'https://download.geofabrik.de/europe/turkey/updates/';
const folder = dirname(reviewFile);
const cityFolder = sequence => join(folder, 'city-v' + reviewVersion + '-' + sequence);
const pbf = join(folder, 'turkey.osm.pbf');
const python = (name, ...args) => promisify(execFile)(process.env.HU_WALK_PYTHON || 'python',
  ['scripts/harita/' + name + '.py', pbf, ...args], {
    windowsHide: true, timeout: 360000, env: { ...process.env,
      PYTHONPATH: [resolve(folder, 'python'), process.env.PYTHONPATH].filter(Boolean).join(delimiter) },
  });

export function sequencePath(n) {
  if (!Number.isSafeInteger(n) || n <= 0 || n > 999999999) throw Error('Invalid OSM sequence');
  const value = String(n).padStart(9, '0');
  return value.slice(0, 3) + '/' + value.slice(3, 6) + '/' + value.slice(6) + '.osc.gz';
}

export async function cityExtract(fetcher) {
  const get = async (url, limit = 60000) => {
    const response = await fetcher(url, { signal: AbortSignal.timeout(limit) });
    if (!response.ok) throw Error('OSM HTTP ' + response.status);
    return response;
  };
  const state = await (await get(feed + 'state.txt')).text();
  const sequence = Number(state.match(/^sequenceNumber=(\d+)\s*$/m)?.[1]);
  const date = state.match(/^timestamp=([^\r\n]+)/m)?.[1].replaceAll('\\', '');
  if (!Number.isSafeInteger(sequence) || !Number.isFinite(Date.parse(date))) throw Error('Invalid OSM state');
  await mkdir(folder, { recursive: true });
  const stage = await mkdtemp(join(folder, 'sync-'));
  try {
    if (!await stat(pbf).catch(() => null)) {
      const initial = join(stage, 'initial.osm.pbf');
      const response = await get('https://download.geofabrik.de/europe/turkey-latest.osm.pbf', 300000);
      await pipeline(response.body, createWriteStream(initial));
      await rename(initial, pbf);
    }
    const current = JSON.parse((await python('walk-city')).stdout);
    if (!Number.isSafeInteger(current.sequence) || current.sequence <= 0 ||
        !Number.isFinite(Date.parse(current.date))) throw Error('Invalid local OSM header');
    if (current.sequence > sequence || Date.parse(current.date) > Date.parse(date)) throw Error('OSM rollback');
    if (current.sequence < sequence) {
      for (let n = current.sequence + 1; n <= sequence; n++) {
        const diff = await get(feed + sequencePath(n));
        await pipeline(diff.body, createWriteStream(join(stage, n + '.osc.gz')));
      }
      await python('walk-city', String(sequence), date, stage);
    }
    const city = cityFolder(sequence);
    if (!await stat(city).catch(() => null)) {
      const next = join(stage, 'extract');
      await python('istanbul-streets', next);
      await rename(next, city);
    }
    const read = async name => JSON.parse(await readFile(join(city, name + '.json'), 'utf8'));
    const [osm, obstacles, crossings] = await Promise.all(['pedestrian-net', 'access-osm', 'crossings'].map(read));
    if (osm.osm3s?.timestamp_osm_base !== date) throw Error('Wrong Istanbul extract version');
    return { osm, obstacles, crossings, sequence };
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}


// Drop only the three files emitted by the previous successful city build.
// Never traverse directories or remove unrelated files in the cache.
export async function retireCity(sequence) {
  if (!Number.isSafeInteger(sequence) || sequence <= 0) return;
  const old = cityFolder(sequence);
  for (const name of ['pedestrian-net.json', 'access-osm.json', 'crossings.json'])
    await unlink(join(old, name)).catch(() => {});
  await rmdir(old).catch(() => {});
}
