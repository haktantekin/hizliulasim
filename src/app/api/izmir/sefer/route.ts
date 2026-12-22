import { getIzmirCatalog } from '@/services/open-transit';
import saved from '@/data/izmir-service.json';
import { readSchedule, savedSchedule } from '@/lib/izmirServices';

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const mode = params.get('tur');
  const a = Number(params.get('kalkis'));
  const b = Number(params.get('hedef'));
  const train = mode === 'izban';
  if (!train && mode !== 'vapur') return Response.json({ error: 'INVALID_ROUTE' }, { status: 400 });
  const { data: rail } = await getIzmirCatalog();
  const valid = train
    ? a !== b && [a, b].every((id) => rail.izban.some((s) => s.IstasyonId === id))
    : rail.piers.some((p) => p.IskeleId === a) && Number.isInteger(b) && b >= 1 && b <= 7;
  if (!valid) return Response.json({ error: 'INVALID_ROUTE' }, { status: 400 });
  const path = (train ? 'izban/sefersaatleri/' : 'izdeniz/iskelesefersaatleri/') + a + '/' + b;
  try {
    const response = await fetch('https://openapi.izmir.bel.tr/api/' + path, {
      signal: AbortSignal.timeout(6000),
      cache: 'no-store',
    });
    if (!response.ok) throw Error('İzmir servisine ulaşılamadı');
    const rows = readSchedule(await response.json(), train, a, b);
    return Response.json({ rows }, { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=300' } });
  } catch {
    const key = mode + '/' + a + '/' + b;
    const data = (saved.journeys as Record<string, unknown>)[key];
    if (data && Date.now() - Date.parse(saved.date) < 31 * 86400000) {
      return Response.json(
        { rows: savedSchedule(data, train), saved: saved.date },
        { headers: { 'Cache-Control': 'public, max-age=30, s-maxage=60' } },
      );
    }
    return Response.json({ error: 'UNAVAILABLE' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
