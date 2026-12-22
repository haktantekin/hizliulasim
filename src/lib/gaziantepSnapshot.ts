import type { EshotBusLine } from './eshotBus.ts';
import type { GaziantepDirection } from './gaziantep.ts';
import { createVersionedBusSnapshotReader, isBusSnapshotRecord as record } from './versionedBusSnapshot.ts';

type Line = EshotBusLine & { mode: string };
type Detail = Line & { directions: GaziantepDirection[] };

export function isGaziantepKey(code: string) {
  return /^[A-Z0-9][A-Z0-9-]{0,31}$/.test(code);
}

function hasText(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim();
}

function isLine(line: unknown): line is Line {
  return (
    record(line) &&
    hasText(line.code) &&
    /^[a-zA-Z0-9][a-zA-Z0-9-]{0,31}$/.test(line.code) &&
    hasText(line.name) &&
    hasText(line.origin) &&
    hasText(line.destination) &&
    (line.mode === 'Otobüs' || line.mode === 'Gaziray' || line.mode === 'Tramvay')
  );
}

function validPoint(lon: unknown, lat: unknown) {
  return (
    typeof lon === 'number' && lon >= 35 && lon <= 40 && typeof lat === 'number' && lat >= 35 && lat <= 39
  );
}

function isDirection(value: unknown): value is GaziantepDirection {
  return (
    record(value) &&
    Array.isArray(value.stops) &&
    value.stops.length >= 2 &&
    value.stops.every(
      (stop, i) =>
        record(stop) &&
        stop.order === i + 1 &&
        hasText(stop.name) &&
        hasText(stop.code) &&
        /^[a-zA-Z0-9_-]{1,48}$/.test(stop.code) &&
        validPoint(stop.longitude, stop.latitude),
    ) &&
    Array.isArray(value.shape) &&
    value.shape.length >= 2 &&
    value.shape.every((p) => Array.isArray(p) && p.length === 2 && validPoint(p[0], p[1])) &&
    Array.isArray(value.week) &&
    value.week.length === 3 &&
    value.week.every(
      (day) =>
        Array.isArray(day) &&
        day.every(
          (t, i) => typeof t === 'string' && /^[0-9]{2}:[0-5][0-9]$/.test(t) && (!i || t > day[i - 1]),
        ),
    ) &&
    value.week.some((day) => day.length > 0)
  );
}

function sourceDate(value: unknown) {
  if (!hasText(value) || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}T/.test(value) || !Number.isFinite(Date.parse(value))) {
    throw new Error('Gaziantep kaynak tarihi geçersiz.');
  }
  return value;
}

export function createGaziantepSnapshotReader(readBytes: (file: string) => Promise<Buffer>) {
  const read = createVersionedBusSnapshotReader({
    readBytes,
    source: 'Gaziantep',
    versionPattern: /^gaziantep-[0-9a-f]{32}$/,
    isLineCode: isGaziantepKey,
  });
  return {
    directory: () =>
      read(async ({ manifest, lineHashes, directoryHash, load }) => {
        const lines = await load('directory.json', directoryHash);
        if (
          !Array.isArray(lines) ||
          !lines.every(isLine) ||
          lines.length !== Object.keys(lineHashes).length ||
          !lines.every((line) => Object.hasOwn(lineHashes, line.code.toUpperCase())) ||
          new Set(lines.map((line) => line.code.toUpperCase())).size !== lines.length
        ) {
          throw new Error('Gaziantep hat listesi geçersiz.');
        }
        return { lines, sourceUpdatedAt: sourceDate(manifest.sourceUpdatedAt) };
      }),
    line: (code: string) =>
      read(async ({ manifest, lineHashes, load }): Promise<(Detail & { sourceUpdatedAt: string }) | null> => {
        const sourceUpdatedAt = sourceDate(manifest.sourceUpdatedAt);
        if (!isGaziantepKey(code) || !Object.hasOwn(lineHashes, code)) return null;
        const line = await load('lines/' + code + '.json', lineHashes[code]);
        if (
          !isLine(line) ||
          line.code.toUpperCase() !== code ||
          !('directions' in line) ||
          !Array.isArray(line.directions) ||
          !line.directions.length ||
          !line.directions.every(isDirection)
        ) {
          throw new Error('Gaziantep hat detayı geçersiz.');
        }
        return { ...line, directions: line.directions, sourceUpdatedAt };
      }),
  };
}
