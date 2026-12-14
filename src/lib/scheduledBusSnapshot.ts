import type { EshotBusDetail, EshotBusLine, EshotDirection } from './eshotBus.ts';
import { createVersionedBusSnapshotReader, isBusSnapshotRecord as isRecord } from './versionedBusSnapshot.ts';

function hasText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isServiceDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
}

function hasCoordinates(latitude: unknown, longitude: unknown) {
  return typeof latitude === 'number' && Number.isFinite(latitude) && Math.abs(latitude) <= 90
    && typeof longitude === 'number' && Number.isFinite(longitude) && Math.abs(longitude) <= 180;
}

function isLine(value: unknown, isLineCode: (code: string) => boolean): value is EshotBusLine {
  return isRecord(value) && typeof value.code === 'string' && isLineCode(value.code)
    && hasText(value.name) && hasText(value.origin) && hasText(value.destination);
}

function isDirection(value: unknown, start: string, end: string): value is EshotDirection {
  return isRecord(value) && hasText(value.id) && (value.origin === undefined || hasText(value.origin))
    && hasText(value.destination)
    && (value.sharedShape === undefined || typeof value.sharedShape === 'boolean')
    && Array.isArray(value.stops) && value.stops.length > 0 && value.stops.every(stop => (
      isRecord(stop) && hasText(stop.code) && hasText(stop.name) && hasCoordinates(stop.latitude, stop.longitude)
      && typeof stop.order === 'number' && Number.isSafeInteger(stop.order) && stop.order > 0
    ))
    && Array.isArray(value.shape) && value.shape.every(point => (
      Array.isArray(point) && point.length === 2 && hasCoordinates(point[1], point[0])
    ))
    && isRecord(value.departures) && Object.entries(value.departures).every(([date, departures]) => (
      isServiceDate(date) && date >= start && date <= end && Array.isArray(departures)
      && departures.every(time => typeof time === 'string' && /^[0-9]{2,3}:[0-5][0-9]$/.test(time))
    ));
}

function getServiceWindow(manifest: Readonly<Record<string, unknown>>, source: string) {
  const { updatedAt, serviceStart, serviceEnd } = manifest;
  if (typeof updatedAt !== 'string' || !Number.isFinite(Date.parse(updatedAt))
    || !isServiceDate(serviceStart) || !isServiceDate(serviceEnd) || serviceStart > serviceEnd) {
    throw new Error(`${source} CMS paketinin güncelleme tarihi veya hizmet aralığı geçersiz.`);
  }
  return { serviceStart, serviceEnd };
}

export function createScheduledBusSnapshotReader<TMetadata>({
  readBytes, versionPattern, isLineCode, source, readMetadata, allowEmptyDirections = false,
}: {
  readBytes: (file: string) => Promise<Buffer>;
  versionPattern: RegExp;
  isLineCode: (code: string) => boolean;
  source: string;
  readMetadata: (manifest: Readonly<Record<string, unknown>>) => TMetadata;
  allowEmptyDirections?: boolean;
}) {
  const readPackage = createVersionedBusSnapshotReader({ readBytes, versionPattern, isLineCode, source });

  return {
    directory: () => readPackage(async ({ manifest, load, directoryHash, lineHashes }) => {
      getServiceWindow(manifest, source);
      const metadata = readMetadata(manifest);
      const lines = await load('directory.json', directoryHash);
      if (!Array.isArray(lines) || !lines.every((line) => isLine(line, isLineCode)) || lines.length !== Object.keys(lineHashes).length
        || new Set(lines.map(({ code }) => code)).size !== lines.length
        || !lines.every(({ code }) => Object.hasOwn(lineHashes, code))) {
        throw new Error(`${source} CMS hat kataloğu geçersiz.`);
      }
      return { lines, metadata };
    }),
    line: (code: string) => readPackage(async ({ manifest, load, lineHashes }) => {
      const { serviceStart, serviceEnd } = getServiceWindow(manifest, source);
      const metadata = readMetadata(manifest);
      if (!isLineCode(code) || !Object.hasOwn(lineHashes, code)) return null;
      const detail = await load(`lines/${code}.json`, lineHashes[code]);
      if (!isLine(detail, isLineCode) || detail.code !== code || !('directions' in detail) || !Array.isArray(detail.directions)
        || (!allowEmptyDirections && !detail.directions.length)
        || !detail.directions.every(direction => isDirection(direction, serviceStart, serviceEnd))
        || new Set(detail.directions.map(({ id }) => id)).size !== detail.directions.length) {
        throw new Error(`${source} CMS hat detayı geçersiz.`);
      }
      return { detail: detail as EshotBusDetail, metadata };
    }),
  };
}
