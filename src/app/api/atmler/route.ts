import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { validAtms } from '@/lib/atms';

export const runtime = 'nodejs';
const endpoint = 'https://cms.hizliulasim.com/wp-json/hizliulasim/v1/atms';

export async function GET() {
  let data: unknown;
  let backup = false;
  try {
    const response = await fetch(endpoint, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error('CMS HTTP ' + response.status);
    data = await response.json();
    if (!validAtms(data)) throw new Error('ATM verisi doğrulanamadı');
  } catch {
    backup = true;
    try {
      const file = await readFile(path.join(process.cwd(), 'src/data/atms.json.gz'));
      data = JSON.parse(gunzipSync(file).toString());
      if (!validAtms(data)) throw new Error('ATM yedeği doğrulanamadı');
    } catch {
      return Response.json({ error: 'ATM listesi alınamadı.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
  }
  return Response.json({ ...data, source: backup ? 'backup' : 'cms' }, {
    headers: { 'Cache-Control': backup ? 'public, max-age=60, s-maxage=120' : 'public, max-age=300, s-maxage=3600, stale-while-revalidate=3600' },
  });
}
