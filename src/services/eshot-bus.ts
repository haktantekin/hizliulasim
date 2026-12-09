import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { unstable_cache } from 'next/cache';
import { cache } from 'react';
import { isEshotLineCode } from '@/lib/eshotBus';
import { createEshotSnapshotReader } from '@/lib/eshotSnapshot';

const PRODUCTION_ESHOT_BASE = 'https://cms.hizliulasim.com/wp-content/uploads/hizliulasim-eshot/';
const CMS_REVALIDATE_SECONDS = 300;

function sourceConfig() {
  const localPath = process.env.ESHOT_STATIC_STORAGE_PATH?.trim();
  if (localPath && process.env.NODE_ENV === 'production') {
    throw new Error('ESHOT yerel veri dizini yalnızca geliştirme ortamında kullanılabilir.');
  }
  return {
    localPath,
    baseUrl: process.env.ESHOT_STATIC_BASE_URL?.trim() || PRODUCTION_ESHOT_BASE,
  };
}

function snapshotReader({ localPath, baseUrl }: ReturnType<typeof sourceConfig>) {
  if (localPath) return createEshotSnapshotReader(file => readFile(join(localPath, file)));

  const base = new URL(baseUrl);
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) {
    throw new Error('ESHOT CMS paketi HTTPS adresi gerektirir.');
  }
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  return createEshotSnapshotReader(async (file) => {
    const response = await fetch(new URL(file, base), {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error(`ESHOT CMS HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  });
}

const loadDirectory = unstable_cache(
  (source: ReturnType<typeof sourceConfig>) => snapshotReader(source).directory(),
  ['eshot-cms-directory-v1'],
  { revalidate: CMS_REVALIDATE_SECONDS },
);

const loadLine = unstable_cache(
  (source: ReturnType<typeof sourceConfig>, code: string) => snapshotReader(source).line(code),
  ['eshot-cms-line-v1'],
  { revalidate: CMS_REVALIDATE_SECONDS },
);

export function getEshotBusLines() {
  return loadDirectory(sourceConfig());
}

export const getEshotBusLine = cache(async (code: string) => {
  if (!isEshotLineCode(code)) return null;
  return loadLine(sourceConfig(), code);
});
