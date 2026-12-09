import { createTransitRouteHandler } from './handler.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = createTransitRouteHandler({
  async loadFareTariff() {
    const { getIstanbulkartTariff } = await import('../../../../services/transit-fares.ts');
    return getIstanbulkartTariff();
  },
});
