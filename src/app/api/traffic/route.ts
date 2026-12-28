import { trafficSnapshot } from './traffic';

export const dynamic = 'force-dynamic';

export async function GET() {
  const data = await trafficSnapshot();
  if (!data) {
    return Response.json({ error: 'Trafik bilgileri alınamadı' }, {
      status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' },
    });
  }
  return Response.json(data, {
    headers: { 'Cache-Control': 'public, max-age=0, s-maxage=300, stale-while-revalidate=60' },
  });
}
