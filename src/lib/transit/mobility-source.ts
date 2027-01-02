import { dirname, join } from 'node:path';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { gunzip, gunzipSync } from 'node:zlib';
import { promisify } from 'node:util';
import { mobilityArea } from './mobility.ts';
import { pedestrianNetwork, type WalkingRouter } from './mobility-network.ts';
import { freshReview } from './mobility-reviews.ts';
import { activeReview, decisionsFile, onWalkServer, previewScope } from './walk-storage.ts';
import { readDecisions } from './walk-decisions.ts';
import { graphDigest, graphName, openReviewedGraph } from './reviewed-network.ts';
import { terrainPath, terrainSampler, terrainView } from './walk-terrain.ts';
import { inArea, walkWarnings, type AccessSnapshot } from './walk-access.ts';
import { profileWalk } from './walk-elevation.ts';
import type { TransitItinerary } from './contracts.ts';

const unpack = promisify(gunzip);

// Read only terrain crossed by completed paths. A* uses precomputed edge
// grades, so a district change never requires loading the full raster.
export function localTerrain(capacity = 12) {
  const blocks = new Map<number, DataView>();
  return terrainSampler(block => {
    let tile = blocks.get(block);
    if (!tile) {
      tile = terrainView(gunzipSync(readFileSync(process.cwd() + '/public' + terrainPath(block))));
      if (blocks.size >= capacity) blocks.delete(blocks.keys().next().value!);
      blocks.set(block, tile);
    }
    return tile;
  });
}

let accessData: Promise<AccessSnapshot & { date: string }> | undefined;
function readWalkAccess() {
  return (accessData ??= readFile(process.cwd() + '/public/terrain/istanbul-access-v2.json', 'utf8')
    .then(text => JSON.parse(text)).catch(error => {
      accessData = undefined;
      throw error;
    }));
}

// Examine all provider alternatives before the shortlist is cut. A blank
// result never authorizes guidance, even if no mapped obstacle intersects it.
export async function assessTransitPreviews(options: TransitItinerary[]) {
  const data = await readWalkAccess();
  const sample = localTerrain();
  for (const item of options) {
    if (!item.metadata.unverifiedAccess) continue;
    const walks = item.steps.filter(step => step.kind === 'walk' && step.distanceMeters > 0);
    if (!walks.length || walks.some(s => s.geometry.length < 2 || !inArea(s.geometry, data.bbox))) continue;
    const counts = { steps: 0, kerbs: 0, slopes: 0 };
    for (const leg of walks) {
      const profile = profileWalk(leg.geometry, sample);
      for (const warning of walkWarnings(leg.geometry, 0, data, profile)) {
        if (warning.kind === 'steps') counts.steps++;
        if (warning.kind === 'kerb') counts.kerbs++;
        if (warning.kind === 'steep') counts.slopes++;
      }
    }
    item.metadata.previewBarriers = counts;
  }
}

async function load() {
  const [bytes, barriers] = await Promise.all([
    readFile(process.cwd() + '/src/data/transit/istanbul-pedestrian-v3.bin').then(unpack),
    readWalkAccess(),
  ]);
  const n = bytes.readUInt32LE(4), m = bytes.readUInt32LE(8);
  if (bytes.toString('ascii', 0, 4) !== 'HUP3' || !n || !m || n % 2 || m % 5 || 12 + (n + m) * 4 >= bytes.length)
    throw Error('Invalid pedestrian network');
  const xy = new Int32Array(bytes.buffer, bytes.byteOffset + 12, n);
  const edges = new Int32Array(bytes.buffer, bytes.byteOffset + 12 + n * 4, m);
  const { names, date, bbox } = JSON.parse(bytes.toString('utf8', 12 + (n + m) * 4));
  const access = barriers;
  if (!date || date !== access.date || !Array.isArray(names) ||
      [bbox, access.bbox].some(box => JSON.stringify(box) !== JSON.stringify(mobilityArea)))
    throw Error('Inconsistent walking snapshots');
  return pedestrianNetwork({ xy, edges, names }, access, localTerrain());
}

// Only immutable map data is shared. Origins and results stay request-local.
let pending: ReturnType<typeof load> | undefined;
export function loadPedestrianNetwork() {
  return (pending ??= load().catch((error) => {
    pending = undefined;
    throw error;
  }));
}

// Pin one immutable city snapshot for all legs of this request. Check the
// publication pointer on each new request, even when the graph is cached.
let cached: { key: string; paths: Promise<ReturnType<typeof openReviewedGraph>> } | undefined;
export async function walkingNetwork(request?: Request): Promise<WalkingRouter> {
  if (!onWalkServer && process.env.NODE_ENV !== 'development') return loadPedestrianNetwork();
  try {
    const file = activeReview;
    const report = JSON.parse(await readFile(file, 'utf8'));
    if (report.failed || !freshReview(report, Date.now())) throw Error('No current pedestrian evidence');
    const path = join(dirname(file), graphName(report.graphHash));
    const key = path + ':' + report.osmDate;
    if (cached?.key !== key) {
      const paths = readFile(path).then(bytes => {
        if (graphDigest(bytes) !== report.graphHash) throw Error('Corrupt pedestrian graph');
        return openReviewedGraph(bytes, report.osmDate, localTerrain());
      });
      cached = { key, paths };
    }
    const paths = await cached.paths;
    // Apply the same CMS decisions to all legs. Moderation does not require
    // rebuilding the city graph or invalidating other in-flight searches.
    const decisions = await readDecisions(decisionsFile, previewScope(request));
    return (from, to, profile, alternatives, preview) => paths(from, to, profile, alternatives, preview, decisions);
  } catch {
    cached = undefined;
    // Missing, stale or interrupted refresh cannot authorize navigation.
    return () => [];
  }
}
