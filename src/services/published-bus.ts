import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { unstable_cache } from 'next/cache';
import { cache } from 'react';

class UnpublishedBusPointer extends Error {}
class MissingBusLine extends Error {}

export function createPublishedBusService<TDirectory extends { lines: { code: string }[] }, TLine>({
  city, slug, isLineCode, createReader,
}: {
  city: string;
  slug: string;
  isLineCode: (code: string) => boolean;
  createReader: (readBytes: (file: string) => Promise<Buffer>) => {
    directory: () => Promise<TDirectory>;
    line: (code: string) => Promise<TLine | null>;
  };
}) {
  const envPrefix = slug.toUpperCase();

  function sourceConfig() {
    const localPath = process.env[`${envPrefix}_STATIC_STORAGE_PATH`]?.trim();
    if (localPath && process.env.NODE_ENV === 'production') {
      throw new Error(`${city} yerel veri dizini yalnızca geliştirme ortamında kullanılabilir.`);
    }
    const baseUrl = process.env[`${envPrefix}_STATIC_BASE_URL`]?.trim()
      || `https://cms.hizliulasim.com/wp-content/uploads/hizliulasim-${slug}/`;
    return { localPath, baseUrl };
  }

  function reader({ localPath, baseUrl }: ReturnType<typeof sourceConfig>) {
    if (localPath) return createReader(file => readFile(join(localPath, file)));
    const base = new URL(baseUrl);
    if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) {
      throw new Error(`${city} CMS paketi HTTPS adresi gerektirir.`);
    }
    if (!base.pathname.endsWith('/')) base.pathname += '/';

    return createReader(async file => {
      const response = await fetch(new URL(file, base), {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
        signal: AbortSignal.timeout(5000),
      });
      if (response.status === 404 && (file === 'current.json' || file === 'previous.json')) {
        throw new UnpublishedBusPointer(`${city} CMS paket işaretçisi bulunamadı.`);
      }
      if (!response.ok) throw new Error(`${city} CMS HTTP ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    });
  }

  const loadDirectory = unstable_cache(
    (source: ReturnType<typeof sourceConfig>) => reader(source).directory(),
    [`${slug}-cms-directory-v1`],
    { revalidate: 300 },
  );
  const loadLine = unstable_cache(async (source: ReturnType<typeof sourceConfig>, code: string) => {
    const line = await reader(source).line(code);
    if (!line) throw new MissingBusLine();
    return line;
  }, [`${slug}-cms-line-v1`], { revalidate: 300 });

  const directory = cache(() => {
    const source = sourceConfig();
    return source.localPath ? reader(source).directory() : loadDirectory(source);
  });

  return {
    directory,
    sitemapCodes: async () => {
      try {
        return (await directory()).lines.map(({ code }) => code);
      } catch (error) {
        // The first CMS import can still be pending when the web release becomes active.
        if (error instanceof AggregateError && error.errors.every(cause => cause instanceof UnpublishedBusPointer)) return [];
        throw error;
      }
    },
    line: cache(async (requestedCode: string) => {
      if (!/^[a-z0-9-]+$/i.test(requestedCode)) return null;
      const code = requestedCode.toUpperCase();
      if (!isLineCode(code)) return null;
      const source = sourceConfig();
      if (source.localPath) return reader(source).line(code);
      try {
        return await loadLine(source, code);
      } catch (error) {
        if (error instanceof MissingBusLine) return null;
        throw error;
      }
    }),
  };
}
