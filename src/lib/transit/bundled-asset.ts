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
