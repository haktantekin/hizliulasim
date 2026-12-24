import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { validCargo } from '@/lib/cargo';

export const runtime = 'nodejs';
export const dynamic = 'force-static';

// Same versioned snapshot as the admin-only WordPress directory.
export async function GET() {
  const file = await readFile(path.join(process.cwd(), 'src/data/cargo.json.gz'));
  const data: unknown = JSON.parse(gunzipSync(file).toString());
  if (!validCargo(data)) throw new Error('Kargo dizini doğrulanamadı.');
  return Response.json(data);
}
