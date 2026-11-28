import type { ISPARKPark, ISPARKParkDetay } from '../types/ispark.ts';

export const ISPARK_FETCHED_AT_HEADER = 'x-ispark-fetched-at';

type IsparkSnapshot = {
  fetchedAt: string;
  parks: ISPARKPark[];
  details: Record<string, ISPARKParkDetay | null>;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasParkFields(value: Record<string, unknown>) {
  return typeof value.parkID === 'number' && Number.isSafeInteger(value.parkID) && value.parkID > 0
    && typeof value.parkName === 'string' && value.parkName.trim() !== ''
    && ['capacity', 'emptyCapacity', 'freeTime'].every((key) => Number.isSafeInteger(value[key]))
    && ['lat', 'lng', 'workHours', 'parkType', 'district'].every((key) => typeof value[key] === 'string');
}

function isPark(value: unknown): value is ISPARKPark {
  return isObject(value) && hasParkFields(value) && (value.isOpen === 0 || value.isOpen === 1);
}

function isDetail(value: unknown, id: number): value is ISPARKParkDetay {
  return isObject(value) && hasParkFields(value) && value.parkID === id
    && Number.isFinite(value.monthlyFee)
    && ['locationName', 'updateDate', 'tariff', 'address', 'areaPolygon'].every((key) => typeof value[key] === 'string');
}

function parseSnapshot(value: unknown): IsparkSnapshot {
  if (!isObject(value) || value.schemaVersion !== 1 || typeof value.fetchedAt !== 'string'
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|\+00:00)$/.test(value.fetchedAt)
    || !Number.isFinite(Date.parse(value.fetchedAt)) || !Array.isArray(value.parks) || !value.parks.length
    || !value.parks.every(isPark) || !isObject(value.details)) {
    throw new Error('İSPARK CMS paketi geçersiz.');
  }
  const details: Record<string, ISPARKParkDetay | null> = {};
  for (const park of value.parks) {
    const id = String(park.parkID);
    const detail: unknown = value.details[id];
    if (Object.hasOwn(details, id) || (detail !== null && !isDetail(detail, park.parkID))) {
      throw new Error(`İSPARK CMS otopark detayı geçersiz (${id}).`);
    }
    details[id] = detail;
  }
  if (Object.keys(value.details).length !== value.parks.length
    || !Object.values(details).some((detail) => detail && (detail.tariff.trim() || detail.monthlyFee > 0))) {
    throw new Error('İSPARK CMS detay listesi eksik.');
  }
  return { fetchedAt: value.fetchedAt, parks: value.parks, details };
}

export async function readIsparkSnapshot(baseUrl: string, fetchImpl: typeof fetch = fetch): Promise<IsparkSnapshot> {
  const base = new URL(`${baseUrl.replace(/\/+$/, '')}/`);
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) {
    throw new Error('İSPARK CMS paketi HTTPS adresi gerektirir.');
  }
  const errors = [];
  for (const filename of ['current.json', 'previous.json']) {
    try {
      const response = await fetchImpl(new URL(filename, base), { signal: AbortSignal.timeout(4_000) });
      if (!response.ok) throw new Error(`İSPARK CMS ${filename} HTTP ${response.status}`);
      return parseSnapshot(await response.json());
    } catch (error) {
      errors.push(error);
    }
  }
  throw new AggregateError(errors, 'Doğrulanmış İSPARK CMS paketi bulunamadı.');
}
