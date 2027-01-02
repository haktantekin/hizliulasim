import { parseRouteRequest, type Coordinate, type TransitItinerary } from '../../../../lib/transit/contracts.ts';
import { getTransitRouteFare, type MinibusRates } from '../../../../lib/transit/fare-route-sources.ts';
import { buildItinerary } from '../../../../lib/transit/itinerary.ts';
import { compareItineraries } from '../../../../lib/transit/itinerary-ranking.ts';
import { getServiceContext } from '../../../../lib/transit/service-calendar.ts';
import type { TimingCandidate } from '../../../../lib/transit/iett-timing.ts';
import { currentNetworkJoin } from '../../../../lib/iett-static/network-service.ts';
import { networkGrid } from '../../../../lib/iett-static/network-join.ts';
import { isNightDeparture, nightHorizonMs } from '../../../../lib/transit/night-time.ts';
import { DEFAULT_ROUTER_LIMITS, getAllowedTransitModes, getArriveByConnectionPaths, getTopologyConnectionPaths,
  getStartupConnectionPaths, routeTransitSnapshot, routeTransitArriveBy, routeTransitTopology, type RouterLimits, type StopWalk } from '../../../../lib/transit/router.ts';
import { loadActiveSnapshotWithPreflight, loadSnapshotWithRoutingPilot, TransitSnapshotError } from '../../../../lib/transit/snapshot-source.ts';
import { estimateWalk, findDirectRouteStops, findNearbyStops, getNearbyStopGridPaths, loadNearbyStopGrid,
  type NearbyStop } from '../../../../lib/transit/spatial.ts';
import { googleTransit, rankRoutes } from '../../../../lib/maps/google-transit.ts';
import { sameSiteMapRequest } from '../../../../lib/maps/quota.ts';
import { walkingItinerary } from '../../../../lib/maps/road.ts';
import { isMobility, mobilityArea } from '../../../../lib/transit/mobility.ts';
import { haversineDistanceMeters } from '../../../../lib/transit/distance.ts';
import { inArea } from '../../../../lib/transit/walk-access.ts';
import { mobilityPlanner } from '../../../../lib/transit/mobility-route.ts';
import { assessTransitPreviews, walkingNetwork } from '../../../../lib/transit/mobility-source.ts';
import { WalkingRouteError } from '../../../../lib/transit/walking-route.ts';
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

function errorResponse(code: RouteErrorCode, arriveBy: boolean, accessibleWalk: boolean): Response {
  const { status, message } = errors[code];
  if (code === 'NO_ROUTE' && accessibleWalk && !arriveBy)
    return json({ error: { code, message: 'Bu tercihle kesintisiz bir yaya bağlantısı bulunamadı.' } }, status);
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
  searchGoogle?: typeof googleTransit;
  loadMinibusRates?: (lines: string[]) => Promise<MinibusRates>;
  timeBuses?: (options: TimingCandidate[], start: Date, request: Request) => Promise<TransitItinerary[]>;
}

