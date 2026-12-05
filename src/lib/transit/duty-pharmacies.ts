import type { Coordinate } from './contracts.ts';
import { haversineDistanceMeters } from './distance.ts';

export type DutyPharmacy = {
  id: string;
  name: string;
  province: string;
  district: string;
  address: string;
  phone: string | null;
  opensAt: string | null;
  closesAt: string | null;
  latitude: number | null;
  longitude: number | null;
};

export type DutyPharmacyCollection = {
  pharmacies: DutyPharmacy[];
  automaticStatus: 'available' | 'unavailable' | null;
};

const localTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/u;
const maxNearbyDistanceMeters = 10_000;
const maxNearbyPharmacies = 10;
const meters = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
const kilometers = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });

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
    if (!hasDutyPharmacyCoordinates(pharmacy)) {
      pharmacy.latitude = null;
      pharmacy.longitude = null;
    }
    pharmacies.set(pharmacy.id, pharmacy);
  }
  if (rows.length && !pharmacies.size) return null;
  const status = collection?.automaticStatus;
  return { pharmacies: [...pharmacies.values()], automaticStatus: status === 'available' || status === 'unavailable' ? status : null };
}

export function formatDutyPharmacyHours(opensAt: string | null, closesAt: string | null): string | null {
  if (opensAt && closesAt) return `${opensAt}–${closesAt}${closesAt <= opensAt ? ' (ertesi gün)' : ''}`;
  if (opensAt) return `Açılış ${opensAt}`;
  return closesAt ? `Kapanış ${closesAt}` : null;
}

export function formatDutyPharmacyDistance(distanceMeters: number): string {
  return distanceMeters < 1_000 ? `${meters.format(distanceMeters)} m` : `${kilometers.format(distanceMeters / 1_000)} km`;
}
