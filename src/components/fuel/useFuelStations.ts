'use client';

import { useQuery } from '@tanstack/react-query';
import { toStation, validSnapshot } from '@/lib/fuelStations';

async function loadStations({ signal }: { signal: AbortSignal }) {
  const response = await fetch('/api/fuel-stations', { signal });
  if (!response.ok) throw new Error('İstasyonlar yüklenemedi');
  const data = await response.json();
  const backup = data?.source === 'backup';
  if (!validSnapshot(data)) throw new Error('Geçersiz istasyon listesi');
  return { stations: data.stations.map(toStation), updatedAt: data.updatedAt, backup };
}

export function useFuelStations(enabled: boolean) {
  return useQuery({ queryKey: ['fuel-stations'], queryFn: loadStations, enabled, staleTime: 900_000, retry: 1 });
}
