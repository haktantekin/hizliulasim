import type { Coordinate } from './transit/contracts.ts';
import type { TransitMapPoint } from './transit/points.ts';
import { haversineDistanceMeters } from './transit/distance.ts';
import { slugify } from './slugify.ts';

export const venueCities = {
  istanbul: { label: 'İstanbul', center: [41.015, 28.979], bounds: [40.7, 27.9, 41.7, 30] },
  ankara: { label: 'Ankara', center: [39.9208, 32.8541], bounds: [38.67, 30.83, 40.77, 33.89] },
  izmir: { label: 'İzmir', center: [38.427, 27.135], bounds: [37.81, 26.19, 39.41, 28.55] },
} as const;
export type VenueCity = keyof typeof venueCities;
export const venueCityKeys = Object.keys(venueCities) as VenueCity[];

export function venueCity(value: unknown): VenueCity {
  return venueCityKeys.find(city => city === value) ?? 'istanbul';
}
export function cityAt(latitude: number, longitude: number) {
  return venueCityKeys.find(city => {
    const [south, west, north, east] = venueCities[city].bounds;
    return latitude >= south && latitude <= north && longitude >= west && longitude <= east;
  });
}

export const venueKinds = { cafe: 'Kafe', library: 'Kütüphane', coworking: 'Ortak çalışma alanı' } as const;
export const venueFeatures = {
  wifi: 'Wi-Fi',
  power: 'Priz',
  laptop: 'Laptopa uygun',
  quiet: 'Sessiz ortam',
} as const;
export type VenueKind = keyof typeof venueKinds;
export type Feature = keyof typeof venueFeatures;
export type View = 'cafes' | 'work';
export type Venue = Record<Feature, 'yes' | 'no' | 'unknown'> & {
  id: string;
  name: string;
  district: string;
  address: string;
  latitude: number;
  longitude: number;
  kind: VenueKind;
  hours: string;
  note: string;
};
export type VenueData = { version: 1; city?: VenueCity; updatedAt: string; items: Venue[]; source?: 'cms' | 'backup' };
export type Filters = {
  search: string;
  district: string;
  kind: VenueKind | '';
  features: Feature[];
  open: boolean;
};
export const emptyFilters: Filters = { search: '', district: '', kind: '', features: [], open: false };
export const venuePaths = { cafes: '/yakindaki-kafeler', work: '/calisilabilecek-mekanlar' };

export function venueListUrl(view: View, city: VenueCity) {
  return venuePaths[view] + (city === 'istanbul' ? '' : '?il=' + city);
}

export function venueMapPoints(
  items: Venue[], cafes: boolean, work: boolean, features: readonly Feature[], city: VenueCity = 'istanbul',
) {
  const points: Record<View, TransitMapPoint[]> = { cafes: [], work: [] };
  for (const p of items) {
    // Work takes precedence so a laptop-friendly cafe never gets two pins.
    const layer = work && inView(p, 'work') ? 'work' : cafes && inView(p, 'cafes') ? 'cafes' : null;
    if (!layer || !features.every(key => p[key] === 'yes')) continue;
    const amenities = (Object.keys(venueFeatures) as Feature[]).filter(key => p[key] === 'yes').map(key => venueFeatures[key]);
    points[layer].push({
      id: 'venue-' + p.id, name: p.name, latitude: p.latitude, longitude: p.longitude, canRoute: true,
      href: venueListUrl(layer, city),
      address: [venueKinds[p.kind], venueCities[city].label, p.district, p.address, ...amenities, p.note].filter(Boolean).join(' · '),
    });
  }
  return points;
}
const publicKeys = new Set([
  'name',
  'kind',
  'id',
  'latitude',
  'longitude',
  'district',
  'note',
  'address',
  'hours',
  ...Object.keys(venueFeatures),
]);

