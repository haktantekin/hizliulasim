import { NextResponse } from 'next/server';
import { ISPARK_FETCHED_AT_HEADER } from '@/lib/isparkSnapshot';
import { getIsparkSnapshot } from '@/services/ispark';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id');

  if (!id) {
    return NextResponse.json(
      { error: 'Otopark ID gerekli' },
      { status: 400 }
    );
  }

  const parkId = Number(id);
  if (!/^\d+$/.test(id) || !Number.isSafeInteger(parkId) || parkId <= 0) {
    return NextResponse.json(
      { error: 'Geçersiz otopark ID' },
      { status: 400 }
    );
  }

  try {
    const { details, fetchedAt } = await getIsparkSnapshot();
    const detay = details[parkId];

    if (!detay) {
      return NextResponse.json(
        { error: 'Otopark bulunamadı' },
        { status: 404 }
      );
    }

    return NextResponse.json(detay, { headers: { [ISPARK_FETCHED_AT_HEADER]: fetchedAt } });
  } catch (error) {
    console.error('ISPARK detay API error:', error);
    return NextResponse.json(
      { error: 'Otopark detay bilgileri alınamadı' },
      { status: 500 }
    );
  }
}
