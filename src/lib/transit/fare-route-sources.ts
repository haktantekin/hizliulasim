import { fallbackIstanbulkartTariff, type IstanbulkartTariff, type MinibusDistanceTariff } from '../../data/transit/istanbul-fares.ts';
import type { MinibusFareTariff } from '../minibusFare.ts';
import type { Coordinate, TransitItinerary } from './contracts.ts';
import type { FareRide, FareRoute, FareVehicle, TransitRouteFare } from './fare-contract.ts';
import { fareLineCode, marmarayStopCount, normalizeFareName, priceFareRoute } from './fare-pricing.ts';

const dayMinutes = 24 * 60;
const istanbulOffsetMinutes = 180;
const metrobusCodes = /^(?:METROB[UÜ]S|34(?:A|AS|B|BZ|C|G|U|Z)?)$/;
const minibusCode = /^([ABCÇSŞ]\d{1,3}|SRY[- ]?\d{1,2})(?:\s*[-–—/]|$)/iu;

function identifyVehicle(mode: FareVehicle, line: string, longName = ''): FareVehicle {
  const code = fareLineCode(line.split(' (')[0]);
  const name = normalizeFareName(`${line} ${longName}`);
  if (mode === 'bus' && (metrobusCodes.test(code) || /^METROBUS\b/u.test(name))) return 'metrobus';
  if (['rail', 'metro', 'other'].includes(mode) && (code === 'B1' || /\bMARMARAY\b/u.test(name))) {
    return 'marmaray';
  }
  if (mode === 'bus' && /\bMINIBUS\b/u.test(name)) return 'minibus';
  return mode;
}

function minuteOfDay(clock: string): number {
  const [hour, minute] = clock.split(':').map(Number);
  return hour * 60 + minute;
}

function localFareOperator(step: Extract<TransitItinerary['steps'][number], { kind: 'ride' }>): string | undefined {
  const stopId = step.board.stopId;
  if (step.mode === 'bus') return 'İETT';
  if (stopId?.startsWith('sehirhatlari:')) return 'Şehir Hatları';
  if (stopId?.startsWith('tcdd:') || ['M11', 'T6'].includes(fareLineCode(step.lineCode))) return 'TCDD';
  if (stopId?.startsWith('metro:') || stopId?.startsWith('pilot:metro:')) return 'Metro İstanbul';
}

export function localFareRoute(itinerary: TransitItinerary): FareRoute {
  let previousMinute = 0;
  const provider = itinerary.metadata.dataVersion === 'google-transit';
  return {
    source: provider ? 'google' : 'local',
    walkingMinutes: itinerary.walkingMinutes,
    walkingMeters: Math.round(itinerary.steps.reduce((meters, step) => meters + (step.kind === 'walk' ? step.distanceMeters : 0), 0)),
    durationMinutes: itinerary.durationMinutes,
    rides: itinerary.steps.flatMap((step): FareRide[] => {
      if (step.kind !== 'ride') return [];
      const time = minuteOfDay(step.departureTime);
      let boardingMinute = Math.floor(previousMinute / dayMinutes) * dayMinutes + time;
      if (boardingMinute < previousMinute) boardingMinute += dayMinutes;
      previousMinute = boardingMinute;
      const rideMinutes = (minuteOfDay(step.arrivalTime) - time + dayMinutes) % dayMinutes;
      const operator = provider ? step.operator : localFareOperator(step);
      const vehicle = identifyVehicle(step.mode, step.lineCode);
      return [{
        vehicle, line: step.lineCode, board: step.board.name, alight: step.alight.name,
        stopCount: vehicle === 'marmaray' ? marmarayStopCount(step.board.name, step.alight.name) : step.stopCount,
        boardingMinute, alightingMinute: boardingMinute + rideMinutes, distanceMeters: step.distanceMeters,
        ...(operator && { operator }),
        ...(step.board.stopId && step.alight.stopId && { stopIds: [step.board.stopId, step.alight.stopId] }),
      }];
    }),
  };
}

export interface MinibusRates {
  table: MinibusDistanceTariff;
  lines: ReadonlyMap<string, MinibusFareTariff | null>;
  fallback: boolean;
}

export function getTransitRouteFare(itinerary: TransitItinerary, istanbulkart: IstanbulkartTariff = fallbackIstanbulkartTariff,
  minibus?: MinibusRates): TransitRouteFare | undefined {
  const route = localFareRoute(itinerary);
  if (route.rides.length === 0 || itinerary.metadata.serviceDate < istanbulkart.effectiveDate) return undefined;

  // Istanbulkart does not establish the separate cash/minibus fare or eligibility.
  const valid = minibus && itinerary.metadata.serviceDate >= minibus.table.effectiveDate ? minibus : undefined;
  const minibusFares = valid?.lines ?? new Map<string, null>();
  const options = { istanbulkart, minibus: valid?.table };
  const full = priceFareRoute(route, 'full', minibusFares, options);
  const student = priceFareRoute(route, 'student', minibusFares, options);

  return {
    effectiveDate: istanbulkart.effectiveDate,
    ...(route.rides.some(r => r.vehicle === 'minibus') && { includesMinibus: true }),
    fullKurus: full.totalKurus,
    studentKurus: student.totalKurus,
    rides: route.rides.map((ride, index) => {
      const fullRide = full.fares[index];
      const studentRide = student.fares[index];
      const note = fullRide.note ?? studentRide.note;
      return { lineCode: ride.line, fullKurus: fullRide.amountKurus, studentKurus: studentRide.amountKurus, ...(note && { note }) };
    }),
  };
}

