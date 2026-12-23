import { getParkingDirectory } from '@/services/parking';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const data = await getParkingDirectory();
    const ttl = data.backup || !data.isparkAt ? 60 : 300;
    return Response.json(data, { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=' + ttl + ', stale-while-revalidate=120' } });
  } catch {
    return Response.json({ error: 'Otoparklar alınamadı.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
