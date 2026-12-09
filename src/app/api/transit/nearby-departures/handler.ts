import { getNearbyDepartures } from '../../../../lib/transit/nearby-departures.ts';
import { canonicalizeRouteCoordinates } from '../../../../lib/transit/route-search-area.ts';
import { TransitSnapshotError } from '../../../../lib/transit/snapshot-source.ts';
import type { IettAlertsResult } from '../../../../services/iett-alerts.ts';
import { getStaticStop } from '../../../../services/iett-static.ts';

const coordinatePattern = /^-?\d{1,3}(?:\.\d{1,12})?$/u;
const timeoutMs = 25_000;

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export function createNearbyDeparturesHandler(now = () => new Date(), lookupStop = getStaticStop,
  loadAlerts?: () => Promise<IettAlertsResult>) {
  return async function GET(request: Request): Promise<Response> {
    const { searchParams } = new URL(request.url);
    const codes = searchParams.getAll('stopCode');
    if (codes.length > 1 || (codes.length === 1 && !/^\d{1,12}$/u.test(codes[0]))) {
      return json({ error: 'Durak kodu geçersiz.' }, 400);
    }
    const [stopCode] = codes;
    const byStopCode = stopCode && !searchParams.has('lat') && !searchParams.has('lng');
    const [latitude, longitude] = ['lat', 'lng'].map((key) => {
      const values = searchParams.getAll(key);
      return values.length === 1 && coordinatePattern.test(values[0]) ? Number(values[0]) : NaN;
    });
    let point = canonicalizeRouteCoordinates(latitude, longitude);
    if (!point && !byStopCode) return json({ error: 'Yalnızca İstanbul çevresindeki konumlarda sefer aranabilir.' }, 400);

    const started = performance.now();
    const deadline = AbortSignal.timeout(timeoutMs);
    const signal = AbortSignal.any([request.signal, deadline]);
    try {
      if (byStopCode) {
        const { data } = await lookupStop(stopCode);
        if (!data) return json({ stops: [] });
        point = canonicalizeRouteCoordinates(data.YKOORDINATI, data.XKOORDINATI);
      }
      if (!point) throw new Error('Durak konumu doğrulanamadı.');
      return json(await getNearbyDepartures(point, now(), signal, stopCode, loadAlerts));
    } catch (error) {
      if (!request.signal.aborted) {
        console.warn('Yakındaki seferler alınamadı', {
          reason: deadline.aborted ? 'TIMEOUT' : error instanceof TransitSnapshotError ? error.code : 'LOOKUP_FAILED',
          elapsedMs: Math.round(performance.now() - started),
          lookup: byStopCode ? 'stop' : 'nearby',
        });
      }
      return json({ error: 'Yakındaki seferler şu anda alınamıyor.' }, 503);
    }
  };
}
