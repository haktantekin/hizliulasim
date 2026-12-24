import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { validDirectory } from '@/lib/operatorDirectory';

export const runtime = 'nodejs';
export const dynamic = 'force-static';

// Only map candidates are included. Review records stay inside WordPress.
export async function GET() {
  const file = await readFile(path.join(process.cwd(), 'src/data/market.json.gz'));
  const data: unknown = JSON.parse(gunzipSync(file).toString());
  if (!validDirectory(data, 'market')) throw new Error('Semt pazarı dizini doğrulanamadı.');
  return Response.json(data);
}