interface GoogleStep {
  travel_mode?: string;
  distance?: { value?: number };
  duration?: { value?: number };
  transit_details?: {
    line?: { short_name?: string; name?: string; vehicle?: { type?: string }; agencies?: Array<{ name?: string }> };
    departure_stop?: { name?: string };
    arrival_stop?: { name?: string };
    departure_time?: { value?: number };
    num_stops?: number;
  };
}
interface GooglePayload {
  status?: string;
  routes?: Array<{ legs?: Array<{ duration?: { value?: number }; steps?: GoogleStep[] }> }>;
}

const googleModes: Record<string, FareVehicle> = {
  BUS: 'bus', INTERCITY_BUS: 'bus', TROLLEYBUS: 'bus', SHARE_TAXI: 'minibus',
  SUBWAY: 'metro', METRO_RAIL: 'metro', TRAM: 'tram', FERRY: 'ferry', FUNICULAR: 'funicular',
  CABLE_CAR: 'cable_car', GONDOLA_LIFT: 'cable_car', HEAVY_RAIL: 'rail', COMMUTER_TRAIN: 'rail',
  RAIL: 'rail', HIGH_SPEED_TRAIN: 'rail', LONG_DISTANCE_TRAIN: 'rail', LIGHT_RAIL: 'tram',
};

export function googleLineInfo(line: NonNullable<NonNullable<GoogleStep['transit_details']>['line']>) {
  let code = line.short_name || line.name || '';
  const operator = line.agencies?.[0]?.name;
  const mode = googleModes[line.vehicle?.type ?? ''] ?? 'other';
  const isMinibusProvider = mode === 'bus' && normalizeFareName(operator ?? '').includes('TOPLU ULASIM HIZMETLERI');
  const scheduledMinibus = isMinibusProvider ? minibusCode.exec(code)?.[1] : undefined;
  const vehicle = scheduledMinibus ? 'minibus' : identifyVehicle(mode, code, `${line.name ?? ''} ${operator ?? ''}`);
  if (vehicle === 'minibus') code = minibusCode.exec(code)?.[1] ?? code;
  return { code, operator, vehicle };
}

export function parseGoogleFareRoutes(payload: GooglePayload): FareRoute[] {
  if (payload?.status === 'ZERO_RESULTS') return [];
  if (payload?.status !== 'OK' || !Array.isArray(payload.routes)) throw new Error('Google transit unavailable');
  return payload.routes.flatMap((route): FareRoute[] => {
    const leg = route.legs?.[0];
    if (!leg?.duration?.value || !Array.isArray(leg.steps)) return [];
    let walkingSeconds = 0;
    let walkingMeters = 0;
    const rides: FareRide[] = [];
    for (const step of leg.steps) {
      if (step.travel_mode === 'WALKING') {
        if (typeof step.duration?.value !== 'number' || typeof step.distance?.value !== 'number') return [];
        walkingSeconds += step.duration.value;
        walkingMeters += step.distance.value;
        continue;
      }
      const transit = step.transit_details;
      const line = transit?.line;
      const board = transit?.departure_stop?.name;
      const alight = transit?.arrival_stop?.name;
      const boardingEpochSeconds = transit?.departure_time?.value;
      if (!line || !board || !alight || typeof boardingEpochSeconds !== 'number') return [];
      const { code, operator, vehicle } = googleLineInfo(line);
      rides.push({
        vehicle, line: code, board, alight,
        stopCount: (vehicle === 'marmaray' ? marmarayStopCount(board, alight) : 0) || transit?.num_stops || 0,
        operator,
        distanceMeters: step.distance?.value,
        boardingMinute: Math.floor(boardingEpochSeconds / 60) + istanbulOffsetMinutes,
      });
    }
    if (rides.length === 0) return [];
    return [{ source: 'google', rides, walkingMinutes: Math.ceil(walkingSeconds / 60), walkingMeters,
      durationMinutes: Math.ceil(leg.duration.value / 60) }];
  });
}

export async function requestGoogleFareRoutes(origin: Coordinate, destination: Coordinate,
  preference: 'less_walking' | 'fewer_transfers' | undefined, signal: AbortSignal): Promise<FareRoute[]> {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY ?? process.env.NEXT_PUBLIC_GOOGLE_KEY;
  if (!apiKey) throw new Error('Google transit unavailable');
  const params = new URLSearchParams({
    origin: origin.join(','), destination: destination.join(','), mode: 'transit',
    departure_time: 'now', language: 'tr', alternatives: 'true', key: apiKey,
  });
  if (preference) params.set('transit_routing_preference', preference);
  const response = await fetch(`https://maps.googleapis.com/maps/api/directions/json?${params}`, { signal, cache: 'no-store' });
  if (!response.ok) throw new Error('Google transit unavailable');
  return parseGoogleFareRoutes(await response.json());
}