export function createTransitRouteHandler({
  now = () => new Date(),
  clock = () => performance.now(),
  night = false,
  limits: overrides = {},
  log = (entry) => { process.stdout.write(`${JSON.stringify(entry)}\n`); },
  walkingRoute,
  loadFareTariff,
  searchGoogle = googleTransit,
  loadMinibusRates,
  timeBuses,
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
    let nearbyWalks: TransitItinerary[] = [];
    let alternatives = 0;
    let arriveBy = false;
    let accessibleWalk = false;

    function fail(code: RouteErrorCode, reason: string = code) {
      if (nearbyWalks.length && code !== 'INVALID_REQUEST' && reason !== 'INTERNAL_ERROR') {
        outcome = 'ok';
        fallbackReason = reason;
        usedFallback = true;
        alternatives = nearbyWalks.length;
        version = nearbyWalks[0].metadata.dataVersion;
        for (const item of nearbyWalks) item.metadata.walkOnlyReason = code === 'NO_ROUTE' ? 'no-transit' : 'unavailable';
        return json({ itineraries: nearbyWalks, metadata: { dataVersion: version, usedFallback },
          diagnostics: { ...diagnostics, originCandidates, destinationCandidates } });
      }
      outcome = code;
      errorCode = reason;
      return errorResponse(code, arriveBy, accessibleWalk);
    }

    let googleQuery: ReturnType<typeof parseRouteRequest> | undefined;
    let googleResults: Promise<TransitItinerary[] | null> | undefined;
    let shortWalk: Promise<TransitItinerary | null> | undefined;
    let fareRequest: ReturnType<NonNullable<RouteHandlerOptions['loadFareTariff']>> | undefined;
    async function price(itineraries: TransitItinerary[]) {
      const lines = new Set(itineraries.flatMap(item => item.steps.flatMap(s =>
        s.kind === 'ride' && s.mode === 'minibus' ? [s.lineCode] : [])));
      const [tariff, minibus] = await Promise.all([fareRequest,
        lines.size ? loadMinibusRates?.([...lines]).catch(() => undefined) : undefined]);
      return itineraries.map(itinerary => {
        const fare = getTransitRouteFare(itinerary, tariff?.table, minibus);
        if (fare && tariff) {
          const { checkedAt, sourceUrl } = tariff.table;
          fare.tariff = { checkedAt, sourceUrl, fallback: tariff.fallback || !!(fare.includesMinibus && minibus?.fallback) };
        }
        return fare ? { ...itinerary, fare } : itinerary;
      });
    }
    let localOptions: TransitItinerary[] = [];
    const googleMap = request.headers.get('x-hu-map') === 'google';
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
      const profile = isMobility(query.preference) ? query.preference : undefined;
      accessibleWalk = !!profile && query.travelMode === 'walking';
      if (profile && !inArea([query.origin, query.destination], mobilityArea)) return fail('NO_ROUTE');
      const mobility = profile ? mobilityPlanner(query, profile, await walkingNetwork(request)) : undefined;
      if (query.travelMode === 'walking') {
        const itineraries = mobility ? mobility.walking(requestedAt) :
          [walkingRoute ? await walkingRoute(query, abort.signal) : await walkingItinerary(query, googleMap, abort.signal)];
        checkTime();
        if (!itineraries.length) return fail('NO_ROUTE');
        version = itineraries[0].metadata.dataVersion;
        alternatives = itineraries.length;
        usedFallback = Boolean(mobility && itineraries[0].metadata.approximateWalking);
        return json({ itineraries, metadata: { dataVersion: version, usedFallback },
          diagnostics: { ...diagnostics, originCandidates: 0, destinationCandidates: 0 } });
      }

      if (googleMap && !night && !arrivalAt && wallTimeMs === null && query.travelMode !== 'bus'
        && sameSiteMapRequest(request)) {
        googleQuery = query;
        googleResults = searchGoogle(query, request.signal).catch(() => null);
        if (!profile && query.travelMode === 'transit' && haversineDistanceMeters(query.origin, query.destination) <= 1500) {
          const pedestrian = { ...query, travelMode: 'walking' as const };
          shortWalk = (walkingRoute ? walkingRoute(pedestrian, request.signal)
            : walkingItinerary(pedestrian, true, request.signal)).catch(() => null);
        }
      }
      // “Tümü” can also offer a short, assessed pedestrian option. Never
      // substitute it for an explicitly requested vehicle mode.
      if (mobility && query.travelMode === 'transit' && haversineDistanceMeters(query.origin, query.destination) <= 1800) {
        nearbyWalks = mobility.walking(requestedAt).filter(i => i.steps[0].distanceMeters <= 1800);
        if (nearbyWalks.length && wallTimeMs === null) timer = setTimeout(() => abort.abort(), 5000);
      }
      fareRequest = loadFareTariff?.().catch(() => ({ table: fallbackIstanbulkartTariff, fallback: true }));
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
        parallelPreflight: night || !!googleQuery,
        onFallback: (reason) => { fallbackReason = reason; } });
      const pinned = night || arrivalAt || query.travelMode === 'bus' ? baseSnapshot
        : await loadSnapshotWithRoutingPilot(baseSnapshot, query.departureAt);
      // Version 1 contains IETT buses only. An expired pilot cannot add any
      // train or minibus, so don't scan the full bus graph for those requests.
      if (!arrivalAt && pinned.manifest.schemaVersion === 1 && !pinned.routingPilot
        && (query.travelMode === 'metro' || query.travelMode === 'minibus')) {
        version = pinned.version;
        return fail('NO_ROUTE');
      }
      const network = !night && !arrivalAt && !pinned.usedFallback && query.travelMode !== 'metro'
        && query.travelMode !== 'minibus' ? currentNetworkJoin(pinned.manifest) : undefined;
      const snapshot = network ? { ...pinned, network } : pinned;
      version = snapshot.version;
      const context = getServiceContext(query.departureAt, snapshot.manifest);
      const estimatedNetwork = !night && !arrivalAt && context.serviceDate > snapshot.manifest.serviceDateRange.end;
      usedFallback = snapshot.usedFallback || estimatedNetwork;
      if (estimatedNetwork) fallbackReason ??= 'OUTSIDE_SERVICE_CALENDAR';
      if (night && !context.serviceDays.length) {
        return fail('DATA_UNAVAILABLE', 'OUTSIDE_SERVICE_CALENDAR');
      }

      checkTime();
      const baseGrid = await loadNearbyStopGrid(snapshot, points, checkTime);
      const grid = network ? networkGrid(baseGrid, network, points) : baseGrid;
      checkTime();
      function endpointWalks(nearby: NearbyStop[], role: 'access' | 'egress') {
        return mobility ? mobility.stops(nearby, role) : nearby.map(stopWalk);
      }
      function candidateWalks(point: Coordinate, role: 'access' | 'egress'): StopWalk[] {
        if (!snapshot.routingPilot) return endpointWalks(findNearbyStops(point, grid, {}), role);
        const pilotPrefix = query.travelMode === 'transit' ? 'pilot:' : `pilot:${query.travelMode}:`;
        const pilotStops = findNearbyStops(point, grid, { include: ({ stopId }) => stopId.startsWith(pilotPrefix) });
        const busStops = query.travelMode === 'transit'
          ? findNearbyStops(point, grid, { include: ({ stopId }) => !stopId.startsWith('pilot:') }) : [];
        return endpointWalks([...busStops, ...pilotStops], role);
      }
      const access = candidateWalks(query.origin, 'access');
      const egress = candidateWalks(query.destination, 'egress');
      originCandidates = access.length;
      destinationCandidates = egress.length;
      checkTime();
      const expand = !night && !arrivalAt && (query.travelMode === 'transit' || query.travelMode === 'bus');
      if ((!access.length || !egress.length) && !expand) return fail('NO_ROUTE');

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
      const journeys = result.status === 'ok' ? [...result.journeys] : [];
      const hasDirect = journeys.some(journey => new Set(journey.flatMap(step => step.kind === 'ride' ? [step.routeId] : [])).size === 1);
      if (expand && !hasDirect && maxAlternatives > 0) {
        const wider = await routeTransitTopology(snapshot, { ...routingQuery,
          access: endpointWalks(findDirectRouteStops(query.origin, grid), 'access'),
          egress: endpointWalks(findDirectRouteStops(query.destination, grid), 'egress'),
          limits: { ...limits, maxBoardings: 1 },
        }, routingOptions);
        if (wider.status === 'ok') {
          if (query.preference === 'fewer-transfers' || !journeys.length) journeys.unshift(...wider.journeys);
          else if (maxAlternatives > 1) journeys.splice(1, 0, ...wider.journeys);
        }
      }
      if (!journeys.length) return fail('NO_ROUTE');

      const candidates: TimingCandidate[] = [];
      for (const journey of journeys.slice(0, maxAlternatives)) {
        checkTime();
        const itinerary = await buildItinerary(journey, snapshot, { now });
        if (mobility && !mobility.apply(journey, itinerary)) continue;
        if (estimatedNetwork) {
          // Validate the original trip against its source date first. Fares and the
          // presented journey belong to the requested Istanbul date.
          itinerary.metadata.topologyReferenceDate = itinerary.metadata.serviceDate;
          itinerary.metadata.serviceDate = context.serviceDate;
          for (const step of itinerary.steps) {
            if (step.kind === 'ride') step.estimatedDuration = true;
          }
        }
        if (arrivalAt || night) {
          itinerary.departureAt = new Date(journey[0].departureEpochMs).toISOString();
          itinerary.arrivalAt = new Date(journey[journey.length - 1].arrivalEpochMs).toISOString();
        }
        const walks = journey.flatMap(leg => leg.kind === 'walk' ? [{
          seconds: leg.walkingSeconds,
          ...(leg.role === 'transfer' && { minimumTransfer: (leg.arrivalEpochMs - leg.departureEpochMs) / 1000 }),
        }] : []);
        candidates.push({ itinerary, walks });
      }
      // Reprice and rank only after every connection and transfer has been timed.
      if (!candidates.length) return fail('NO_ROUTE');
      const base = candidates.map(c => c.itinerary);
      const timed = timeBuses && expand
        ? await timeBuses(candidates, query.departureAt, request).catch(() => base) : base;
      checkTime();
      const itineraries = await price(timed);
      checkTime();
      if (!itineraries.length) return fail('NO_ROUTE');
      if (nearbyWalks.length) itineraries.push(nearbyWalks[0]);
      itineraries.sort((a, b) => compareItineraries(a, b, query.preference));
      if (nearbyWalks.length && itineraries.length > maxAlternatives) itineraries.length = maxAlternatives;
      const response = json({ itineraries, metadata: { dataVersion: version, usedFallback,
        ...(snapshot.manifest.schemaVersion === 2 && { providerCoverage: snapshot.manifest.providerCoverage }) },
        diagnostics: { ...diagnostics, originCandidates, destinationCandidates } });
      checkTime();
      localOptions = itineraries;
      alternatives = itineraries.length;
      return response;
    }

    try {
      if (wallTimeMs === null) {
        const local = await run().catch(error => {
          if (googleQuery && error instanceof TransitSnapshotError) return fail('DATA_UNAVAILABLE', error.code);
          throw error;
        });
        if (googleQuery && googleResults) {
          const [extra, walk] = await Promise.all([googleResults, shortWalk]);
          const candidates = [...extra ?? []];
          if (walk?.metadata.dataVersion === 'google-directions' && walk.steps[0]?.distanceMeters <= 1800) {
            candidates.push(walk);
          }
          if (!extra && !candidates.length && local.status === 404) return fail('DATA_UNAVAILABLE', 'PROVIDER_UNAVAILABLE');
          if (!candidates.length) return local;
          if (isMobility(googleQuery.preference)) await assessTransitPreviews(candidates).catch(() => {
            // Missing terrain must not let a partially checked route look safer.
            for (const item of candidates) delete item.metadata.previewBarriers;
          });
          const options = localOptions.length ? localOptions : nearbyWalks;
          const ranked = rankRoutes([...options, ...candidates], googleQuery, maxAlternatives);
          const added = ranked.filter(item => candidates.includes(item));
          if (added.length) {
            const priced = inArea([googleQuery.origin, googleQuery.destination], mobilityArea) ? await price(added) : added;
            const itineraries = ranked.map(item => priced[added.indexOf(item)] ?? item);
            version = itineraries[0].metadata.dataVersion;
            outcome = 'ok';
            errorCode = undefined;
            if (version.startsWith('google-')) usedFallback = !local.ok;
            alternatives = itineraries.length;
            for (const item of itineraries) delete item.metadata.walkOnlyReason;
            return json({ itineraries, metadata: {dataVersion: version, usedFallback},
              diagnostics: { ...diagnostics, originCandidates, destinationCandidates } });
          }
        }
        return local;
      }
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
