import { NextResponse } from 'next/server';
import { getStaticRouteStops, iettStaticResponseHeaders } from '@/services/iett-static';
import { iettStaticErrorResponse } from '../static-response';
import { cacheCatalog } from '../catalog-cache';
import { normalizeIettStaticCode } from '@/lib/iett-static/contracts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const stops = cacheCatalog('stops', getStaticRouteStops);

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const hatKodu = searchParams.get('hatKodu');

    if (!hatKodu) {
      return NextResponse.json(
        { error: 'hatKodu parametresi gereklidir' },
        { status: 400 }
      );
    }

    const code = normalizeIettStaticCode(hatKodu);
    const result = code ? await stops(code) : await getStaticRouteStops(hatKodu);
    return NextResponse.json(result.data, { headers: iettStaticResponseHeaders(result.metadata) });
  } catch (error) {
    const unavailable = iettStaticErrorResponse(error);
    if (unavailable) return unavailable;
    console.error('IETT durak detay API error:', error);
    return NextResponse.json(
      { error: 'Durak bilgileri alınamadı' },
      { status: 500 }
    );
  }
}
