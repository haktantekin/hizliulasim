import { getLiveIettToken, sharedIettLocations, verifyLiveIettSession } from './iett-live.ts';
import { getHatOtoKonum } from './iett.ts';
import { getIettAlerts, iettAlertsCmsEndpoint, type IettAlertsResult } from './iett-alerts.ts';
import { getNearbyTripCancellations } from '../lib/transit/nearby-cancellations.ts';
import { readWeeklyLine } from '../lib/transit/weekly-stop-times.ts';
import { timeBusRoute, type TimingCandidate, type TimingData } from '../lib/transit/iett-timing.ts';
import { normalizeIettStaticCode } from '../lib/iett-static/contracts.ts';
import type { TransitItinerary } from '../lib/transit/contracts.ts';

const minute = 60_000;
let notices: { until: number; result: Promise<IettAlertsResult> } | undefined;
function readAlerts() {
  const now = Date.now();
  if (!notices || notices.until <= now) {
    const endpoint = new URL(process.env.IETT_ALERTS_CMS_URL?.trim() || iettAlertsCmsEndpoint);
    endpoint.searchParams.set('consumer', 'nearby-v1-' + Math.floor(now / (5 * minute)));
    notices = { until: now + minute, result: getIettAlerts({ preserveLineCodes: true }, { endpoint: endpoint.href }) };
  }
  return notices.result;
}

async function readFleet(code: string) {
  const { entry, cacheStatus } = await sharedIettLocations(getHatOtoKonum)(code);
  return cacheStatus === 'STALE' ? [] : entry.data;
}

async function within<T>(request: Promise<T>, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([request, new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), ms); })]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

function busOnly({ itinerary }: TimingCandidate) {
  return itinerary.steps.some(s => s.kind === 'ride')
    && itinerary.steps.every(s => s.kind === 'walk' || (s.mode === 'bus' && normalizeIettStaticCode(s.lineCode) === s.lineCode));
}

export function createIettTimingService({
  verify = verifyLiveIettSession, getFleet = readFleet, getLine = readWeeklyLine, alerts = readAlerts,
  clock = Date.now, maxWait = 4000,
} = {}) {
  return async (options: TimingCandidate[], departureAt: Date, request: Request): Promise<TransitItinerary[]> => {
    const start = departureAt.getTime();
    const requested = clock();
    const lines = new Set(options.filter(busOnly).flatMap(o => o.itinerary.steps.flatMap(s => s.kind === 'ride' ? [s.lineCode] : [])));
    if (!lines.size || start < requested - 5 * minute || request.signal.aborted) return options.map(o => o.itinerary);

    // No session, route endpoints or user coordinates are ever sent to İETT.
    const token = Math.abs(start - requested) < 2 * minute ? getLiveIettToken(request) : null;
    const member = token ? within(verify(token), 1200) : undefined;
    const notices = within(alerts(), Math.min(maxWait, 1500));
    const feeds = new Map<string, TimingData>();
    await Promise.all([...lines].map(async code => {
      const schedule = within(getLine(code), maxWait);
      const vehicles = await member === 'valid' && !request.signal.aborted
        ? within(getFleet(code), Math.min(2200, Math.max(1, maxWait - (clock() - requested)))) : undefined;
      const [line, fleet] = await Promise.all([schedule, vehicles]);
      if (line) feeds.set(code, { line, fleet });
    }));
    const bulletin = await notices;
    const now = clock();
    const cancellations = bulletin ? getNearbyTripCancellations(bulletin, new Date(now), lines) : [];
    const timed: TransitItinerary[] = [];
    const unknown: TransitItinerary[] = [];
    const other: TransitItinerary[] = [];
    for (const candidate of options) {
      if (!busOnly(candidate)) {
        other.push(candidate.itinerary);
        continue;
      }
      const route = timeBusRoute(candidate, feeds, Math.max(start, now), now, cancellations);
      if (route) timed.push(route);
      else if (route === undefined) unknown.push(candidate.itinerary);
    }
    // An unverified transfer must not outrank a known, catchable departure.
    // Keep the old, labelled estimate only when none of the buses could be timed.
    return [...other, ...(timed.length ? timed : unknown)];
  };
}
