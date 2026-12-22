import { unstable_cache } from 'next/cache';
import izmir from '@/data/izmir-rail.json';
import ferries from '@/data/istanbul-ferries.json';
import { readFerryCatalog, readIzmirCatalog } from '@/lib/openTransitCatalogs';

const api = 'https://cms.hizliulasim.com/wp-json/hizliulasim/v1/open-transit/';
const clock = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short',
});

function catalog<T extends { date: string }>(city: string, read: (value: unknown) => T & { checked: string }, backup: T) {
  // Only validated responses enter the cache. Failed background refreshes keep the previous value.
  const load = unstable_cache(async () => {
    const response = await fetch(api + city + '?window=' + Math.floor(Date.now() / 900_000), {
      headers: { Accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(6500),
    });
    if (!response.ok) throw Error('Katalog alınamadı. HTTP ' + response.status);
    return read(await response.json());
  }, ['open-transit-v1', city], { revalidate: 900 });

  return async (): Promise<{ data: T; notice: string }> => {
    try {
      const data = await load();
      return { data, notice: 'Katalog son kontrolü ' + clock.format(new Date(data.checked)) + ' (TSİ).' };
    } catch (error) {
      console.error('Ulaşım kataloğu alınamadı', city, error instanceof Error ? error.message : 'CMS');
      return { data: backup, notice: backup.date + ' tarihli yedek katalog gösteriliyor.' };
    }
  };
}

export const getIzmirCatalog = catalog('izmir', readIzmirCatalog, izmir);
export const getFerryCatalog = catalog('istanbul', readFerryCatalog, ferries);
