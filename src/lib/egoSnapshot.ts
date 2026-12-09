import { isEgoLineCode, type EgoBusDetail, type EgoBusLine } from './egoBus.ts';
import { createVersionedBusSnapshotReader, isBusSnapshotRecord as isObject } from './versionedBusSnapshot.ts';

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

  const readPackage = createVersionedBusSnapshotReader({
    source: 'EGO',
    versionPattern: /^ego-[0-9a-f]{32}$/,
    isLineCode: isEgoLineCode,
    readBytes: async (file) => {
      const response = await fetchImpl(new URL(file, base), { signal: AbortSignal.timeout(5_000) });
      if (!response.ok) throw new Error(`EGO CMS HTTP ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    },
  });

  return {
    directory: () => readPackage(async ({ load, directoryHash, lineHashes }) => {
      const lines = await load('directory.json', directoryHash);
      if (!Array.isArray(lines) || !lines.every(isLine) || lines.length !== Object.keys(lineHashes).length
        || new Set(lines.map((line) => line.code)).size !== lines.length
        || !lines.every((line) => Object.hasOwn(lineHashes, line.code))) {
        throw new Error('EGO CMS hat kataloğu geçersiz.');
      }
      return lines;
    }),
    line: (code: string) => readPackage(async ({ load, lineHashes }) => {
      if (!isEgoLineCode(code) || !Object.hasOwn(lineHashes, code)) return null;
      const line = await load(`lines/${code}.json`, lineHashes[code]);
      if (!isDetail(line, code)) throw new Error('EGO CMS hat detayı geçersiz.');
      return line;
    }),
  };
}
