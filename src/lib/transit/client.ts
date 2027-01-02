import type {
  TransitAlightingOption, TransitBoardingPoint, TransitItinerary, TransitLeg, TransitProviderCoverage, TransitProviderMode,
  TransitRouteRequest, TransitStopReference,
} from './contracts.ts';
import { parseInstant } from './iso-time.ts';
import { nightHorizonMs } from './night-time.ts';
import { isMobility } from './mobility.ts';
import { obstructed, parseWalkPoint } from './walk-report.ts';
import { canonicalizeRouteCoordinates } from './route-search-area.ts';

const errorMessages = {
  INVALID_REQUEST: 'Konum veya rota seçeneği geçersiz.',
  NO_ROUTE: 'Bu yolculuk için toplu taşıma rotası bulunamadı. Başlangıç veya hedefi değiştirmeyi deneyin.',
  DATA_UNAVAILABLE: 'Toplu taşıma verileri şu anda kullanılamıyor.',
  ROUTE_TIMEOUT: 'Rota araması zaman sınırına ulaştı. Tekrar deneyin.',
} as const;
const noArriveByRouteMessage = 'Seçtiğiniz varış saatine yetişen bir rota bulunamadı.';

export type TransitRouteErrorCode = keyof typeof errorMessages;

export class TransitRouteError extends Error {
  readonly code: TransitRouteErrorCode;

  constructor(code: TransitRouteErrorCode, arriveBy = false) {
    super(code === 'NO_ROUTE' && arriveBy ? noArriveByRouteMessage : errorMessages[code]);
    this.name = 'TransitRouteError';
    this.code = code;
  }
}

export interface TransitRouteResponse {
  itineraries: TransitItinerary[];
  metadata: { dataVersion: string; usedFallback: boolean; providerCoverage?: TransitProviderCoverage[] };
  diagnostics: {
    connectionBuckets: number;
    connectionShards: number;
    originCandidates: number;
    destinationCandidates: number;
    transferGraphLoaded?: boolean;
  };
}

