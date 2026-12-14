import { createHash } from 'node:crypto';

const SHA256 = /^[0-9a-f]{64}$/;

export function isBusSnapshotRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

interface BusSnapshotFiles {
  slot: 'current' | 'previous';
  directoryHash: string;
  lineHashes: Readonly<Record<string, string>>;
  manifest: Readonly<Record<string, unknown>>;
  load: (file: string, hash: string) => Promise<unknown>;
}

export function createVersionedBusSnapshotReader({
  readBytes,
  versionPattern,
  isLineCode,
  source,
}: {
  readBytes: (file: string) => Promise<Buffer>;
  versionPattern: RegExp;
  isLineCode: (code: string) => boolean;
  source: string;
}) {
  async function load(file: string, expectedHash?: string): Promise<unknown> {
    const bytes = await readBytes(file);
    if (expectedHash && createHash('sha256').update(bytes).digest('hex') !== expectedHash) {
      throw new Error(`${source} CMS paketi sağlama toplamı eşleşmiyor.`);
    }
    return JSON.parse(bytes.toString('utf8'));
  }

  return async function readSnapshot<T>(select: (files: BusSnapshotFiles) => Promise<T>): Promise<T> {
    const errors: unknown[] = [];
    for (const slot of ['current', 'previous'] as const) {
      try {
        const pointer = await load(`${slot}.json`);
        if (!isBusSnapshotRecord(pointer) || typeof pointer.version !== 'string' || !versionPattern.test(pointer.version)
          || typeof pointer.manifestSha256 !== 'string' || !SHA256.test(pointer.manifestSha256)) {
          throw new Error(`${source} CMS işaretçisi geçersiz.`);
        }
        const path = `versions/${pointer.version}/`;
        const manifest = await load(`${path}manifest.json`, pointer.manifestSha256);
        if (!isBusSnapshotRecord(manifest) || manifest.schemaVersion !== 1 || manifest.version !== pointer.version
          || typeof manifest.directorySha256 !== 'string' || !SHA256.test(manifest.directorySha256)
          || !isBusSnapshotRecord(manifest.lineSha256) || !Object.keys(manifest.lineSha256).length
          || !Object.entries(manifest.lineSha256).every(([code, hash]) => isLineCode(code) && typeof hash === 'string' && SHA256.test(hash))) {
          throw new Error(`${source} CMS manifesti geçersiz.`);
        }
        return await select({
          slot,
          directoryHash: manifest.directorySha256,
          lineHashes: manifest.lineSha256 as Record<string, string>,
          manifest,
          load: (file, hash) => load(`${path}${file}`, hash),
        });
      } catch (error) {
        errors.push(error);
      }
    }
    throw new AggregateError(errors, `Doğrulanmış ${source} CMS paketi bulunamadı.`);
  };
}
