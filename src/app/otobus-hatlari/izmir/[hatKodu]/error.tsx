'use client';

import Link from 'next/link';
import { IZMIR_BUS_PATH } from '@/lib/eshotBus';

export default function IzmirLineError({ retry }: { retry: () => void }) {
  return (
    <main className="container mx-auto px-4 py-6">
      <h1 className="text-xl font-bold text-gray-900">İzmir hat bilgileri şu anda alınamadı</h1>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={retry} className="rounded-lg bg-brand-soft-blue px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark-blue">
          Tekrar dene
        </button>
        <Link href={IZMIR_BUS_PATH} className="px-1 py-2 text-sm text-brand-dark-blue underline underline-offset-2">
          İzmir hat listesine dön
        </Link>
      </div>
    </main>
  );
}
