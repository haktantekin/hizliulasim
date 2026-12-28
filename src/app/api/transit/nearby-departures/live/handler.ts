import type { NearbyLiveDeparturesResponse, NearbyLiveStop } from '../../../../../lib/transit/nearby-departures-contract.ts';
import { getLiveIettToken, type LiveSessionStatus } from '../../../../../services/iett-live.ts';
import type { fetchIettStopArrivals } from '../../../../../services/iett-stop-arrivals.ts';

interface LiveArrivalsDependencies {
  verifySession(token: string): Promise<LiveSessionStatus>;
  loadArrivals: typeof fetchIettStopArrivals;
  now?: () => number;
}

function json(body: object, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export function createLiveArrivalsHandler({ verifySession, loadArrivals, now = Date.now }: LiveArrivalsDependencies) {
  const cache = new Map<string, { stop: NearbyLiveStop; expiresAt: number }>();
  const pending = new Map<string, Promise<NearbyLiveStop>>();

  function loadStop(stopCode: string): NearbyLiveStop | Promise<NearbyLiveStop> {
    const cached = cache.get(stopCode);
    if (cached && cached.expiresAt > now()) return cached.stop;
    const ongoing = pending.get(stopCode);
    if (ongoing) return ongoing;
    if (pending.size >= 12) return { stopCode, status: 'unavailable' };

    const reading = loadArrivals(stopCode, Infinity).then<NearbyLiveStop, NearbyLiveStop>(
      (result) => ({ stopCode, status: 'available', ...result }),
      () => ({ stopCode, status: 'unavailable' }),
    ).then((stop) => {
      cache.delete(stopCode);
      if (cache.size >= 512) cache.delete(cache.keys().next().value!);
      const expiresAt = now() + (stop.status === 'available' ? 60_000 : 15_000);
      cache.set(stopCode, { stop, expiresAt });
      return stop;
    }).finally(() => pending.delete(stopCode));

    pending.set(stopCode, reading);
    return reading;
  }

  return async function GET(request: Request): Promise<Response> {
    const values = new URL(request.url).searchParams.getAll('stopCodes');
    if (values.length !== 1 || !/^\d{1,12}(,\d{1,12}){0,2}$/u.test(values[0])) {
      return json({ code: 'INVALID_STOP_CODES' }, 400);
    }
    const stopCodes = [...new Set(values[0].split(','))];
    const token = getLiveIettToken(request);
    const session = token ? await verifySession(token) : 'invalid';
    if (session === 'invalid') return json({ code: 'AUTH_REQUIRED' }, 401);
    if (session === 'unavailable') return json({ code: 'AUTH_UNAVAILABLE' }, 503);

    const body: NearbyLiveDeparturesResponse = { stops: await Promise.all(stopCodes.map(loadStop)) };
    const scope = new URL(request.url).searchParams.get('scope');
    if (scope !== 'alerts' && !(scope === 'directions' && stopCodes.length === 1)) {
      body.stops = body.stops.map(stop => stop.status === 'available'
        ? { ...stop, arrivals: stop.arrivals.slice(0, 4) } : stop);
    }
    return json(body);
  };
}
