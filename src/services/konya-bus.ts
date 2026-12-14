import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { unstable_cache } from 'next/cache';
import { cache } from 'react';
import { isKonyaBusCode } from '@/lib/konyaBus';
import { createKonyaSnapshotReader } from '@/lib/konyaSnapshot';

const CMS_BASE = 'https://cms.hizliulasim.com/wp-content/uploads/hizliulasim-konya/';
const REVALIDATE_SECONDS = 300;

class UnpublishedKonyaPointer extends Error {}
class MissingKonyaLine extends Error {}

function sourceConfig() {
  const localPath = process.env.KONYA_STATIC_STORAGE_PATH?.trim();
  if (localPath && process.env.NODE_ENV === 'production') {
    throw new Error('Konya yerel veri dizini yalnızca geliştirme ortamında kullanılabilir.');
  }
  return { localPath, baseUrl: process.env.KONYA_STATIC_BASE_URL?.trim() || CMS_BASE };
}

function snapshotReader({ localPath, baseUrl }: ReturnType<typeof sourceConfig>) {
  if (localPath) return createKonyaSnapshotReader(file => readFile(join(localPath, file)));
  const base = new URL(baseUrl);
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) {
    throw new Error('Konya CMS paketi HTTPS adresi gerektirir.');
  }
  if (!base.pathname.endsWith('/')) base.pathname += '/';

  return createKonyaSnapshotReader(async file => {
    const response = await fetch(new URL(file, base), {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' },
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 404 && (file === 'current.json' || file === 'previous.json')) {
      throw new UnpublishedKonyaPointer('Konya CMS paket işaretçisi bulunamadı.');
    }
    if (!response.ok) throw new Error(`Konya CMS HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  });
}

const loadDirectory = unstable_cache(
  (source: ReturnType<typeof sourceConfig>) => snapshotReader(source).directory(),
  ['konya-cms-directory-v1'],
  { revalidate: REVALIDATE_SECONDS },
);

const loadLine = unstable_cache(async (source: ReturnType<typeof sourceConfig>, code: string) => {
  const line = await snapshotReader(source).line(code);
  if (!line) throw new MissingKonyaLine();
  return line;
}, ['konya-cms-line-v1'], { revalidate: REVALIDATE_SECONDS });

export const getKonyaBusDirectory = cache(() => {
  const source = sourceConfig();
  return source.localPath ? snapshotReader(source).directory() : loadDirectory(source);
});

export async function getKonyaBusLines() {
  return (await getKonyaBusDirectory()).lines;
}

export async function getKonyaBusSitemapCodes() {
  try {
    return (await getKonyaBusLines()).map(({ code }) => code);
  } catch (error) {
    // A first CMS import may still be pending when the web release becomes active.
    if (error instanceof AggregateError && error.errors.every(cause => cause instanceof UnpublishedKonyaPointer)) return [];
    throw error;
  }
}

export const getKonyaBusLine = cache(async (requestedCode: string) => {
  if (!/^[a-z0-9-]+$/i.test(requestedCode)) return null;
  const code = requestedCode.toUpperCase();
  if (!isKonyaBusCode(code)) return null;
  const source = sourceConfig();
  if (source.localPath) return snapshotReader(source).line(code);
  try {
    return await loadLine(source, code);
  } catch (error) {
    if (error instanceof MissingKonyaLine) return null;
    throw error;
  }
});
