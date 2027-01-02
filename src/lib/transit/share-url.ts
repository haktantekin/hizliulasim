import type { IETTDurak } from '../../types/iett.ts';
import type { RoutePreference, RouteTravelMode } from './contracts.ts';
import { isMobility } from './mobility.ts';
import { parseInstant } from './iso-time.ts';
import { canonicalizeRouteCoordinates, coordinatesInRouteSearchArea } from './route-search-area.ts';

export interface PlannerLocation {
  name: string;
  latitude: number;
  longitude: number;
}

export interface ShareablePlannerState {
  origin: PlannerLocation;
  destination: PlannerLocation;
  departureAt: string;
  arrivalAt?: string;
  preference: RoutePreference;
  travelMode: RouteTravelMode;
  selectedAlternative?: number;
}

export type InitialPlannerState = Partial<ShareablePlannerState> & { destinationQuery?: string };

const maxLabelLength = 120;
const invalidLabelCharacters = /[\p{Cc}\uFFFD]/u;
const coordinatePair = /^(\d{1,2}(?:\.\d{1,5})?),(\d{1,2}(?:\.\d{1,5})?)$/u;
// The default router returns at most three alternatives.
const maxAlternativeIndex = 2;

function getSingleParam(params: URLSearchParams, key: string): string | undefined {
  const values = params.getAll(key);
  return values.length === 1 ? values[0] : undefined;
}

function isPreference(value: string | undefined): value is RoutePreference {
  return value === 'fastest' || value === 'less-walking' || value === 'fewer-transfers' || isMobility(value);
}

function isTravelMode(value: string | undefined): value is RouteTravelMode {
  return value === 'transit' || value === 'walking' || value === 'bus' || value === 'metro' || value === 'minibus';
}

function isAlternativeIndex(value: number | undefined): value is number {
  return value !== undefined && Number.isInteger(value) && value >= 0 && value <= maxAlternativeIndex;
}

function readArrivalAt(value: string | undefined): string | undefined {
  const arrival = parseInstant(value);
  if (!Number.isFinite(arrival)) return undefined;
  const canonical = new Date(arrival).toISOString();
  return canonical.length === 24 ? canonical : undefined;
}

function readLocation(
  params: URLSearchParams, key: 'o' | 'd', fallbackName: string,
): PlannerLocation | undefined {
  const raw = getSingleParam(params, key);
  const match = raw && coordinatePair.exec(raw);
  if (!match || match[0] !== raw) return undefined;
  const latitude = Number(match[1]);
  const longitude = Number(match[2]);
  if (!coordinatesInRouteSearchArea(latitude, longitude)) return undefined;

  const label = getSingleParam(params, `${key}n`);
  const name = label && label.length <= maxLabelLength * 2 && !invalidLabelCharacters.test(label)
    && [...label].length <= maxLabelLength ? label.trim() : '';
  return { name: name || fallbackName, latitude, longitude };
}

function writeLocation(params: URLSearchParams, key: 'o' | 'd', location: PlannerLocation) {
  const { name, latitude, longitude } = location;
  const pair = canonicalizeRouteCoordinates(latitude, longitude);
  if (!pair) return;
  params.set(key, pair.join(','));
  const label = [...name.trim()].slice(0, maxLabelLength).join('').trimEnd();
  if (label && !invalidLabelCharacters.test(label)) params.set(`${key}n`, label);
}

export function buildTransitPlannerUrl(state: ShareablePlannerState): string {
  const params = new URLSearchParams();
  writeLocation(params, 'o', state.origin);
  writeLocation(params, 'd', state.destination);
  if (isPreference(state.preference)) params.set('p', state.preference);
  if (isTravelMode(state.travelMode)) params.set('m', state.travelMode);
  if (isAlternativeIndex(state.selectedAlternative)) params.set('a', String(state.selectedAlternative));
  const arrivalAt = readArrivalAt(state.arrivalAt);
  if (arrivalAt) params.set('by', arrivalAt);
  const query = params.toString();
  return query ? `/yol-tarifi?${query}` : '/yol-tarifi';
}

export function buildTransitPlannerStopOriginUrl(
  stop: Pick<IETTDurak, 'SDPICARETNO' | 'SDURAKADI' | 'YKOORDINATI' | 'XKOORDINATI'>,
): string | null {
  const name = stop.SDURAKADI.trim().replace(/\s+durağ[ıiİ]$/iu, '');
  const code = stop.SDPICARETNO;
  if (!name || invalidLabelCharacters.test(name) || !/^\d{1,12}$/u.test(code)) return null;

  // Keep the stop code visible even if a long name needs shortening.
  const suffix = ` Durağı (${code})`;
  const label = [...name].slice(0, maxLabelLength - suffix.length).join('').trimEnd() + suffix;
  const params = new URLSearchParams();
  writeLocation(params, 'o', { name: label, latitude: stop.YKOORDINATI, longitude: stop.XKOORDINATI });
  return params.has('o') ? `/yol-tarifi?${params.toString()}` : null;
}

export function buildTransitPlannerDestinationUrl(destination: PlannerLocation, { locateOrigin = false } = {}): string {
  const params = new URLSearchParams();
  writeLocation(params, 'd', destination);
  if (!params.has('d')) return '/yol-tarifi';
  if (locateOrigin) params.set('from', 'location');
  return `/yol-tarifi?${params}`;
}

export function buildTransitPlannerSearchUrl(query: string): string {
  return `/yol-tarifi?${new URLSearchParams({ q: query.trim(), from: 'location' })}`;
}

export function parseTransitPlannerUrl(params: URLSearchParams): InitialPlannerState & { locateOrigin?: true } {
  const state: ReturnType<typeof parseTransitPlannerUrl> = {};
  const origin = readLocation(params, 'o', 'Başlangıç');
  const destination = readLocation(params, 'd', 'Hedef');
  const query = getSingleParam(params, 'q')?.trim();
  const preference = getSingleParam(params, 'p');
  const travelMode = getSingleParam(params, 'm');
  const alternative = getSingleParam(params, 'a');
  const arrivalAt = readArrivalAt(getSingleParam(params, 'by'));
  if (origin) state.origin = origin;
  if (destination) state.destination = destination;
  if (!params.has('d') && query && query.length >= 2 && query.length <= 100 && !invalidLabelCharacters.test(query)) {
    state.destinationQuery = query;
  }
  if (!origin && (destination || state.destinationQuery) && getSingleParam(params, 'from') === 'location') {
    state.locateOrigin = true;
  }
  if (isPreference(preference)) state.preference = preference;
  if (isTravelMode(travelMode)) state.travelMode = travelMode;
  if (arrivalAt) state.arrivalAt = arrivalAt;
  if (alternative && /^\d$/u.test(alternative) && isAlternativeIndex(Number(alternative))) {
    state.selectedAlternative = Number(alternative);
  }
  return state;
}
