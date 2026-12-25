import { sameSiteMapRequest } from '@/lib/maps/quota';
import { roadPath, validRoadPoint } from '@/lib/maps/road';

export async function POST(request: Request) {
  if (!sameSiteMapRequest(request)) return new Response(null, { status: 403 });
  if (Number(request.headers.get('content-length')) > 512) return new Response(null, { status: 413 });
  const body = await request.json().catch(() => null);
  if (!validRoadPoint(body?.origin) || !validRoadPoint(body?.destination)
    || !['walking', 'driving'].includes(body.mode)) return new Response(null, { status: 400 });
  try {
    const path = await roadPath(body.origin, body.destination, body.mode, body.google === true, request.signal,
      body.guidance === true && body.mode === 'walking');
    return Response.json(path, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return Response.json({ error: 'Rota alınamadı.' }, { status: 503 });
  }
}
