import type { Coordinate } from './contracts.ts';
import { obstacleInfo, type AccessSnapshot, type WalkWarning } from './walk-access.ts';

export const accessKinds = ['steps', 'kerb', 'steep', 'ramp'] as const;
export type AccessKind = typeof accessKinds[number];
export type AccessPoint = Pick<WalkWarning, 'osm' | 'title' | 'detail' | 'stroller' | 'chair' | 'coordinate'> & {
  kind: AccessKind;
};
export type AccessBounds = [south: number, west: number, north: number, east: number];
type Pixel = { x: number; y: number };
export type Neighborhood = {
  kinds: readonly AccessKind[];
  features?: AccessSnapshot['features'];
  slopes?: DataView;
  protectedPoints: Coordinate[];
  onStreetScale?: (visible: boolean) => void;
  status: (message: string) => void;
};

export function slopeIndex(bytes: ArrayBuffer) {
  const view = new DataView(bytes);
  if (bytes.byteLength < 14 || (bytes.byteLength - 4) % 10 || view.getUint32(0) !== 0x48555331)
    throw Error('Invalid slope index');
  return view;
}

function* visibleSlopes(data: DataView, [south, west, north, east]: AccessBounds) {
  let lo = 0, hi = (data.byteLength - 4) / 10;
  while (lo < hi) {
    const middle = (lo + hi) >>> 1;
    if (data.getInt32(4 + middle * 10, true) < south * 1e6) lo = middle + 1;
    else hi = middle;
  }
  for (let n = 4 + lo * 10; n < data.byteLength; n += 10) {
    const lat = data.getInt32(n, true) / 1e6;
    if (lat > north) break;
    const lng = data.getInt32(n + 4, true) / 1e6;
    if (lng < west || lng > east) continue;
    yield { coordinate: [lat, lng] as Coordinate, grade: data.getUint16(n + 8, true) / 10 };
  }
}

const gradeLabel = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });
export const nearbyPinLimit = 36;
export function nearbyAccessPoints(layer: Neighborhood, bounds: AccessBounds, zoom: number,
  width: number, height: number, project: (coordinate: Coordinate) => Pixel | null): AccessPoint[] {
  if (!width || !height) return [];
  layer.onStreetScale?.(zoom >= 15);
  if (zoom < 15) {
    layer.status('İşaretleri görmek için yakınlaştır');
    return [];
  }
  const [south, west, north, east] = bounds;
  const used = layer.protectedPoints.map(project).filter(p => p !== null);
  const candidates: { point: AccessPoint; pixel: Pixel; rank: number }[] = [];
  function add(point: AccessPoint) {
    const pixel = project(point.coordinate);
    if (!pixel || pixel.x < 16 || pixel.x > width - 16 || pixel.y < 43 || pixel.y > height - 8) return;
    const rank = Math.hypot(pixel.x - width / 2, pixel.y - height / 2);
    candidates.push({ point, pixel, rank });
  }
  for (const o of layer.features ?? []) {
    const ramp = layer.kinds.includes('ramp') && [o.ramp, o.strollerRamp, o.chairRamp]
      .some(tag => tag === 'yes' || tag === 'separate');
    if (!ramp && !layer.kinds.includes(o.kind)) continue;
    // Use a mapped vertex or the middle of a segment, not a bounding-box
    // centroid which could land on the opposite side of the street.
    const n = o.points.length;
    const a = o.points[(n - 1) >> 1], b = o.points[n >> 1];
    const lat = (a[0] + b[0]) / 2, lng = (a[1] + b[1]) / 2;
    if (lat < south || lat > north || lng < west || lng > east) continue;
    const info = obstacleInfo(o);
    add({ ...info, coordinate: [lat, lng], kind: ramp ? 'ramp' : o.kind,
      title: ramp ? info.title + ' · Rampa kaydı var' : info.title });
  }
  if (layer.slopes && layer.kinds.includes('steep')) {
    for (const { coordinate, grade } of visibleSlopes(layer.slopes, bounds)) {
      add({ kind: 'steep', coordinate, title: 'Dik eğim',
        detail: 'Yaya yolunun bu bölümünde tahmini eğim %' + gradeLabel.format(grade) + ' değerine ulaşıyor.',
        chair: 'Geçiş zor olabilir', stroller: 'Geçiş zor olabilir' });
    }
  }
  // Reserve room for route pins and rarer mapped features before filling
  // empty space with terrain samples. Move no marker away from its position.
  const order = { ramp: 0, kerb: 1, steps: 2, steep: 3 };
  candidates.sort((a, b) => order[a.point.kind] - order[b.point.kind] || a.rank - b.rank);
  const result: AccessPoint[] = [];
  for (const {point, pixel} of candidates) {
    const gap = point.kind === 'steep' ? 96 : 40;
    if (used.some(p => Math.hypot(pixel.x - p.x, pixel.y - p.y) < gap)) continue;
    result.push(point);
    used.push(pixel);
    if (result.length === nearbyPinLimit) break;
  }
  layer.status(result.length ? '' : 'Bu alanda ek kayıt yok');
  return result;
}