const rideModes = new Set<TransitProviderMode>(['bus', 'metro', 'tram', 'rail', 'ferry', 'funicular', 'cable_car', 'minibus']);
const pointRoles = new Set(['origin', 'board', 'alight', 'transfer', 'destination']);
const travelModes = new Set(['transit', 'walking', 'bus', 'metro', 'minibus']);
const providerModes = {
  iett: ['bus'],
  metro: ['metro', 'tram', 'funicular', 'cable_car'],
  tcdd: ['rail'],
  sehirhatlari: ['ferry'],
  minibus: ['minibus'],
} as const satisfies Record<TransitProviderCoverage['provider'], readonly TransitProviderMode[]>;
const sha256Pattern = /^[a-f0-9]{64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonnegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isCoordinate(value: unknown): boolean {
  return Array.isArray(value) && value.length === 2
    && Number.isFinite(value[0]) && Math.abs(value[0]) <= 90
    && Number.isFinite(value[1]) && Math.abs(value[1]) <= 180;
}

function isGeometryQuality(value: unknown): boolean {
  return value === 'exact' || value === 'approximate';
}

function isPoint(value: unknown): value is TransitBoardingPoint {
  return isRecord(value) && typeof value.name === 'string' && isCoordinate(value.coordinate)
    && typeof value.role === 'string' && pointRoles.has(value.role)
    && (value.code === undefined || typeof value.code === 'string')
    && (value.stopId === undefined || typeof value.stopId === 'string')
    && (value.contentLink === undefined || (isRecord(value.contentLink)
      && typeof value.contentLink.title === 'string' && typeof value.contentLink.canonicalUrl === 'string'));
}

function isStopReference(value: unknown): value is TransitStopReference {
  return isRecord(value) && typeof value.stopId === 'string' && value.stopId.trim() !== ''
    && typeof value.name === 'string' && isCoordinate(value.coordinate);
}

function hasRideStopSequence(value: unknown, stopCount: number, board: TransitBoardingPoint, alight: TransitBoardingPoint): boolean {
  if (!Array.isArray(value) || value.length < 2 || value.length !== stopCount + 1 || !value.every(isStopReference)) return false;
  const first = value[0];
  const last = value[value.length - 1];
  return first.stopId === board.stopId && last.stopId === alight.stopId
    && first.coordinate[0] === board.coordinate[0] && first.coordinate[1] === board.coordinate[1]
    && last.coordinate[0] === alight.coordinate[0] && last.coordinate[1] === alight.coordinate[1];
}

function isAlightingOption(value: unknown): value is TransitAlightingOption {
  return isRecord(value) && isPoint(value.point) && value.point.role === 'alight'
    && typeof value.point.stopId === 'string' && value.point.stopId.trim() !== '' && value.point.name.trim() !== ''
    && Number.isFinite(parseInstant(value.arrivalAt))
    && typeof value.durationMinutes === 'number' && Number.isSafeInteger(value.durationMinutes) && value.durationMinutes > 0;
}

function hasAlightingOptions(value: unknown, { stops, board, alight, durationMinutes }: Extract<TransitLeg, { kind: 'ride' }>): boolean {
  if (!stops || !isRecord(value) || !Object.keys(value).every((key) => key === 'previous' || key === 'next')) return false;
  const { previous, next } = value;
  if (previous === undefined && next === undefined) return false;
  if (previous !== undefined) {
    const penultimate = stops.length > 2 ? stops.at(-2) : undefined;
    if (!isAlightingOption(previous) || !penultimate || previous.durationMinutes > durationMinutes
      || previous.point.stopId === alight.stopId || previous.point.stopId !== penultimate.stopId
      || previous.point.coordinate[0] !== penultimate.coordinate[0] || previous.point.coordinate[1] !== penultimate.coordinate[1]) return false;
  }
  if (next !== undefined && (!isAlightingOption(next) || next.durationMinutes < durationMinutes
    || next.point.stopId === alight.stopId || next.point.stopId === board.stopId)) return false;
  return previous === undefined || next === undefined || parseInstant(previous.arrivalAt) < parseInstant(next.arrivalAt);
}

function isIettTiming(value: unknown) {
  return isRecord(value) && (value.scheduledAt === undefined || Number.isFinite(parseInstant(value.scheduledAt)))
    && typeof value.waitMinutes === 'number' && Number.isSafeInteger(value.waitMinutes)
    && value.waitMinutes >= 0 && value.waitMinutes <= 360
    && ((value.source === 'schedule' && value.scheduledAt !== undefined && value.observedAt === undefined)
      || (value.source === 'vehicle' && Number.isFinite(parseInstant(value.observedAt))));
}

function isStep(value: unknown): boolean {
  if (!isRecord(value)
    || !isNonnegativeNumber(value.durationMinutes) || !isNonnegativeNumber(value.distanceMeters)
    || typeof value.departureTime !== 'string' || typeof value.arrivalTime !== 'string'
    || !isGeometryQuality(value.geometryQuality)
    || !Array.isArray(value.geometry) || !value.geometry.every(isCoordinate)) return false;

  if (value.kind === 'walk') {
    if (value.mode !== 'walking') return false;
    const info = value.mobility;
    if (info === undefined) return true;
    const size = value.geometry.length;
    return value.geometryQuality === 'exact' && isRecord(info) && isMobility(info.profile)
      && isNonnegativeNumber(info.steepMeters) && isNonnegativeNumber(info.approachMeters)
      && (info.verified === undefined || (info.verified === true && !info.sidewalkGaps &&
        info.steepMeters === 0 && info.approachMeters <= 2))
      && (info.endsBeforeGate === undefined || typeof info.endsBeforeGate === 'boolean')
      && (info.approvedPoints === undefined || (Array.isArray(info.approvedPoints) &&
        info.approvedPoints.every(p => {
          const point = parseWalkPoint(p);
          return point && !obstructed(point);
        })))
      && Array.isArray(info.turns)
      && (info.sidewalkGaps === undefined
        ? (value.distanceMeters === 0 || info.turns.length > 0 || info.steepMeters > 0)
        : info.turns.length === 0 && Array.isArray(info.sidewalkGaps) && info.sidewalkGaps.length > 0
          && info.sidewalkGaps.every((gap, i, all) => isRecord(gap) && typeof gap.street === 'string'
            && gap.street.trim().length > 0 && isNonnegativeNumber(gap.meters) && gap.meters > 0
            && typeof gap.start === 'number' && Number.isInteger(gap.start) && gap.start >= (i ? all[i - 1].end : 0)
            && typeof gap.end === 'number' && Number.isInteger(gap.end) && gap.end > gap.start && gap.end < size))
      && info.turns.every((turn, i, turns) => isRecord(turn) && typeof turn.instruction === 'string'
        && isNonnegativeNumber(turn.meters) && typeof turn.start === 'number' && Number.isInteger(turn.start)
        && typeof turn.end === 'number' && Number.isInteger(turn.end) && turn.end > turn.start && turn.end < size
        && turn.start === (i ? turns[i - 1].end : 0) && (i < turns.length - 1 || turn.end === size - 1));
  }
  return value.kind === 'ride' && typeof value.mode === 'string' && rideModes.has(value.mode as TransitProviderMode)
    && typeof value.lineCode === 'string' && typeof value.color === 'string'
    && (value.headsign === undefined || (typeof value.headsign === 'string' && value.headsign.trim() !== ''))
    && isNonnegativeNumber(value.stopCount) && isPoint(value.board) && isPoint(value.alight)
    && (value.stops === undefined || hasRideStopSequence(value.stops, value.stopCount, value.board, value.alight))
    && (value.estimatedDuration === undefined || typeof value.estimatedDuration === 'boolean');
}

function isProviderCoverage(value: unknown): value is TransitProviderCoverage[] {
  if (!Array.isArray(value) || value.length !== Object.keys(providerModes).length) return false;
  const seen = new Set<string>();
  for (const entry of value) {
    if (!isRecord(entry) || Object.keys(entry).length !== 5 || typeof entry.provider !== 'string'
      || !Object.hasOwn(providerModes, entry.provider) || seen.has(entry.provider)
      || !Array.isArray(entry.modes) || !entry.modes.every((mode) => typeof mode === 'string')
      || typeof entry.retrievedAt !== 'string' || !Number.isFinite(Date.parse(entry.retrievedAt))
      || (entry.status !== 'current' && entry.status !== 'stale')
      || typeof entry.sourceSha256 !== 'string' || !sha256Pattern.test(entry.sourceSha256)) return false;
    const expectedModes = providerModes[entry.provider as keyof typeof providerModes];
    if (entry.modes.length !== expectedModes.length
      || !entry.modes.every((mode, index) => mode === expectedModes[index])) return false;
    seen.add(entry.provider);
  }
  return seen.size === Object.keys(providerModes).length;
}

function hasValidExactTiming(departureAt: unknown, arrivalAt: unknown, arrivalDeadline?: number): boolean {
  if (departureAt === undefined && arrivalAt === undefined) return arrivalDeadline === undefined;
  const arrival = parseInstant(arrivalAt);
  return parseInstant(departureAt) <= arrival && (arrivalDeadline === undefined || arrival <= arrivalDeadline);
}

function isKurus(value: unknown): boolean {
  return value === null || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0);
}

