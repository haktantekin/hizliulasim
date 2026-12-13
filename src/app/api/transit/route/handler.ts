import { parseRouteRequest, type Coordinate, type TransitItinerary } from '../../../../lib/transit/contracts.ts';
import { getTransitRouteFare } from '../../../../lib/transit/fare-route-sources.ts';
import { buildItinerary } from '../../../../lib/transit/itinerary.ts';
import { getServiceContext } from '../../../../lib/transit/service-calendar.ts';
import { isNightDeparture, nightHorizonMs } from '../../../../lib/transit/night-time.ts';
import { DEFAULT_ROUTER_LIMITS, getAllowedTransitModes, getArriveByConnectionPaths, getTopologyConnectionPaths,
  getStartupConnectionPaths, routeTransitSnapshot, routeTransitArriveBy, routeTransitTopology, type RouterLimits, type StopWalk } from '../../../../lib/transit/router.ts';
import { loadActiveSnapshotWithPreflight, loadSnapshotWithRoutingPilot, TransitSnapshotError } from '../../../../lib/transit/snapshot-source.ts';
import { estimateWalk, findNearbyStops, getNearbyStopGridPaths, loadNearbyStopGrid,
  type NearbyStop } from '../../../../lib/transit/spatial.ts';
import { requestGoogleWalkingItinerary, WalkingRouteError } from '../../../../lib/transit/walking-route.ts';
import { fallbackIstanbulkartTariff, type IstanbulkartTariff } from '../../../../data/transit/istanbul-fares.ts';

const errors = {
  INVALID_REQUEST: { status: 400, message: 'Konum veya rota seçeneği geçersiz.' },
  NO_ROUTE: { status: 404, message: 'Bu yolculuk için toplu taşıma rotası bulunamadı.' },
  DATA_UNAVAILABLE: { status: 503, message: 'Toplu taşıma verileri şu anda kullanılamıyor.' },
  ROUTE_TIMEOUT: { status: 504, message: 'Rota araması zaman veya işlem sınırına ulaştı.' },
} as const;

const MAX_ROUTE_REQUEST_BYTES = 1024;
const noArriveByRouteMessage = 'Seçtiğiniz varış saatine yetişen bir rota bulunamadı.';

type RouteErrorCode = keyof typeof errors;
type RouteOutcome = 'ok' | RouteErrorCode;

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

function errorResponse(code: RouteErrorCode, arriveBy: boolean): Response {
  const { status, message } = errors[code];
  return json({ error: { code, message: code === 'NO_ROUTE' && arriveBy ? noArriveByRouteMessage : message } }, status);
}

function stopWalk({ stop, distanceMeters }: NearbyStop): StopWalk {
  return { stopId: stop.stopId, distanceMeters, walkingSeconds: estimateWalk(distanceMeters).walkingSeconds };
}

interface RouteHandlerOptions {
  night?: boolean;
  now?: () => Date;
  clock?: () => number;
  limits?: Partial<RouterLimits>;
  log?: (entry: object) => void;
  walkingRoute?: (query: ReturnType<typeof parseRouteRequest>, signal: AbortSignal) => Promise<TransitItinerary>;
  loadFareTariff?: () => Promise<{ table: IstanbulkartTariff; fallback: boolean }>;
}