export function validVenueData(value: unknown, city: VenueCity = 'istanbul'): value is VenueData {
  const data = value as VenueData;
  if (
    data?.version !== 1 ||
    (data.city ?? 'istanbul') !== city ||
    typeof data.updatedAt !== 'string' ||
    !Number.isFinite(Date.parse(data.updatedAt)) ||
    !Array.isArray(data.items) ||
    data.items.length > 50000
  )
    return false;
  const ids = new Set<string>();
  for (const p of data.items) {
    if (
      !p ||
      typeof p.id !== 'string' ||
      !/^(?:(?:node|way|relation)-\d+|manual-[a-f0-9-]{36})$/.test(p.id) ||
      ids.has(p.id) ||
      typeof p.kind !== 'string' ||
      !Object.hasOwn(venueKinds, p.kind) ||
      !Number.isFinite(p.latitude) ||
      !Number.isFinite(p.longitude) ||
      cityAt(p.latitude, p.longitude) !== city ||
      ![p.name, p.address, p.note, p.hours, p.district].every(
        (v) => typeof v === 'string' && v.length <= 2000,
      ) ||
      !p.name.trim() ||
      !p.district.trim() ||
      Object.keys(p).some((k) => !publicKeys.has(k)) ||
      !(Object.keys(venueFeatures) as Feature[]).every((k) => ['unknown', 'yes', 'no'].includes(p[k]))
    )
      return false;
    ids.add(p.id);
  }
  return true;
}

export function inView(p: Venue, view: View) {
  if (view === 'cafes') return p.kind === 'cafe';
  return p.kind === 'cafe' ? p.laptop === 'yes' : p.laptop !== 'no';
}

const days = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const clock = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Istanbul',
  hourCycle: 'h23',
});
export function istanbulClock(date: Date) {
  const parts = clock.formatToParts(date);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return {
    day: days.indexOf(part('weekday').slice(0, 2)),
    minute: Number(part('hour')) * 60 + Number(part('minute')),
  };
}

// Interpret only unambiguous weekly ranges. Holidays and exceptions stay unclassified.
export function openAt(raw: string, now: ReturnType<typeof istanbulClock>): boolean | null {
  if (!raw) return null;
  if (raw === '24/7') return true;
  let open = false;
  const covered = new Set<number>();
  for (const clause of raw.split(';')) {
    const m =
      /^(?:(Mo|Tu|We|Th|Fr|Sa|Su)(?:-(Mo|Tu|We|Th|Fr|Sa|Su))?\s+)?(off|closed|([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-4]):([0-5]\d))$/.exec(
        clause.trim(),
      );
    if (!m || (m[6] === '24' && m[7] !== '00')) return null;
    const first = m[1] ? days.indexOf(m[1]) : 0;
    const last = m[2] ? days.indexOf(m[2]) : m[1] ? first : 6;
    const from = Number(m[4]) * 60 + Number(m[5]),
      end = Number(m[6]) * 60 + Number(m[7]);
    if (from === end) return null;
    for (let k = 0; k <= (last - first + 7) % 7; k++) {
      const day = (first + k) % 7;
      if (covered.has(day)) return null;
      covered.add(day);
      if (!m[4]) continue;
      if (now.day === day && now.minute >= from && (end < from || now.minute < end)) open = true;
      if (end < from && (day + 1) % 7 === now.day && now.minute < end) open = true;
    }
  }
  return open;
}

export function hoursText(raw: string) {
  const tr = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
  return raw === '24/7'
    ? '24 saat açık'
    : raw
        .replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su)\b/g, (d) => tr[days.indexOf(d)])
        .replace(/\b(off|closed)\b/g, 'kapalı');
}

export function prepareVenues(items: Venue[], view: View, city: VenueCity = 'istanbul') {
  return items
    .filter((p) => inView(p, view))
    .sort((a, b) => a.name.localeCompare(b.name, 'tr'))
    .map((v) => ({
      ...v,
      province: venueCities[city].label,
      kind: venueKinds[v.kind],
      category: v.kind,
      search: slugify([v.name, v.address, v.district, venueCities[city].label].join(' ')),
      hours: hoursText(v.hours),
      schedule: v.hours,
    }));
}
export function findVenues(
  items: ReturnType<typeof prepareVenues>,
  filters: Filters,
  position: Coordinate | null,
  now: Date | null,
) {
  const terms = slugify(filters.search).split('-').filter(Boolean);
  const time = now ? istanbulClock(now) : null;
  const rows = [];
  for (const p of items) {
    if (
      (filters.district && p.district !== filters.district) ||
      (filters.kind && p.category !== filters.kind) ||
      !filters.features.every((key) => p[key] === 'yes') ||
      !terms.every((t) => p.search.includes(t))
    )
      continue;
    if (filters.open && (!time || openAt(p.schedule, time) !== true)) continue;
    rows.push({
      point: p,
      distance: position ? haversineDistanceMeters(position, [p.latitude, p.longitude]) : null,
    });
  }
  return position ? rows.sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0)) : rows;
}
