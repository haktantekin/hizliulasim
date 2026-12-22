import { reserveGoogle, sameSiteMapRequest } from '@/lib/maps/quota';

export async function POST(request: Request) {
  if (!sameSiteMapRequest(request)) return new Response(null, { status: 403 });
  const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_JS_KEY?.trim();
  const allowed = Boolean(key) && await reserveGoogle('maps');
  return Response.json({ allowed, key: allowed ? key : undefined }, { headers: { 'Cache-Control': 'private, no-store' } });
}
