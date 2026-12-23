'use client';

import { useQuery } from '@tanstack/react-query';
import { parkingLots, validParkingSnapshot, type ParkingDirectory } from '@/lib/parking';

async function loadParking({ signal }: { signal: AbortSignal }) {
  const response = await fetch('/api/parking', { signal });
  if (!response.ok) throw new Error('Otoparklar yüklenemedi.');
  const data: ParkingDirectory = await response.json();
  if (!validParkingSnapshot(data) || !Array.isArray(data.ispark)) throw new Error('Geçersiz otopark verisi.');
  return { lots: parkingLots(data), updatedAt: data.updatedAt, isparkAt: data.isparkAt, backup: data.backup };
}

export function useParking(enabled = true) {
  return useQuery({ queryKey: ['parking-directory'], queryFn: loadParking, enabled, staleTime: 300_000, retry: 1 });
}
