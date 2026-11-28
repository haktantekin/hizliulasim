'use client';

import { useQuery } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import AuthModal from '@/components/ui/AuthModal';
import LiveFeatureLoginPrompt from '@/components/bus/LiveFeatureLoginPrompt';
import { useAppSelector } from '@/store/hooks';
import type { EgoStop, EgoVehicle } from '@/lib/egoBus';

const REFRESH_MS = 60_000;
const AnkaraVehicleMap = dynamic(() => import('./AnkaraVehicleMap'), {
  ssr: false,
  loading: () => <p role="status" className="rounded-lg bg-gray-50 p-4 text-sm text-gray-600">Harita yükleniyor…</p>,
});

export default function AnkaraLiveBusPanel({ lineCode, stops }: { lineCode: string; stops: EgoStop[] }) {
  const { isAuthenticated, isLoading: authLoading } = useAppSelector((state) => state.user);
  const [showVehicles, setShowVehicles] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const vehicles = useQuery({
    queryKey: ['ego', 'live-vehicles', lineCode],
    enabled: showVehicles && isAuthenticated && !authLoading,
    queryFn: async ({ signal }): Promise<EgoVehicle[]> => {
      const response = await fetch(`/api/ego/konum?hatKodu=${encodeURIComponent(lineCode)}`, { signal, cache: 'no-store' });
      if (response.status === 401) throw new Error('AUTH_REQUIRED');
      if (!response.ok) throw new Error('Canlı araç konumları şu anda alınamıyor.');
      return response.json();
    },
    staleTime: REFRESH_MS,
    refetchInterval: (query) => query.state.error?.message === 'AUTH_REQUIRED' ? false : REFRESH_MS,
    retry: false,
  });
  const needsLogin = !isAuthenticated || vehicles.error?.message === 'AUTH_REQUIRED';

  return (
    <section id="canli-araclar" aria-labelledby="ankara-live-title" className="scroll-mt-24 rounded-xl border border-gray-200 bg-white p-4">
      <h2 id="ankara-live-title" className="mb-3 text-lg font-semibold text-gray-900">Canlı araç konumları</h2>
      {authLoading ? <p role="status" className="text-sm text-gray-600">Oturum kontrol ediliyor…</p> : needsLogin ? (
        <>
          <LiveFeatureLoginPrompt onLogin={() => setAuthModalOpen(true)} />
          <AuthModal isOpen={authModalOpen} onClose={() => {
            setAuthModalOpen(false);
            if (isAuthenticated && showVehicles) void vehicles.refetch();
          }} />
        </>
      ) : !showVehicles ? (
        <button type="button" onClick={() => setShowVehicles(true)} className="rounded-lg bg-brand-soft-blue px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark-blue">
          Araçları haritada göster
        </button>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p role="status" className="text-sm text-gray-600">
              {vehicles.error?.message ?? (vehicles.data
                ? vehicles.data.length > 0
                  ? `${vehicles.data.length} aktif araç · Konumlar dakikada bir yenilenir.`
                  : 'EGO şu anda bu hat için güncel araç konumu paylaşmıyor.'
                : 'Canlı araç konumları yükleniyor…')}
            </p>
            <button type="button" onClick={() => setShowVehicles(false)} className="rounded-lg border border-gray-200 px-3 py-2 text-sm text-brand-dark-blue hover:bg-blue-50">Haritayı gizle</button>
          </div>
          {!vehicles.error && Boolean(vehicles.data?.length) && <AnkaraVehicleMap vehicles={vehicles.data ?? []} stops={stops} />}
        </div>
      )}
    </section>
  );
}
