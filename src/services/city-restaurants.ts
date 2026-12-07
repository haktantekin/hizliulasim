import { unstable_cache } from 'next/cache';
import snapshot from '@/data/city-restaurants.snapshot.json';
import { parseCityRestaurants, type CityRestaurantsCollection } from '@/lib/city-restaurants';

const defaultWordPressApi = 'https://cms.hizliulasim.com/wp-json';
const fallback = parseCityRestaurants(snapshot);

const fetchCityRestaurants = unstable_cache(async (apiRoot: string) => {
  const response = await fetch(`${apiRoot}/hizliulasim/v1/city-restaurants`, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(4_000),
  });
  if (!response.ok) throw new Error(`Kent lokantaları CMS HTTP ${response.status}`);
  const collection = parseCityRestaurants(await response.json());
  if (!collection) throw new Error('Kent lokantaları CMS yanıtı geçersiz.');
  return collection;
}, ['city-restaurants-cms-v1'], { revalidate: 300 });

export async function getCityRestaurants(): Promise<CityRestaurantsCollection | null> {
  const configuredApi = process.env.NEXT_PUBLIC_WP_API_URL?.trim();
  const apiRoot = (configuredApi || defaultWordPressApi).replace(/(?:\/wp\/v2)?\/?$/u, '');

  try {
    const collection = await fetchCityRestaurants(apiRoot);
    return { ...collection, source: 'cms' };
  } catch {
    return fallback ? { ...fallback, source: 'snapshot' } : null;
  }
}
