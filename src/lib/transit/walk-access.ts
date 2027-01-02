import type { Coordinate } from './contracts.ts';
import type { SidewalkGap } from './mobility.ts';
import { formatTransitDistance, haversineDistanceMeters } from './distance.ts';
import { slopeBands, type WalkElevation } from './walk-elevation.ts';

export type Obstacle = {
  kind: 'steps' | 'kerb';
  osm: string;
  points: Coordinate[];
  axis?: number;
  count?: number;
  heightCm?: number;
  name?: string;
  ramp?: string;
  chairRamp?: string;
  strollerRamp?: string;
  wheelchair?: string;
  stroller?: string;
};
export type AccessSnapshot = {
  bbox: [number, number, number, number];
  features: Obstacle[];
};
export type WalkWarning = {
  kind: Obstacle['kind'] | 'steep' | 'sidewalk';
  coordinate: Coordinate;
  meters: number;
  endMeters?: number;
  step: number;
  title: string;
  detail: string;
  stroller: string;
  chair: string;
  osm?: string;
  gap?: SidewalkGap;
};
export type WarningLayer = {
  items: WalkWarning[];
  selected?: WalkWarning;
  select?: (item: WalkWarning) => void;
  report?: (item: WalkWarning) => void;
};
export function inArea(line: Coordinate[], box: AccessSnapshot['bbox']) {
  return line.every(([y, x]) => y >= box[0] && x >= box[1] && y <= box[2] && x <= box[3]);
}

// Street-scale local projection around Istanbul. Use the walking distances
// from the elevation profile for the actual distance along a leg.
function delta(a: Coordinate, b: Coordinate) {
  return { x: (b[1] - a[1]) * 83920, y: (b[0] - a[0]) * 111195 };
}
function pointAt(a: Coordinate, b: Coordinate, ratio: number): Coordinate {
  return [a[0] + ratio * (b[0] - a[0]), a[1] + ratio * (b[1] - a[1])];
}
function distanceAt(line: Coordinate[]) {
  const d = [0];
  for (let i = 1; i < line.length; i++) d.push(d[i - 1] + haversineDistanceMeters(line[i - 1], line[i]));
  return d;
}
function locate(line: Coordinate[], d: number[], meters: number) {
  const i = d.findIndex((m) => m > meters);
  if (i < 1) return line[line.length - 1];
  return pointAt(line[i - 1], line[i], (meters - d[i - 1]) / (d[i] - d[i - 1]));
}

export function sidewalkWarnings(line: Coordinate[], step: number, gaps?: SidewalkGap[]): WalkWarning[] {
  if (!gaps?.length) return [];
  const d = distanceAt(line);
  return gaps.map(gap => ({
    kind: 'sidewalk', step, gap, meters: d[gap.start], endMeters: d[gap.end],
    coordinate: locate(line, d, (d[gap.start] + d[gap.end]) / 2),
    title: 'Kaldırım bilgisi eksik',
    detail: gap.street + ' üzerinde ' + gap.meters + ' m boyunca yaya geçişi doğrulanamadı.',
    stroller: 'Uygunluğu bilinmiyor', chair: 'Uygunluğu bilinmiyor',
  }));
}

function stepMatch(line: Coordinate[], d: number[], stairs: Coordinate[]) {
  // A route touching a landing or crossing a stairway is not using it.
  // Require several metres of shared path with a similar bearing.
  let total = 0,
    matched = 0,
    first = Infinity,
    last = 0;
  for (let i = 1; i < stairs.length; i++) {
    const a = stairs[i - 1],
      b = stairs[i],
      u = delta(a, b);
    const length = Math.hypot(u.x, u.y);
    if (length < 0.2) continue;
    total += length;
    const samples = Math.ceil(length / 1.5);
    for (let k = 0; k < samples; k++) {
      const p = pointAt(a, b, (k + 0.5) / samples);
      let closest = 3,
        meters: number | undefined;
      for (let j = 1; j < line.length; j++) {
        const v = delta(line[j - 1], line[j]),
          len = Math.hypot(v.x, v.y);
        if (len < 0.2 || Math.abs(v.x * u.x + v.y * u.y) < 0.82 * length * len) continue;
        const w = delta(line[j - 1], p),
          t = (v.x * w.x + v.y * w.y) / (len * len);
        if (t < 0 || t > 1) continue;
        const off = Math.abs(v.x * w.y - v.y * w.x) / len;
        if (off >= closest) continue;
        closest = off;
        meters = d[j - 1] + t * (d[j] - d[j - 1]);
      }
      if (meters !== undefined) {
        first = Math.min(meters, first);
        last = Math.max(meters, last);
        matched += length / samples;
      }
    }
  }
  if (matched >= Math.max(1.5, Math.min(5, total * 0.65)) && last - first >= 0.7) return (first + last) / 2;
}

