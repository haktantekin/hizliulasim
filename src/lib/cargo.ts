import { slugify } from './slugify.ts';
import { haversineDistanceMeters } from './transit/distance.ts';
import type { Coordinate } from './transit/contracts.ts';
import type { TransitMapPoint } from './transit/points.ts';

type CargoRow = [string, number, number, string, string, string, string, string, string, string, string];
export type CargoSnapshot = { updatedAt: string; license: string; fields: string[]; cargo: CargoRow[] };
export const initialFilters = { province: '', district: '', operator: '', kind: '', search: '' };
export type Cargo = ReturnType<typeof toCargo>;

export function validCargo(input: unknown): input is CargoSnapshot {
  const d = input as Partial<CargoSnapshot> | null;
  if (!d || !Array.isArray(d.cargo) || d.cargo.length !== 3024 || !d.license ||
    !Array.isArray(d.fields) || d.fields.join() !== 'id,latitude,longitude,province,district,operator,address,sources,name,kind,sourceDate' ||
    typeof d.updatedAt !== 'string' || !Number.isFinite(Date.parse(d.updatedAt))) return false;
  const ids = new Set<string>(), cities = new Set<string>();
  for (const row of d.cargo) {
    if (!Array.isArray(row) || row.length !== 11 || typeof row[0] !== 'string' || !row[0] || ids.has(row[0])
      || !Number.isFinite(row[1]) || !Number.isFinite(row[2]) || row[1] < 35 || row[1] > 43 || row[2] < 25 || row[2] > 46
      || !row[3] || !row[4] || !row[5] || !row[8] || !row[9] || !row.slice(3).every(v => typeof v === 'string')) return false;
    ids.add(row[0]);
    cities.add(row[3]);
  }
  return cities.size === 78;
}

export function toCargo([id, latitude, longitude, province, district, operator, address, sources, name, kind, sourceDate]: CargoRow) {
  return { id, latitude, longitude, province, district, operator, name, address, sources, kind, sourceDate, hours: '',
    keywords: slugify([name, operator, kind, province, district, address].join(' ')) };
}

const tr = new Intl.Collator('tr', { sensitivity: 'base' });
export function options(items: Cargo[], key: 'province' | 'district' | 'operator' | 'kind') {
  return [...new Set(items.map(item => item[key]))].sort(tr.compare);
}
export function findCargo(items: Cargo[], filters: typeof initialFilters, position: Coordinate | null) {
  const words = slugify(filters.search).split('-').filter(Boolean);
  const rows = items.filter(c =>
    (!filters.province || c.province === filters.province)
    && (!filters.district || c.district === filters.district)
    && (!filters.operator || c.operator === filters.operator)
    && (!filters.kind || c.kind === filters.kind)
    && words.every(word => c.keywords.includes(word))
  ).map(point => ({
    point, distance: position ? haversineDistanceMeters(position, [point.latitude, point.longitude]) : null,
  }));
  return position ? rows.sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0)) : rows;
}

export function cargoTransitPoints(items: Cargo[]): TransitMapPoint[] {
  return items.map(({ id, name, operator, kind, latitude, longitude, district, province, address }) => ({
    id, name, latitude, longitude, canRoute: true,
    address: [kind, operator, address, district, province].filter(Boolean).join(' · '),
  }));
}
