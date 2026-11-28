import { createHash } from 'node:crypto';
import { isEgoLineCode, type EgoBusDetail, type EgoBusLine } from './egoBus.ts';

const VERSION = /^ego-[0-9a-f]{32}$/;
const SHA = /^[0-9a-f]{64}$/;

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isHash(value: unknown): value is string {
  return typeof value === 'string' && SHA.test(value);
}

function isLine(value: unknown): value is EgoBusLine {
  return isObject(value) && typeof value.code === 'string' && isEgoLineCode(value.code)
    && typeof value.name === 'string' && value.name.trim() !== '';
}

function isDetail(value: unknown, code: string): value is EgoBusDetail {
  return isLine(value) && value.code === code && 'departures' in value && Array.isArray(value.departures)
    && value.departures.length === 3 && value.departures.every((day: unknown) =>
      Array.isArray(day) && day.every((entry: unknown) => typeof entry === 'string'))
    && 'scheduleNote' in value && typeof value.scheduleNote === 'string'
    && 'stops' in value && Array.isArray(value.stops) && value.stops.every((stop: unknown) =>
      isObject(stop) && typeof stop.order === 'number' && Number.isSafeInteger(stop.order) && stop.order > 0
      && typeof stop.code === 'string' && /^\d{5}$/.test(stop.code) && typeof stop.name === 'string' && typeof stop.address === 'string');
}

export function createEgoSnapshotReader(baseUrl: string, fetchImpl: typeof fetch = fetch) {
  const base = new URL(`${baseUrl.replace(/\/+$/, '')}/`);
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) {
    throw new Error('EGO CMS paketi HTTPS adresi gerektirir.');
  }

  async function load(path: string, expectedHash?: string): Promise<unknown> {
    const response = await fetchImpl(new URL(path, base), { signal: AbortSignal.timeout(5_000) });
    if (!response.ok) throw new Error(`EGO CMS HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (expectedHash && createHash('sha256').update(bytes).digest('hex') !== expectedHash) {
      throw new Error('EGO CMS paketi sağlama toplamı eşleşmiyor.');
    }
    return JSON.parse(bytes.toString('utf8'));
  }

  async function readPackage<T>(select: (manifest: { path: string; directoryHash: string; lineHashes: Record<string, unknown> }) => Promise<T>) {
    for (const slot of ['current', 'previous']) {
      try {
        const pointer = await load(`${slot}.json`);
        if (!isObject(pointer) || typeof pointer.version !== 'string' || !VERSION.test(pointer.version)
          || !isHash(pointer.manifestSha256)) throw new Error('EGO CMS işaretçisi geçersiz.');
        const path = `versions/${pointer.version}/`;
        const manifest = await load(`${path}manifest.json`, pointer.manifestSha256);
        if (!isObject(manifest) || manifest.schemaVersion !== 1 || manifest.version !== pointer.version
          || !isHash(manifest.directorySha256) || !isObject(manifest.lineSha256)
          || !Object.keys(manifest.lineSha256).length || !Object.entries(manifest.lineSha256).every(([code, hash]) => isEgoLineCode(code) && isHash(hash))) {
          throw new Error('EGO CMS manifesti geçersiz.');
        }
        return await select({ path, directoryHash: manifest.directorySha256, lineHashes: manifest.lineSha256 });
      } catch (error) {
        if (slot === 'previous') throw new Error('Doğrulanmış EGO CMS paketi bulunamadı.', { cause: error });
      }
    }
    throw new Error('EGO CMS paketi bulunamadı.');
  }

  return {
    directory: () => readPackage(async ({ path, directoryHash, lineHashes }) => {
      const lines = await load(`${path}directory.json`, directoryHash);
      if (!Array.isArray(lines) || !lines.every(isLine) || lines.length !== Object.keys(lineHashes).length
        || new Set(lines.map((line) => line.code)).size !== lines.length
        || !lines.every((line) => Object.hasOwn(lineHashes, line.code))) {
        throw new Error('EGO CMS hat kataloğu geçersiz.');
      }
      return lines;
    }),
    line: (code: string) => readPackage(async ({ path, lineHashes }) => {
      if (!isEgoLineCode(code) || !Object.hasOwn(lineHashes, code)) return null;
      const hash = lineHashes[code];
      if (!isHash(hash)) throw new Error('EGO CMS hat sağlama toplamı eksik.');
      const line = await load(`${path}lines/${code}.json`, hash);
      if (!isDetail(line, code)) throw new Error('EGO CMS hat detayı geçersiz.');
      return line;
    }),
  };
}
