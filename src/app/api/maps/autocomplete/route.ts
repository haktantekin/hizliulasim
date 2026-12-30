import { NextResponse } from 'next/server';
import { searchIstanbul } from '@/lib/maps/istanbul-places';

export async function GET(request: Request) {
  let local: Awaited<ReturnType<typeof searchIstanbul>> = [];
  try {
    const { searchParams } = new URL(request.url);
    const input = searchParams.get('input') || '';
    const apiKey = process.env.NEXT_PUBLIC_GOOGLE_KEY;
    if (searchParams.get('istanbul') === '1') {
      local = await searchIstanbul(input);
      if (!apiKey || (local.length && /^\d{5,12}$/.test(input.trim()))) {
        return NextResponse.json({ predictions: local });
      }
    }
    if (!apiKey) return NextResponse.json({ predictions: [], error: 'Missing Google API key' }, { status: 500 });

    const types = searchParams.get('types') || 'establishment|geocode';

    const url = new URL('https://maps.googleapis.com/maps/api/place/autocomplete/json');
    url.searchParams.set('input', input);
    url.searchParams.set('language', 'tr');
    url.searchParams.set('types', types);
    url.searchParams.set('components', 'country:tr');
    url.searchParams.set('key', apiKey);

    const res = await fetch(url.toString(), { next: { revalidate: 60 } });
    const data = await res.json();
    return NextResponse.json({ predictions: [...local, ...(data?.predictions || [])] });
  } catch {
    return NextResponse.json({ predictions: local }, { status: 200 });
  }
}
