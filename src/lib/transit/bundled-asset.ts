import { promisify } from 'node:util';
import { brotliCompress, brotliDecompress, constants as constantsZlib } from 'node:zlib';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';

/** Optional build-time copy. A miss, a new release or a damaged file falls back to normal storage. */
export async function readBundledAsset(digest: string, limit: number): Promise<Buffer | undefined> {
  if (process.env.NODE_ENV !== 'production' || !/^[a-f0-9]{64}$/u.test(digest)
    || !Number.isSafeInteger(limit) || limit < 1) return;
  try {
    // Resolve from the server working directory. next.config traces these files only on stop routes.
    const path = join('build', 'stop-assets', digest + '.bin');
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size <= 0 || stat.size > limit) return;
      const bytes = await file.readFile();
      if (bytes.length === stat.size && createHash('sha256').update(bytes).digest('hex') === digest) return bytes;
    } finally {
      await file.close();
    }
  } catch {
    return undefined;
  }
}

// The active packages can change between web releases. After resolving the live pointer,
// share only bytes whose digest is pinned by that pointer or its verified manifest.
export async function readStopAsset(digest: string, limit: number, load: () => Promise<Buffer>) {
  const bundled = await readBundledAsset(digest, limit);
  if (bundled) return bundled;
  if (process.env.NODE_ENV !== 'production' || limit < 64 * 1024) return load();
  const { unstable_cache } = await import('next/cache.js');
  return sharedAsset(digest, limit, load, (key, build) =>
    unstable_cache(() => build(), ['stop-asset-br-v1', key], { revalidate: false })());
}

const compress = promisify(brotliCompress);
const decompress = promisify(brotliDecompress);
type PartCache = (key: string, build: () => Promise<string>) => Promise<string>;

export async function sharedAsset(digest: string, limit: number, load: () => Promise<Buffer>, cache: PartCache) {
  let source: Promise<Buffer> | undefined;
  let encoded: Promise<Buffer> | undefined;
  const original = () => source ??= load();
  const matches = (bytes: Buffer) => bytes.length <= limit && createHash('sha256').update(bytes).digest('hex') === digest;
  // The two manifests exceed the per-entry cache limit. A miss in several parts
  // must still read and compress the origin only once within this call.
  const count = limit > 1024 * 1024 ? 3 : 1;
  const encode = async () => {
    const bytes = await original();
    if (!matches(bytes)) throw new Error('Invalid source digest');
    const compressed = await compress(bytes, { params: { [constantsZlib.BROTLI_PARAM_QUALITY]: 4 } });
    if (compressed.length > count * 1_300_000) throw new Error('Large compressed source');
    return compressed;
  };
  try {
    const parts = await Promise.all(Array.from({ length: count }, (_, i) => cache(
      digest + '-' + count + '-' + i, async () => {
        const bytes = await (encoded ??= encode());
        const size = Math.ceil(bytes.length / count);
        return bytes.subarray(i * size, (i + 1) * size).toString('base64');
      })));
    if (source) return original();
    const packed = Buffer.concat(parts.map(part => Buffer.from(part, 'base64')));
    const bytes = await decompress(packed, { maxOutputLength: limit });
    if (matches(bytes)) return bytes;
  } catch {
    // Keep storage errors and hash validation in the original package reader.
  }
  return original();
}
