import type { NearbyDeparturesStop } from './nearby-departures-contract.ts';
import { coordinatesInRouteSearchArea } from './route-search-area.ts';
import type { PlannerLocation } from './share-url.ts';

export type TransitShortcut = 'home' | 'work';

export interface SavedTransitStop extends PlannerLocation {
  id: string;
  stopCode?: string;
}

export interface SavedTransit {
  places: Partial<Record<TransitShortcut, PlannerLocation>>;
  stops: SavedTransitStop[];
}

export type AccountSavedTransitChange =
  | { action: 'set-place'; shortcut: TransitShortcut; location: PlannerLocation | null }
  | { action: 'save-stop'; stop: SavedTransitStop }
  | { action: 'remove-stop'; id: string };

export const accountSavedTransitQueryKey = ['account-saved-transit'] as const;

export function getFavoriteStopId({ stopId, stopCode }: Pick<NearbyDeparturesStop, 'stopId' | 'stopCode'>): string {
  const code = stopCode?.trim();
  return code ? `code:${code}` : `stop:${stopId.trim()}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseSavedTransitLocation(value: unknown): PlannerLocation | null {
  if (!isRecord(value)) return null;
  const { name, latitude, longitude } = value;
  if (typeof name !== 'string' || !name.trim() || typeof latitude !== 'number' || typeof longitude !== 'number'
    || !coordinatesInRouteSearchArea(latitude, longitude)) return null;
  return { name: name.trim(), latitude, longitude };
}

export function parseSavedTransitStop(value: unknown): SavedTransitStop | null {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id.trim()) return null;
  const location = parseSavedTransitLocation(value);
  if (!location) return null;
  const stopCode = typeof value.stopCode === 'string' ? value.stopCode.trim() : '';
  return { ...location, id: value.id.trim(), ...(stopCode ? { stopCode } : {}) };
}

export function parseSavedTransit(raw: string | null): SavedTransit {
  try {
    return readSavedTransit(raw === null ? null : JSON.parse(raw));
  } catch {
    return { places: {}, stops: [] };
  }
}

export function readSavedTransit(payload: unknown): SavedTransit {
  const places: SavedTransit['places'] = {};
  const stops = new Map<string, SavedTransitStop>();
  if (!isRecord(payload)) return { places, stops: [] };

  if (isRecord(payload.places)) {
    const home = parseSavedTransitLocation(payload.places.home);
    const work = parseSavedTransitLocation(payload.places.work);
    if (home) places.home = home;
    if (work) places.work = work;
  }
  if (Array.isArray(payload.stops)) {
    for (const item of payload.stops) {
      const stop = parseSavedTransitStop(item);
      if (stop) stops.set(stop.id, stop);
    }
  }
  return { places, stops: [...stops.values()] };
}
