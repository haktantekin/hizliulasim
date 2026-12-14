import { ADANA_BUS_DAY_GROUPS, isAdanaBusCode, type AdanaBusDetail, type AdanaBusDirection } from './adanaBus.ts';
import type { EshotBusLine } from './eshotBus.ts';
import { createVersionedBusSnapshotReader, isBusSnapshotRecord as isRecord } from './versionedBusSnapshot.ts';

function hasText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isCoordinate(value: unknown, limit: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit;
}

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function isLine(value: unknown): value is EshotBusLine {
  return isRecord(value) && typeof value.code === 'string' && isAdanaBusCode(value.code)
    && hasText(value.name) && hasText(value.origin) && hasText(value.destination);
}

function isDirection(value: unknown): value is AdanaBusDirection {
  if (!isRecord(value) || !hasText(value.id) || !hasText(value.name)
    || !hasText(value.origin) || !hasText(value.destination)) return false;

  const { schedules, stops, shape, notice } = value;
  return (notice === undefined || (isRecord(notice) && hasText(notice.title) && hasText(notice.description)
    && (notice.startsAt === undefined || isTimestamp(notice.startsAt))
    && (notice.endsAt === undefined || isTimestamp(notice.endsAt))))
    && isRecord(schedules) && ADANA_BUS_DAY_GROUPS.every(day => {
      const group = schedules[day];
      return Array.isArray(group) && group.every(departure => isRecord(departure)
        && typeof departure.time === 'string' && /^[0-9]{2}:[0-5][0-9]$/.test(departure.time)
        && (departure.color === undefined || (typeof departure.color === 'string' && /^#[0-9a-f]{6}$/i.test(departure.color)))
        && (departure.colorEndsAt === undefined || isTimestamp(departure.colorEndsAt))
        && (departure.note === undefined || hasText(departure.note))
        && (departure.stopCode === undefined || hasText(departure.stopCode))
        && (departure.stopName === undefined || hasText(departure.stopName)));
    }) && Array.isArray(stops) && stops.every(stop => isRecord(stop)
      && hasText(stop.code) && hasText(stop.name) && isCoordinate(stop.latitude, 90) && isCoordinate(stop.longitude, 180)
      && typeof stop.order === 'number' && Number.isSafeInteger(stop.order) && stop.order >= 1)
    && Array.isArray(shape) && shape.every(point => Array.isArray(point) && point.length === 2
      && isCoordinate(point[0], 180) && isCoordinate(point[1], 90));
}

function readImportTime(updatedAt: unknown): string {
  if (!isTimestamp(updatedAt)) {
    throw new Error('Adana CMS paketi aktarım tarihi geçersiz.');
  }
  return updatedAt;
}

export function createAdanaSnapshotReader(readBytes: (file: string) => Promise<Buffer>) {
  const readPackage = createVersionedBusSnapshotReader({
    readBytes,
    versionPattern: /^adana-[0-9a-f]{32}$/,
    isLineCode: isAdanaBusCode,
    source: 'Adana',
  });

  return {
    directory: () => readPackage(async ({ manifest, load, directoryHash, lineHashes }) => {
      const updatedAt = readImportTime(manifest.updatedAt);
      const lines = await load('directory.json', directoryHash);
      if (!Array.isArray(lines) || !lines.every(isLine) || lines.length !== Object.keys(lineHashes).length
        || new Set(lines.map(({ code }) => code)).size !== lines.length
        || !lines.every(({ code }) => Object.hasOwn(lineHashes, code))) {
        throw new Error('Adana CMS hat kataloğu geçersiz.');
      }
      return { lines, updatedAt };
    }),
    line: (code: string): Promise<AdanaBusDetail | null> => readPackage(async ({ manifest, load, lineHashes }) => {
      const updatedAt = readImportTime(manifest.updatedAt);
      if (!isAdanaBusCode(code) || !Object.hasOwn(lineHashes, code)) return null;
      const detail = await load(`lines/${code}.json`, lineHashes[code]);
      if (!isLine(detail) || detail.code !== code || !('directions' in detail) || !Array.isArray(detail.directions)
        || !detail.directions.length || !detail.directions.every(isDirection)
        || new Set(detail.directions.map(({ id }) => id)).size !== detail.directions.length) {
        throw new Error('Adana CMS hat detayı geçersiz.');
      }
      return { ...detail, directions: detail.directions, updatedAt };
    }),
  };
}
