import { NextResponse } from 'next/server';
import { ISPARK_FETCHED_AT_HEADER } from '@/lib/isparkSnapshot';
import { getIsparkSnapshot } from '@/services/ispark';

export async function GET() {
  try {
    const { parks, fetchedAt } = await getIsparkSnapshot();
    return NextResponse.json(parks, { headers: { [ISPARK_FETCHED_AT_HEADER]: fetchedAt } });
  } catch (error) {
    console.error('ISPARK API error:', error);
    return NextResponse.json(
      { error: 'Otopark bilgileri alınamadı' },
      { status: 500 }
    );
  }
}
