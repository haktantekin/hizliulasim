import { slugify } from './slugify.ts';
import { haversineDistanceMeters } from './transit/distance.ts';
import type { Coordinate } from './transit/contracts.ts';
import type { TransitMapPoint } from './transit/points.ts';

type AtmRow = [string, number, number, string, string, string, string, string];
export type AtmSnapshot = { updatedAt: string; license: string; fields: string[]; atms: AtmRow[] };
export const initialFilters = { province: '', district: '', bank: '', search: '' };
export type Atm = ReturnType<typeof toAtm>;

export function validAtms(input: unknown): input is AtmSnapshot {
  const d = input as Partial<AtmSnapshot> | null;
  if (!d || !Array.isArray(d.atms) || d.atms.length < 20000 || !d.license ||
    !Array.isArray(d.fields) || d.fields.join() !== 'id,latitude,longitude,province,district,bank,address,sources' ||
    typeof d.updatedAt !== 'string' || !Number.isFinite(Date.parse(d.updatedAt))) return false;
  const ids = new Set<string>(), cities = new Set<string>();
  for (const row of d.atms) {
    if (!Array.isArray(row) || row.length !== 8 || typeof row[0] !== 'string' || !row[0] || ids.has(row[0])
      || !Number.isFinite(row[1]) || !Number.isFinite(row[2]) || row[1] < 35 || row[1] > 43 || row[2] < 25 || row[2] > 46
      || !row[3] || !row[4] || !row[5] || !row.slice(3).every(v => typeof v === 'string')) return false;
    ids.add(row[0]);
    cities.add(row[3]);
  }
  return cities.size === 81;
}

export function toAtm([id, latitude, longitude, province, district, bank, address, sources]: AtmRow) {
  const name = bank + ' ATM';
  return { id, latitude, longitude, province, district, bank, name, address, sources, hours: '',
    keywords: slugify([name, province, district, address].join(' ')) };
}

const tr = new Intl.Collator('tr', { sensitivity: 'base' });
export function options(items: Atm[], key: 'province' | 'district' | 'bank') {
  return [...new Set(items.map(item => item[key]))].sort(tr.compare);
}
export function findAtms(items: Atm[], filters: typeof initialFilters, position: Coordinate | null) {
  const words = slugify(filters.search).split('-').filter(Boolean);
  const rows = items.filter(c =>
    (!filters.province || c.province === filters.province)
    && (!filters.district || c.district === filters.district)
    && (!filters.bank || c.bank === filters.bank)
    && words.every(word => c.keywords.includes(word))
  ).map(atm => ({
    atm, distance: position ? haversineDistanceMeters(position, [atm.latitude, atm.longitude]) : null,
  }));
  return position ? rows.sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0)) : rows;
}

// Different banks can share the exact same pin. Keep all names visible at full zoom.
export function atmPins(items: Atm[]) {
  const pins = new Map<string, Atm>();
  for (const atm of items) {
    const key = atm.latitude + ',' + atm.longitude;
    const previous = pins.get(key);
    pins.set(key, previous
      ? { ...previous, name: previous.name + ' · ' + atm.name, address: previous.address || atm.address }
      : atm);
  }
  return Array.from(pins.values());
}
export function atmTransitPoints(items: Atm[]): TransitMapPoint[] {
  return atmPins(items).map(({ id, name, latitude, longitude, district, province, address }) => ({
    id, name, latitude, longitude, address: [address, district, province].filter(Boolean).join(' · '),
  }));
}
