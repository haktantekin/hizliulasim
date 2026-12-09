import { verifyLiveIettSession } from '../../../../../services/iett-live.ts';
import { fetchIettStopArrivals } from '../../../../../services/iett-stop-arrivals.ts';
import { createLiveArrivalsHandler } from './handler.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createLiveArrivalsHandler({
  verifySession: verifyLiveIettSession,
  loadArrivals: fetchIettStopArrivals,
});