function kerbMatch(line: Coordinate[], d: number[], obstacle: Obstacle) {
  const { points, axis } = obstacle;
  let nearest = axis == null ? 2.5 : 4,
    meters: number | undefined;
  for (let i = 1; i < line.length; i++) {
    const from = line[i - 1],
      v = delta(from, line[i]),
      len = Math.hypot(v.x, v.y);
    if (len < 0.25) continue;
    if (points.length === 1) {
      // Do not tag a walker continuing along the road past a crossing.
      if (axis != null && Math.abs(v.x * Math.cos(axis) + v.y * Math.sin(axis)) < 0.72 * len) continue;
      const w = delta(from, points[0]);
      const t = Math.min(1, Math.max(0, (v.x * w.x + v.y * w.y) / (len * len)));
      const off = Math.hypot(w.x - t * v.x, w.y - t * v.y);
      if (off >= nearest) continue;
      nearest = off;
      meters = d[i - 1] + t * (d[i] - d[i - 1]);
    } else {
      // A mapped kerb line must actually intersect the walk, not run alongside it.
      for (let j = 1; j < points.length; j++) {
        const q = delta(from, points[j - 1]),
          u = delta(points[j - 1], points[j]);
        const cross = v.x * u.y - v.y * u.x;
        if (!cross || Math.abs(cross) < 0.35 * len * Math.hypot(u.x, u.y)) continue;
        const t = (q.x * u.y - q.y * u.x) / cross,
          s = (q.x * v.y - q.y * v.x) / cross;
        if (t >= 0 && t <= 1 && s >= 0 && s <= 1) return d[i - 1] + t * (d[i] - d[i - 1]);
      }
    }
  }
  return meters;
}

function mobility(o: Obstacle, mode: 'wheelchair' | 'stroller') {
  if (o[mode] === 'no') return 'Uygun değil';
  if (o[mode] === 'limited') return 'Geçiş sınırlı';
  const ramp = mode === 'wheelchair' ? o.chairRamp : o.strollerRamp;
  if (ramp === 'yes') return 'Rampa kayıtlı';
  if (ramp === 'separate' || o.ramp === 'separate') return 'Ayrı rampa kayıtlı';
  if (o[mode] === 'yes') return 'Geçiş kaydı var';
  if (o.kind === 'kerb') return 'Geçiş zor olabilir';
  if (ramp === 'no' || o.ramp === 'no') return 'Rampasız merdiven';
  return o.ramp === 'yes' ? 'Rampa türü belirsiz' : 'Rampa bilgisi yok';
}

export function obstacleInfo(o: Obstacle) {
  const stairs = o.kind === 'steps';
  return {
    osm: o.osm,
    title: stairs ? 'Merdiven' : 'Yüksek kaldırım',
    detail: [
      o.name,
      stairs
        ? o.count ? o.count + ' basamak' : 'Basamak sayısı bilinmiyor'
        : o.heightCm ? o.heightCm + ' cm bordür' : 'Bordür yüksekliği belirtilmemiş',
    ].filter(Boolean).join(' · '),
    stroller: mobility(o, 'stroller'),
    chair: mobility(o, 'wheelchair'),
  };
}

const gradeLabel = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });
export function walkWarnings(line: Coordinate[], step: number, data?: AccessSnapshot, profile?: WalkElevation) {
  const results: WalkWarning[] = [];
  if (line.length < 2) return results;
  const d = profile?.distances ?? distanceAt(line);
  if (profile) {
    const { intervals } = profile;
    const steep = slopeBands[3].min;
    for (let i = 0; i < intervals.length; i++) {
      const start = intervals[i].start;
      let peak = intervals[i].grade;
      if (Math.abs(peak) < steep) continue;
      const sign = Math.sign(peak);
      while (i + 1 < intervals.length && intervals[i + 1].grade * sign >= steep) {
        const next = intervals[++i];
        if (Math.abs(next.grade) > Math.abs(peak)) peak = next.grade;
      }
      const end = intervals[i].end;
      results.push({
        kind: 'steep',
        step,
        coordinate: locate(line, d, (start + end) / 2),
        meters: start,
        endMeters: end,
        title: peak > 0 ? 'Dik yokuş' : 'Dik iniş',
        detail:
          formatTransitDistance(end - start) +
          ' boyunca en dik noktada tahmini eğim %' +
          gradeLabel.format(Math.abs(peak)) +
          '.',
        stroller: 'Geçiş zor olabilir',
        chair: 'Geçiş zor olabilir',
      });
    }
  }
  if (data) {
    let south = 90,
      north = -90,
      west = 180,
      east = -180;
    for (const [lat, lon] of line) {
      south = Math.min(south, lat);
      north = Math.max(north, lat);
      west = Math.min(west, lon);
      east = Math.max(east, lon);
    }
    for (const o of data.features) {
      const pts = o.points;
      if (
        !pts.length ||
        pts.every((p) => p[0] < south - 0.00005) ||
        pts.every((p) => p[0] > north + 0.00005) ||
        pts.every((p) => p[1] < west - 0.00006) ||
        pts.every((p) => p[1] > east + 0.00006)
      )
        continue;
      const stairs = o.kind === 'steps';
      const meters = stairs ? stepMatch(line, d, pts) : kerbMatch(line, d, o);
      if (meters === undefined) continue;
      if (
        !stairs &&
        results.some(
          (r) =>
            r.kind === 'kerb' &&
            Math.abs(r.meters - meters) < 5 &&
            r.chair === mobility(o, 'wheelchair') &&
            r.stroller === mobility(o, 'stroller'),
        )
      )
        continue;
      results.push({
        kind: o.kind,
        step,
        ...obstacleInfo(o),
        meters,
        coordinate: locate(line, d, meters),
      });
    }
  }
  return results.sort((a, b) => a.meters - b.meters);
}
