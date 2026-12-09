import { getIstanbulkartTariff, getMinibusDistanceTariff, getMinibusLineFare } from '@/services/transit-fares';
import { parseRouteRequest, type RoutePreference, type TransitItinerary } from '@/lib/transit/contracts';
import { haversineDistanceMeters } from '@/lib/transit/distance';
import {
  fareCards, farePreferences, fareWalkingLimits,
  type FareCard, type FarePreference, type FareRoute, type FareWalking, type TransitFareResponse,
} from '@/lib/transit/fare-contract';
import { fareLineCode, fareStopName, priceFareRoute, quoteFareRoute } from '@/lib/transit/fare-pricing';
import { highlightFareRoutes, rankFareRoutes } from '@/lib/transit/fare-ranking';
import { localFareRoute, requestGoogleFareRoutes } from '@/lib/transit/fare-route-sources';
import { requestGoogleWalkingItinerary } from '@/lib/transit/walking-route';
import { createTransitRouteHandler } from '../route/handler';

export const runtime = 'nodejs';

const localRoute = createTransitRouteHandler({ limits: { wallTimeMs: 6500 } });
const privateHeaders = { 'Cache-Control': 'private, no-store' };

function json(payload: TransitFareResponse | { error: string }, status = 200) {
  return Response.json(payload, { status, headers: privateHeaders });
}

export async function POST(request: Request) {
  let input: ReturnType<typeof parseRouteRequest>;
  let card: FareCard;
  let preference: FarePreference;
  let walking: FareWalking;
  let marmarayRefund: boolean;
  let metrobusRefund: boolean;
  let includeFareQuotes: boolean;
  let coordinateBody: Record<string, unknown>;

  const now = new Date();
  try {
    const contentType = request.headers.get('content-type')?.split(';')[0].trim();
    if (contentType !== 'application/json' || Number(request.headers.get('content-length')) > 1024) throw new Error();
    const text = await request.text();
    if (text.length > 1024) throw new Error();
    const payload = JSON.parse(text);
    ({ card, preference = 'any', walking = 'any', marmarayRefund = true, metrobusRefund = true,
      includeFareQuotes = false, ...coordinateBody } = payload);
    if (typeof card !== 'string' || typeof preference !== 'string' || typeof walking !== 'string'
      || !Object.hasOwn(fareCards, card) || !Object.hasOwn(farePreferences, preference)
      || !Object.hasOwn(fareWalkingLimits, walking)
      || typeof marmarayRefund !== 'boolean' || typeof metrobusRefund !== 'boolean' || typeof includeFareQuotes !== 'boolean'
      || Object.keys(coordinateBody).length !== 4
      || !['originLat', 'originLng', 'destinationLat', 'destinationLng'].every((key) => Object.hasOwn(coordinateBody, key))) throw new Error();
    input = parseRouteRequest({
      ...coordinateBody, preference: 'fastest', travelMode: 'transit', departureAt: now.toISOString(),
    }, now);
  } catch {
    return json({ error: 'Başlangıç, hedef veya rota tercihi geçersiz.' }, 400);
  }

  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(6500)]);
  const maxWalking = fareWalkingLimits[walking].minutes;
  const planPreference: RoutePreference = walking === 'less' ? 'less-walking' : 'fastest';
  const googlePreference = walking === 'less' ? 'less_walking' : undefined;

  async function loadLocal(): Promise<FareRoute[]> {
    const response = await localRoute(new Request(request.url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
      body: JSON.stringify({
        ...coordinateBody, preference: planPreference, travelMode: 'transit', departureAt: input.departureAt.toISOString(),
      }),
    }));
    if (response.status === 404) return [];
    if (!response.ok) throw new Error('Local routing unavailable');
    const { itineraries } = await response.json() as { itineraries: TransitItinerary[] };
    return itineraries.map(localFareRoute);
  }

  async function loadWalking(): Promise<FareRoute[]> {
    // A straight line is a lower bound on the walking distance.
    if (maxWalking !== null && haversineDistanceMeters(input.origin, input.destination) > maxWalking * 90) return [];
    const itinerary = await requestGoogleWalkingItinerary({ ...input, travelMode: 'walking' }, { signal });
    return [{ ...localFareRoute(itinerary), source: 'google' }];
  }

  const [[local, google, walkingOnly], istanbulkart] = await Promise.all([
    Promise.allSettled([loadLocal(), requestGoogleFareRoutes(input.origin, input.destination, googlePreference, signal), loadWalking()]),
    getIstanbulkartTariff(),
  ]);
  const candidates = [google, local, walkingOnly].flatMap((result) => result.status === 'fulfilled' ? result.value : []);
  if (candidates.length === 0 && local.status === 'rejected' && google.status === 'rejected') {
    return json({ error: 'Rota kaynaklarına şu anda ulaşılamıyor. Biraz sonra yeniden deneyin.' }, 503);
  }
  const eligibleRoutes = maxWalking === null ? candidates : candidates.filter((route) => route.walkingMinutes <= maxWalking);
  const lines = new Set(eligibleRoutes.flatMap((route) =>
    route.rides.filter((ride) => ride.vehicle === 'minibus').map((ride) => ride.line)));
  const minibus = lines.size ? await getMinibusDistanceTariff() : undefined;
  const minibuses = new Map(await Promise.all([...lines].map(async (line) =>
    [line, minibus ? await getMinibusLineFare(line, minibus.table.effectiveDate) : null] as const)));

  const pricing = { istanbulkart: istanbulkart.table, minibus: minibus?.table, marmarayRefund, metrobusRefund };
  const priced = eligibleRoutes.map((route) => priceFareRoute(route, card, minibuses, pricing));
  // Two providers can return the same trip. Keep the priced version, and retain
  // genuinely distinct trips even when they use the same line.
  const unique = new Map<string, (typeof priced)[number]>();
  for (const route of priced) {
    const key = JSON.stringify(route.rides.map(({ vehicle, line, board, alight }) =>
      [vehicle, vehicle === 'metrobus' ? 'metrobus' : fareLineCode(line), fareStopName(board), fareStopName(alight)]));
    const previous = unique.get(key);
    if (!previous || (previous.totalKurus === null && route.totalKurus !== null)) unique.set(key, route);
  }
  const routes = [...unique.values()].map((route) => includeFareQuotes
    ? { ...route, fareQuotes: quoteFareRoute(route, minibuses, pricing) }
    : route);
  return json({
    routes: rankFareRoutes(highlightFareRoutes(routes), preference),
    googleAvailable: google.status === 'fulfilled',
    walkLimitExceeded: candidates.length > 0 && eligibleRoutes.length === 0,
    tariff: {
      effectiveDate: istanbulkart.table.effectiveDate,
      checkedAt: istanbulkart.table.checkedAt,
      sourceUrl: istanbulkart.table.sourceUrl,
      fallback: istanbulkart.fallback,
    },
  });
}
