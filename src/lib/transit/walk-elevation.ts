import type { Coordinate } from './contracts.ts';
import { haversineDistanceMeters } from './distance.ts';

export const slopeBands = [
  { min: 0, color: '#06845e', label: '%0–3' },
  { min: 3, color: '#e2a100', label: '%3–6' },
  { min: 6, color: '#ef6915', label: '%6–10' },
  { min: 10, color: '#d72c45', label: '%10+' },
] as const;

export function slopeColor(grade: number) {
  const value = Math.abs(grade);
  return slopeBands[value >= 10 ? 3 : value >= 6 ? 2 : value >= 3 ? 1 : 0].color;
}

type Sample = { meters: number; altitude: number };
type Interval = { start: number; end: number; grade: number; color: string };
export type WalkElevation = {
  distances: number[];
  samples: Sample[];
  intervals: Interval[];
  gain: number;
  loss: number;
  length: number;
};
export type WalkProfiles = ReadonlyMap<Coordinate[], WalkElevation>;

function interpolate(a: Coordinate, b: Coordinate, t: number): Coordinate {
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
}

// Sample at regular *walking distances*, independent of how many points a
// provider happens to use at a bend. The grid is ~29 m, not a survey of steps.
export function profileWalk(line: Coordinate[], sample: (point: Coordinate) => number | undefined): WalkElevation | undefined {
  const distances = [0];
  for (let i = 1; i < line.length; i++) {
    distances.push(distances[i - 1] + haversineDistanceMeters(line[i - 1], line[i]));
  }
  const length = distances.at(-1)!;
  if (!(length >= 60 && length <= 30000)) return;
  const count = Math.ceil(length / 20);
  const raw: number[] = [];
  let j = 1;
  for (let i = 0; i <= count; i++) {
    const meters = length * (i / count);
    while (j < line.length - 1 && distances[j] <= meters) j++;
    const fraction = (meters - distances[j - 1]) / (distances[j] - distances[j - 1] || 1);
    const value = sample(interpolate(line[j - 1], line[j], fraction));
    if (value === undefined || !Number.isFinite(value)) return;
    raw.push(value);
  }
  // Smooth raster noise without flattening a sustained climb or shifting the endpoints.
  const samples = raw.map((value, i) => ({
    meters: length * (i / count),
    altitude: i && i < count ? (raw[i - 1] + 2 * value + raw[i + 1]) / 4 : value,
  }));
  let gain = 0, loss = 0;
  const intervals: Interval[] = [];
  for (let i = 0; i < count; i++) {
    const a = samples[i], b = samples[i + 1], delta = b.altitude - a.altitude;
    const grade = 100 * delta / (b.meters - a.meters);
    gain += Math.max(0, delta);
    loss += Math.max(0, -delta);
    intervals.push({ start: a.meters, end: b.meters, grade, color: slopeColor(grade) });
  }
  return { distances, samples, intervals, gain, loss, length };
}

// Preserve every corner (and the turn indices used by guidance). Split only
// when a colour changes, including a change partway along a long straight edge.
export function coloredWalk(line: Coordinate[], profile: WalkElevation, start = 0, end = line.length - 1) {
  const { intervals, distances } = profile;
  const parts: { coordinates: Coordinate[]; color: string }[] = [];
  let k = 0;
  for (let i = start; i < end; i++) {
    const a = distances[i], b = distances[i + 1];
    if (b <= a) continue;
    while (k < intervals.length - 1 && intervals[k].end <= a) k++;
    let point = line[i];
    while (true) {
      const interval = intervals[k];
      let part = parts.at(-1);
      if (!part || part.color !== interval.color) {
        part = { color: interval.color, coordinates: [point] };
        parts.push(part);
      }
      if (interval.end >= b || k === intervals.length - 1) {
        part.coordinates.push(line[i + 1]);
        break;
      }
      if (interval.color !== intervals[k + 1].color) {
        point = interpolate(line[i], line[i + 1], (interval.end - a) / (b - a));
        part.coordinates.push(point);
      }
      k++;
    }
  }
  return parts;
}
