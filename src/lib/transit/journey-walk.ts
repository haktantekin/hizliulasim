import type { RoadPath } from '../maps/road.ts';
import type { Coordinate, TransitLeg } from './contracts.ts';
import { haversineDistanceMeters } from './distance.ts';
import { isJourneyPositionReliable } from './journey.ts';
import type { LiveJourneyPosition } from './live-journey.ts';

export type JourneyWalk = Extract<TransitLeg, { kind: 'walk' }>;

export function walkLocation(leg: JourneyWalk, fix: LiveJourneyPosition | null, now: number): Coordinate | null {
  if (!fix || !isJourneyPositionReliable(fix) || Math.abs(now - fix.recordedAt) > 30_000) return null;
  const point: Coordinate = [fix.latitude, fix.longitude];
  // A person previewing a trip from another town is not at its boarding stop.
  const target = leg.geometry.at(-1);
  return target && haversineDistanceMeters(point, target) <= leg.distanceMeters + 500 ? point : null;
}

// Project onto line segments: a long straight street may have just two vertices.
export function matchWalkingTurn(path: RoadPath, point: Coordinate) {
  const scale = Math.cos(point[0] * Math.PI / 180);
  let nearest = Infinity;
  let index = 0;
  let meters = 0;
  for (const [i, turn] of (path.turns ?? []).entries()) {
    let length = 0;
    let along = 0;
    for (let j = turn.start; j < turn.end; j++) {
      const a = path.coordinates[j];
      const b = path.coordinates[j + 1];
      const x = (b[1] - a[1]) * scale;
      const y = b[0] - a[0];
      const size = Math.hypot(x, y);
      if (!size) continue;
      const px = (point[1] - a[1]) * scale;
      const py = point[0] - a[0];
      const t = Math.max(0, Math.min(1, (x * px + y * py) / (size * size)));
      const distance = Math.hypot(px - x * t, py - y * t) * 111_195;
      if (distance <= nearest) {
        nearest = distance;
        index = i;
        along = length + t * size;
      }
      length += size;
    }
    if (index === i && length) meters = Math.round(turn.meters * (1 - along / length));
  }
  return { index, meters, distance: nearest };
}
