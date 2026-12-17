import { loadActiveIettStaticPackage } from '../../../../lib/iett-static/source';
import { loadActiveSnapshotWithPreflight } from '../../../../lib/transit/snapshot-source';
import { sharedStopHour } from '../../../../lib/transit/stop-hour-cache';
import { prepareStopHours } from '../../../../lib/transit/stop-hours';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// This job has no user-supplied inputs. Only warm the current service window.
// Coalesce concurrent requests, including on installations without a cron token.
type Counts = Awaited<ReturnType<typeof prepareStopHours>>;
let pending: Promise<Counts> | undefined;
let lastRun: { expires: number; counts: Counts } | undefined;

async function prepare() {
  const signal = AbortSignal.timeout(53_000);
  const checkTime = () => signal.throwIfAborted();
  const [counts] = await Promise.all([
    loadActiveSnapshotWithPreflight(() => [], { signal, checkTime, scheduledRouteReads: true })
      .then(snapshot => prepareStopHours(snapshot, new Date(), checkTime, sharedStopHour)),
    loadActiveIettStaticPackage(),
  ]);
  return counts;
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get('authorization') !== 'Bearer ' + secret) {
    return new Response(null, { status: 401 });
  }
  if (new URL(request.url).search) return new Response(null, { status: 400 });
  try {
    // Bound repeat calls even if the edge cache is bypassed. This caches job status only.
    if (!lastRun || lastRun.expires <= Date.now()) {
      pending ??= prepare().finally(() => { pending = undefined; });
      const counts = await pending;
      lastRun = { counts, expires: Date.now() + 300_000 };
    }
    return Response.json(lastRun.counts, { headers: { 'Cache-Control': secret ? 'private, no-store' : 'public, s-maxage=300' } });
  } catch {
    return new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
