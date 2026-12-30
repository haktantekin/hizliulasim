import type { Point, ProjectedPin } from './engine-types.ts';

// Cache normalised Mercator coordinates once per marker. The map's
// clip transform includes pitch, bearing, padding and camera offsets.
export function pinLocation(point: Point): ProjectedPin {
  return {
    point, x: 0, y: 0,
    u: (180 + point[0]) / 360,
    v: (1 - Math.asinh(Math.tan(point[1] * Math.PI / 180)) / Math.PI) / 2,
  };
}

export function projectPins(pins: ProjectedPin[], matrix: ArrayLike<number>, width: number, height: number) {
  for (const p of pins) {
    const w = matrix[3] * p.u + matrix[7] * p.v + matrix[15];
    if (w <= 0) {
      p.x = p.y = -Infinity;
      continue;
    }
    p.x = (1 + (matrix[0] * p.u + matrix[4] * p.v + matrix[12]) / w) * width * 0.5;
    p.y = (1 - (matrix[1] * p.u + matrix[5] * p.v + matrix[13]) / w) * height * 0.5;
  }
}

export type PinGroup = { point: Point; members: number[]; expandTo: number };
export const detailZoom = 15;

// Quantise by half zoom levels so a pan cannot reshuffle or split groups.
// All points are on the same Istanbul line. Longitude is nearly linear here.
export function pinZoom(zoom: number) {
  return Math.min(detailZoom, Math.floor(zoom * 2) / 2);
}

// On the way out to a line overview, group the pins before dozens of
// individual markers converge on the same pixels. Only one intermediate
// regroup is needed. The end of a flight (including interruption) always
// reconciles the precise zoom. A flight toward a stop keeps its old group.
export function movingPinZoom(previous: number, next: number, easing: boolean) {
  if (!easing) return next;
  if (previous >= detailZoom && next <= 12) return 12;
  return previous;
}

export function groupPins(points: Point[], zoom: number, spacing: number, keep: number[]) {
  const pixels = (512 * 2 ** zoom) / 360;
  const groups: PinGroup[] = [];
  const singles: PinGroup[] = [];
  points.forEach((point, index) => {
    if (zoom >= detailZoom || keep.includes(index)) {
      singles.push({ point, members: [index], expandTo: zoom });
      return;
    }
    let best = spacing;
    let match: PinGroup | undefined;
    for (const group of groups) {
      const dx = point[0] - group.point[0];
      const dy = (point[1] - group.point[1]) / 0.755;
      const distance = Math.hypot(dx, dy) * pixels;
      if (distance < best) {
        best = distance;
        match = group;
      }
    }
    if (!match) {
      groups.push({ point: [...point], members: [index], expandTo: zoom });
    } else {
      const n = match.members.push(index);
      match.point[0] += (point[0] - match.point[0]) / n;
      match.point[1] += (point[1] - match.point[1]) / n;
    }
  });

  for (const group of groups) {
    if (group.members.length === 1) continue;
    let radius = 0;
    for (const index of group.members) {
      const [x, y] = points[index];
      radius = Math.max(radius, Math.hypot(x - group.point[0], (y - group.point[1]) / 0.755) * pixels);
    }
    // Coincident platforms must still be expandable.
    group.expandTo = Math.min(detailZoom, zoom + Math.max(2, Math.log2(70 / Math.max(radius, 1))));
  }
  return groups.concat(singles);
}
