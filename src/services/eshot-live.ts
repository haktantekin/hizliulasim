import { unstable_cache } from 'next/cache';
import { parseEshotVehicles, type EshotLiveResponse } from '@/lib/eshotLive';

const LIVE_CACHE_SECONDS = 60;
const LIVE_MAX_AGE_MS = 120_000;
const LIVE_ENDPOINT = 'https://openapi.izmir.bel.tr/api/iztek/hatotobuskonumlari/';

const getCachedEshotVehicles = unstable_cache(async (lineNumber: number): Promise<EshotLiveResponse> => {
  const response = await fetch(`${LIVE_ENDPOINT}${lineNumber}`, {
    cache: 'no-store',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`ESHOT canlı konum HTTP ${response.status}`);

  const vehicles = response.status === 204 ? [] : parseEshotVehicles(await response.json());
  return { vehicles, updatedAt: new Date().toISOString() };
}, ['eshot-live-vehicles-v1'], { revalidate: LIVE_CACHE_SECONDS });

export async function getEshotVehicles(lineNumber: number) {
  const result = await getCachedEshotVehicles(lineNumber);
  if (Date.now() - Date.parse(result.updatedAt) > LIVE_MAX_AGE_MS) {
    throw new Error('ESHOT canlı konum önbelleği güncelliğini yitirdi.');
  }
  return result;
}
