'use client';

import { useQuery } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import type { EshotBusDetail } from '@/lib/eshotBus';
import type { EshotLiveResponse } from '@/lib/eshotLive';

const REFRESH_MS = 60_000;
const clock = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' });
const LiveMap = dynamic(() => import('./IzmirBusMap'), {
  ssr: false,
  loading: () => <p role="status" className="grid h-72 place-items-center rounded-xl bg-gray-100 text-sm text-gray-600">Harita hazırlanıyor…</p>,
});

export default function IzmirLiveBusPanel({ line }: { line: EshotBusDetail }) {
  const query = useQuery({
    queryKey: ['eshot', 'live-vehicles', line.code],
    queryFn: async (): Promise<EshotLiveResponse> => {
      const response = await fetch(`/api/eshot/konum?hat=${encodeURIComponent(line.code)}`, { cache: 'no-store' });
      if (!response.ok) throw new Error('Canlı araç konumları şu anda alınamıyor.');
      return response.json();
    },
    staleTime: REFRESH_MS,
    refetchInterval: REFRESH_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false,
    retry: false,
  });

  const result = query.data;
  const updatedAt = result ? Date.parse(result.updatedAt) : NaN;
  const vehicleCount = result?.vehicles.length ?? 0;
  const unavailable = query.isError || query.isPaused;
  let message = 'Canlı araç konumları yükleniyor…';
  if (unavailable) {
    message = vehicleCount > 0
      ? 'Canlı konumlar yenilenemedi. Son alınan konumlar gösteriliyor.'
      : 'Canlı araç konumları şu anda alınamıyor.';
  } else if (result) {
    message = vehicleCount > 0
      ? `${vehicleCount} araç haritada gösteriliyor.`
      : 'ESHOT şu anda bu hat için araç konumu bildirmiyor.';
  }

  return (
    <section aria-labelledby="izmir-live-title" className="space-y-3 rounded-xl border border-gray-200 bg-white p-4">
      <h2 id="izmir-live-title" className="text-lg font-semibold text-gray-900">Canlı araç konumları</h2>
      <p role="status" className="text-sm text-gray-600">
        {message}
        {Number.isFinite(updatedAt) && (!unavailable || vehicleCount > 0) && ` Son sorgu ${clock.format(updatedAt)}.`}
      </p>
      {result && vehicleCount > 0 && <LiveMap directions={line.directions} vehicles={result.vehicles} stale={unavailable} />}
    </section>
  );
}