function isRouteFare(value: unknown): boolean {
  return isRecord(value) && typeof value.effectiveDate === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(value.effectiveDate)
    && isKurus(value.fullKurus) && isKurus(value.studentKurus) && Array.isArray(value.rides)
    && (value.tariff === undefined || (isRecord(value.tariff) && Number.isFinite(parseInstant(value.tariff.checkedAt))
      && typeof value.tariff.fallback === 'boolean' && typeof value.tariff.sourceUrl === 'string'
      && /^https:\/\/tuhim\.ibb\.gov\.tr\/media\//u.test(value.tariff.sourceUrl)))
    && value.rides.every((ride) => isRecord(ride) && typeof ride.lineCode === 'string'
      && isKurus(ride.fullKurus) && isKurus(ride.studentKurus)
      && (ride.note === undefined || typeof ride.note === 'string'));
}

function isItinerary(value: unknown, arrivalDeadline?: number): boolean {
  return isRecord(value)
    && isNonnegativeNumber(value.durationMinutes) && isNonnegativeNumber(value.walkingMinutes)
    && isNonnegativeNumber(value.transferCount)
    && typeof value.departureTime === 'string' && typeof value.arrivalTime === 'string'
    && hasValidExactTiming(value.departureAt, value.arrivalAt, arrivalDeadline)
    && Array.isArray(value.steps) && value.steps.length > 0 && value.steps.every(isStep)
    && Array.isArray(value.keyPoints) && value.keyPoints.every(isPoint)
    && isRecord(value.metadata) && typeof value.metadata.dataVersion === 'string'
    && typeof value.metadata.generatedAt === 'string' && typeof value.metadata.serviceDate === 'string'
    && typeof value.metadata.approximateWalking === 'boolean' && isGeometryQuality(value.metadata.geometryQuality);
}

function isRouteResponse(value: unknown, arrivalDeadline?: number): value is TransitRouteResponse {
  if (!isRecord(value) || !isRecord(value.metadata) || !isRecord(value.diagnostics)) return false;
  const { metadata, diagnostics, itineraries } = value;
  return typeof metadata.dataVersion === 'string' && typeof metadata.usedFallback === 'boolean'
    && (metadata.providerCoverage === undefined || isProviderCoverage(metadata.providerCoverage))
    && isNonnegativeNumber(diagnostics.connectionBuckets) && isNonnegativeNumber(diagnostics.connectionShards)
    && isNonnegativeNumber(diagnostics.originCandidates) && isNonnegativeNumber(diagnostics.destinationCandidates)
    && (diagnostics.transferGraphLoaded === undefined || typeof diagnostics.transferGraphLoaded === 'boolean')
    && Array.isArray(itineraries) && itineraries.length > 0
    && itineraries.every((itinerary) => isItinerary(itinerary, arrivalDeadline));
}

function getErrorCode(value: unknown): TransitRouteErrorCode {
  const code = isRecord(value) && isRecord(value.error) ? value.error.code : undefined;
  return typeof code === 'string' && Object.hasOwn(errorMessages, code)
    ? code as TransitRouteErrorCode
    : 'DATA_UNAVAILABLE';
}

async function fetchTransitRoutes(
  body: string,
  { arrivalAt, nightDepartureMs, signal, googleMap }: { googleMap?: boolean; arrivalAt?: Date; nightDepartureMs?: number; signal?: AbortSignal },
): Promise<TransitRouteResponse> {
  signal?.throwIfAborted();
  const endpoint = nightDepartureMs === undefined ? '/api/transit/route' : '/api/transit/night-route';
  let response: Response;
  let payload: unknown;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(googleMap && { 'X-HU-Map': 'google' }) },
      body,
      signal,
      cache: 'no-store',
    });
    payload = await response.json();
  } catch {
    signal?.throwIfAborted();
    throw new TransitRouteError('DATA_UNAVAILABLE');
  }

  signal?.throwIfAborted();
  if (!response.ok) throw new TransitRouteError(getErrorCode(payload), arrivalAt !== undefined);
  const deadline = nightDepartureMs === undefined ? arrivalAt?.getTime() : nightDepartureMs + nightHorizonMs;
  if (!isRouteResponse(payload, deadline)) throw new TransitRouteError('DATA_UNAVAILABLE');
  for (const itinerary of payload.itineraries) {
    if (nightDepartureMs !== undefined && (parseInstant(itinerary.departureAt) < nightDepartureMs
      || !itinerary.steps.some((step) => step.kind === 'ride'))) throw new TransitRouteError('DATA_UNAVAILABLE');
    if (itinerary.fare !== undefined && !isRouteFare(itinerary.fare)) delete itinerary.fare;
    for (const step of itinerary.steps) {
      if (step.kind === 'ride' && step.iettTiming !== undefined
        && (step.mode !== 'bus' || !isIettTiming(step.iettTiming))) delete step.iettTiming;
      if (step.kind === 'ride' && step.alightingOptions !== undefined
        && !hasAlightingOptions(step.alightingOptions, step)) delete step.alightingOptions;
    }
  }
  return payload;
}

