import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { validVenueData, type VenueData } from '../../../lib/workplaces.ts';

export const runtime = 'nodejs';

let lastGood: VenueData | undefined;
const maxBackupAge = 30 * 24 * 60 * 60 * 1000;

function directory(data: VenueData, backup = false) {
  return Response.json(
    { version: data.version, updatedAt: data.updatedAt, items: data.items, source: backup ? 'backup' : 'cms' },
    { headers: { 'Cache-Control': backup
      ? 'public, max-age=0, s-maxage=30'
      : 'public, max-age=30, s-maxage=120, stale-while-revalidate=30' } },
  );
}

function unavailable() {
  return Response.json(
    { error: 'İstanbul mekanları şu anda alınamıyor.' },
    { status: 503, headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function GET() {
  const wp =
    process.env.HU_WORKPLACES_API_ROOT?.trim() ||
    process.env.NEXT_PUBLIC_WP_API_URL?.trim() ||
    'https://cms.hizliulasim.com/wp-json/wp/v2';
  try {
    const url = new URL(wp.replace(/(?:\/wp\/v2)?\/?$/u, '') + '/hizliulasim/v1/istanbul-workplaces');
    if (!['https:', 'http:'].includes(url.protocol) || url.search || url.hash || url.username || url.password)
      throw Error('Invalid endpoint');
    // The CMS proxy can serve old REST data past max-age. Share one key per minute.
    url.searchParams.set('window', String(Math.floor(Date.now() / 60_000)));
    const request = () =>
      fetch(url, {
        signal: AbortSignal.timeout(10000),
        cache: 'no-store',
        redirect: 'error',
        headers: { Accept: 'application/json' },
      });
    let response = await request();
    if (response.ok && !response.headers.get('content-type')?.includes('application/json')) {
      // Some transient proxy failures return an HTML page with status 200.
      await response.body?.cancel();
      url.searchParams.set('retry', '1');
      response = await request();
    }
    if (response.status >= 400 && response.status < 500 && ![408, 429].includes(response.status)) {
      return unavailable();
    }
    if (!response.ok) throw Error('CMS request failed');
    const data: unknown = await response.json();
    if (!validVenueData(data)) throw Error('Invalid response');
    lastGood = data;
    return directory(data);
  } catch {
    // A cold instance has no in-memory copy. Use only the verified public directory.
    try {
      if (!lastGood) {
        const file = await readFile(path.join(process.cwd(), 'src/data/istanbul-workplaces.json.gz'));
        const snapshot: unknown = JSON.parse(gunzipSync(file).toString('utf8'));
        if (!validVenueData(snapshot)) return unavailable();
        lastGood = snapshot;
      }
      if (Date.now() - Date.parse(lastGood.updatedAt) > maxBackupAge) return unavailable();
      return directory(lastGood, true);
    } catch {
      return unavailable();
    }
  }
}
