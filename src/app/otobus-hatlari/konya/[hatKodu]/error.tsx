'use client';

import Link from 'next/link';
import { KONYA_BUS_PATH } from '@/lib/konyaBus';

export default function KonyaLineError({ retry }: { retry: () => void }) {
  return (
    <main className="container mx-auto px-4 py-6">
      <h1 className="text-xl font-bold text-gray-900">Konya hat bilgileri şu anda alınamadı</h1>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={retry} className="rounded-lg bg-brand-soft-blue px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark-blue">
          Tekrar dene
        </button>
        <Link href={KONYA_BUS_PATH} className="px-1 py-2 text-sm text-brand-dark-blue underline underline-offset-2">
          Konya hat listesine dön
        </Link>
      </div>
    </main>
  );
}
