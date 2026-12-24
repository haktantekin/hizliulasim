import { slugify } from './slugify.ts';
import { haversineDistanceMeters } from './transit/distance.ts';
import type { Coordinate } from './transit/contracts.ts';
import type { TransitMapPoint } from './transit/points.ts';

type DirectoryRow = [string, number, number, string, string, string, string, string, string, string, string, string[]?];
export const marketWeekdays = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
export const operatorDirectories = {
  cargo: { path: '/kargo-teslimat-noktalari', size: 3024, cityCount: 78 },
  wifi: { path: '/ucretsiz-wifi-noktalari', size: 1205, cityCount: 4 },
  bread: { path: '/halk-ekmek-bufeleri', size: 781, cityCount: 2 },
  taxi: { path: '/taksi-duraklari', size: 1122, cityCount: 3 },
  market: { path: '/semt-pazarlari', size: 735, cityCount: 3 },
  library: { path: '/yakindaki-kutuphaneler', size: 1088, cityCount: 80 },
} as const;
export type DirectoryKind = keyof typeof operatorDirectories;
export type DirectorySnapshot<K extends DirectoryKind> = {
  updatedAt: string; license: string; fields: string[];
} & Record<K, DirectoryRow[]>;
export const initialFilters = { province: '', district: '', operator: '', kind: '', search: '', day: '' };
export type DirectoryPlace = ReturnType<typeof toPlace>;

export function validDirectory<K extends DirectoryKind>(input: unknown, kind: K): input is DirectorySnapshot<K> {
  const d = input as Partial<DirectorySnapshot<DirectoryKind>> | null;
  const rows = d?.[kind];
  const { size, cityCount } = operatorDirectories[kind];
  const market = kind === 'market';
  if (!d || !Array.isArray(rows) || rows.length !== size || !d.license ||
    !Array.isArray(d.fields) || d.fields.join() !== 'id,latitude,longitude,province,district,operator,address,sources,name,kind,sourceDate' + (market ? ',marketDays' : '') ||
    typeof d.updatedAt !== 'string' || !Number.isFinite(Date.parse(d.updatedAt))) return false;
  const ids = new Set<string>(), cities = new Set<string>();
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== (market ? 12 : 11) || typeof row[0] !== 'string' || !row[0] || ids.has(row[0])
      || !Number.isFinite(row[1]) || !Number.isFinite(row[2]) || row[1] < 35 || row[1] > 43 || row[2] < 25 || row[2] > 46
      || !row[3] || !row[4] || !row[5] || !row[8] || !row[9] || !row.slice(3, 11).every(v => typeof v === 'string')) return false;
    if (kind === 'wifi' && (!row[0].startsWith('wifi-') || !['İstanbul', 'İzmir', 'Konya', 'Çanakkale'].includes(row[3]))) return false;
    if (kind === 'bread' && (!row[0].startsWith('bread-') || !['İstanbul', 'İzmir'].includes(row[3]))) return false;
    if (kind === 'taxi' && (!row[0].startsWith('taxi-') || !['İstanbul', 'İzmir', 'Konya'].includes(row[3]))) return false;
    if (kind === 'market' && (!row[0].startsWith('market-') || !['İstanbul', 'İzmir', 'Konya'].includes(row[3]))) return false;
    if (market && (!Array.isArray(row[11]) || row[11].some(day => !marketWeekdays.includes(day))
      || new Set(row[11]).size !== row[11].length)) return false;
    if (kind === 'library' && (!row[0].startsWith('library-') || !row[7] || !row[10])) return false;
    ids.add(row[0]);
    cities.add(row[3]);
  }
  return cities.size === cityCount;
}

export function toPlace([id, latitude, longitude, province, district, operator, address, sources, name, kind, sourceDate, marketDays]: DirectoryRow) {
  return { id, latitude, longitude, province, district, operator, name, address, sources, kind, sourceDate, marketDays, hours: marketDays?.join(', ') ?? '',
    keywords: slugify([name, operator, kind, province, district, address, ...(marketDays ?? [])].join(' ')) };
}

const tr = new Intl.Collator('tr', { sensitivity: 'base' });
export function options(items: DirectoryPlace[], key: 'province' | 'district' | 'operator' | 'kind') {
  return [...new Set(items.map(item => item[key]))].sort(tr.compare);
}
export function findPlaces(items: DirectoryPlace[], filters: typeof initialFilters, position: Coordinate | null) {
  const words = slugify(filters.search).split('-').filter(Boolean);
  const rows = items.filter(c =>
    (!filters.province || c.province === filters.province)
    && (!filters.district || c.district === filters.district)
    && (!filters.operator || c.operator === filters.operator)
    && (!filters.kind || c.kind === filters.kind)
    && (!filters.day || c.marketDays?.includes(filters.day))
    && words.every(word => c.keywords.includes(word))
  ).map(point => ({
    point, distance: position ? haversineDistanceMeters(position, [point.latitude, point.longitude]) : null,
  }));
  return position ? rows.sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0)) : rows;
}

export function directoryTransitPoints(items: DirectoryPlace[]): TransitMapPoint[] {
  return items.map(({ id, name, operator, kind, latitude, longitude, district, province, address, marketDays }) => ({
    id, name, latitude, longitude, canRoute: true,
    address: [kind, marketDays ? marketDays.join(', ') : (id.startsWith('taxi-') || id.startsWith('library-')) ? '' : operator, address, district, province].filter(Boolean).join(' · '),
  }));
}
