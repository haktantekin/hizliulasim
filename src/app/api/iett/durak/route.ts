import { NextResponse } from 'next/server';
import { getStaticStop, iettStaticResponseHeaders, searchStaticStops } from '@/services/iett-static';
import { iettStaticErrorResponse } from '../static-response';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const kod = searchParams.get('kod');

    if (!kod && searchParams.has('q')) {
      const terms = searchParams.getAll('q');
      const query = terms[0].trim();
      if (terms.length !== 1 || query.length < 2 || query.length > 80) {
        return NextResponse.json({ error: 'Durak adı veya kodu 2–80 karakter olmalı.' }, { status: 400 });
      }
      const result = await searchStaticStops(query);
      // Only public İETT stop-directory records are returned; no user position is used.
      return NextResponse.json(result.data, { headers: iettStaticResponseHeaders(result.metadata) });
    }

    if (!kod) {
      return NextResponse.json(
        { error: 'kod parametresi gerekli' },
        { status: 400 }
      );
    }

    const result = await getStaticStop(kod);
    if (result.data === null) {
      return NextResponse.json(
        { error: 'Durak bulunamadı' },
        { status: 404, headers: iettStaticResponseHeaders(result.metadata) }
      );
    }

    return NextResponse.json(result.data, { headers: iettStaticResponseHeaders(result.metadata) });
  } catch (error) {
    const unavailable = iettStaticErrorResponse(error);
    if (unavailable) return unavailable;
    console.error('IETT durak API error:', error);
    return NextResponse.json(
      { error: 'Durak bilgisi alınamadı' },
      { status: 500 }
    );
  }
}
