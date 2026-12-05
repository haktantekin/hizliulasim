export type ToiletSource = 'ibb' | 'osm' | 'hospital';
export type ToiletFlag = 'yes' | 'no' | 'unknown';
export const maxToiletDirectoryRecords = 51_000; // Allow locally reviewed facilities alongside the CMS's 50,000 records.

export interface Toilet {
  id: string;
  name: string;
  lat: number;
  lng: number;
  city: string | null;
  district: string | null;
  kind: 'public' | 'mosque' | 'shopping' | 'fuel' | 'transport' | 'park' | 'hospital' | 'other';
  fee: ToiletFlag;
  access: 'yes' | 'customers' | 'permissive' | 'patients_visitors' | 'unknown';
  accessNote?: string;
  wheelchair: ToiletFlag | 'limited';
  openingHours: string | null;
  changingTable: ToiletFlag;
  source: ToiletSource;
  sourceUrl: string;
  status: 'active' | 'seasonal' | 'unknown';
}

export interface ToiletSourceState {
  updatedAt: string | null;
  status: 'current' | 'stale' | 'unavailable';
  count: number;
}

export interface ToiletEnvelope {
  schemaVersion: 1;
  updatedAt: string | null;
  sources: Record<'ibb' | 'osm', ToiletSourceState> & { hospital?: ToiletSourceState };
  toilets: Toilet[];
  metadata?: { storage: 'database'; stale: boolean };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max
    && !/[\u0000-\u001f\u007f]/u.test(value);
}

function nullableText(value: unknown, max: number): value is string | null {
  return value === null || text(value, max);
}

function date(value: unknown): value is string | null {
  return value === null || (typeof value === 'string' && value.length <= 40 && Number.isFinite(Date.parse(value)));
}

function oneOf(value: unknown, allowed: readonly string[]): boolean {
  return typeof value === 'string' && allowed.includes(value);
}

export function isTurkeyCoordinate(lat: unknown, lng: unknown): lat is number {
  return typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)
    && lat >= 35.5 && lat <= 42.5 && lng >= 25.5 && lng <= 45;
}

function validSourceUrl(value: unknown, source: ToiletSource): value is string {
  if (!text(value, 512)) return false;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
    if (source === 'hospital') return url.hostname === 'saglik.gov.tr' || url.hostname.endsWith('.saglik.gov.tr');
    return source === 'osm'
      ? url.hostname === 'www.openstreetmap.org' && /^\/(node|way|relation)\/\d+$/u.test(url.pathname)
      : url.hostname === 'data.ibb.gov.tr' && url.pathname.startsWith('/dataset/');
  } catch {
    return false;
  }
}

function isToilet(value: unknown): value is Toilet {
  if (!isRecord(value) || !oneOf(value.source, ['ibb', 'osm', 'hospital'])) return false;
  const source = value.source as ToiletSource;
  return text(value.id, 128) && value.id.startsWith(`${source}:`) && text(value.name, 256)
    && isTurkeyCoordinate(value.lat, value.lng)
    && nullableText(value.city, 128) && nullableText(value.district, 128)
    && oneOf(value.kind, ['public', 'mosque', 'shopping', 'fuel', 'transport', 'park', 'hospital', 'other'])
    && (source !== 'hospital' || value.kind === 'hospital')
    && oneOf(value.fee, ['yes', 'no', 'unknown'])
    && oneOf(value.access, ['yes', 'customers', 'permissive', 'patients_visitors', 'unknown'])
    && (value.accessNote === undefined || text(value.accessNote, 400))
    && oneOf(value.wheelchair, ['yes', 'no', 'limited', 'unknown'])
    && nullableText(value.openingHours, 512) && oneOf(value.changingTable, ['yes', 'no', 'unknown'])
    && oneOf(value.status, ['active', 'seasonal', 'unknown']) && validSourceUrl(value.sourceUrl, source);
}

function parseSourceState(state: unknown, expectedCount: number): ToiletSourceState {
  if (!isRecord(state) || !date(state.updatedAt)
    || !oneOf(state.status, ['current', 'stale', 'unavailable']) || state.count !== expectedCount
    || (state.status === 'unavailable' ? expectedCount !== 0 : !state.updatedAt)) {
    throw new TypeError('Invalid toilet source state');
  }
  return { updatedAt: state.updatedAt, status: state.status as ToiletSourceState['status'], count: expectedCount };
}

/** Validate CMS and directory data before exposing it to the frontend. */
export function parseToiletEnvelope(value: unknown): ToiletEnvelope {
  if (!isRecord(value) || value.schemaVersion !== 1 || !date(value.updatedAt)
    || !isRecord(value.sources) || !Array.isArray(value.toilets) || value.toilets.length > maxToiletDirectoryRecords) {
    throw new TypeError('Invalid toilet dataset');
  }
  const counts = { ibb: 0, osm: 0, hospital: 0 };
  const ids = new Set<string>();
  for (const entry of value.toilets) {
    if (!isToilet(entry) || ids.has(entry.id)) throw new TypeError('Invalid toilet record');
    ids.add(entry.id);
    counts[entry.source]++;
  }
  const sources: ToiletEnvelope['sources'] = {
    ibb: parseSourceState(value.sources.ibb, counts.ibb),
    osm: parseSourceState(value.sources.osm, counts.osm),
  };
  if (value.sources.hospital !== undefined || counts.hospital > 0) {
    sources.hospital = parseSourceState(value.sources.hospital, counts.hospital);
  }
  const sourceDates = Object.values(sources).flatMap((state) => state.updatedAt ? [Date.parse(state.updatedAt)] : []);
  if (sourceDates.length
    ? value.updatedAt === null || Date.parse(value.updatedAt) !== Math.max(...sourceDates)
    : value.updatedAt !== null) throw new TypeError('Invalid toilet dataset date');
  return { schemaVersion: 1, updatedAt: value.updatedAt, sources, toilets: value.toilets as Toilet[] };
}
