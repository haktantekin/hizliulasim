import { slugify } from './slugify.ts';
import { haversineDistanceMeters } from './transit/distance.ts';
import type { Coordinate } from './transit/contracts.ts';
import type { TransitMapPoint } from './transit/points.ts';

const labels = {
  official: 'Resmî koordinat',
  candidate: 'Harita eşleşmesi · Konum teyit edilmeli',
  approximate: 'Yaklaşık konum',
  missing: 'Konum bilgisi yok',
};

export type CenterRow = {
  id: string; name: string; province: string; district: string;
  latitude: number | null; longitude: number | null; status: keyof typeof labels;
  address: string; phone: string; source: string; warning: string;
};

export const initialFilters = { province: '', district: '', location: '', search: '' };
export type HealthCenter = ReturnType<typeof toCenter>;

export function toCenter(row: CenterRow) {
  const { latitude, longitude, status, warning, name, district, province, address } = row;
  const kind = labels[status];
  const point = latitude !== null && longitude !== null && status !== 'missing'
    ? { ...row, latitude, longitude, hours: '', kind, access: warning, canRoute: status === 'official' && !warning }
    : undefined;
  return { ...row, kind, point, keywords: slugify([name, province, district, address, 'ASM aile sağlığı merkezi sağlık ocağı'].join(' ')) };
}

const collator = new Intl.Collator('tr', { sensitivity: 'base' });

export function options(items: HealthCenter[], key: 'province' | 'district') {
  return [...new Set(items.map(item => item[key]).filter(Boolean))].sort(collator.compare);
}

export function findCenters(centers: HealthCenter[], filters: typeof initialFilters, position: Coordinate | null) {
  const words = slugify(filters.search).split('-').filter(Boolean);
  return centers.filter(c =>
    (!filters.province || c.province === filters.province)
    && (!filters.district || c.district === filters.district)
    && (!filters.location || (filters.location === 'mapped' ? !!c.point : c.status === filters.location))
    && words.every(word => c.keywords.includes(word))
  ).map(center => ({
    center,
    distance: position && center.point ? haversineDistanceMeters(position, [center.point.latitude, center.point.longitude]) : null,
  })).sort((a, b) =>
    (a.distance ?? Infinity) - (b.distance ?? Infinity)
    || collator.compare(a.center.province, b.center.province)
    || collator.compare(a.center.district, b.center.district)
    || collator.compare(a.center.name, b.center.name));
}

export function clinicTransitPoints(centers: HealthCenter[]): TransitMapPoint[] {
  return centers.flatMap(({ point }) => {
    if (!point) return [];
    const { id, latitude, longitude, name, district, province, address, kind, warning, canRoute } = point;
    return [{ id, latitude, longitude, name, canRoute,
      address: [kind, warning, address, district, province].filter(Boolean).join(' · ') }];
  });
}
