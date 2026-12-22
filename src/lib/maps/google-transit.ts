import type { Coordinate, TransitItinerary, TransitLeg, TransitMode, TransitRouteRequest } from '../transit/contracts.ts';
import { decodeGooglePolyline } from '../transit/walking-route.ts';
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
const types: Record<string, Exclude<TransitMode, 'walking'>> = {
  BUS: 'bus', TROLLEYBUS: 'bus', INTERCITY_BUS: 'bus', SUBWAY: 'metro', METRO_RAIL: 'metro',
  FERRY: 'ferry', TRAM: 'tram', LIGHT_RAIL: 'tram', RAIL: 'rail', COMMUTER_TRAIN: 'rail', HEAVY_RAIL: 'rail',
  FUNICULAR: 'funicular', GONDOLA_LIFT: 'cable_car', CABLE_CAR: 'cable_car', SHARE_TAXI: 'minibus',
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
    const mode = types[line.vehicle.type];
    const lineCode = line.short_name || line.name;
    if (!mode || !lineCode || !(ride.num_stops >= 0)) throw new Error('Incomplete line');
    for (const agency of line.agencies ?? []) {
      if (agency.name) agencies.set(agency.name, /^https?:\/\//i.test(agency.url ?? '') ? agency.url! : '');
    }
    rides++;
    return { ...base, kind: 'ride', mode, lineCode, color: line.color || '', headsign: ride.headsign?.trim() || undefined,
      board: point(ride.departure_stop, 'board'), alight: point(ride.arrival_stop, 'alight'), stopCount: ride.num_stops };
  });
  if (!rides || !(leg.duration.value > 0)) throw new Error('No transit');
  return {
    durationMinutes: Math.round(leg.duration.value / 60), walkingMinutes: Math.round(walk / 60), transferCount: rides - 1,
    departureTime: time(leg.departure_time.value), arrivalTime: time(leg.arrival_time.value), steps,
    keyPoints: [{ role: 'origin', name: 'Başlangıç', coordinate: query.origin },
      ...steps.flatMap(step => step.kind === 'ride' ? [step.board, step.alight] : []),
      { role: 'destination', name: 'Hedef', coordinate: query.destination }],
    metadata: { dataVersion: 'google-transit', generatedAt: new Date().toISOString(),
      serviceDate: new Date(leg.departure_time.value * 1000 + 10800000).toISOString().slice(0, 10),
      geometryQuality: 'exact', approximateWalking: false,
      notices: [route.copyrights, ...route.warnings ?? []].filter((s): s is string => !!s),
      agencies: [...agencies].map(([name, url]) => ({name, url})) },
  };
}

export async function googleTransit(query: TransitRouteRequest, signal: AbortSignal) {
  const params = new URLSearchParams({ origin: query.origin.join(','), destination: query.destination.join(','),
    mode: 'transit', alternatives: 'true', departure_time: String(Math.max(Math.ceil(Date.now()/1000), Math.round(query.departureAt.getTime()/1000))) });
  if (query.preference !== 'fastest') params.set('transit_routing_preference', query.preference.replace('-', '_'));
  const routes = await googleDirections(params, signal);
  const result: TransitItinerary[] = [];
  for (const route of routes ?? []) {
    try { result.push(googleTransitItinerary(route, query)); } catch { /* Discard an incomplete alternative. */ }
  }
  result.sort((a,b) => (query.preference === 'fewer-transfers' ? a.transferCount - b.transferCount :
    query.preference === 'less-walking' ? a.walkingMinutes - b.walkingMinutes : 0) || a.durationMinutes - b.durationMinutes);
  const seen = new Set<string>();
  return result.filter(route => {
    const lines = route.steps.flatMap(step => step.kind === 'ride' ? [step.lineCode] : []).join('|');
    if (seen.has(lines)) return false;
    seen.add(lines);
    return true;
  }).slice(0, 3);
}

export function needsTransitHelp(itineraries: TransitItinerary[]) {
  return !itineraries.length || itineraries.every(route => route.metadata.geometryQuality === 'approximate'
    && route.transferCount >= 2 && route.steps.every(step => step.kind === 'walk' || step.geometryQuality === 'approximate'));
}
