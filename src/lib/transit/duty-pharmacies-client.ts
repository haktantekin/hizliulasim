import { parseDutyPharmacies } from './duty-pharmacies';

export const dutyPharmaciesQueryKey = ['duty-pharmacies'] as const;

export async function fetchDutyPharmacies({ signal }: { signal: AbortSignal }) {
  const response = await fetch('/api/transit/pharmacies', { signal, cache: 'no-store' });
  if (!response.ok) throw new Error('Nöbetçi eczaneler alınamadı.');
  const collection = parseDutyPharmacies(await response.json());
  if (!collection) throw new Error('Nöbetçi eczane listesi okunamadı.');
  return collection;
}
