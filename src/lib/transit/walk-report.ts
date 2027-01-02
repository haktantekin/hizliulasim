import type { Coordinate } from './contracts.ts';
import { isMobility, mobilityArea, type Mobility } from './mobility.ts';

export const sidewalkOptions = { present: 'Var', absent: 'Yok', interrupted: 'Kesintili', unknown: 'Emin değilim' };
export const rampOptions = { present: 'Var', absent: 'Yok', damaged: 'Hasarlı', unknown: 'Emin değilim' };
export const maxReportNote = 240;

// A point observation is not evidence for the whole gap or a route.
export type WalkReport = {
  id: string;
  coordinate: Coordinate;
  street: string;
  profile: Mobility;
  sidewalk: keyof typeof sidewalkOptions;
  ramp: keyof typeof rampOptions;
  note: string;
};

function hasOption<T extends object>(options: T, value: unknown): value is keyof T {
  return typeof value === 'string' && Object.hasOwn(options, value);
}

export type WalkPoint = Pick<WalkReport, 'coordinate' | 'street' | 'sidewalk' | 'ramp'>;
export type WalkDecisions = ReadonlyMap<string, readonly WalkPoint[]>;

export function obstructed(p: WalkPoint) {
  return p.sidewalk === 'absent' || p.sidewalk === 'interrupted' || p.ramp === 'absent' || p.ramp === 'damaged';
}

export function parseWalkPoint(body: unknown): WalkPoint | undefined {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return;
  const { coordinate, street, sidewalk, ramp } = body as Record<string, unknown>;
  if (!Array.isArray(coordinate) || coordinate.length !== 2 || !coordinate.every(Number.isFinite)) return;
  const [lat, lon] = coordinate;
  const [south, west, north, east] = mobilityArea;
  if (lat < south || lat > north || lon < west || lon > east) return;
  if (typeof street !== 'string' || !street.trim() || street.length > 180 ||
      !hasOption(sidewalkOptions, sidewalk) || !hasOption(rampOptions, ramp) ||
      (sidewalk === 'unknown' && ramp === 'unknown')) return;
  return { coordinate: [lat, lon], street: street.trim(), sidewalk, ramp };
}

export function parseWalkReport(body: unknown): WalkReport | undefined {
  const point = parseWalkPoint(body);
  if (!point) return;
  const { id, profile, note } = body as Record<string, unknown>;
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) return;
  if (typeof note !== 'string' || note.length > maxReportNote || !isMobility(profile)) return;
  return { id, coordinate: point.coordinate, street: point.street, profile, sidewalk: point.sidewalk, ramp: point.ramp, note: note.trim() };
}
