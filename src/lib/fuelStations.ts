import { slugify } from './slugify.ts';
import { haversineDistanceMeters } from './transit/distance.ts';
import type { TransitMapPoint } from './transit/points.ts';
import type { Coordinate } from './transit/contracts.ts';

export const fuels = [[1, 'Benzin'], [2, 'Motorin'], [4, 'LPG']] as const;
export const fuelPath = '/benzin-istasyonlari';
type Row = [string, number, number, string, string, string, string, string, string, string, number];
export type FuelSnapshot = { updatedAt: string; stations: Row[]; license: string };
export type FuelStation = ReturnType<typeof toStation>;
export const initialFilters = { province: '', district: '', brand: '', fuel: 0, allDay: false, search: '' };

export function validSnapshot(value: unknown): value is FuelSnapshot {
  const data = value as Partial<FuelSnapshot> | null;
  if (!data || typeof data.updatedAt !== 'string' || !Number.isFinite(Date.parse(data.updatedAt))
    || typeof data.license !== 'string' || !Array.isArray(data.stations) || data.stations.length < 10000) return false;
  const cities = new Set<string>();
  const ids = new Set<string>();
  for (const row of data.stations) {
    if (!Array.isArray(row) || row.length !== 11 || typeof row[0] !== 'string' || !/^[nwr]\d+$/.test(row[0])
      || ids.has(row[0]) || !Number.isFinite(row[1]) || !Number.isFinite(row[2])
      || row[1] < 35 || row[1] > 43 || row[2] < 25 || row[2] > 45
      || !row[3] || !row[4] || !row.slice(3, 10).every(field => typeof field === 'string')
      || !Number.isInteger(row[10]) || row[10] < 0 || row[10] > 7) return false;
    ids.add(row[0]);
    cities.add(row[3]);
  }
  return cities.size === 81;
}

export function toStation([id, latitude, longitude, province, district, brand, title, address, phone, hours, flags]: Row) {
  const name = title || brand || 'Akaryakıt İstasyonu';
  return { id, latitude, longitude, province, district, brand, name, address, phone, hours, flags,
    keywords: slugify([name, brand, district, province, address].join(' ')) };
}

// Fuel pins use nationwide driving directions, independently of the Istanbul transit bounds.
export function fuelMapPoint(station: FuelStation): TransitMapPoint {
  const { id, name, latitude, longitude, brand, district, province, address, flags, hours } = station;
  const details = [brand !== name && brand, address, district + ' / ' + province,
    ...fuels.filter(([flag]) => flag & flags).map(([,label]) => label), hours === '24/7' && '24 saat açık'];
  return { id, name, latitude, longitude, address: details.filter(Boolean).join(' · ') };
}

const collator = new Intl.Collator('tr', { sensitivity: 'base' });
export function options(items: FuelStation[], key: 'province' | 'district' | 'brand') {
  return [...new Set(items.map(item => item[key]).filter(Boolean))].sort(collator.compare);
}

export function findStations(stations: FuelStation[], filters: typeof initialFilters, point: Coordinate | null) {
  const words = slugify(filters.search).split('-').filter(Boolean);
  const results = stations.filter(s =>
    (!filters.province || s.province === filters.province)
    && (!filters.district || s.district === filters.district)
    && (!filters.brand || s.brand === filters.brand)
    && (!filters.fuel || (s.flags & filters.fuel))
    && (!filters.allDay || s.hours === '24/7')
    && words.every(word => s.keywords.includes(word))
  ).map(station => ({
    station, distance: point ? haversineDistanceMeters(point, [station.latitude, station.longitude]) : null,
  }));
  return results.sort((a,b) => point ? (a.distance ?? 0) - (b.distance ?? 0)
    : collator.compare(a.station.province, b.station.province)
      || collator.compare(a.station.district, b.station.district)
      || Number(!!b.station.brand) - Number(!!a.station.brand)
      || collator.compare(a.station.name, b.station.name));
}
