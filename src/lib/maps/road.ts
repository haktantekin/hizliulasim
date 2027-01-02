import type { Coordinate, TransitRouteRequest } from '../transit/contracts.ts';
import { decodeGooglePolyline, WalkingRouteError, buildWalkingItinerary } from '../transit/walking-route.ts';
import { reserveGoogle } from './quota.ts';

export type RoadMode = 'walking' | 'driving';
export type WalkingTurn = { instruction: string; meters: number; start: number; end: number };
export type RoadPath = {
  provider: 'google' | 'mapbox' | 'osm';
  coordinates: Coordinate[];
  seconds: number;
  meters: number;
  warnings: string[];
  turns?: WalkingTurn[];
  copyright?: string;
};

export function validRoadPoint(p: unknown): p is Coordinate {
  return Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)
    && p[0] >= 35 && p[0] <= 43 && p[1] >= 25 && p[1] <= 46;
}

export function checkedPath(provider: RoadPath['provider'], encoded: unknown, seconds: unknown, meters: unknown): RoadPath {
  if (typeof encoded !== 'string' || typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0
    || typeof meters !== 'number' || !Number.isFinite(meters) || meters < 0) throw new WalkingRouteError('DATA_UNAVAILABLE');
  return { provider, coordinates: decodeGooglePolyline(encoded), seconds: Math.round(seconds), meters: Math.round(meters), warnings: [] };
}

export async function googleDirections(params: URLSearchParams, signal?: AbortSignal) {
  const key = process.env.GOOGLE_MAPS_API_KEY || process.env.NEXT_PUBLIC_GOOGLE_KEY;
  if (!key || !await reserveGoogle('routes')) return null;
  params.set('key', key);
  params.set('language', 'tr');
  const timeout = AbortSignal.timeout(6000);
  const response = await fetch('https://maps.googleapis.com/maps/api/directions/json?' + params, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout, cache: 'no-store',
  });
  if (!response.ok) return null;
  const result = await response.json();
  if (result?.status === 'ZERO_RESULTS') return [];
  return result?.status === 'OK' && Array.isArray(result.routes) ? result.routes : null;
}

// Each turn indexes its own section of the full path, including both endpoints.
// A partial set of instructions is unsafe to follow. Keep the overview in that case.
function withWalkingTurns(path: RoadPath, steps: unknown): RoadPath {
  if (!Array.isArray(steps) || !steps.length) return path;
  const coordinates: Coordinate[] = [];
  const turns: WalkingTurn[] = [];
  const google = path.provider === 'google';
  for (const step of steps) {
    if (!google && step?.maneuver?.type === 'arrive') continue;
    const text = google ? step?.html_instructions : step?.maneuver?.instruction;
    const distance = google ? step?.distance?.value : step?.distance;
    const line = google ? step?.polyline?.points : step?.geometry;
    if (typeof text !== 'string' || typeof line !== 'string' || !Number.isFinite(distance) || distance < 0) return path;
    const instruction = text.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'")
      .replace(/&nbsp;|\s+/g, ' ').trim()
      .replace(/yaya geçidi caddesinde/gi, 'yaya geçidinde')
      .replace(/yaya geçidi caddesine/gi, 'yaya geçidine')
      .replace(/(Caddesi|Sokağı|Bulvarı|Yolu) caddesine/g, '$1 yönüne')
      .replace(/(Caddesi|Sokağı|Bulvarı|Yolu) caddesinde/g, '$1 üzerinde')
      .replace(/Çatalın (sağ|sol) yönünde kalın/g, 'Yol ayrımında $1 tarafta kalın')
      .replace(/^./u, (char: string) => char.toLocaleUpperCase('tr-TR'));
    if (!instruction) return path;
    let points: Coordinate[];
    try { points = decodeGooglePolyline(line); } catch { return path; }
    if (coordinates.length + points.length > 20_000) return path;
    const last = coordinates.at(-1);
    if (last && last[0] === points[0][0] && last[1] === points[0][1]) coordinates.pop();
    const start = coordinates.length;
    coordinates.push(...points);
    turns.push({ instruction, meters: Math.round(distance), start, end: coordinates.length - 1 });
  }
  return turns.length ? { ...path, coordinates, turns } : path;
}

export async function roadPath(origin: Coordinate, destination: Coordinate, mode: RoadMode, google: boolean, signal?: AbortSignal, guidance = false): Promise<RoadPath> {
  if (google) {
    try {
      const routes = await googleDirections(new URLSearchParams({ origin: origin.join(','), destination: destination.join(','), mode }), signal);
      const route = routes?.[0];
      const leg = route?.legs?.[0];
      if (leg) {
        const path = checkedPath('google', route.overview_polyline?.points, leg.duration?.value, leg.distance?.value);
        path.warnings = Array.isArray(route.warnings) ? route.warnings.filter((v: unknown) => typeof v === 'string') : [];
        path.copyright = typeof route.copyrights === 'string' ? route.copyrights : undefined;
        return guidance ? withWalkingTurns(path, leg.steps) : path;
      }
    } catch { signal?.throwIfAborted(); }
    if (guidance) throw new WalkingRouteError('DATA_UNAVAILABLE');
  }
  const token = process.env.MAPBOX_PUBLIC_ACCESS_TOKEN?.trim();
  if (!token) throw new WalkingRouteError('DATA_UNAVAILABLE');
  const pairs = [origin, destination].map(([lat, lng]) => lng + ',' + lat).join(';');
  const params = new URLSearchParams({ geometries: 'polyline', overview: 'full', access_token: token });
  if (guidance) {
    params.set('steps', 'true');
    params.set('language', 'tr');
  }
  const timeout = AbortSignal.timeout(8000);
  const response = await fetch('https://api.mapbox.com/directions/v5/mapbox/' + mode + '/' + pairs + '?' + params, {
    cache: 'no-store', signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
  });
  if (!response.ok) throw new WalkingRouteError('DATA_UNAVAILABLE');
  const data = await response.json();
  if (data.code === 'NoRoute' || data.code === 'NoSegment') throw new WalkingRouteError('NO_ROUTE');
  const route = data.routes?.[0];
  const path = checkedPath('mapbox', route?.geometry, route?.duration, route?.distance);
  return guidance ? withWalkingTurns(path, route?.legs?.[0]?.steps) : path;
}

export async function walkingItinerary(query: TransitRouteRequest, google: boolean, signal: AbortSignal) {
  const path = await roadPath(query.origin, query.destination, 'walking', google, signal);
  return buildWalkingItinerary(query, new Date(), path.coordinates, path.seconds, path.meters,
    path.provider + '-directions', [path.copyright, ...path.warnings].filter((s): s is string => !!s));
}
