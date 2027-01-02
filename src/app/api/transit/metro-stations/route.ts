import { metroRoutingStations } from '@/lib/transit/snapshot-source';
import { metroCode, toFavoriteMetroStation } from '@/lib/transit/metro-favorites';
import { getMetroSnapshot } from '@/services/metro';

export const dynamic = 'force-dynamic';

export async function GET() {
  // The station directory is independent of the pilot's dated departure calendar.
  const snapshot = await getMetroSnapshot().catch(() => null);
  const active = new Set(snapshot?.lines.filter(line => line.IsActive).map(line => line.Id));
  const directory = snapshot?.stations.flatMap(station => {
    if (!active.has(station.LineId)) return [];
    const stop = toFavoriteMetroStation(station);
    return stop ? [{ ...stop, lineCode: metroCode(stop.id)! }] : [];
  });
  const stations = directory?.length ? directory : await metroRoutingStations(new Date());
  return Response.json({ stations }, {
    status: stations ? 200 : 503,
    headers: { 'Cache-Control': 'no-store' },
  });
}