function routeRequestBody(input: TransitRouteRequest): string {
  const origin = canonicalizeRouteCoordinates(...input.origin);
  const destination = canonicalizeRouteCoordinates(...input.destination);
  const { arrivalAt } = input;
  const requestedTime = arrivalAt ?? input.departureAt;
  if (!origin || !destination || !Number.isFinite(requestedTime.getTime()) || !travelModes.has(input.travelMode)) {
    throw new TransitRouteError('INVALID_REQUEST');
  }

  return JSON.stringify({
    originLat: origin[0],
    originLng: origin[1],
    destinationLat: destination[0],
    destinationLng: destination[1],
    ...(arrivalAt ? { arrivalAt: arrivalAt.toISOString() } : { departureAt: requestedTime.toISOString() }),
    preference: input.preference,
    travelMode: input.travelMode,
  });
}

export async function requestNightRoutes(
  { origin, destination, departureAt }: Pick<TransitRouteRequest, 'origin' | 'destination' | 'departureAt'>,
  signal?: AbortSignal,
): Promise<TransitRouteResponse> {
  signal?.throwIfAborted();
  const body = routeRequestBody({ origin, destination, departureAt, preference: 'fastest', travelMode: 'transit' });
  return fetchTransitRoutes(body, { nightDepartureMs: departureAt.getTime(), signal });
}

