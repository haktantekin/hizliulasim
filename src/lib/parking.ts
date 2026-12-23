import { slugify } from './slugify.ts';
import type { ISPARKPark, ISPARKParkDetay } from '../types/ispark.ts';
import { haversineDistanceMeters } from './transit/distance.ts';
import type { Coordinate } from './transit/contracts.ts';
import type { TransitMapPoint } from './transit/points.ts';
import { coordinatesInRouteSearchArea } from './transit/route-search-area.ts';

type Row = [id: string, latitude: number, longitude: number, province: string, district: string, name: string,
  operator: string, address: string, kind: string, fee: string, capacity: number, hours: string, access: string];
export type ParkingSnapshot = { updatedAt: string; parks: Row[]; license: string };
type IsparkSource = { parks: ISPARKPark[]; details: Record<string, ISPARKParkDetay | null>; fetchedAt: string };
type MunicipalRow = { row: Row; parkId: number; open: boolean; available: number | null };
export type ParkingDirectory = ParkingSnapshot & { ispark: MunicipalRow[]; isparkAt: string | null; backup: boolean };
export const defaultParkingFilters = {
  search: '', province: '', district: '', kind: '', fee: '', allDay: false, ispark: false, general: false,
};

export function validParkingSnapshot(value: unknown): value is ParkingSnapshot {
  const data = value as Partial<ParkingSnapshot> | null;
  if (!data || typeof data.updatedAt !== 'string' || !Number.isFinite(Date.parse(data.updatedAt))
    || typeof data.license !== 'string' || !Array.isArray(data.parks) || data.parks.length < 19000) return false;
  const cities = new Set<string>();
  const ids = new Set<string>();
  for (const row of data.parks) {
    if (!Array.isArray(row) || row.length !== 13 || typeof row[0] !== 'string' || !/^[nwr]\d+$/.test(row[0])
      || ids.has(row[0]) || !Number.isFinite(row[1]) || !Number.isFinite(row[2])
      || row[1] < 35 || row[1] > 43 || row[2] < 25 || row[2] > 45 || !row[3] || !row[4]
      || !row.slice(3,10).every(x => typeof x === 'string') || !['','Ücretli','Ücretsiz'].includes(row[9])
      || !Number.isSafeInteger(row[10]) || row[10] < 0 || typeof row[11] !== 'string' || typeof row[12] !== 'string') return false;
    ids.add(row[0]);
    cities.add(row[3]);
  }
  return cities.size === 81;
}

function officialRows(data: IsparkSource): MunicipalRow[] {
  const types: Record<string,string> = { 'AÇIK OTOPARK': 'Açık', 'KAPALI OTOPARK': 'Kapalı', 'YOL ÜSTÜ': 'Yol üstü' };
  return data.parks.flatMap((p): MunicipalRow[] => {
    const lat = Number(p.lat.replace(',', '.'));
    const lng = Number(p.lng.replace(',', '.'));
    if (!coordinatesInRouteSearchArea(lat,lng)) return [];
    const detail = data.details[p.parkID];
    const name = p.district.trim().toLocaleLowerCase('tr-TR');
    const district = name === 'eyüp' ? 'Eyüpsultan' : name === 'kağıthane' ? 'Kâğıthane'
      : name.charAt(0).toLocaleUpperCase('tr-TR') + name.slice(1);
    const charge = detail?.tariff.split(';').some(part => /:\s*[1-9]\d*/.test(part)) ? 'Ücretli' : '';
    const row: Row = ['i'+p.parkID, lat, lng, 'İstanbul', district, p.parkName, 'İSPARK', detail?.address.trim() ?? '',
      types[p.parkType] ?? '', charge, Math.max(0, p.capacity), p.workHours === '24 Saat' ? '24/7' : p.workHours, 'Genel kullanım'];
    return [{ row, parkId: p.parkID, open: p.isOpen === 1, available: p.isOpen && p.capacity > 0 &&
      p.emptyCapacity >= 0 && p.emptyCapacity <= p.capacity ? p.emptyCapacity : null }];
  });
}

