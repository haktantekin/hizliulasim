'use client';

import { useQuery } from '@tanstack/react-query';
import { toCenter, type CenterRow } from '@/lib/healthCenters';
import { toAtm, validAtms } from '@/lib/atms';

async function loadCenters({ signal }: { signal: AbortSignal }) {
  const response = await fetch('/api/saglik-ocaklari', { signal });
  if (!response.ok) throw new Error('Merkezler yüklenemedi');
  const data: { centers: CenterRow[] } = await response.json();
  return data.centers.map(toCenter);
}

async function loadAtms({ signal }: { signal: AbortSignal }) {
  const response = await fetch('/api/atmler', { signal });
  if (!response.ok) throw new Error('ATM listesi yüklenemedi');
  const data = await response.json();
  const backup = data?.source === 'backup';
  if (!validAtms(data)) throw new Error('ATM listesi doğrulanamadı');
  return { items: data.atms.map(toAtm), backup, updatedAt: data.updatedAt };
}

export function useHealthCenters(enabled = true) {
  return useQuery({ queryKey: ['health-centers'], queryFn: loadCenters, staleTime: 3600000, retry: 1, enabled });
}

export function useAtms(enabled = true) {
  return useQuery({ queryKey: ['atms'], queryFn: loadAtms, staleTime: 900000, retry: 1, enabled });
}
