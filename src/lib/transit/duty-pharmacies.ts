import type { Coordinate } from './contracts.ts';
import { haversineDistanceMeters } from './distance.ts';
export { formatTransitDistance as formatDutyPharmacyDistance } from './distance.ts';

export type DutyPharmacy = {
  id: string;
  startsAt?: number;
  endsAt?: number;
  dutyStatus?: 'active' | 'upcoming';
  name: string;
  province: string;
  district: string;
  address: string;
  phone: string | null;
  alternatePhone?: string;
  opensAt: string | null;
  closesAt: string | null;
  latitude: number | null;
  longitude: number | null;
};

export type DutyPharmacyCollection = {
  pharmacies: DutyPharmacy[];
  provinces?: string[];
  attribution?: string;
  automaticStatus: 'available' | 'unavailable' | null;
};

const localTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/u;
const maxNearbyDistanceMeters = 10_000;
const maxNearbyPharmacies = 10;

export const dutyPharmacyMapUrl = '/yol-tarifi?katman=eczaneler';
export const dutyPharmacyFinderUrl = '/nobetci-eczaneler';

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function field(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function time(value: unknown): string | null {
  const label = field(value);
  return localTime.test(label) ? label : null;
}

export function hasDutyPharmacyCoordinates(pharmacy: DutyPharmacy): pharmacy is DutyPharmacy & { latitude: number; longitude: number } {
  return typeof pharmacy.latitude === 'number' && pharmacy.latitude >= 35.5 && pharmacy.latitude <= 42.5
    && typeof pharmacy.longitude === 'number' && pharmacy.longitude >= 25.5 && pharmacy.longitude <= 45;
}

export function nearestDutyPharmacies(pharmacies: readonly DutyPharmacy[], position: Coordinate) {
  return pharmacies.filter(hasDutyPharmacyCoordinates)
    .map((pharmacy) => ({ pharmacy, distance: haversineDistanceMeters(position, [pharmacy.latitude, pharmacy.longitude]) }))
    .filter(({ distance }) => distance <= maxNearbyDistanceMeters)
    .sort((a, b) => a.distance - b.distance || a.pharmacy.name.localeCompare(b.pharmacy.name, 'tr'))
    .slice(0, maxNearbyPharmacies);
}

export function parseDutyPharmacies(payload: unknown): DutyPharmacyCollection | null {
  const collection = record(payload);
  const rows = collection?.pharmacies;
  if (!Array.isArray(rows)) return null;

  const pharmacies = new Map<string, DutyPharmacy>();
  const shifts = new Map<string, DutyPharmacy>();
  for (const item of rows) {
    const row = record(item);
    if (!row) continue;
    const pharmacy: DutyPharmacy = {
      id: field(row.id), name: field(row.name), province: field(row.province), district: field(row.district), address: field(row.address),
      phone: field(row.phone) || null, opensAt: time(row.opensAt), closesAt: time(row.closesAt),
      latitude: typeof row.latitude === 'number' ? row.latitude : null,
      longitude: typeof row.longitude === 'number' ? row.longitude : null,
    };
    if (!pharmacy.id || !pharmacy.name || !pharmacy.province || !pharmacy.district || !pharmacy.address || pharmacies.has(pharmacy.id)) continue;
    if (pharmacy.id.startsWith('ea-')) {
      const { startsAt, endsAt } = row;
      if (typeof startsAt !== 'number' || typeof endsAt !== 'number' ||
        !Number.isSafeInteger(startsAt) || !Number.isSafeInteger(endsAt) ||
        startsAt >= endsAt || endsAt * 1000 <= Date.now() || endsAt > 253402300799) continue;
      pharmacy.startsAt = startsAt;
      pharmacy.endsAt = endsAt;
      pharmacy.dutyStatus = startsAt * 1000 > Date.now() ? 'upcoming' : 'active';
    }
    if (!hasDutyPharmacyCoordinates(pharmacy)) {
      pharmacy.latitude = null;
      pharmacy.longitude = null;
    }
    if (pharmacy.startsAt && hasDutyPharmacyCoordinates(pharmacy)) {
      const key = JSON.stringify([pharmacy.province, pharmacy.district, pharmacy.name.toLocaleUpperCase('tr-TR'),
        pharmacy.latitude, pharmacy.longitude, pharmacy.startsAt, pharmacy.endsAt]);
      const existing = shifts.get(key);
      if (existing) {
        if (!existing.phone) existing.phone = pharmacy.phone;
        else if (pharmacy.phone && pharmacy.phone !== existing.phone) existing.alternatePhone = pharmacy.phone;
        continue;
      }
      if (field(row.alternatePhone)) pharmacy.alternatePhone = field(row.alternatePhone);
      shifts.set(key, pharmacy);
    }
    pharmacies.set(pharmacy.id, pharmacy);
  }
  if (rows.length && !pharmacies.size) return null;
  const status = collection?.automaticStatus;
  const provinces = collection?.provinces;
  return {
    pharmacies: [...pharmacies.values()],
    ...(Array.isArray(provinces) && { provinces: provinces.map(field).filter(Boolean) }),
    ...(field(collection?.attribution) && { attribution: field(collection?.attribution) }),
    automaticStatus: status === 'available' || status === 'unavailable' ? status : null,
  };
}

const dateTime = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
});

export function dutyScheduleLabel(pharmacy: DutyPharmacy) {
  const { startsAt, endsAt, dutyStatus } = pharmacy;
  if (!startsAt || !endsAt) return formatDutyPharmacyHours(pharmacy.opensAt, pharmacy.closesAt) ?? 'Nöbet saatini telefonla doğrulayın';
  const state = dutyStatus === 'active' ? 'Şu an nöbette' : 'Planlanan nöbet';
  return state + ' · ' + dateTime.format(startsAt * 1000) + ' – ' + dateTime.format(endsAt * 1000);
}

export function formatDutyPharmacyHours(opensAt: string | null, closesAt: string | null): string | null {
  if (opensAt && closesAt) return `${opensAt}–${closesAt}${closesAt <= opensAt ? ' (ertesi gün)' : ''}`;
  if (opensAt) return `Açılış ${opensAt}`;
  return closesAt ? `Kapanış ${closesAt}` : null;
}