export function mergeParking(snapshot: ParkingSnapshot, official: IsparkSource | null, backup: boolean): ParkingDirectory {
  const ispark = official ? officialRows(official) : [];
  const parks = snapshot.parks.filter(row => {
    if (row[3] !== 'İstanbul' || !ispark.length) return true;
    const named = slugify(row[5]);
    const marked = /ispark/.test(slugify(row[5] + ' ' + row[6]));
    return !ispark.some(({row: other}) => {
      if (Math.abs(row[1]-other[1]) > 0.001 || Math.abs(row[2]-other[2]) > 0.0015) return false;
      const distance = haversineDistanceMeters([row[1],row[2]], [other[1],other[2]]);
      return distance <= 4 || (distance <= 80 && (marked || named === slugify(other[5])));
    });
  });
  return { ...snapshot, parks, ispark, isparkAt: official?.fetchedAt ?? null, backup };
}

export function parkingLot(row: Row, municipal?: MunicipalRow) {
  const [id,latitude,longitude,province,district,title,operator,address,kind,fee,capacity,hours,access] = row;
  const name = title || (operator ? operator + ' Otoparkı' : kind ? kind + ' Otopark' : 'Otopark');
  const keywords = slugify([name, operator, district, province, address, kind].join(' ').normalize('NFD').replace(/\u0302/g, '').normalize());
  return { id,latitude,longitude,province,district,name,operator,address,kind,fee,capacity,hours,access,keywords,
    parkId: municipal?.parkId, open: municipal?.open, available: municipal?.available };
}
export type ParkingLot = ReturnType<typeof parkingLot>;

export function parkingLots(data: ParkingDirectory) {
  return [...data.ispark.map(p => parkingLot(p.row,p)), ...data.parks.map(row => parkingLot(row))];
}

export function parkingMapPoint(lot: ParkingLot): TransitMapPoint {
  const { id, name, latitude, longitude, district, province, fee, kind, access, hours, open, capacity, available } = lot;
  const status = open === false ? 'Son kayıtta kapalı' : available != null ? 'Son kayıtta ' + available + '/' + capacity + ' boş' : '';
  const address = [district + ' / ' + province,lot.address,kind,fee,access,hours === '24/7' ? '24 saat açık' : hours, status].filter(Boolean).join(' · ');
  return { id, name, latitude, longitude, address };
}

const collator = new Intl.Collator('tr', { sensitivity: 'base' });
export function parkingOptions(items: ParkingLot[], key: 'province' | 'district' | 'kind') {
  return [...new Set(items.map(item => item[key]).filter(Boolean))].sort(collator.compare);
}

export function findParking(lots: ParkingLot[], filters: typeof defaultParkingFilters, position: Coordinate | null) {
  const words = slugify(filters.search.normalize('NFD').replace(/\u0302/g, '').normalize()).split('-').filter(Boolean);
  return lots.filter(p => (!filters.province || p.province === filters.province)
    && (!filters.district || p.district === filters.district)
    && (!filters.kind || p.kind === filters.kind)
    && (!filters.fee || p.fee === filters.fee)
    && (!filters.allDay || p.hours === '24/7')
    && (!filters.ispark || p.parkId)
    && (!filters.general || p.access === 'Genel kullanım')
    && words.every(word => p.keywords.includes(word))
  ).map(lot => ({lot, distance: position ? haversineDistanceMeters(position, [lot.latitude,lot.longitude]) : null}))
    .sort((a,b) => position ? (a.distance ?? 0) - (b.distance ?? 0)
      : collator.compare(a.lot.province,b.lot.province) || Number(!!b.lot.parkId) - Number(!!a.lot.parkId)
        || Number(!!b.lot.fee) - Number(!!a.lot.fee) || collator.compare(a.lot.district,b.lot.district)
        || collator.compare(a.lot.name,b.lot.name));
}
