import { getNearbyDepartures } from '../../../../lib/transit/nearby-departures.ts';
import { canonicalizeRouteCoordinates } from '../../../../lib/transit/route-search-area.ts';

const coordinatePattern = /^-?\d{1,3}(?:\.\d{1,12})?$/u;
const timeoutMs = 15_000;

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export function createNearbyDeparturesHandler(now = () => new Date()) {
  return async function GET(request: Request): Promise<Response> {
    const { searchParams } = new URL(request.url);
    const [latitude, longitude] = ['lat', 'lng'].map((key) => {
      const values = searchParams.getAll(key);
      return values.length === 1 && coordinatePattern.test(values[0]) ? Number(values[0]) : NaN;
    });
    const point = canonicalizeRouteCoordinates(latitude, longitude);
    if (!point) return json({ error: 'Yalnızca İstanbul çevresindeki konumlarda sefer aranabilir.' }, 400);
    const codes = searchParams.getAll('stopCode');
    if (codes.length > 1 || (codes.length === 1 && !/^\d{1,12}$/u.test(codes[0]))) {
      return json({ error: 'Durak kodu geçersiz.' }, 400);
    }

    try {
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(timeoutMs)]);
      return json(await getNearbyDepartures(point, now(), signal, codes[0]));
    } catch {
      return json({ error: 'Yakındaki seferler şu anda alınamıyor.' }, 503);
    }
  };
}
