import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { validSnapshot } from '@/lib/fuelStations';

export const runtime = 'nodejs';
const endpoint = 'https://cms.hizliulasim.com/wp-json/hizliulasim/v1/fuel-stations';

export async function GET() {
  try {
    const response = await fetch(endpoint, { cache: 'no-store', signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error('CMS HTTP ' + response.status);
    const data: unknown = await response.json();
    if (!validSnapshot(data)) throw new Error('Invalid CMS station data');
    return Response.json({ ...data, source: 'cms' }, {
      headers: { 'Cache-Control': 'public, max-age=300, s-maxage=3600, stale-while-revalidate=3600' },
    });
  } catch (error) {
    console.warn('Benzin istasyonları için yedek veri kullanılıyor', error);
    try {
      const file = await readFile(path.join(process.cwd(), 'wordpress/mu-plugins/hizliulasim-fuel-stations/stations.json.gz'));
      const data: unknown = JSON.parse(gunzipSync(file).toString());
      if (!validSnapshot(data)) throw new Error('Invalid station backup');
      return Response.json({ ...data, source: 'backup' }, { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=120' } });
    } catch {
      return Response.json({ error: 'İstasyonlar alınamadı.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
  }
}