export function createTransitRouteHandler({
  now = () => new Date(),
  clock = () => performance.now(),
  night = false,
  limits: overrides = {},
  log = (entry) => { process.stdout.write(`${JSON.stringify(entry)}\n`); },
  walkingRoute = (query, signal) => requestGoogleWalkingItinerary(query, { signal }),
  loadFareTariff,
}: RouteHandlerOptions = {}) {
  const limits: Partial<RouterLimits> = night
    ? { wallTimeMs: 24000, horizonSeconds: nightHorizonMs / 1000, maxBoardings: 2, maxBuckets: 10, ...overrides }
    : overrides;
  const wallTimeMs = limits.wallTimeMs === undefined ? DEFAULT_ROUTER_LIMITS.wallTimeMs : limits.wallTimeMs;
  const maxAlternatives = limits.maxAlternatives ?? DEFAULT_ROUTER_LIMITS.maxAlternatives;

  return async (request: Request): Promise<Response> => {
    const started = clock();
    const abort = new AbortController();
    const deadlineError = new Error('Transit request deadline exceeded');
    const expired = () => abort.signal.aborted || (wallTimeMs !== null && clock() - started >= wallTimeMs);
    const checkTime = () => {
      if (expired()) throw deadlineError;
    };
    const diagnostics = { connectionBuckets: 0, connectionShards: 0, transferShards: 0 };
    let timer: ReturnType<typeof setTimeout> | undefined;
    let outcome: RouteOutcome = 'ok';
    let errorCode: string | undefined;
    let remoteReadFailure: string | undefined;
    let fallbackReason: string | undefined;
    let version: string | null = null;
    let usedFallback = false;
    let originCandidates = 0;
    let destinationCandidates = 0;
    let alternatives = 0;
    let arriveBy = false;

    function fail(code: RouteErrorCode, reason: string = code) {
      outcome = code;
      errorCode = reason;
      return errorResponse(code, arriveBy);
    }

    async function run() {
      const requestedAt = now();
      let query: ReturnType<typeof parseRouteRequest>;
      try {
        const url = new URL(request.url);
        const contentType = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
        const declaredLength = request.headers.get('content-length');
        if (request.method !== 'POST' || url.search.length > 0 || contentType !== 'application/json'
          || (declaredLength !== null && (!/^\d+$/u.test(declaredLength)
            || Number(declaredLength) > MAX_ROUTE_REQUEST_BYTES))) {
          return fail('INVALID_REQUEST');
        }
        const text = await request.text();
        if (new TextEncoder().encode(text).byteLength > MAX_ROUTE_REQUEST_BYTES) {
          return fail('INVALID_REQUEST');
        }
        query = parseRouteRequest(JSON.parse(text), requestedAt);
      } catch {
        return fail('INVALID_REQUEST');
      }
      const { arrivalAt } = query;
      arriveBy = arrivalAt !== undefined;
      if (night) {
        if (arrivalAt || query.travelMode !== 'transit' || query.preference !== 'fastest'
          || query.departureAt < requestedAt || !isNightDeparture(query.departureAt.getTime())) return fail('INVALID_REQUEST');
      }

      checkTime();
      if (query.travelMode === 'walking') {
        const itinerary = await walkingRoute(query, abort.signal);
        checkTime();
        version = itinerary.metadata.dataVersion;
        alternatives = 1;
        return json({ itineraries: [itinerary], metadata: { dataVersion: version, usedFallback: false },
          diagnostics: { ...diagnostics, originCandidates: 0, destinationCandidates: 0 } });
      }

      const fareRequest = loadFareTariff?.().catch(() => ({ table: fallbackIstanbulkartTariff, fallback: true }));
      const points = [query.origin, query.destination];
      const baseSnapshot = await loadActiveSnapshotWithPreflight((manifest) => [
        ...getNearbyStopGridPaths(manifest, points).values(),
        ...(arrivalAt
          ? getArriveByConnectionPaths(manifest, query.departureAt, arrivalAt, limits, checkTime)
          : night ? getStartupConnectionPaths(manifest, query.departureAt, limits, checkTime)
          : getTopologyConnectionPaths(manifest, query.departureAt, limits, checkTime)),
        ...(!night && manifest.schemaVersion === 2 ? [manifest.indexes.transferGraph] : []),
      ], { checkTime, signal: abort.signal, connectionPreflight: 'compressed',
        scheduledRouteReads: arriveBy || night,
        parallelPreflight: night,
        onFallback: (reason) => { fallbackReason = reason; } });
      const snapshot = night || arrivalAt || query.travelMode === 'bus' ? baseSnapshot
        : await loadSnapshotWithRoutingPilot(baseSnapshot, query.departureAt);
      version = snapshot.version;
      usedFallback = snapshot.usedFallback;
      if (night && !getServiceContext(query.departureAt, snapshot.manifest).serviceDays.length) {
        return fail('DATA_UNAVAILABLE', 'OUTSIDE_SERVICE_CALENDAR');
      }

      checkTime();
      const grid = await loadNearbyStopGrid(snapshot, points, checkTime);
      checkTime();
      function candidateWalks(point: Coordinate): StopWalk[] {
        if (!snapshot.routingPilot) return findNearbyStops(point, grid, {}).map(stopWalk);
        const pilotPrefix = query.travelMode === 'transit' ? 'pilot:' : `pilot:${query.travelMode}:`;
        const pilotStops = findNearbyStops(point, grid, { include: ({ stopId }) => stopId.startsWith(pilotPrefix) });
        const busStops = query.travelMode === 'transit'
          ? findNearbyStops(point, grid, { include: ({ stopId }) => !stopId.startsWith('pilot:') }) : [];
        return [...busStops, ...pilotStops].map(stopWalk);
      }
      const access = candidateWalks(query.origin);
      const egress = candidateWalks(query.destination);
      originCandidates = access.length;
      destinationCandidates = egress.length;
      checkTime();
      if (!access.length || !egress.length) return fail('NO_ROUTE');

      const routingQuery = {
        ...query, access, egress, limits, allowedModes: getAllowedTransitModes(query.travelMode),
      };
      const routingOptions = { clock, checkTime, diagnostics };
      const result = arrivalAt
        ? await routeTransitArriveBy(snapshot, { ...routingQuery, arrivalAt }, routingOptions)
        : night ? await routeTransitSnapshot(snapshot, routingQuery, { ...routingOptions, sameStopTransfersOnly: true })
        : await routeTransitTopology(snapshot, routingQuery, routingOptions);
      checkTime();
      if (result.status === 'budget-exceeded') return fail('ROUTE_TIMEOUT', result.budget);
      if (result.status === 'no-route') return fail('NO_ROUTE');

      const fareTariff = await fareRequest;
      const itineraries: TransitItinerary[] = [];
      for (const journey of result.journeys.slice(0, maxAlternatives)) {
        checkTime();
        const itinerary = await buildItinerary(journey, snapshot, { now });
        if (arrivalAt || night) {
          itinerary.departureAt = new Date(journey[0].departureEpochMs).toISOString();
          itinerary.arrivalAt = new Date(journey[journey.length - 1].arrivalEpochMs).toISOString();
        }
        const fare = getTransitRouteFare(itinerary, fareTariff?.table);
        if (fare && fareTariff) {
          const { checkedAt, sourceUrl } = fareTariff.table;
          fare.tariff = { checkedAt, sourceUrl, fallback: fareTariff.fallback };
        }
        itineraries.push(fare ? { ...itinerary, fare } : itinerary);
      }
      checkTime();
      if (!itineraries.length) return fail('NO_ROUTE');
      const response = json({ itineraries, metadata: { dataVersion: version, usedFallback,
        ...(snapshot.manifest.schemaVersion === 2 && { providerCoverage: snapshot.manifest.providerCoverage }) },
        diagnostics: { ...diagnostics, originCandidates, destinationCandidates } });
      checkTime();
      alternatives = itineraries.length;
      return response;
    }

    try {
      if (wallTimeMs === null) return await run();
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          abort.abort();
          reject(deadlineError);
        }, wallTimeMs);
      });
      return await Promise.race([run(), timeout]);
    } catch (error) {
      if (error === deadlineError || expired()) return fail('ROUTE_TIMEOUT', 'timeout');
      if (error instanceof WalkingRouteError) return fail(error.code, error.code);
      if (error instanceof TransitSnapshotError) {
        remoteReadFailure = error.remoteReadFailure;
        return fail('DATA_UNAVAILABLE', error.code);
      }
      return fail('DATA_UNAVAILABLE', 'INTERNAL_ERROR');
    } finally {
      clearTimeout(timer);
      abort.abort();
      log({ event: night ? 'transit_night_route' : 'transit_route', outcome, elapsedMs: Math.round(clock() - started), version, usedFallback,
        connectionShards: diagnostics.connectionShards, transferShards: diagnostics.transferShards,
        originCandidates, destinationCandidates, alternatives,
        ...(errorCode && { errorCode }), ...(remoteReadFailure && { remoteReadFailure }),
        ...(fallbackReason && { fallbackReason }) });
    }
  };
}
