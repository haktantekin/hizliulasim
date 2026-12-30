import { metroRoutingStations } from '@/lib/transit/snapshot-source';

export const dynamic = 'force-dynamic';

export async function GET() {
  const stations = await metroRoutingStations(new Date());
  return Response.json({ stations }, {
    status: stations ? 200 : 503,
    headers: { 'Cache-Control': 'no-store' },
  });
}