export async function requestTransitRoutes(
  input: TransitRouteRequest,
  signal?: AbortSignal,
  googleMap = false,
): Promise<TransitRouteResponse> {
  signal?.throwIfAborted();
  const body = routeRequestBody(input);
  const { arrivalAt } = input;
  const load = async () => {
    const response = await fetchTransitRoutes(body, { arrivalAt, signal, googleMap });
    if (response.itineraries.some(item => item.steps.some(leg => leg.kind === 'walk' && leg.mobility &&
      !leg.mobility.turns.length && (leg.mobility.sidewalkGaps || leg.mobility.steepMeters > 0)) &&
      (!isMobility(input.preference) || input.travelMode !== 'walking' || item.steps.length !== 1 ||
        !item.metadata.approximateWalking))) throw new TransitRouteError('DATA_UNAVAILABLE');
    if (isMobility(input.preference) && response.itineraries.some(item => {
      // A scheduled alternative without assessed paths can only be a preview.
      if (item.metadata.dataVersion === 'google-transit') {
        return !googleMap || input.travelMode === 'walking' || item.metadata.unverifiedAccess !== input.preference;
      }
      return item.steps.some(leg => leg.kind === 'walk' && leg.mobility?.profile !== input.preference);
    })) {
      throw new TransitRouteError('DATA_UNAVAILABLE');
    }
    return response;
  };
  try {
    return await load();
  } catch (error) {
    if (arrivalAt !== undefined || !(error instanceof TransitRouteError) || error.code !== 'DATA_UNAVAILABLE') {
      throw error;
    }
    return load();
  }
}
