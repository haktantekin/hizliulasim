import { sharedStopHour } from '../../../../lib/transit/stop-hour-cache.ts';
import { unstable_cache } from 'next/cache';
import { getIettAlerts, iettAlertsCmsEndpoint } from '../../../../services/iett-alerts.ts';
import { createNearbyDeparturesHandler } from './handler.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const alertCacheWindowMs = 5 * 60_000;

const loadNearbyAlertsForWindow = unstable_cache(
  async (window: number) => {
    const endpoint = new URL(process.env.IETT_ALERTS_CMS_URL?.trim() || iettAlertsCmsEndpoint);
    // Keep one shared URL per time window because the CMS page cache can keep serving an expired response.
    endpoint.searchParams.set('consumer', `nearby-v1-${window}`);
    return getIettAlerts({ preserveLineCodes: true }, { endpoint: endpoint.href });
  },
  ['nearby-iett-alerts-window'],
  { revalidate: 120, tags: ['iett-alerts'] },
);

export const GET = createNearbyDeparturesHandler(undefined, undefined, () =>
  loadNearbyAlertsForWindow(Math.floor(Date.now() / alertCacheWindowMs)), sharedStopHour);
