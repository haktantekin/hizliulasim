import { unstable_cache } from 'next/cache';
import { readMetroSnapshot, type MetroSnapshot } from '@/lib/metroSnapshot';

const CMS_BASE = 'https://cms.hizliulasim.com/wp-content/uploads/hizliulasim-metro/';
const loadMetroSnapshot = unstable_cache(readMetroSnapshot, ['metro-cms-v1'], { revalidate: 300 });

export function getMetroSnapshot() {
  return loadMetroSnapshot(process.env.METRO_STATIC_BASE_URL?.trim() || CMS_BASE);
}

export async function getMetroLineCodes() {
  const { lines } = await getMetroSnapshot();
  return lines.map(({ Name }) => Name);
}

export async function metroJson(select: (snapshot: MetroSnapshot) => unknown, errorMessage: string) {
  try {
    const snapshot = await getMetroSnapshot();
    return Response.json(select(snapshot), { headers: { 'x-metro-fetched-at': snapshot.fetchedAt } });
  } catch (error) {
    console.error(errorMessage, error);
    return Response.json({ error: errorMessage }, { status: 503 });
  }
}
