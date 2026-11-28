'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ISPARKParkDetay } from '@/types/ispark';

const currency = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' });

export default function IsparkFees({ parkId }: { parkId: number }) {
  const [open, setOpen] = useState(false);
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['ispark-fees', parkId],
    enabled: open,
    staleTime: 300_000,
    retry: 1,
    queryFn: async ({ signal }): Promise<ISPARKParkDetay | null> => {
      const response = await fetch(`/api/ispark/detay?id=${parkId}`, { signal });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error('Otopark ücretleri alınamadı.');
      return response.json();
    },
  });
  const tariff = data?.tariff.split(';').map((entry) => entry.trim()).filter(Boolean) ?? [];
  const monthlyFee = data?.monthlyFee ?? 0;

  return (
    <details className="mt-3 border-t border-gray-100 pt-2.5 text-sm" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer font-medium text-brand-dark-blue hover:underline">Ücret tarifesi</summary>
      {open && (
        <div className="mt-2 space-y-2 text-xs text-gray-600" aria-live="polite">
          {isPending && <p>Ücret bilgisi yükleniyor…</p>}
          {isError && (
            <p>
              Ücret bilgisi alınamadı.{' '}
              <button type="button" className="font-medium text-brand-dark-blue underline" onClick={() => void refetch()}>
                Tekrar dene
              </button>
            </p>
          )}
          {!isPending && !isError && !tariff.length && monthlyFee <= 0 && <p>İSPARK bu otopark için ücret bilgisi yayımlamamış.</p>}
          {tariff.length > 0 && (
            <ul className="space-y-1">
              {tariff.map((entry, index) => (
                <li key={`${index}-${entry}`}>{entry}{/:\s*[\d.,]+$/.test(entry) ? ' ₺' : ''}</li>
              ))}
            </ul>
          )}
          {monthlyFee > 0 && <p>Aylık abonelik <strong>{currency.format(monthlyFee)}</strong></p>}
          {data?.address && <p>{data.address}</p>}
        </div>
      )}
    </details>
  );
}
