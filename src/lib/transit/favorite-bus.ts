import type { IETTDurakDetay } from '../../types/iett.ts';
import { parseSavedTransitStop, type SavedTransitStop } from './saved-transit.ts';
import { directionKey, directionLabel } from './stop-directions.ts';

export type FavoriteBus = SavedTransitStop & { stopCode: string; lineCode: string; direction: string };

export function busFavoriteId(stopCode: string, lineCode: string, direction: string) {
  return ['bus', stopCode, lineCode, direction].join(':');
}

export function validDirection(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 140 && value.trim() === value &&
    !/[\p{Cc}]/u.test(value) && !!directionKey(value) && directionKey(value) !== 'yon bilgisi yok';
}

// The existing device and account stores both round-trip the stop ID, name, code and coordinates.
export function readFavoriteBus(stop: SavedTransitStop): FavoriteBus | null {
  const match = /^bus:(\d{1,12}):([0-9A-ZÇĞİÖŞÜ-]{1,32}):(.+)$/u.exec(stop.id);
  if (!match || stop.stopCode !== match[1] || !validDirection(match[3])) return null;
  return { ...stop, stopCode: match[1], lineCode: match[2], direction: match[3] };
}

export function splitBusFavorites(stops: SavedTransitStop[]) {
  const buses: FavoriteBus[] = [];
  const regular: SavedTransitStop[] = [];
  for (const stop of stops) {
    const bus = readFavoriteBus(stop);
    if (bus) buses.push(bus);
    else regular.push(stop);
  }
  return { buses, regular };
}

export function busChoices(lineCode: string, rows: IETTDurakDetay[]) {
  const choices = new Map<string, FavoriteBus>();
  for (const row of [...rows].sort((a, b) => a.SIRANO - b.SIRANO)) {
    if (row.HATKODU !== lineCode || !row.YON_ADI?.trim()) continue;
    const direction = directionLabel(row.YON_ADI.replace(/\s+/g, ' '));
    const stop = parseSavedTransitStop({
      id: busFavoriteId(row.DURAKKODU, lineCode, direction), stopCode: row.DURAKKODU,
      name: row.DURAKADI, latitude: row.YKOORDINATI, longitude: row.XKOORDINATI,
    });
    const bus = stop && readFavoriteBus(stop);
    if (bus) choices.set(bus.id, bus);
  }
  return [...choices.values()];
}
