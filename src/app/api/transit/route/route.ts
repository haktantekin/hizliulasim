import { createTransitRouteHandler } from './handler.ts';
import { createIettTimingService } from '../../../../services/iett-route-times.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = createTransitRouteHandler({
  timeBuses: createIettTimingService(),
  async loadMinibusRates(lines) {
    const { getMinibusDistanceTariff, getMinibusLineFare } = await import('../../../../services/transit-fares.ts');
    const rates = await getMinibusDistanceTariff();
    const prices = await Promise.all(lines.map(async line =>
      [line, await getMinibusLineFare(line, rates.table.effectiveDate).catch(() => null)] as const));
    return { ...rates, lines: new Map(prices) };
  },
  async loadFareTariff() {
    const { getIstanbulkartTariff } = await import('../../../../services/transit-fares.ts');
    return getIstanbulkartTariff();
  },
});
