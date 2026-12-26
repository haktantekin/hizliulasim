'use client';

import { useQuery } from '@tanstack/react-query';
import { validVenueData, type VenueCity } from '@/lib/workplaces';
import { toCenter, type CenterRow } from '@/lib/healthCenters';
import { toAtm, validAtms } from '@/lib/atms';
import { toPlace, validDirectory, operatorDirectories, type DirectoryKind } from '@/lib/operatorDirectory';

export function useWorkplaceDirectory(city: VenueCity, enabled = true) {
  return useQuery({
    queryKey: ['workplaces', city],
    enabled,
    staleTime: 60_000,
    retry: 1,
    queryFn: async ({ signal }) => {
      const res = await fetch(`/api/${city}-mekanlari`, { signal });
      if (!res.ok) throw Error('Mekanlar alınamadı.');
      const data: unknown = await res.json();
      if (!validVenueData(data, city)) throw Error('Veri okunamadı.');
      return data;
    },
  });
}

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

export function useOperatorDirectory(kind: DirectoryKind, enabled = true) {
  return useQuery({
    queryKey: [kind], staleTime: 3600000, retry: 1, enabled,
    queryFn: async ({ signal }) => {
      const url = '/api' + operatorDirectories[kind].path;
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error('Konumlar yüklenemedi');
      const data: unknown = await response.json();
      if (!validDirectory(data, kind)) throw new Error('Konumlar doğrulanamadı');
      return { items: data[kind].map(toPlace), updatedAt: data.updatedAt };
    },
  });
}
