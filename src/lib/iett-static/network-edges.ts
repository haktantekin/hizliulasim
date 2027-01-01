import type { TransitConnection } from '../transit/contracts.ts';
import { haversineDistanceMeters } from '../transit/distance.ts';
import type { NetworkJoin } from './network-join.ts';

type Edge = { connection: TransitConnection; durationSeconds: number; regularDropOff: boolean };

// A representative hour can start/end mid-trip. Replace only a continuous run
// with two unambiguous anchors in the same direction. Keep time between common
// stops and divide that time by distance when the operator changes the stop list.
export function changedEdges(edges: Edge[], network: NetworkJoin): TransitConnection[] | undefined {
  if (!edges.length) return;
  const sorted = edges.sort((a,b) => a.connection.stopSequence - b.connection.stopSequence);
  const first = sorted[0].connection;
  const current = network.paths.get(first.routeId);
  if (!current || current.direction !== first.directionId || sorted.some(({ connection: c, regularDropOff },i) =>
    !regularDropOff || c.pickupType !== 0 || c.dropOffType !== 0 || c.directionId !== current.direction
    || c.routeId !== first.routeId || c.patternId !== first.patternId || (i > 0 &&
      (sorted[i-1].connection.toStopId !== c.fromStopId || sorted[i-1].connection.arrivalStopSequence !== c.stopSequence)))) return;
  const original = [first.fromStopId, ...sorted.map(edge => edge.connection.toStopId)];
  const ids = current.ids;
  const start = ids.indexOf(original[0]);
  const end = ids.lastIndexOf(original.at(-1)!);
  if (start < 0 || end <= start || (end - start === sorted.length && original.every((id,i) => ids[start+i] === id))) return;
  const path = ids.slice(start, end + 1);
  if (new Set(ids).size !== ids.length || new Set(original).size !== original.length) return;
  const positions = new Map(path.map((id,i) => [id,i]));
  const anchors = original.filter(id => positions.has(id));
  if (anchors.length < Math.max(original.length, path.length) / 2
    || anchors.some((id,i) => i > 0 && positions.get(anchors[i-1])! >= positions.get(id)!)) return;

  const result: TransitConnection[] = [];
  let from = 0;
  let seconds = 0;
  let elapsed = 0;
  for (let i = 0; i < sorted.length; i++) {
    seconds += sorted[i].durationSeconds;
    const to = positions.get(original[i+1]);
    if (to === undefined) continue;
    const distances: number[] = [];
    let total = 0;
    for (let j = from; j < to; j++) {
      const a = network.stops.get(path[j])!;
      const b = network.stops.get(path[j+1])!;
      total += Math.max(1, haversineDistanceMeters([a.latitude,a.longitude], [b.latitude,b.longitude]));
      distances.push(total);
    }
    const base = elapsed;
    for (let j = from; j < to; j++) {
      const arrival = Math.max(elapsed + 1, base + Math.round(seconds * distances[j-from] / total));
      result.push({ ...first, fromStopId: path[j], toStopId: path[j+1], headsign: current.headsign,
        stopSequence: start+j+1, arrivalStopSequence: start+j+2, durationSecondsEstimated: true,
        departure: elapsed, arrival });
      elapsed = arrival;
    }
    from = to;
    seconds = 0;
  }
  return result;
}
