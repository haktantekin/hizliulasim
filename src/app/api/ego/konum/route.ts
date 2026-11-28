import type { NextRequest } from 'next/server';
import { isEgoLineCode } from '@/lib/egoBus';
import { getEgoBusLine, getEgoVehicles } from '@/services/ego-bus';
import { verifyLiveIettSession } from '@/services/iett-live';

export const runtime = 'nodejs';

function response(body: object, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('hatKodu') ?? '';
  if (!isEgoLineCode(code)) return response({ error: 'INVALID_LINE' }, 400);

  const token = request.cookies.get('auth_token')?.value;
  if (!token || token.length > 8192) return response({ error: 'AUTH_REQUIRED' }, 401);
  const session = await verifyLiveIettSession(token);
  if (session === 'invalid') return response({ error: 'AUTH_REQUIRED' }, 401);
  if (session === 'unavailable') return response({ error: 'AUTH_UNAVAILABLE' }, 503);

  try {
    const line = await getEgoBusLine(code);
    if (!line) return response({ error: 'LINE_NOT_FOUND' }, 404);
    const firstStop = line.stops[0]?.code;
    if (!firstStop) return response({ error: 'STOPS_UNAVAILABLE' }, 503);

    const vehicles = await getEgoVehicles(code, firstStop);
    const now = Date.now();
    return response(vehicles.filter(({ observedAt }) => observedAt >= now - 300_000 && observedAt <= now + 60_000));
  } catch (error) {
    console.error('EGO canlı araç konumları alınamadı:', error);
    return response({ error: 'DATA_UNAVAILABLE' }, 503);
  }
}
