import type { Coordinate, TransitTransfer } from './contracts.ts';
import { isServiceDate } from './iso-time.ts';
import { coordinatesInRouteSearchArea } from './route-search-area.ts';

export type TransitPilotMode = 'metro' | 'minibus';

export interface TransitPilotStop {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  elapsedSeconds: number;
}

export interface TransitPilotDirection {
  stops: TransitPilotStop[];
  /** Monday first, in GTFS seconds after local midnight. */
  departures: number[][];
  geometry?: Coordinate[];
}

export interface TransitPilotRoute {
  id: string;
  mode: TransitPilotMode;
  name: string;
  lineCode: string;
  source: string;
  directions: TransitPilotDirection[];
}

export interface TransitPilot {
  schemaVersion: 1;
  validThrough: string;
  routes: TransitPilotRoute[];
  transfers: TransitTransfer[];
}

const routeIdPattern = /^[a-z0-9][a-z0-9_-]{0,63}$/u;
const pilotStopPattern = /^pilot:(?:metro|minibus):[a-z0-9][a-z0-9:_-]{0,95}$/u;
const transferStopPattern = /^[a-zA-Z0-9][a-zA-Z0-9:_.-]{0,127}$/u;
const maxJourneySeconds = 4 * 3600;
const maxServiceSeconds = 48 * 3600 - 1;

function recordWithKeys(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every((key) => keys.includes(key));
}

function isText(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= maxLength
    && value.trim() === value && !/[\p{Cc}\p{Cf}]/u.test(value);
}

function isInteger(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

function isCoordinate(latitude: unknown, longitude: unknown): boolean {
  return typeof latitude === 'number' && typeof longitude === 'number'
    && coordinatesInRouteSearchArea(latitude, longitude);
}

function isPoint(value: unknown): value is Coordinate {
  return Array.isArray(value) && value.length === 2 && isCoordinate(value[0], value[1]);
}

function isSource(value: unknown): value is string {
  if (!isText(value, 512) || !URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === 'https:' && !url.username && !url.password;
}

function isStop(value: unknown, mode: TransitPilotMode): value is TransitPilotStop {
  return recordWithKeys(value, ['id', 'name', 'latitude', 'longitude', 'elapsedSeconds'])
    && typeof value.id === 'string' && pilotStopPattern.test(value.id) && value.id.startsWith(`pilot:${mode}:`)
    && isText(value.name, 128) && isCoordinate(value.latitude, value.longitude)
    && isInteger(value.elapsedSeconds, 0, maxJourneySeconds);
}

function isDirection(value: unknown, mode: TransitPilotMode): value is TransitPilotDirection {
  if (!recordWithKeys(value, ['stops', 'departures', 'geometry'])) return false;
  const { stops, departures, geometry } = value;
  if (!Array.isArray(stops) || stops.length < 2 || stops.length > 100
    || !stops.every((stop) => isStop(stop, mode)) || new Set(stops.map(({ id }) => id)).size !== stops.length
    || stops[0].elapsedSeconds !== 0
    || !stops.every(({ elapsedSeconds }, index) => index === 0 || elapsedSeconds > stops[index - 1].elapsedSeconds)) return false;

  const lastDeparture = maxServiceSeconds - stops[stops.length - 1].elapsedSeconds;
  return Array.isArray(departures) && departures.length === 7
    && departures.every((day) => Array.isArray(day) && day.length <= 720
      && day.every((seconds, index) => isInteger(seconds, 0, lastDeparture) && (index === 0 || seconds > day[index - 1])))
    && departures.some((day) => day.length > 0)
    && (geometry === undefined
      || (Array.isArray(geometry) && geometry.length >= 2 && geometry.length <= 2048 && geometry.every(isPoint)));
}

function isRoute(value: unknown): value is TransitPilotRoute {
  if (!recordWithKeys(value, ['id', 'mode', 'name', 'lineCode', 'source', 'directions'])) return false;
  const { id, mode, name, lineCode, source, directions } = value;
  if (typeof id !== 'string' || !routeIdPattern.test(id) || (mode !== 'metro' && mode !== 'minibus')
    || !isText(name, 160) || !isText(lineCode, 24) || !isSource(source)
    || !Array.isArray(directions) || directions.length === 0 || directions.length > 2
    || !directions.every((direction) => isDirection(direction, mode))) return false;
  return new Set(directions.map(({ stops }) => stops.map(({ id }) => id).join('\0'))).size === directions.length;
}

function isTransfer(value: unknown): value is TransitTransfer {
  if (!recordWithKeys(value, ['fromStopId', 'toStopId', 'distanceMeters', 'seconds', 'evidence'])) return false;
  const { fromStopId, toStopId, distanceMeters, seconds, evidence } = value;
  return typeof fromStopId === 'string' && transferStopPattern.test(fromStopId)
    && typeof toStopId === 'string' && transferStopPattern.test(toStopId) && fromStopId !== toStopId
    && isInteger(distanceMeters, 0, 350) && isInteger(seconds, Math.ceil(distanceMeters / 1.1) + 60, 3600)
    && recordWithKeys(evidence, ['type', 'reference'])
    && (evidence.type === 'source' || evidence.type === 'cms' || evidence.type === 'manual')
    && isText(evidence.reference, 512) && Buffer.byteLength(evidence.reference) <= 512;
}

export function parseTransitPilot(value: unknown): TransitPilot {
  if (!recordWithKeys(value, ['schemaVersion', 'validThrough', 'routes', 'transfers'])
    || value.schemaVersion !== 1 || !isServiceDate(value.validThrough) || !Array.isArray(value.routes)
    || value.routes.length === 0 || value.routes.length > 12 || !value.routes.every(isRoute)
    || !Array.isArray(value.transfers) || value.transfers.length > 128 || !value.transfers.every(isTransfer)) {
    throw new TypeError('Invalid transit pilot data');
  }

  const { validThrough, routes, transfers } = value;
  if (new Set(routes.map(({ id }) => id)).size !== routes.length) throw new TypeError('Duplicate transit pilot route');

  const stops = new Map<string, TransitPilotStop>();
  for (const { directions } of routes) {
    for (const direction of directions) {
      for (const stop of direction.stops) {
        const known = stops.get(stop.id);
        if (known && (known.name !== stop.name || known.latitude !== stop.latitude || known.longitude !== stop.longitude)) {
          throw new TypeError('Conflicting transit pilot stop');
        }
        stops.set(stop.id, stop);
      }
    }
  }

  const transferKeys = new Set<string>();
  for (const { fromStopId, toStopId } of transfers) {
    const endpoints = [fromStopId, toStopId];
    const pilotEndpoints = endpoints.filter((id) => id.startsWith('pilot:'));
    const key = `${fromStopId}\0${toStopId}`;
    if (pilotEndpoints.length === 0 || pilotEndpoints.some((id) => !stops.has(id)) || transferKeys.has(key)) {
      throw new TypeError('Invalid transit pilot transfer endpoints');
    }
    transferKeys.add(key);
  }
  return { schemaVersion: 1, validThrough, routes, transfers };
}
