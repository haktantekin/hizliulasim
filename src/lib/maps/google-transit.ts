import type { Coordinate, TransitItinerary, TransitLeg, TransitRouteRequest } from '../transit/contracts.ts';
import { googleLineInfo } from '../transit/fare-route-sources.ts';
import { isMobility, mobilityLevel } from '../transit/mobility.ts';
import { decodeGooglePolyline } from '../transit/walking-route.ts';
import { compareItineraries } from '../transit/itinerary-ranking.ts';
import { googleDirections } from './road.ts';

type Stop = { name: string; location: {lat: number; lng: number} };
type Step = {
  travel_mode: string; duration: {value: number}; distance: {value: number}; polyline: {points: string};
  transit_details?: {
    departure_stop: Stop; arrival_stop: Stop; departure_time: {value: number}; arrival_time: {value: number};
    headsign?: string; num_stops: number;
    line: {name?: string; short_name?: string; color?: string; vehicle: {type: string}; agencies?: {name: string; url?: string}[]};
  };
};
type GoogleRoute = {
  legs: {steps: Step[]; duration: {value: number}; departure_time: {value: number}; arrival_time: {value: number}}[];
  copyrights?: string; warnings?: string[];
};
const clock = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' });
const time = (seconds: number) => clock.format(seconds * 1000);
function point(stop: Stop, role: 'board' | 'alight') {
  const {lat, lng} = stop.location;
  if (!stop.name || !Number.isFinite(lat) || !Number.isFinite(lng)) throw new Error('Missing stop');
  return { name: stop.name, role, coordinate: [lat, lng] as Coordinate };
}

