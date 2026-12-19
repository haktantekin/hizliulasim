import type { TransitCmsPointLayer, TransitMapPoint } from '../../../../lib/transit/points.ts';

export function createTransitPointsHandler(load: Record<TransitCmsPointLayer, () => Promise<TransitMapPoint[]>>) {
  return async function GET(request: Request): Promise<Response> {
    const layer = new URL(request.url).searchParams.get('layer');
    if (layer !== 'guides' && layer !== 'toilets' && layer !== 'restaurants' && layer !== 'parking') {
      return Response.json({ error: 'Geçersiz harita katmanı.' }, {
        status: 400, headers: { 'Cache-Control': 'no-store' },
      });
    }

    try {
      const points = await load[layer]();
      return Response.json({ points }, {
        headers: { 'Cache-Control': 'public, max-age=0, s-maxage=300, stale-while-revalidate=60' },
      });
    } catch {
      return Response.json({ error: 'Harita noktaları şu anda alınamıyor.' }, {
        status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' },
      });
    }
  };
}
