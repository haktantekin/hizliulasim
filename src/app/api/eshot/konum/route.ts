import { getEshotVehicles } from '@/services/eshot-live';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const code = new URL(request.url).searchParams.get('hat') ?? '';
  const lineNumber = Number(code);
  if (!/^\d{1,6}$/.test(code) || lineNumber === 0) {
    return Response.json({ error: 'INVALID_LINE' }, {
      status: 400,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  try {
    return Response.json(await getEshotVehicles(lineNumber), {
      headers: { 'Cache-Control': 'public, max-age=15, s-maxage=30' },
    });
  } catch (error) {
    console.error('ESHOT canlı araç konumları alınamadı:', error);
    return Response.json({ error: 'DATA_UNAVAILABLE' }, {
      status: 503,
      headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' },
    });
  }
}
