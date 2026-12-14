import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { unstable_cache } from 'next/cache';
import { cache } from 'react';
import { isEskisehirLineSlug } from '@/lib/eskisehirBus';
import { createEskisehirSnapshotReader } from '@/lib/eskisehirSnapshot';

const PRODUCTION_BASE = 'https://cms.hizliulasim.com/wp-content/uploads/hizliulasim-eskisehir/';
const CMS_REVALIDATE_SECONDS = 300;

function sourceConfig() {
  const localPath = process.env.ESKISEHIR_STATIC_STORAGE_PATH?.trim();
  if (localPath && process.env.NODE_ENV === 'production') {
    throw new Error('Eskişehir yerel veri dizini yalnızca geliştirme ortamında kullanılabilir.');
  }
  return {
    localPath,
    baseUrl: process.env.ESKISEHIR_STATIC_BASE_URL?.trim() || PRODUCTION_BASE,
  };
}

function snapshotReader({ localPath, baseUrl }: ReturnType<typeof sourceConfig>) {
  if (localPath) return createEskisehirSnapshotReader(file => readFile(join(localPath, file)));

  const base = new URL(baseUrl);
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) {
    throw new Error('Eskişehir CMS paketi HTTPS adresi gerektirir.');
  }
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  return createEskisehirSnapshotReader(async file => {
    const response = await fetch(new URL(file, base), {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error(`Eskişehir CMS HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  });
}

class LineMissingFromSnapshot extends Error {}

const loadDirectory = unstable_cache(
  (source: ReturnType<typeof sourceConfig>) => snapshotReader(source).directory(),
  ['eskisehir-cms-directory-v1'],
  { revalidate: CMS_REVALIDATE_SECONDS },
);

const loadLine = unstable_cache(async (source: ReturnType<typeof sourceConfig>, slug: string) => {
  const line = await snapshotReader(source).line(slug);
  if (!line) throw new LineMissingFromSnapshot();
  return line;
}, ['eskisehir-cms-line-v1'], { revalidate: CMS_REVALIDATE_SECONDS });

export const getEskisehirBusLines = cache(() => {
  const source = sourceConfig();
  return source.localPath ? snapshotReader(source).directory() : loadDirectory(source);
});

export const getEskisehirBusLine = cache(async (slug: string) => {
  if (!isEskisehirLineSlug(slug)) return null;
  const source = sourceConfig();
  if (source.localPath) return snapshotReader(source).line(slug);
  try {
    return await loadLine(source, slug);
  } catch (error) {
    if (error instanceof LineMissingFromSnapshot) return null;
    throw error;
  }
});
