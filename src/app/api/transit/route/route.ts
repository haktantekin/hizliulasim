import { createTransitRouteHandler } from './handler.ts';
import { createIettTimingService } from '../../../../services/iett-route-times.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = createTransitRouteHandler({
  timeBuses: createIettTimingService(),
  async loadFareTariff() {
    const { getIstanbulkartTariff } = await import('../../../../services/transit-fares.ts');
    return getIstanbulkartTariff();
  },
});
