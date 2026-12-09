import { unstable_cache } from 'next/cache';
import { getIettAlerts, iettAlertsCmsEndpoint } from '../../../../services/iett-alerts.ts';
import { createNearbyDeparturesHandler } from './handler.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const loadNearbyAlerts = unstable_cache(
  () => getIettAlerts({ preserveLineCodes: true }, {
    endpoint: process.env.IETT_ALERTS_CMS_URL?.trim() || iettAlertsCmsEndpoint,
  }),
  ['nearby-iett-alerts'],
  { revalidate: 120, tags: ['iett-alerts'] },
);

export const GET = createNearbyDeparturesHandler(undefined, undefined, loadNearbyAlerts);
