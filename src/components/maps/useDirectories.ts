'use client';

import { useQuery } from '@tanstack/react-query';
import { toCenter, type CenterRow } from '@/lib/healthCenters';
import { toAtm, validAtms } from '@/lib/atms';
import { toCargo, validCargo } from '@/lib/cargo';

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

async function loadCargo({ signal }: { signal: AbortSignal }) {
  const response = await fetch('/api/kargo-teslimat-noktalari', { signal });
  if (!response.ok) throw new Error('Kargo noktaları yüklenemedi');
  const data = await response.json();
  if (!validCargo(data)) throw new Error('Kargo noktaları doğrulanamadı');
  return { items: data.cargo.map(toCargo), updatedAt: data.updatedAt };
}

export function useCargo(enabled = true) {
  return useQuery({ queryKey: ['cargo'], queryFn: loadCargo, staleTime: 3600000, retry: 1, enabled });
}
