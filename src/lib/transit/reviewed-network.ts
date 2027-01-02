import { createHash } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { mobilityArea, type Mobility } from './mobility.ts';
import type { Coordinate } from './contracts.ts';
import type { WalkDecisions } from './walk-report.ts';
import type { AccessSnapshot } from './walk-access.ts';
import { gateAtStart, gateAtEnd, pedestrianNetwork, type HillSearch, type MobilityPath, type StreetData } from './mobility-network.ts';
import { reviewVersion, samePosition, verifiedWalk } from './mobility-reviews.ts';
import { profileWalk, slopeBands, type WalkElevation } from './walk-elevation.ts';

export function graphName(hash: string) {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw Error('Invalid pedestrian graph hash');
  return 'network-' + hash + '.bin';
}

export function graphDigest(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex');
}

type Graph = StreetData & { reviewMasks: number[] | Uint8Array };
type Sample = Parameters<typeof pedestrianNetwork>[2];
type Paths = (origin: Coordinate, destination: Coordinate, profile: Mobility, alternatives?: boolean,
  preview?: boolean, decisions?: WalkDecisions) => MobilityPath[];

// The two routers share coordinates. The first excludes every unproven edge,
// even for snapping. The second can only supply turn-free previews.
export function reviewedNetwork(graph: Graph, access: AccessSnapshot, sample: Sample): Paths {
  const { xy, edges, names, reviewMasks } = graph;
  const strictEdges = new Int32Array(edges.length);
  let length = 0;
  for (let i = 0; i < edges.length; i += 5) {
    if (edges[i + 3] & 256) continue;
    const mask = reviewMasks[i / 5];
    if (!(mask >= 0 && mask <= 3) && mask !== 7 && mask !== 11) throw Error('Missing pedestrian evidence');
    // The low profile bits stay blocked in the preview network. The strict
    // router represents the gate as a terminal, with no through connection.
    const flags = edges[i + 3] | (mask === 7 ? gateAtStart : mask === 11 ? gateAtEnd : mask);
    if ((flags & 3) === 3) continue;
    strictEdges[length++] = edges[i];
    strictEdges[length++] = edges[i + 1];
    strictEdges[length++] = edges[i + 2];
    strictEdges[length++] = flags;
    strictEdges[length++] = edges[i + 4];
  }
  const confirmed = pedestrianNetwork({ xy, edges: strictEdges.subarray(0, length), names }, access, sample);
  const ordinary = pedestrianNetwork(graph, access, sample);
  return (from, to, profile, alternatives, preview, decisions) => {
    if (!preview) return confirmed(from, to, profile, alternatives, false, false, undefined, decisions)
      .filter(path => verifiedWalk(path, from, to, profile))
      .map(path => ({ ...path, mobility: { ...path.mobility, verified: true as const } }));
    const find = (more: boolean, links = false, preferEvidence = false, hill?: HillSearch) =>
      ordinary(from, to, profile, more, links, preferEvidence, hill, decisions);
    const mapped = find(true);
    const conditional = !mapped.length;
    const candidates = conditional ? find(true, true) : mapped;
    if (!candidates.length) return [];
    // Try both a distinct route and one penalising uncertain links. Neither
    // search can add directions, change endpoints or cross a barred edge.
    const improved = find(false, conditional, true);
    const choices = selectPreviews([...candidates, ...improved]);
    const original = choices[0];
    if (original?.mobility.steepMeters) {
      const detour = findSlopeDetour(original, sample, (hill, links) =>
        find(false, links, false, hill)[0]);
      if (detour) return alternatives ? [detour, original] : [detour];
    }
    return choices.slice(0, alternatives ? 2 : 1);
  };
}

function asPreview(p: MobilityPath): MobilityPath {
  return { ...p, mobility: { ...p.mobility, verified: undefined, turns: [] } };
}

const missing = (p: MobilityPath) => p.mobility.sidewalkGaps?.reduce((m, g) => m + g.meters, 0) ?? 0;
// Compare evidence first. Between equally uncertain previews, keep a small
// preference for confirmed points, even when the second search is shorter.
const previewCost = (p: MobilityPath) =>
  p.meters - (p.mobility.approvedPoints?.length ? Math.min(8, p.meters * 0.2) : 0);

export function selectPreviews(paths: MobilityPath[]) {
  const base = paths[0];
  if (!base) return [];
  const limit = Math.min(base.meters * 1.4, base.meters + 300);
  const candidates = paths.filter(p => p.meters <= limit && (missing(p) || p.mobility.steepMeters > 0))
    .sort((a, b) => a.mobility.steepMeters - b.mobility.steepMeters || missing(a) - missing(b) ||
      previewCost(a) - previewCost(b) || a.meters - b.meters);
  const best = candidates[0];
  if (!best) return [];
  // Only offer a second option with a meaningful trade-off, never a duplicate
  // or a route with a known obstacle when a flatter preview exists.
  const other = candidates.find(p => p.mobility.steepMeters === best.mobility.steepMeters &&
    p.meters + 10 < best.meters && missing(p) > missing(best));
  return (other ? [best, other] : [best]).map(asPreview);
}

