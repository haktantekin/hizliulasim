import { parseDutyPharmacies } from '@/lib/transit/duty-pharmacies';

const headers = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    const wordpress = process.env.NEXT_PUBLIC_WP_API_URL?.trim() || 'https://cms.hizliulasim.com/wp-json/wp/v2';
    const api = wordpress.replace(/(?:\/wp\/v2)?\/?$/u, '');
    const endpoint = new URL(`${api}/hizliulasim/v1/national-duty-pharmacies`);
    if (!['https:', 'http:'].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.hash || endpoint.search) {
      throw new Error('Invalid duty pharmacy endpoint');
    }
    const response = await fetch(endpoint, {
      cache: 'no-store',
      headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
      signal: AbortSignal.timeout(6_000),
    });
    if (!response.ok) throw new Error(`Duty pharmacy CMS returned ${response.status}`);
    const collection = parseDutyPharmacies(await response.json());
    if (!collection) throw new Error('Invalid duty pharmacy response');
    return Response.json(collection, { headers });
  } catch {
    return Response.json({ error: 'Nöbetçi eczaneler şu anda alınamıyor.' }, { status: 503, headers });
  }
}