export function googleTransitItinerary(route: GoogleRoute, query: TransitRouteRequest): TransitItinerary {
  const leg = route.legs[0];
  let cursor = leg.departure_time.value;
  let rides = 0;
  let walk = 0;
  const agencies = new Map<string, string>();
  const steps = leg.steps.map((step): TransitLeg => {
    const geometry = decodeGooglePolyline(step.polyline.points);
    const ride = step.transit_details;
    const departure = ride?.departure_time.value ?? cursor;
    cursor = ride?.arrival_time.value ?? departure + step.duration.value;
    const durationMinutes = Math.round(step.duration.value / 60);
    if (!(step.distance.value >= 0 && durationMinutes >= 0 && cursor >= departure)) throw new Error('Invalid step');
    const base = { durationMinutes, geometry, geometryQuality: 'exact' as const,
      distanceMeters: step.distance.value, departureTime: time(departure), arrivalTime: time(cursor) };
    if (step.travel_mode === 'WALKING') {
      walk += step.duration.value;
      return { ...base, kind: 'walk', mode: 'walking' };
    }
    if (!ride || step.travel_mode !== 'TRANSIT') throw new Error('Unsupported mode');
    const {line} = ride;
    const { code: lineCode, vehicle, operator } = googleLineInfo(line);
    if (vehicle === 'other' || !lineCode || !(ride.num_stops >= 0)) throw new Error('Incomplete line');
    const mode = vehicle === 'metrobus' ? 'bus' : vehicle === 'marmaray' ? 'rail' : vehicle;
    for (const agency of line.agencies ?? []) {
      if (agency.name) agencies.set(agency.name, /^https?:\/\//i.test(agency.url ?? '') ? agency.url! : '');
    }
    rides++;
    return { ...base, kind: 'ride', mode, lineCode, operator, color: line.color || '', headsign: ride.headsign?.trim() || undefined,
      board: point(ride.departure_stop, 'board'), alight: point(ride.arrival_stop, 'alight'), stopCount: ride.num_stops };
  });
  const start = query.departureAt.getTime() / 1000;
  // Directions reports the trip from its scheduled departure. Include waiting
  // before departure when comparing it with a leave-now local itinerary.
  const elapsed = leg.arrival_time.value - start;
  if (!rides || !(leg.duration.value > 0) || !(elapsed > 0) || leg.departure_time.value < Math.floor(start) - 60)
    throw new Error('No transit');
  return {
    durationMinutes: Math.ceil(elapsed / 60), walkingMinutes: Math.round(walk / 60), transferCount: rides - 1,
    departureTime: time(start), arrivalTime: time(leg.arrival_time.value), steps,
    keyPoints: [{ role: 'origin', name: 'Başlangıç', coordinate: query.origin },
      ...steps.flatMap(step => step.kind === 'ride' ? [step.board, step.alight] : []),
      { role: 'destination', name: 'Hedef', coordinate: query.destination }],
    metadata: { dataVersion: 'google-transit', generatedAt: new Date().toISOString(),
      serviceDate: new Date(leg.departure_time.value * 1000 + 10800000).toISOString().slice(0, 10),
      geometryQuality: 'exact', approximateWalking: false,
      ...(isMobility(query.preference) && { unverifiedAccess: query.preference }),
      notices: [route.copyrights, ...route.warnings ?? []].filter((s): s is string => !!s),
      agencies: [...agencies].map(([name, url]) => ({name, url})) },
  };
}

export async function googleTransit(query: TransitRouteRequest, signal: AbortSignal) {
  const params = new URLSearchParams({ origin: query.origin.join(','), destination: query.destination.join(','),
    mode: 'transit', alternatives: 'true', departure_time: String(Math.max(Math.ceil(Date.now()/1000), Math.round(query.departureAt.getTime()/1000))) });
  if (query.travelMode === 'metro') params.set('transit_mode', 'subway|train');
  if (query.travelMode === 'minibus') params.set('transit_mode', 'bus');
  if (query.preference !== 'fastest') params.set('transit_routing_preference',
    query.preference === 'fewer-transfers' ? 'fewer_transfers' : 'less_walking');
  const routes = await googleDirections(params, signal);
  if (!routes) throw new Error('Transit provider unavailable');
  const result: TransitItinerary[] = [];
  for (const route of routes) {
    try { result.push(googleTransitItinerary(route, query)); } catch { /* Discard an incomplete alternative. */ }
  }
  if (routes.length && !result.length) throw new Error('Incomplete transit response');
  return result;
}

export function rankRoutes(routes: TransitItinerary[], query: TransitRouteRequest, limit: number) {
  function accessRank(item: TransitItinerary) {
    const level = mobilityLevel(item);
    if (level === 'verified') return 0;
    if (level === 'obstacle') return 3;
    return item.metadata.unverifiedAccess || !level ? 2 : 1;
  }
  const result = routes.filter(route => {
    const rides = route.steps.filter(step => step.kind === 'ride');
    // transit_mode is only a preference. Never return a bus-only trip for Metro.
    if (query.travelMode === 'metro') return rides.some(r => r.mode === 'metro')
      && rides.every(r => ['metro', 'rail', 'tram', 'funicular'].includes(r.mode));
    if (query.travelMode === 'minibus') return rides.length && rides.every(r => r.mode === 'minibus');
    return true;
  });
  result.sort((a, b) => {
    if (isMobility(query.preference)) {
      const level = accessRank(a) - accessRank(b);
      if (level) return level;
      const left = a.metadata.previewBarriers;
      const right = b.metadata.previewBarriers;
      if (left && right) {
        const barriers = left.steps + left.kerbs - right.steps - right.kerbs;
        if (barriers) return barriers;
        if (left.slopes !== right.slopes) return left.slopes - right.slopes;
        // Every extra transfer is another unverified boarding or platform
        // change. Do not add several to save a minute of walking.
        return a.transferCount - b.transferCount || a.durationMinutes - b.durationMinutes
          || a.walkingMinutes - b.walkingMinutes;
      }
    }
    return compareItineraries(a, b, query.preference);
  });
  const seen = new Set<string>();
  return result.filter(route => {
    const lines = route.steps.flatMap(step => step.kind === 'ride' ? [step.mode + ':' + step.lineCode] : []).join('|');
    if (!lines) return true;
    if (seen.has(lines)) return false;
    seen.add(lines);
    return true;
  }).slice(0, limit);
}
