import type { Coordinate, TransitLeg } from './contracts.ts';
import { MinQueue } from './min-queue.ts';
import { haversineDistanceMeters } from './distance.ts';
import type { Mobility, SidewalkGap } from './mobility.ts';
import { obstructed, type WalkDecisions, type WalkPoint } from './walk-report.ts';
import { inArea, walkWarnings, type AccessSnapshot } from './walk-access.ts';
import { profileWalk, slopeBands } from './walk-elevation.ts';

// scripts/harita/istanbul-pedestrian.mjs stores coordinates as integer microdegrees
// and edges as [from, to, name, access flags, max absolute grade in tenths of a %].
export type StreetData = {
  xy: number[] | Int32Array;
  edges: number[] | Int32Array;
  names: string[];
  // Local rechecks only. Profile bits on mapped edges that lack access evidence.
  reviewMasks?: number[] | Uint8Array;
};
type Snap = { edge: number; point: Coordinate; gap: number };
type Link = { node: number; cost: number; priority: number; previous?: Link; edge: number };
type Segment = { a: Coordinate; b: Coordinate; edge: number; length: number };
export type HillSearch = {
  cost: 'peak' | 'sustained' | 'severe';
  maxMeters: number;
};
type Leg = Extract<TransitLeg, { kind: 'walk' }>;
export type MobilityPath = {
  coordinates: Coordinate[];
  meters: number;
  seconds: number;
  mobility: NonNullable<Leg['mobility']>;
};
// The planner only asks for these five fields. Graph search options and the
// CMS snapshot belong to the router, not to individual journey legs.
export type WalkingRouter = (from: Coordinate, to: Coordinate, profile: Mobility,
  alternatives?: boolean, preview?: boolean) => MobilityPath[];
const steep = slopeBands[3].min;
const previewOnly = 256;
// These edges cannot connect two components or be traversed. A walk may
// finish strictly inside one, approaching the gate from its open end.
export const gateAtStart = 512, gateAtEnd = 1024;
const terminal = gateAtStart | gateAtEnd;
const grid = (degrees: number) => Math.floor(degrees * 1000);
const cell = (y: number, x: number) => y * 100000 + x;
const length = (a: Coordinate, b: Coordinate) => Math.hypot((a[0] - b[0]) * 111195, (a[1] - b[1]) * 83920);
function projection(p: Coordinate, a: Coordinate, b: Coordinate) {
  const u = (b[0] - a[0]) * 111195,
    v = (b[1] - a[1]) * 83920;
  const ratio = Math.max(
    0,
    Math.min(1, ((p[0] - a[0]) * 111195 * u + (p[1] - a[1]) * 83920 * v) / (u * u + v * v || 1)),
  );
  const point: Coordinate = [a[0] + ratio * (b[0] - a[0]), a[1] + ratio * (b[1] - a[1])];
  return { point, gap: length(p, point) };
}

function instructions(segments: Segment[], nameOf: (edge: number) => string) {
  const turns: NonNullable<Leg['mobility']>['turns'] = [];
  const bearing = ({ a, b }: Segment) => Math.atan2((b[1] - a[1]) * 83920, (b[0] - a[0]) * 111195);
  segments.forEach((s, i) => {
    const name = nameOf(s.edge);
    const diff = i ? bearing(s) - bearing(segments[i - 1]) : 0;
    const angle = Math.atan2(Math.sin(diff), Math.cos(diff));
    const turn = Math.abs(angle) > 0.83;
    const last = turns.at(-1);
    if (last && !turn && name === nameOf(segments[i - 1].edge)) {
      last.end = i + 1;
      last.meters += s.length;
      return;
    }
    const move = turn ? (angle > 0 ? 'Sağa dönün' : 'Sola dönün') : 'Devam edin';
    turns.push({ start: i, end: i + 1, meters: s.length, instruction: name ? move + ' · ' + name : move });
  });
  for (const t of turns) t.meters = Math.round(t.meters);
  return turns;
}

