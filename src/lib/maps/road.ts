import type { Coordinate, TransitRouteRequest } from '../transit/contracts.ts';
import { decodeGooglePolyline, WalkingRouteError, buildWalkingItinerary } from '../transit/walking-route.ts';
import { reserveGoogle } from './quota.ts';

export type RoadMode = 'walking' | 'driving';
export type RoadPath = {
  provider: 'google' | 'mapbox';
  coordinates: Coordinate[];
  seconds: number;
  meters: number;
  warnings: string[];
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
  return result?.status === 'OK' && Array.isArray(result.routes) ? result.routes : null;
}

export async function roadPath(origin: Coordinate, destination: Coordinate, mode: RoadMode, google: boolean, signal?: AbortSignal): Promise<RoadPath> {
  if (google) {
    try {
      const routes = await googleDirections(new URLSearchParams({ origin: origin.join(','), destination: destination.join(','), mode }), signal);
      const route = routes?.[0];
      const leg = route?.legs?.[0];
      if (leg) return { ...checkedPath('google', route.overview_polyline?.points, leg.duration?.value, leg.distance?.value),
        warnings: Array.isArray(route.warnings) ? route.warnings.filter((v: unknown) => typeof v === 'string') : [],
        copyright: typeof route.copyrights === 'string' ? route.copyrights : undefined };
    } catch { signal?.throwIfAborted(); }
  }
  const token = process.env.MAPBOX_PUBLIC_ACCESS_TOKEN?.trim();
  if (!token) throw new WalkingRouteError('DATA_UNAVAILABLE');
  const pairs = [origin, destination].map(([lat, lng]) => lng + ',' + lat).join(';');
  const params = new URLSearchParams({ geometries: 'polyline', overview: 'full', access_token: token });
  const timeout = AbortSignal.timeout(8000);
  const response = await fetch('https://api.mapbox.com/directions/v5/mapbox/' + mode + '/' + pairs + '?' + params, {
    cache: 'no-store', signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
  });
  if (!response.ok) throw new WalkingRouteError('DATA_UNAVAILABLE');
  const data = await response.json();
  if (data.code === 'NoRoute' || data.code === 'NoSegment') throw new WalkingRouteError('NO_ROUTE');
  const route = data.routes?.[0];
  return checkedPath('mapbox', route?.geometry, route?.duration, route?.distance);
}

export async function walkingItinerary(query: TransitRouteRequest, google: boolean, signal: AbortSignal) {
  const path = await roadPath(query.origin, query.destination, 'walking', google, signal);
  return buildWalkingItinerary(query, new Date(), path.coordinates, path.seconds, path.meters,
    path.provider + '-directions', [path.copyright, ...path.warnings].filter((s): s is string => !!s));
}
