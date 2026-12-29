import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

// On the VDS, systemd swaps validated files atomically outside each web release.
// Callers retain the bundled snapshot as an emergency fallback.
export function readTransitSnapshot(folder: 'regional-data' | 'minibus-data', file: string) {
  const root = process.env.HU_TRANSIT_DATA_DIR ||
    (process.env.HU_BUILD_ON_VDS === '1' ? '/var/lib/hu-transit/data' : '');
  if (!root) return;
  if (!/^(?:[a-z0-9-]+\.json\.gz|calendars\.json)$/.test(file)) throw new Error('Invalid snapshot path');
  return readFile(/*turbopackIgnore: true*/ join(root, folder, file));
}