export function pedestrianNetwork(
  data: StreetData,
  access: AccessSnapshot,
  sample: (p: Coordinate) => number | undefined,
) {
  const { xy, edges, names } = data;
  const head = new Int32Array(xy.length / 2).fill(-1);
  const next = new Int32Array((edges.length / 5) * 2);
  const cells = new Map<number, number[]>();
  const point = (n: number): Coordinate => [xy[2 * n] / 1e6, xy[2 * n + 1] / 1e6];
  for (let edge = 0; edge < edges.length; edge += 5) {
    const a = edges[edge],
      b = edges[edge + 1],
      i = (edge / 5) * 2;
    next[i] = head[a];
    head[a] = i;
    next[i + 1] = head[b];
    head[b] = i + 1;
    // A missing sidewalk is never a candidate for snapping either endpoint.
    if (edges[edge + 3] & previewOnly) continue;
    const [y1, x1] = point(a),
      [y2, x2] = point(b);
    for (let y = grid(Math.min(y1, y2)); y <= grid(Math.max(y1, y2)); y++) {
      for (let x = grid(Math.min(x1, x2)); x <= grid(Math.max(x1, x2)); x++) {
        const key = cell(y, x);
        const list = cells.get(key);
        if (list) list.push(edge);
        else cells.set(key, [edge]);
      }
    }
  }
  // Prefer the closest street in a shared connected component. A short isolated
  // path (e.g. a private courtyard) must not strand the search or bridge a gap.
  const roots = new Int32Array(head.length).map((_, i) => i);
  function root(n: number) {
    while (n !== roots[n]) {
      roots[n] = roots[roots[n]];
      n = roots[n];
    }
    return n;
  }
  for (let e = 0; e < edges.length; e += 5)
    if (!(edges[e + 3] & (previewOnly | terminal))) roots[root(edges[e])] = root(edges[e + 1]);
  function snaps(p: Coordinate, profile: Mobility, destination: boolean, preferEvidence: boolean) {
    const choices = new Map<number, Snap>();
    let nearGate = false;
    for (let y = grid(p[0]) - 1; y <= grid(p[0]) + 1; y++) {
      for (let x = grid(p[1]) - 1; x <= grid(p[1]) + 1; x++) {
        for (const edge of cells.get(cell(y, x)) ?? []) {
          if (edges[edge + 3] & (profile === 'wheelchair' ? 1 : 2)) continue;
          const match = projection(p, point(edges[edge]), point(edges[edge + 1]));
          const endOnly = edges[edge + 3] & terminal;
          if (endOnly) {
            const gate = point(edges[edge + (endOnly === gateAtStart ? 0 : 1)]);
            if (length(p, gate) <= 2) nearGate = true;
            if (!destination || match.gap > 0.5) continue;
            // Test longitudinal clearance on the path, separately from lateral
            // snap error. On/beyond the gate projects to the gate itself.
            // Allow for rounding the stored vertices to microdegrees.
            if (length(match.point, gate) <= Math.hypot(111195, 83920) / 1e6) continue;
          }
          const component = root(edges[edge + (endOnly === gateAtStart ? 1 : 0)]);
          if (match.gap <= 30 && match.gap < (choices.get(component)?.gap ?? Infinity))
            choices.set(component, { edge, ...match });
        }
      }
    }
    // Don't snap past a known barrier or invent a connecting line through a building.
    for (const [id, s] of choices) {
      // On the second preview search a pin can project a few centimetres
      // onto the wrong arm of a junction. Try that same vertex, never a
      // nearby unconnected street. Keep the offset in the approach distance.
      const bit = profile === 'wheelchair' ? 1 : 2;
      if (preferEvidence && data.reviewMasks && !nearGate && (data.reviewMasks[s.edge / 5] & bit)) {
        const a = edges[s.edge], b = edges[s.edge + 1];
        const n = length(s.point, point(a)) <= length(s.point, point(b)) ? a : b;
        const junction = point(n);
        if (length(s.point, junction) <= 0.5 && length(p, junction) <= 1) {
          for (let i = head[n]; i !== -1; i = next[i]) {
            const edge = (i >> 1) * 5;
            if (edges[edge + 3] & (previewOnly | terminal | bit) || data.reviewMasks[edge / 5] & bit) continue;
            s.point = junction;
            s.gap = length(p, junction);
            break;
          }
        }
      }
      // A short last edge must not let the usual 2 m approach tolerance
      // snap a point across the gate to the preceding, unrestricted edge.
      if (nearGate && !(edges[s.edge + 3] & terminal)) choices.delete(id);
      else if (s.gap > 1 && walkWarnings([p, s.point], 0, access).length) choices.delete(id);
    }
    return choices;
  }

  function paths(
    origin: Coordinate,
    destination: Coordinate,
    profile: Mobility,
    alternatives = false,
    preview = false,
    preferEvidence = false,
    hill?: HillSearch,
    reports?: WalkDecisions,
  ): MobilityPath[] {
    if (!inArea([origin, destination], access.bbox)) return [];
    const starts = snaps(origin, profile, false, preferEvidence),
      ends = snaps(destination, profile, true, preferEvidence);
    const closestEnd = preview ? [...ends.values()].sort((a, b) => a.gap - b.gap)[0] : undefined;
    const pairs = Array.from(starts).flatMap(([id, a]) => {
      const b = closestEnd ?? ends.get(id);
      return b ? [{ start: a, end: b, gap: a.gap + b.gap }] : [];
    });
    if (!pairs.length) return [];
    const { start, end } = pairs.sort((a, b) => a.gap - b.gap)[0];
    const chair = profile === 'wheelchair';
    const direct = length(start.point, end.point);
    // A mapped crossing can be several blocks away on a divided avenue.
    // Allow the longer detour without increasing the maximum walking leg.
    const limit = Math.min(12000, hill?.maxMeters ?? Math.max(800, direct * 4.5 + 350));
    if (haversineDistanceMeters(start.point, end.point) > limit) return [];
    const blocked = new Set<number>(),
      avoid = new Set<number>();
    // Test the part actually traversed, including virtual start/end splits.
    // The form rounds coordinates to six decimals (< 0.08 m here). A nearby
    // parallel street, or another arm of a junction, must not inherit a vote.
    function matches(edge: number, from: Coordinate, to: Coordinate) {
      const name = names[edges[edge + 2]] || 'İsimsiz yaya bağlantısı';
      return reports?.get(name.trim().normalize('NFC'))?.filter(p => projection(p.coordinate, from, to).gap <= 0.15);
    }
    const solutions: MobilityPath[] = [];
    const routePoint = (id: number) => (id === -1 ? start.point : id === -2 ? end.point : point(id));
    // Only additional slope searches read the terrain here. Adjacent edges
    // reuse the shared vertex, and results are discarded after this request.
    const heights = new Map<number, number>();
    function height(id: number, p: Coordinate) {
      if (!heights.has(id)) heights.set(id, sample(p) ?? NaN);
      return heights.get(id)!;
    }
    // Virtual vertices split just the two snapped edges for this request.
    function search() {
      const queue = new MinQueue<Link>((a, b) => a.priority - b.priority);
      const costs = new Map<number, number>();
      queue.push({ node: -1, cost: 0, priority: 0, edge: -1 });
      costs.set(-1, 0);
      while (queue.size && costs.size < 40000) {
        const current = queue.pop()!;
        if (current.cost !== costs.get(current.node)) continue;
        if (current.node === -2) return current;
        const from = routePoint(current.node);
        const visit = (node: number, edge: number, reverse: boolean) => {
          const flags = edges[edge + 3];
          if (!preview && flags & previewOnly) return;
          if (flags & terminal && (node !== -2 || reverse !== Boolean(flags & gateAtStart))) return;
          if (blocked.has(edge) || flags & (chair ? 1 : 2) || flags & (reverse ? 64 : 128)) return;
          const to = routePoint(node),
            meters = length(from, to);
          const observations = reports && matches(edge, from, to);
          if (observations?.some(obstructed)) return;
          const grade = edges[edge + 4] / 10;
          // Separate cost from elapsed time. Strongly prefer a detour over a
          // steep descent as well as an ascent. Never remove a remaining alert.
          let slope =
            Math.max(0, grade - (chair ? 3 : 5)) * (chair ? 0.48 : 0.25) +
            (grade >= steep ? (chair ? 32 : 22) : 0);
          if (hill) {
            // A short ramp can set the peak for a long street. Try both
            // avoiding all peaks and costing the part actually traversed.
            // These are search weights, never the displayed gradient.
            if (hill.cost === 'peak') {
              slope = (grade >= steep ? 180 : 0) + Math.max(0, grade - 4) * 0.3;
            } else {
              const rise = Math.abs(height(current.node, from) - height(node, to));
              const mean = meters > 0.01 ? rise * 100 / meters : 0;
              if (!Number.isFinite(mean)) return;
              slope = hill.cost === 'severe'
                ? Math.max(0, mean - 7) ** 2 * 0.9
                : (mean >= steep ? 30 : 0) + Math.max(0, mean - 5) * 0.4;
            }
          }
          const surface =
            (flags & 4 ? (chair ? 4 : 2) : 0) + (flags & (chair ? 8 : 16) ? 6 : 0) + (flags & 32 ? 0.18 : 0);
          const unknown = (data.reviewMasks?.[edge / 5] ?? 0) & (chair ? 1 : 2);
          const uncertainty = flags & previewOnly ? 6 : preferEvidence && unknown ? 4 : 0;
          // A favourable observation can break a tie, never certify a whole
          // edge. Keep the A* lower bound admissible and elapsed time intact.
          const bonus = observations?.length ? Math.min(8, meters * 0.2) : 0;
          const cost = current.cost + meters * (1 + uncertainty + slope + surface + (avoid.has(edge) ? 2.5 : 0)) - bonus;
          if (cost >= (costs.get(node) ?? Infinity)) return;
          costs.set(node, cost);
          queue.push({ node, edge, cost, priority: cost + (reports ? 0.8 : 1) * length(to, end.point), previous: current });
        };
        if (current.node === -1) {
          const a = edges[start.edge],
            b = edges[start.edge + 1];
          if (start.edge === end.edge) visit(-2, start.edge, length(from, point(a)) > length(end.point, point(a)));
          visit(a, start.edge, true);
          visit(b, start.edge, false);
        } else {
          for (let i = head[current.node]; i !== -1; i = next[i]) {
            const edge = (i >> 1) * 5,
              reverse = (i & 1) === 1;
            if (edge === end.edge) visit(-2, edge, reverse);
            visit(edges[edge + (reverse ? 0 : 1)], edge, reverse);
          }
        }
      }
    }
    for (let attempt = 0; attempt < 4; attempt++) {
      const found = search();
      if (!found) break;
      const segments: Segment[] = [];
      for (let step = found; step.previous; step = step.previous) {
        const a = routePoint(step.previous.node),
          b = routePoint(step.node);
        const meters = haversineDistanceMeters(a, b);
        if (meters > 0.01) segments.push({ a, b, edge: step.edge, length: meters });
      }
      segments.reverse();
      if (!segments.length) break;
      const coordinates = [segments[0].a, ...segments.map((s) => s.b)];
      const meters = segments.reduce((m, s) => m + s.length, 0);
      if (meters > limit) break;
      const elevation = profileWalk(coordinates, sample);
      const warnings = walkWarnings(coordinates, 0, access, elevation);
      const barriers = warnings.filter((w) => w.kind !== 'steep');
      // A kerb may intersect a way without sharing a node. Exclude the edge
      // and search again, using the same geometry matcher as the map pins.
      let distance = 0,
        overlap = 0,
        rawSteep = 0;
      for (const s of segments) {
        if (barriers.some((w) => w.meters >= distance - 0.1 && w.meters <= distance + s.length + 0.1))
          blocked.add(s.edge);
        if (avoid.has(s.edge)) overlap += s.length;
        if (edges[s.edge + 4] >= steep * 10) rawSteep += s.length;
        distance += s.length;
      }
      if (barriers.length) continue;
      const steepMeters = Math.ceil(
        elevation ? warnings.reduce((sum, w) => sum + (w.endMeters ?? w.meters) - w.meters, 0) : rawSteep,
      );
      const approachMeters = Math.round(start.gap + end.gap);
      const sidewalkGaps: SidewalkGap[] = [];
      if (preview || data.reviewMasks) {
        let consecutive = 0, conditionalMeters = 0, total = 0;
        segments.forEach(({ edge, length }, i) => {
          const conditional = edges[edge + 3] & previewOnly;
          const uncertain = (data.reviewMasks?.[edge / 5] ?? 0) & (chair ? 1 : 2);
          if (conditional) {
            consecutive += length;
            conditionalMeters += length;
            if (consecutive > 201) blocked.add(edge);
          } else consecutive = 0;
          // On a conditional detour, show missing evidence on ordinary streets too.
          if (!conditional && !uncertain) return;
          total += length;
          const street = names[edges[edge + 2]] || 'İsimsiz yaya bağlantısı';
          const last = sidewalkGaps.at(-1);
          if (last && last.end === i && last.street === street) {
            last.end++;
            last.meters += length;
          } else sidewalkGaps.push({ start: i, end: i + 1, street, meters: length });
        });
        // Retain the original limits on conditional links. Mapped streets with
        // missing access data can be displayed, but never receive turn cues.
        if (preview && ((!conditionalMeters && !hill) || conditionalMeters > 300 || conditionalMeters > meters * 0.4)) break;
        if (segments.some(s => blocked.has(s.edge))) continue;
        // Round cumulative distance so many short gaps cannot add up to more
        // than the walk. Reserve one displayed metre for every remaining pin.
        const target = Math.min(Math.round(meters), Math.max(sidewalkGaps.length, Math.round(total)));
        if (target < sidewalkGaps.length) break;
        let exact = 0, shown = 0;
        for (const [i, gap] of sidewalkGaps.entries()) {
          exact += gap.meters;
          const remaining = sidewalkGaps.length - i - 1;
          const end = Math.max(shown + 1, Math.min(Math.round(exact), target - remaining));
          gap.meters = end - shown;
          shown = end;
        }
      }
      if (
        !solutions.length ||
        (overlap < meters * 0.85 &&
          meters < solutions[0].meters * 2 &&
          steepMeters <= solutions[0].mobility.steepMeters)
      ) {
        const endsBeforeGate = Boolean(edges[segments.at(-1)!.edge + 3] & terminal);
        const turns = sidewalkGaps.length ? [] : instructions(segments, (edge) => names[edges[edge + 2]]);
        const approvedPoints = new Map<string, WalkPoint>();
        if (reports) for (const s of segments) {
          for (const p of matches(s.edge, s.a, s.b) ?? []) approvedPoints.set(p.coordinate.join(','), p);
        }
        if (endsBeforeGate && turns.length) turns.at(-1)!.instruction += ' · Bariyerden önce durun.';
        solutions.push({
          coordinates,
          meters: Math.round(meters),
          seconds: Math.ceil((meters + approachMeters) / (chair ? 0.95 : 1.1)),
          mobility: {
            profile,
            turns,
            ...(endsBeforeGate && { endsBeforeGate }),
            ...(sidewalkGaps.length ? { sidewalkGaps } : {}),
            ...(approvedPoints.size ? { approvedPoints: [...approvedPoints.values()] } : {}),
            steepMeters,
            approachMeters,
          },
        });
      }
      if (!alternatives || avoid.size || (preview && !data.reviewMasks)) break;
      for (const s of segments) avoid.add(s.edge);
    }
    return solutions.sort((a, b) => a.mobility.steepMeters - b.mobility.steepMeters);
  }
  return paths;
}