const peak = (e: WalkElevation) => Math.max(...e.intervals.map(i => Math.abs(i.grade)));

// A different route length shifts the ~20 m profile sampling grid. A lower
// count alone is not evidence that a different street bypassed the hill.
function bypassedMeters(original: MobilityPath, elevation: WalkElevation, other: MobilityPath) {
  const used = new Set<string>();
  const key = (a: number[], b: number[]) => a + '/' + b;
  const line = other.coordinates;
  for (let i = 1; i < line.length; i++) {
    used.add(key(line[i - 1], line[i]));
    used.add(key(line[i], line[i - 1]));
  }
  const { intervals, distances } = elevation;
  let skipped = 0, j = 0;
  for (let i = 1; i < distances.length; i++) {
    const a = distances[i - 1], b = distances[i];
    if (used.has(key(original.coordinates[i - 1], original.coordinates[i]))) continue;
    while (j < intervals.length && intervals[j].end <= a) j++;
    for (let k = j; k < intervals.length && intervals[k].start < b; k++) {
      const { start, end, grade } = intervals[k];
      if (Math.abs(grade) >= slopeBands[3].min) skipped += Math.min(end, b) - Math.max(start, a);
    }
  }
  return skipped;
}

export function findSlopeDetour(
  original: MobilityPath,
  sample: Sample,
  search: (hill: HillSearch, links: boolean) => MobilityPath | undefined,
) {
  const line = original.coordinates;
  const elevation = profileWalk(line, sample);
  if (!elevation || !original.mobility.steepMeters || original.mobility.endsBeforeGate) return;
  const originalPeak = peak(elevation);
  // Allow a longer detour only when the usual alternatives still have
  // steep sections. Keep the total walking limit and the original pins.
  const extra = Math.min(1600, Math.max(800, original.meters * 1.25));
  const maxMeters = Math.min(12000, original.meters + extra);
  const minBypass = 10; // Half a profile interval. Ignore rounding changes.
  const options: MobilityPath[] = [];
  for (const links of [false, true]) {
    for (const cost of ['peak', 'sustained', 'severe'] as const) {
      const p = search({ cost, maxMeters }, links);
      // A walk without any warnings must go through the verified network.
      // Never strip its instructions and pass it off as a preview.
      if (!p || (!p.mobility.steepMeters && !missing(p)) || p.meters > maxMeters || p.mobility.endsBeforeGate ||
          p.mobility.profile !== original.mobility.profile ||
          p.mobility.steepMeters + minBypass > original.mobility.steepMeters ||
          !samePosition(line[0], p.coordinates[0]) || !samePosition(line.at(-1)!, p.coordinates.at(-1)!)) continue;
      const profile = profileWalk(p.coordinates, sample);
      if (!profile || peak(profile) > originalPeak || bypassedMeters(original, elevation, p) < minBypass) continue;
      options.push(p);
    }
    // Do not introduce a conditional street if an ordinary route suffices.
    if (options.some(p => p.mobility.steepMeters === 0)) break;
  }
  const [best] = options.sort((a, b) => a.mobility.steepMeters - b.mobility.steepMeters ||
    missing(a) - missing(b) || a.meters - b.meters);
  return best && asPreview(best);
}

// Private local format. No user coordinates or paths are written to disk.
// All fixed-width sections precede the metadata, with byte-sized evidence
// masks for the ordinary edges only (conditional edges follow those).
export function packReviewedGraph(graph: Graph, access: AccessSnapshot & { date: string }) {
  const header = Buffer.alloc(16);
  header.write('HUR1');
  header.writeUInt32LE(graph.xy.length, 4);
  header.writeUInt32LE(graph.edges.length, 8);
  header.writeUInt32LE(graph.reviewMasks.length, 12);
  return gzipSync(Buffer.concat([header, Buffer.from(Int32Array.from(graph.xy).buffer),
    Buffer.from(Int32Array.from(graph.edges).buffer), Buffer.from(graph.reviewMasks),
    Buffer.from(JSON.stringify({ version: reviewVersion, names: graph.names, access }))]), { level: 3 });
}

export function openReviewedGraph(file: Buffer, date: string, sample: Sample): Paths {
  const raw = gunzipSync(file, { maxOutputLength: 256 * 1024 * 1024 });
  const n = raw.readUInt32LE(4), m = raw.readUInt32LE(8), k = raw.readUInt32LE(12);
  const start = 16 + (n + m) * 4;
  if (raw.toString('ascii', 0, 4) !== 'HUR1' || !n || !m || n % 2 || m % 5 || k > m / 5 || start + k >= raw.length)
    throw Error('Invalid local pedestrian file');
  const { names, version, access } = JSON.parse(raw.toString('utf8', start + k));
  if (!Array.isArray(names) || version !== reviewVersion || date !== access.date ||
      JSON.stringify(access.bbox) !== JSON.stringify(mobilityArea)) throw Error('Inconsistent local pedestrian data');
  const xy = new Int32Array(raw.buffer, raw.byteOffset + 16, n);
  const edges = new Int32Array(raw.buffer, raw.byteOffset + 16 + n * 4, m);
  return reviewedNetwork({ xy, edges, names, reviewMasks: raw.subarray(start, start + k) }, access, sample);
}
